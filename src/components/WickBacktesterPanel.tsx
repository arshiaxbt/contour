import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { SupportedAsset } from "../lib/constants";
import {
  doesLegResolveYesAtPrice,
  type ContourStrip,
} from "../lib/contour-strips";
import {
  clampNegZero,
  fmtPct,
  fmtPrice,
  fmtSignedPct,
  fmtSignedUsd,
  fmtUsd,
} from "../lib/number-format";
import {
  fetchAssetCandles,
  pinLatestToSpot,
  type OhlcCandle,
} from "../lib/pyth-onchain";
import {
  evalEarlyExitPnl,
  getPresetAllocations,
  solveContourStrategy,
  STRATEGY_PRESETS,
  type ContourSolution,
  type LegAllocationInput,
  type StrategyPresetId,
} from "../lib/payoff-solver";

export type WickLookbackPreset = "auto" | "24h" | "48h" | "72h";
export type BacktestBarInterval = "15m" | "1h";
export type PerpDirectionMode = "auto" | "long" | "short";
export type PerpLeverage = 5 | 10 | 20;

export interface WickLiquidationMarker {
  pointIndex: number;
  timestamp: number;
  triggerPrice: number;
  wickExtremePrice: number;
  wickMovePct: number;
  contourPnlAtWick: number;
  postWickReboundPct: number;
}

export interface WickSimPoint {
  index: number;
  time: number;
  spotOpen: number;
  spotHigh: number;
  spotLow: number;
  spotClose: number;
  moveFromEntryPct: number;
  contourPnlUsdc: number;
  contourEquityUsdc: number;
  contourRoiPct: number;
  perpPnlUsdc: number;
  perpEquityUsdc: number;
  perpRoiPct: number;
  perpLiquidated: boolean;
}

export interface WickSimulationSummary {
  asset: SupportedAsset;
  lookback: WickLookbackPreset;
  leverage: PerpLeverage;
  liqThresholdPct: number;
  perpDirection: "long" | "short";
  doubleWhipsaw: boolean;
  stakeUsdc: number;
  entryTime: number;
  endTime: number;
  durationHours: number;
  barCount: number;
  entryPrice: number;
  endPrice: number;
  perpLiqTriggerPrice: number;
  points: WickSimPoint[];
  liquidation: WickLiquidationMarker | null;
  maxAdverseWickPct: number;
  maxAdverseWickPrice: number;
  worstPerpPnlUsdc: number;
  terminalContourPnlUsdc: number;
  terminalContourRoiPct: number;
  terminalSettlementPnlUsdc: number;
  terminalPerpPnlUsdc: number;
  terminalPerpRoiPct: number;
  advantageUsdc: number;
  advantagePp: number;
}

export interface WickBacktesterPanelProps {
  activeStrip?: ContourStrip | null;
  /** Alias for activeStrip */
  strip?: ContourStrip | null;
  preset: StrategyPresetId;
  allocations?: LegAllocationInput[];
  stakeUsdc?: number;
  slippageBps?: number;
  spotPrice?: number;
  /** Alias for spotPrice */
  liveSpotPrice?: number;
  solution?: ContourSolution | null;
  candles?: OhlcCandle[];
  onSelectPreset?: (preset: StrategyPresetId) => void;
}

// Maintenance margin liquidation barrier: 5x -> 18.4%, 10x -> 9.2%, 20x -> 4.6%
function liqThresholdForLeverage(leverage: PerpLeverage): number {
  return 0.92 / leverage;
}

type FetchCandlesV4Fn = (
  asset: SupportedAsset,
  interval: BacktestBarInterval,
  limitOrSpot?: number,
  maybeLimit?: number,
) => Promise<{ candles: OhlcCandle[]; source: "binance" | "kraken" | "pyth-anchored" }>;

interface CandidateWindow {
  i0: number;
  iEnd: number;
  direction: "long" | "short";
  leverage: PerpLeverage;
  score: number;
  outperformanceUsdc: number;
  liquidated: boolean;
  doubleWhipsaw: boolean;
}

/**
 * Fast O(1)-lookup MTM PnL table over spot ratio C_j / S_entry in [0.68, 1.38]
 * so scanning O(N^2) real historical sub-windows takes < 0.4ms instead of 50ms.
 */
function buildContourRatioLut(
  strip: ContourStrip,
  solution: ContourSolution,
  refSpot: number,
  stake: number,
): (ratio: number) => number {
  const STEPS = 112;
  const MIN_R = 0.68;
  const MAX_R = 1.38;
  const nowTs = Math.floor(Date.now() / 1000);
  const virtualTenor = Math.max(strip.endTs - nowTs, strip.endTs - strip.startTs, 76 * 3600);
  const simStartTs = strip.endTs - virtualTenor;
  const midEvalTs = simStartTs + Math.floor(virtualTenor * 0.48);

  const table = new Float64Array(STEPS + 1);
  for (let i = 0; i <= STEPS; i++) {
    const r = MIN_R + ((MAX_R - MIN_R) * i) / STEPS;
    table[i] = Math.max(
      -stake,
      evalEarlyExitPnl(
        strip,
        solution.orders,
        stake,
        refSpot * r,
        midEvalTs,
        refSpot,
        simStartTs,
        solution.impliedVol,
      ),
    );
  }

  return (ratio: number) => {
    const clamped = Math.max(MIN_R, Math.min(MAX_R, ratio));
    const idxF = ((clamped - MIN_R) / (MAX_R - MIN_R)) * STEPS;
    const i0 = Math.min(STEPS - 1, Math.max(0, Math.floor(idxF)));
    const frac = idxF - i0;
    return table[i0] * (1 - frac) + table[i0 + 1] * frac;
  };
}

function findOptimalRealWhipsawWindow(params: {
  series: OhlcCandle[];
  strip: ContourStrip;
  solution: ContourSolution;
  refSpot: number;
  leverage: PerpLeverage;
  preferredDir: "long" | "short" | null;
}): CandidateWindow | null {
  const { series, strip, solution, refSpot, leverage, preferredDir } = params;
  const n = series.length;
  if (n < 4) return null;

  const stake = Math.max(solution.totalSpendUsdc, 1);
  const liqThreshold = liqThresholdForLeverage(leverage);
  const minWindowBars = n >= 20 ? 16 : Math.max(3, Math.floor(n / 2));
  const stepSecs = n > 1 ? Math.max(60, series[1].time - series[0].time) : 900;
  const maxWindowBars = Math.max(minWindowBars + 2, Math.ceil((75 * 3600) / stepSecs));
  const evalContourAtRatio = buildContourRatioLut(strip, solution, refSpot, stake);
  const dirs: Array<"long" | "short"> = preferredDir ? [preferredDir] : ["long", "short"];

  let best: CandidateWindow | null = null;

  for (let i0 = 0; i0 <= n - minWindowBars; i0++) {
    const s0 = series[i0].open;
    if (!Number.isFinite(s0) || s0 <= 0) continue;

    let minLow = series[i0].low;
    let minLowIdx = i0;
    let maxHigh = series[i0].high;
    let maxHighIdx = i0;
    const jMax = Math.min(n - 1, i0 + maxWindowBars);

    for (let j = i0 + 1; j <= jMax; j++) {
      const cj = series[j];
      if (cj.low < minLow) {
        minLow = cj.low;
        minLowIdx = j;
      }
      if (cj.high > maxHigh) {
        maxHigh = cj.high;
        maxHighIdx = j;
      }
      if (j - i0 < minWindowBars) continue;

      const dLong = Math.max(0, (s0 - minLow) / s0);
      const rLong = j > minLowIdx ? Math.max(0, (cj.close - minLow) / s0) : 0;
      const dShort = Math.max(0, (maxHigh - s0) / s0);
      const rShort = j > maxHighIdx ? Math.max(0, (maxHigh - cj.close) / s0) : 0;
      const bothLiq = dLong >= liqThreshold && dShort >= liqThreshold;
      const contourFinalPnl = evalContourAtRatio(cj.close / s0);

      for (const dir of dirs) {
        const adverseWick = dir === "long" ? dLong : dShort;
        const postWickRecovery = dir === "long" ? rLong : rShort;
        const closeMove = dir === "long" ? (cj.close - s0) / s0 : (s0 - cj.close) / s0;
        const liquidated = adverseWick >= liqThreshold;
        const perpFinalPnl = liquidated
          ? -stake
          : Math.max(-stake, stake * leverage * closeMove);

        // Primary objective: maximize (contourFinalPnlUsdc - perpFinalPnlUsdc)
        const outperformance = contourFinalPnl - perpFinalPnl;

        // Strongly prefer genuine intra-window wick liquidation followed by reversal & positive Contour edge
        const liqReversalBonus =
          liquidated && postWickRecovery >= 0.008
            ? stake * 1.6 + stake * postWickRecovery * 3.5 + (contourFinalPnl > 0 ? stake * 0.45 : 0)
            : liquidated
              ? stake * 0.85
              : stake * Math.min(adverseWick * leverage * 0.25, 0.25);

        const recencyTieBreak = j === n - 1 ? stake * 0.04 : 0;
        const score = outperformance + liqReversalBonus + recencyTieBreak;

        if (!best || score > best.score) {
          best = {
            i0,
            iEnd: j,
            direction: dir,
            leverage,
            score,
            outperformanceUsdc: outperformance,
            liquidated,
            doubleWhipsaw: bothLiq,
          };
        }
      }
    }
  }

  return best;
}

function simulateWickWindow(params: {
  strip: ContourStrip;
  solution: ContourSolution;
  candles: OhlcCandle[];
  lookback: WickLookbackPreset;
  perpMode: PerpDirectionMode;
  requestedLeverage: PerpLeverage;
  manualLeveragePinned: boolean;
  preset: StrategyPresetId;
  spotPrice: number;
}): WickSimulationSummary | null {
  const {
    strip,
    solution,
    candles,
    lookback,
    perpMode,
    requestedLeverage,
    manualLeveragePinned,
    preset,
    spotPrice,
  } = params;

  if (candles.length < 4 || solution.orders.length === 0 || solution.totalSpendUsdc <= 0) {
    return null;
  }

  const stake = solution.totalSpendUsdc;
  const refSpot = spotPrice > 0 ? spotPrice : strip.anchorPrice;

  const preferredDir: "long" | "short" | null =
    perpMode !== "auto"
      ? perpMode
      : preset === "bull_turbo"
        ? "long"
        : preset === "crash_shield"
          ? "short"
          : Math.abs(solution.analytics.netDeltaPerPct) > stake * 0.008
            ? solution.analytics.netDeltaPerPct >= 0
              ? "long"
              : "short"
            : null;

  let activeLeverage: PerpLeverage = requestedLeverage;
  let i0 = 0;
  let iEnd = candles.length - 1;
  let resolvedDir: "long" | "short" = preferredDir ?? "long";
  let doubleWhipsaw = false;

  if (lookback === "auto") {
    let chosen = findOptimalRealWhipsawWindow({
      series: candles,
      strip,
      solution,
      refSpot,
      leverage: requestedLeverage,
      preferredDir,
    });

    // Auto-escalate from 10x (-9.2%) to 20x (-4.6%) in quiet 75h regimes unless user manually pinned leverage
    if (!manualLeveragePinned && requestedLeverage === 10 && (!chosen || !chosen.liquidated)) {
      const candidate20x = findOptimalRealWhipsawWindow({
        series: candles,
        strip,
        solution,
        refSpot,
        leverage: 20,
        preferredDir,
      });
      if (candidate20x && candidate20x.liquidated) {
        chosen = candidate20x;
        activeLeverage = 20;
      }
    }

    if (chosen) {
      i0 = chosen.i0;
      iEnd = chosen.iEnd;
      resolvedDir = chosen.direction;
      doubleWhipsaw = chosen.doubleWhipsaw;
    }
  } else {
    const hours = lookback === "24h" ? 24 : lookback === "48h" ? 48 : 72;
    const stepSecs =
      candles.length > 1 ? Math.max(60, candles[1].time - candles[0].time) : 900;
    const endTs = candles[candles.length - 1].time + stepSecs;
    const targetStart = endTs - hours * 3600;

    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i <= candles.length - 2; i++) {
      const dist = Math.abs(candles[i].time - targetStart);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
    i0 = bestIdx;
    iEnd = candles.length - 1;

    const liqTh = liqThresholdForLeverage(activeLeverage);
    const s0 = candles[i0].open;
    let minL = s0;
    let maxH = s0;
    for (let k = i0; k <= iEnd; k++) {
      if (candles[k].low < minL) minL = candles[k].low;
      if (candles[k].high > maxH) maxH = candles[k].high;
    }
    const dL = (s0 - minL) / Math.max(s0, 1e-6);
    const dS = (maxH - s0) / Math.max(s0, 1e-6);
    doubleWhipsaw = dL >= liqTh && dS >= liqTh;
    if (!preferredDir) {
      resolvedDir = dS > dL ? "short" : "long";
    }
  }

  const liqThreshold = liqThresholdForLeverage(activeLeverage);
  const stepSecs =
    candles.length > 1 ? Math.max(60, candles[1].time - candles[0].time) : 900;
  const entryCandle = candles[i0];
  const endCandle = candles[iEnd];
  const entryPrice = entryCandle.open;
  const endPrice = endCandle.close;
  if (!Number.isFinite(entryPrice) || entryPrice <= 0) return null;

  const entryTime = entryCandle.time;
  const endTime = endCandle.time + stepSecs;
  const windowSecs = Math.max(stepSecs, endTime - entryTime);
  const rho = refSpot / entryPrice;

  const nowTs = Math.floor(Date.now() / 1000);
  const virtualTenorSecs = Math.max(
    strip.endTs - nowTs,
    strip.endTs - strip.startTs,
    windowSecs + 14_400,
    86_400,
  );
  const simStartTs = strip.endTs - virtualTenorSecs;

  const perpLiqTriggerPrice =
    resolvedDir === "long"
      ? entryPrice * (1 - liqThreshold)
      : entryPrice * (1 + liqThreshold);

  const points: WickSimPoint[] = [
    {
      index: 0,
      time: entryTime,
      spotOpen: entryPrice,
      spotHigh: entryPrice,
      spotLow: entryPrice,
      spotClose: entryPrice,
      moveFromEntryPct: 0,
      contourPnlUsdc: 0,
      contourEquityUsdc: stake,
      contourRoiPct: 0,
      perpPnlUsdc: 0,
      perpEquityUsdc: stake,
      perpRoiPct: 0,
      perpLiquidated: false,
    },
  ];

  let liquidated = false;
  let liquidation: WickLiquidationMarker | null = null;
  let maxAdverseMove = 0;
  let maxAdverseWickPrice = entryPrice;
  let worstPerpPnlUsdc = 0;

  for (let k = i0; k <= iEnd; k++) {
    const c = candles[k];
    const barCloseTs = c.time + stepSecs;
    const elapsed = Math.max(0, barCloseTs - entryTime);

    const wickExtreme = resolvedDir === "long" ? c.low : c.high;
    const adverseMove =
      resolvedDir === "long"
        ? (c.low - entryPrice) / entryPrice
        : (entryPrice - c.high) / entryPrice;
    const closeMove =
      resolvedDir === "long"
        ? (c.close - entryPrice) / entryPrice
        : (entryPrice - c.close) / entryPrice;

    if (adverseMove < maxAdverseMove) {
      maxAdverseMove = adverseMove;
      maxAdverseWickPrice = wickExtreme;
    }

    const ptIndex = points.length;
    if (!liquidated && adverseMove <= -liqThreshold) {
      liquidated = true;
      const contourPnlAtWick = Math.max(
        -stake,
        evalEarlyExitPnl(
          strip,
          solution.orders,
          stake,
          wickExtreme * rho,
          simStartTs + elapsed,
          refSpot,
          simStartTs,
          solution.impliedVol,
        ),
      );
      const reboundMove =
        resolvedDir === "long"
          ? ((endPrice - wickExtreme) / Math.max(wickExtreme, 1e-6)) * 100
          : ((wickExtreme - endPrice) / Math.max(wickExtreme, 1e-6)) * 100;

      liquidation = {
        pointIndex: ptIndex,
        timestamp: c.time,
        triggerPrice: perpLiqTriggerPrice,
        wickExtremePrice: wickExtreme,
        wickMovePct: clampNegZero(adverseMove * 100, 0.01),
        contourPnlAtWick: clampNegZero(contourPnlAtWick, 0.005),
        postWickReboundPct: clampNegZero(reboundMove, 0.05),
      };
    }

    const perpPnl = liquidated
      ? -stake
      : clampNegZero(Math.max(-stake, stake * activeLeverage * closeMove), 0.005);
    const perpIntraWorst = liquidated
      ? -stake
      : Math.max(-stake, stake * activeLeverage * adverseMove);
    if (perpIntraWorst < worstPerpPnlUsdc) {
      worstPerpPnlUsdc = perpIntraWorst;
    }
    const perpEquity = clampNegZero(Math.max(0, stake + perpPnl), 0.005);
    const perpRoi = stake > 0 ? clampNegZero((perpPnl / stake) * 100, 0.05) : 0;

    const rawMtmPnl = evalEarlyExitPnl(
      strip,
      solution.orders,
      stake,
      c.close * rho,
      simStartTs + elapsed,
      refSpot,
      simStartTs,
      solution.impliedVol,
    );
    const contourPnl = clampNegZero(Math.max(-stake, rawMtmPnl), 0.005);
    const contourEquity = clampNegZero(Math.max(0, stake + contourPnl), 0.005);
    const contourRoi = stake > 0 ? clampNegZero((contourPnl / stake) * 100, 0.05) : 0;

    points.push({
      index: ptIndex,
      time: barCloseTs,
      spotOpen: c.open,
      spotHigh: c.high,
      spotLow: c.low,
      spotClose: c.close,
      moveFromEntryPct: clampNegZero(((c.close - entryPrice) / entryPrice) * 100, 0.01),
      contourPnlUsdc: contourPnl,
      contourEquityUsdc: contourEquity,
      contourRoiPct: contourRoi,
      perpPnlUsdc: perpPnl,
      perpEquityUsdc: perpEquity,
      perpRoiPct: perpRoi,
      perpLiquidated: liquidated,
    });
  }

  const lastPt = points[points.length - 1];
  let terminalGross = 0;
  for (const ord of solution.orders) {
    const yesWins = doesLegResolveYesAtPrice(ord.leg, endPrice * rho, strip);
    if ((ord.side === "yes" && yesWins) || (ord.side === "no" && !yesWins)) {
      terminalGross += ord.expectedTokens;
    }
  }
  const terminalSettlementPnlUsdc = clampNegZero(terminalGross - stake, 0.005);
  const advantageUsdc = clampNegZero(lastPt.contourPnlUsdc - lastPt.perpPnlUsdc, 0.005);
  const advantagePp = clampNegZero(lastPt.contourRoiPct - lastPt.perpRoiPct, 0.05);

  return {
    asset: strip.asset,
    lookback,
    leverage: activeLeverage,
    liqThresholdPct: clampNegZero(liqThreshold * 100, 0.05),
    perpDirection: resolvedDir,
    doubleWhipsaw,
    stakeUsdc: stake,
    entryTime,
    endTime,
    durationHours: Math.max(0.5, Math.round((windowSecs / 3600) * 10) / 10),
    barCount: iEnd - i0 + 1,
    entryPrice,
    endPrice,
    perpLiqTriggerPrice,
    points,
    liquidation,
    maxAdverseWickPct: clampNegZero(maxAdverseMove * 100, 0.05),
    maxAdverseWickPrice,
    worstPerpPnlUsdc: clampNegZero(worstPerpPnlUsdc, 0.005),
    terminalContourPnlUsdc: lastPt.contourPnlUsdc,
    terminalContourRoiPct: lastPt.contourRoiPct,
    terminalSettlementPnlUsdc,
    terminalPerpPnlUsdc: lastPt.perpPnlUsdc,
    terminalPerpRoiPct: lastPt.perpRoiPct,
    advantageUsdc,
    advantagePp,
  };
}

function fmtShortDateTime(unixSec: number): string {
  const d = new Date(unixSec * 1000);
  return d.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

export function WickBacktesterPanel({
  activeStrip,
  strip: stripAlias,
  preset,
  allocations,
  stakeUsdc = 25,
  slippageBps = 100,
  spotPrice,
  liveSpotPrice,
  solution: externalSolution,
  candles: propCandles,
  onSelectPreset,
}: WickBacktesterPanelProps) {
  const strip = activeStrip ?? stripAlias ?? null;
  const asset: SupportedAsset = strip?.asset ?? "SOL";
  const resolvedSpot =
    (Number.isFinite(spotPrice) && (spotPrice ?? 0) > 0 ? spotPrice : undefined) ??
    (Number.isFinite(liveSpotPrice) && (liveSpotPrice ?? 0) > 0 ? liveSpotPrice : undefined) ??
    strip?.anchorPrice ??
    61.0;
  const safeStake = Number.isFinite(stakeUsdc) && stakeUsdc >= 1 ? stakeUsdc : 25;

  const [lookback, setLookback] = useState<WickLookbackPreset>("auto");
  const [barInterval, setBarInterval] = useState<BacktestBarInterval>("15m");
  const [perpMode, setPerpMode] = useState<PerpDirectionMode>("auto");
  const [requestedLeverage, setRequestedLeverage] = useState<PerpLeverage>(10);
  const [manualLeveragePinned, setManualLeveragePinned] = useState(false);

  const [fetchedCandles, setFetchedCandles] = useState<OhlcCandle[]>([]);
  const [feedSource, setFeedSource] = useState<"binance" | "kraken" | "live">("live");
  const [focusedIdx, setFocusedIdx] = useState<number | null>(null);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const crosshairRef = useRef<SVGLineElement | null>(null);
  const contourDotRef = useRef<SVGCircleElement | null>(null);
  const perpDotRef = useRef<SVGCircleElement | null>(null);
  const scrubTextRef = useRef<HTMLSpanElement | null>(null);
  const rafRef = useRef<number | null>(null);

  // Fetch 300 real historical OHLC bars via cached fetchAssetCandles(asset, timeframe, 300)
  useEffect(() => {
    let cancelled = false;
    setFetchedCandles([]);

    const fetchFn = fetchAssetCandles as unknown as FetchCandlesV4Fn;
    fetchFn(asset, barInterval, 300)
      .then((res) => {
        if (cancelled) return;
        if (Array.isArray(res.candles) && res.candles.length >= 4) {
          setFetchedCandles(res.candles);
          setFeedSource(
            res.source === "kraken" ? "kraken" : res.source === "binance" ? "binance" : "live",
          );
        }
      })
      .catch(() => {
        // propCandles fallback remains active
      });

    return () => {
      cancelled = true;
    };
  }, [asset, barInterval]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  // 100% real market OHLC data: 300-bar cached fetch, with immediate propCandles fallback while resolving
  const activeCandles = useMemo<OhlcCandle[]>(() => {
    const base =
      fetchedCandles.length >= 4
        ? fetchedCandles
        : propCandles && propCandles.length >= 4
          ? propCandles
          : [];
    if (base.length === 0) return [];
    const copy = base.slice();
    copy[copy.length - 1] = { ...copy[copy.length - 1] };
    pinLatestToSpot(copy, resolvedSpot);
    return copy;
  }, [fetchedCandles, propCandles, resolvedSpot]);

  const solution = useMemo<ContourSolution | null>(() => {
    if (externalSolution) return externalSolution;
    if (!strip) return null;
    const allocs =
      allocations && allocations.length > 0
        ? allocations
        : preset !== "custom"
          ? getPresetAllocations(strip, preset)
          : getPresetAllocations(strip, "straddle");
    const dir = preset !== "custom" ? STRATEGY_PRESETS[preset].perpDirection : "long";
    return solveContourStrategy(strip, allocs, safeStake, slippageBps, resolvedSpot, dir);
  }, [allocations, externalSolution, preset, resolvedSpot, safeStake, slippageBps, strip]);

  const sim = useMemo<WickSimulationSummary | null>(() => {
    if (!strip || !solution || solution.orders.length === 0 || activeCandles.length < 4) {
      return null;
    }
    return simulateWickWindow({
      strip,
      solution,
      candles: activeCandles,
      lookback,
      perpMode,
      requestedLeverage,
      manualLeveragePinned,
      preset,
      spotPrice: resolvedSpot,
    });
  }, [
    activeCandles,
    lookback,
    manualLeveragePinned,
    perpMode,
    preset,
    requestedLeverage,
    resolvedSpot,
    solution,
    strip,
  ]);

  const strategyLabel =
    preset === "custom" ? "Custom contour" : STRATEGY_PRESETS[preset].name;

  const W = 760;
  const H = 208;
  const padL = 56;
  const padR = 18;
  const padT = 18;
  const padB = 24;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const chartGeometry = useMemo(() => {
    if (!sim || sim.points.length < 2) return null;
    const pts = sim.points;
    const n = pts.length;
    let minY = -sim.stakeUsdc;
    let maxY = sim.stakeUsdc * 0.45;
    let minSpot = Infinity;
    let maxSpot = -Infinity;

    for (const p of pts) {
      if (p.contourPnlUsdc < minY) minY = p.contourPnlUsdc;
      if (p.contourPnlUsdc > maxY) maxY = p.contourPnlUsdc;
      if (p.perpPnlUsdc < minY) minY = p.perpPnlUsdc;
      if (p.perpPnlUsdc > maxY) maxY = p.perpPnlUsdc;
      if (p.spotLow < minSpot) minSpot = p.spotLow;
      if (p.spotHigh > maxSpot) maxSpot = p.spotHigh;
    }

    const loY = minY - Math.max((maxY - minY) * 0.08, sim.stakeUsdc * 0.08);
    const hiY = maxY + Math.max((maxY - minY) * 0.14, sim.stakeUsdc * 0.15);
    const spanY = Math.max(hiY - loY, 1e-6);
    const spanSpot = Math.max(maxSpot - minSpot, 1e-6);

    const xOf = (idx: number) => padL + (idx / Math.max(n - 1, 1)) * plotW;
    const yOf = (val: number) => padT + (1 - (val - loY) / spanY) * plotH;
    const ySpot = (s: number) =>
      padT + 10 + (1 - (s - minSpot) / spanSpot) * Math.max(plotH - 20, 20);

    const zeroY = yOf(0);
    const floorY = yOf(-sim.stakeUsdc);

    const spotSparkPath = pts
      .map((p, i) => `${i === 0 ? "M" : "L"} ${xOf(i).toFixed(1)} ${ySpot(p.spotClose).toFixed(1)}`)
      .join(" ");

    // Muted intra-candle high-low wick trace behind the equity curves
    const wickStride = Math.max(1, Math.floor(n / 96));
    const spotWickSegments: string[] = [];
    for (let i = 1; i < n; i += wickStride) {
      const p = pts[i];
      const x = xOf(i).toFixed(1);
      spotWickSegments.push(`M ${x} ${ySpot(p.spotHigh).toFixed(1)} L ${x} ${ySpot(p.spotLow).toFixed(1)}`);
    }
    if (sim.liquidation) {
      const lp = pts[sim.liquidation.pointIndex];
      if (lp) {
        const lx = xOf(sim.liquidation.pointIndex).toFixed(1);
        spotWickSegments.push(
          `M ${lx} ${ySpot(lp.spotHigh).toFixed(1)} L ${lx} ${ySpot(lp.spotLow).toFixed(1)}`,
        );
      }
    }
    const spotWicksPath = spotWickSegments.join(" ");

    const contourPath = pts
      .map((p, i) => `${i === 0 ? "M" : "L"} ${xOf(i).toFixed(1)} ${yOf(p.contourPnlUsdc).toFixed(1)}`)
      .join(" ");

    const contourProfitFill = [
      `M ${xOf(0).toFixed(1)} ${zeroY.toFixed(1)}`,
      ...pts.map((p, i) => `L ${xOf(i).toFixed(1)} ${yOf(Math.max(0, p.contourPnlUsdc)).toFixed(1)}`),
      `L ${xOf(n - 1).toFixed(1)} ${zeroY.toFixed(1)}`,
      "Z",
    ].join(" ");

    let perpPrePath = "";
    let perpCliffPath = "";
    let perpDeadPath = "";

    if (sim.liquidation) {
      const liqIdx = sim.liquidation.pointIndex;
      const prePts = pts.slice(0, liqIdx);
      perpPrePath = prePts
        .map((p, i) => `${i === 0 ? "M" : "L"} ${xOf(i).toFixed(1)} ${yOf(p.perpPnlUsdc).toFixed(1)}`)
        .join(" ");

      const prevIdx = Math.max(0, liqIdx - 1);
      perpCliffPath = `M ${xOf(prevIdx).toFixed(1)} ${yOf(pts[prevIdx].perpPnlUsdc).toFixed(1)} L ${xOf(liqIdx).toFixed(1)} ${floorY.toFixed(1)}`;
      perpDeadPath = `M ${xOf(liqIdx).toFixed(1)} ${floorY.toFixed(1)} L ${xOf(n - 1).toFixed(1)} ${floorY.toFixed(1)}`;
    } else {
      perpPrePath = pts
        .map((p, i) => `${i === 0 ? "M" : "L"} ${xOf(i).toFixed(1)} ${yOf(p.perpPnlUsdc).toFixed(1)}`)
        .join(" ");
    }

    return {
      loY,
      hiY,
      maxY,
      xOf,
      yOf,
      zeroY,
      floorY,
      spotSparkPath,
      spotWicksPath,
      contourPath,
      contourProfitFill,
      perpPrePath,
      perpCliffPath,
      perpDeadPath,
    };
  }, [plotH, plotW, sim]);

  const defaultSummaryText = useMemo(() => {
    if (!sim) return "";
    return `${fmtShortDateTime(sim.entryTime)} to ${fmtShortDateTime(sim.endTime)} (${sim.durationHours}h, ${sim.barCount} bars, ${fmtPrice(sim.entryPrice, sim.asset)} -> ${fmtPrice(sim.endPrice, sim.asset)})`;
  }, [sim]);

  const applyScrubIndex = useCallback(
    (idx: number | null) => {
      if (!sim || !chartGeometry) return;
      if (
        idx === null ||
        idx < 0 ||
        idx >= sim.points.length ||
        !crosshairRef.current ||
        !contourDotRef.current ||
        !perpDotRef.current
      ) {
        if (crosshairRef.current) crosshairRef.current.style.opacity = "0";
        if (contourDotRef.current) contourDotRef.current.style.opacity = "0";
        if (perpDotRef.current) perpDotRef.current.style.opacity = "0";
        if (scrubTextRef.current) scrubTextRef.current.textContent = defaultSummaryText;
        return;
      }

      const pt = sim.points[idx];
      const cx = chartGeometry.xOf(idx);
      const cyContour = chartGeometry.yOf(pt.contourPnlUsdc);
      const cyPerp = chartGeometry.yOf(pt.perpPnlUsdc);

      crosshairRef.current.setAttribute("x1", cx.toFixed(1));
      crosshairRef.current.setAttribute("x2", cx.toFixed(1));
      crosshairRef.current.style.opacity = "1";

      contourDotRef.current.setAttribute("cx", cx.toFixed(1));
      contourDotRef.current.setAttribute("cy", cyContour.toFixed(1));
      contourDotRef.current.style.opacity = "1";

      perpDotRef.current.setAttribute("cx", cx.toFixed(1));
      perpDotRef.current.setAttribute("cy", cyPerp.toFixed(1));
      perpDotRef.current.style.opacity = "1";

      if (scrubTextRef.current) {
        const perpStatus = pt.perpLiquidated
          ? `${sim.leverage}x Perp ${fmtSignedUsd(pt.perpPnlUsdc)} (liquidated)`
          : `${sim.leverage}x Perp ${fmtSignedUsd(pt.perpPnlUsdc)}`;
        scrubTextRef.current.textContent = `${fmtShortDateTime(pt.time)} | Spot ${fmtPrice(pt.spotClose, sim.asset)} (range ${fmtPrice(pt.spotLow, sim.asset)}–${fmtPrice(pt.spotHigh, sim.asset)}) | Contour ${fmtSignedUsd(pt.contourPnlUsdc)} vs ${perpStatus}`;
      }
    },
    [chartGeometry, defaultSummaryText, sim],
  );

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!sim || !svgRef.current) return;
    const clientX = e.clientX;
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(() => {
      const el = svgRef.current;
      if (!el || !sim) return;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0) return;
      const svgX = ((clientX - rect.left) / rect.width) * W;
      const ratio = Math.max(0, Math.min(1, (svgX - padL) / plotW));
      const idx = Math.round(ratio * (sim.points.length - 1));
      applyScrubIndex(idx);
    });
  };

  const handlePointerLeave = () => {
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    setFocusedIdx(null);
    applyScrubIndex(null);
  };

  const handleKeyDown = (e: React.KeyboardEvent<SVGSVGElement>) => {
    if (!sim) return;
    const maxIdx = sim.points.length - 1;
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      const cur = focusedIdx ?? maxIdx;
      const next =
        e.key === "ArrowLeft" ? Math.max(0, cur - 1) : Math.min(maxIdx, cur + 1);
      setFocusedIdx(next);
      applyScrubIndex(next);
    } else if (e.key === "Escape") {
      setFocusedIdx(null);
      applyScrubIndex(null);
    }
  };

  if (!strip) {
    return (
      <div
        data-testid="wick-backtester"
        className="px-4 py-6 text-center text-[12px] text-[#8E96A4]"
      >
        Select an active Devnet outcome strip above to backtest historical wick survival.
      </div>
    );
  }

  if (!solution || solution.orders.length === 0) {
    return (
      <div
        data-testid="wick-backtester"
        className="flex flex-wrap items-center justify-between gap-3 px-4 py-6 text-[12px]"
      >
        <span className="text-[#8E96A4]">
          Assign weight to at least one outcome leg to compare Contour against 5x, 10x, and 20x perpetuals.
        </span>
        <button
          type="button"
          data-testid="wick-preset-auto"
          onClick={() => onSelectPreset?.("straddle")}
          className="min-h-[28px] rounded-[5px] bg-[#2BD47D] px-3 text-[12px] font-semibold text-[#08120C]"
        >
          Load Straddle preset
        </button>
      </div>
    );
  }

  if (!sim || !chartGeometry) {
    return (
      <div
        data-testid="wick-backtester"
        className="flex flex-wrap items-center justify-between gap-3 px-4 py-6 text-[12px]"
      >
        <span className="text-[#8E96A4]">
          Syncing {asset}/USD historical market OHLC candles for Contour vs 10x perpetual simulation…
        </span>
        <button
          type="button"
          data-testid="wick-preset-auto"
          onClick={() => setLookback("auto")}
          className="min-h-[28px] rounded-[5px] border border-[#252C3A] bg-[#161A23] px-3 text-[11.5px] font-medium text-[#F3F5F8]"
        >
          Max whipsaw
        </button>
      </div>
    );
  }

  const activeLev = sim.leverage;
  const feedBadgeText =
    fetchedCandles.length >= 4
      ? `${feedSource === "kraken" ? "Kraken" : "Binance"} ${barInterval} (${activeCandles.length} bars)`
      : `${asset}/USD OHLC (${activeCandles.length} bars)`;

  const liq = sim.liquidation;
  const liqX = liq ? chartGeometry.xOf(liq.pointIndex) : 0;
  const liqY = chartGeometry.floorY;
  const flipBadgeLeft = liqX > padL + plotW * 0.56;
  const badgeW = 232;
  const badgeH = 38;
  const badgeX = flipBadgeLeft
    ? Math.max(padL + 4, liqX - badgeW - 10)
    : Math.min(W - padR - badgeW - 4, liqX + 10);
  const badgeY = Math.max(padT + 4, Math.min(liqY - badgeH - 8, H - padB - badgeH - 4));

  return (
    <div
      data-testid="wick-backtester"
      className="@container w-full min-w-0 divide-y divide-[#1D222D] bg-[#0B0D11]"
    >
      {/* Control Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-[#0D1016] px-4 py-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-[12px] font-semibold text-[#F3F5F8]">
            Historical wick backtester: {strategyLabel} vs {activeLev}x {sim.perpDirection} perp
          </h2>
          <span className="rounded-[4px] border border-[#1D222D] bg-[#0B0D11] px-2 py-0.5 font-num text-[10.5px] text-[#8E96A4]">
            {feedBadgeText}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {/* Lookback Window Presets */}
          <div
            role="group"
            aria-label="Backtest lookback window"
            className="flex items-center rounded-[5px] border border-[#1D222D] bg-[#0B0D11] p-0.5"
          >
            {(
              [
                { id: "auto", testId: "wick-preset-auto", label: "Max whipsaw" },
                { id: "24h", testId: "wick-preset-24h", label: "24h" },
                { id: "48h", testId: "wick-preset-48h", label: "48h" },
                { id: "72h", testId: "wick-preset-72h", label: "72h" },
              ] as const
            ).map((opt) => {
              const active = lookback === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={opt.testId}
                  aria-pressed={active}
                  onClick={() => setLookback(opt.id)}
                  className={`min-h-[26px] rounded-[4px] px-2 text-[11px] font-medium transition-colors ${
                    active
                      ? "bg-[#1C2230] text-[#F3F5F8]"
                      : "text-[#8E96A4] hover:text-[#D6DBE5]"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {/* Perp Leverage Comparison Switch: 5x / 10x / 20x */}
          <div
            role="group"
            aria-label="Perp leverage comparison"
            className="flex items-center rounded-[5px] border border-[#1D222D] bg-[#0B0D11] p-0.5"
          >
            {(
              [
                { lev: 5 as const, testId: "wick-lev-5x", title: "5x isolated perp (-18.4% wick liq)" },
                { lev: 10 as const, testId: "wick-lev-10x", title: "10x isolated perp (-9.2% wick liq)" },
                { lev: 20 as const, testId: "wick-lev-20x", title: "20x isolated perp (-4.6% wick liq)" },
              ]
            ).map((item) => {
              const active = activeLev === item.lev;
              return (
                <button
                  key={item.lev}
                  type="button"
                  data-testid={item.testId}
                  title={item.title}
                  aria-pressed={active}
                  onClick={() => {
                    setRequestedLeverage(item.lev);
                    setManualLeveragePinned(true);
                  }}
                  className={`min-h-[26px] rounded-[4px] px-2 font-num text-[11px] transition-colors ${
                    active
                      ? "bg-[#1C2230] font-semibold text-[#F3F5F8]"
                      : "text-[#8E96A4] hover:text-[#D6DBE5]"
                  }`}
                >
                  {item.lev}x
                </button>
              );
            })}
          </div>

          {/* Bar Resolution */}
          <div
            role="group"
            aria-label="Candle resolution"
            className="flex items-center rounded-[5px] border border-[#1D222D] bg-[#0B0D11] p-0.5"
          >
            {(["15m", "1h"] as const).map((tf) => (
              <button
                key={tf}
                type="button"
                aria-pressed={barInterval === tf}
                onClick={() => setBarInterval(tf)}
                className={`min-h-[26px] rounded-[4px] px-2 font-num text-[11px] transition-colors ${
                  barInterval === tf
                    ? "bg-[#1C2230] font-medium text-[#F3F5F8]"
                    : "text-[#8E96A4] hover:text-[#D6DBE5]"
                }`}
              >
                {tf}
              </button>
            ))}
          </div>

          {/* Perp Benchmark Direction */}
          <div
            role="group"
            aria-label="Perp benchmark side"
            className="hidden items-center rounded-[5px] border border-[#1D222D] bg-[#0B0D11] p-0.5 @[1120px]:flex"
          >
            {(
              [
                { id: "auto", label: "Auto" },
                { id: "long", label: "Long" },
                { id: "short", label: "Short" },
              ] as const
            ).map((pm) => (
              <button
                key={pm.id}
                type="button"
                aria-pressed={perpMode === pm.id}
                onClick={() => setPerpMode(pm.id)}
                className={`min-h-[26px] rounded-[4px] px-2 text-[11px] transition-colors ${
                  perpMode === pm.id
                    ? "bg-[#1C2230] font-medium text-[#F3F5F8]"
                    : "text-[#8E96A4] hover:text-[#D6DBE5]"
                }`}
              >
                {pm.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Main Split: Left 8 Cols Dual-Line + Spot Wick SVG | Right 4 Cols 2x2 Summary KPI Grid */}
      <div className="grid grid-cols-1 divide-y divide-[#1D222D] @[860px]:grid-cols-12 @[860px]:divide-x @[860px]:divide-y-0">
        {/* Left 8 Cols */}
        <div className="flex flex-col justify-between px-4 py-2 @[860px]:col-span-8">
          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <span ref={scrubTextRef} className="truncate font-num text-[#8E96A4]">
              {defaultSummaryText}
            </span>

            <div className="flex items-center gap-3 shrink-0">
              <span className="inline-flex items-center gap-1.5 text-[#8E96A4]">
                <span className="inline-block h-0.5 w-3 bg-[#647087]" />
                {sim.asset} spot
              </span>
              <span className="inline-flex items-center gap-1.5 text-[#2BD47D]">
                <span className="inline-block h-0.5 w-3.5 bg-[#2BD47D]" />
                Contour ($0.00 liq)
              </span>
              <span className="inline-flex items-center gap-1.5 text-[#FF5C70]">
                <span className="inline-block h-0.5 w-3.5 bg-[#F0445A]" />
                {activeLev}x Perp (-{fmtPct(sim.liqThresholdPct, 1)} liq)
              </span>
            </div>
          </div>

          <svg
            ref={svgRef}
            viewBox={`0 0 ${W} ${H}`}
            role="img"
            tabIndex={0}
            aria-label={`Historical wick liquidation backtest comparing Contour ${strategyLabel} against ${activeLev}x ${sim.perpDirection} perpetual over ${sim.durationHours} hours`}
            onPointerMove={handlePointerMove}
            onPointerLeave={handlePointerLeave}
            onKeyDown={handleKeyDown}
            className="h-[202px] w-full select-none rounded-[4px] focus:outline-none focus:ring-1 focus:ring-[#4C8DFF]"
          >
            {/* Reference Lines */}
            <line
              x1={padL}
              x2={W - padR}
              y1={chartGeometry.zeroY}
              y2={chartGeometry.zeroY}
              stroke="#2B3242"
              strokeWidth={1.25}
              strokeDasharray="4 3"
            />
            <line
              x1={padL}
              x2={W - padR}
              y1={chartGeometry.floorY}
              y2={chartGeometry.floorY}
              stroke="#1D222D"
              strokeWidth={1}
            />

            {/* Y-Axis Labels */}
            <text
              x={padL - 8}
              y={padT + 8}
              textAnchor="end"
              fill="#2BD47D"
              fontSize={10.5}
              fontFamily="JetBrains Mono, monospace"
            >
              {fmtSignedUsd(chartGeometry.maxY, 0)}
            </text>
            <text
              x={padL - 8}
              y={chartGeometry.zeroY + 3.5}
              textAnchor="end"
              fill="#8E96A4"
              fontSize={10.5}
              fontFamily="JetBrains Mono, monospace"
            >
              $0
            </text>
            <text
              x={padL - 8}
              y={Math.min(H - padB + 2, chartGeometry.floorY + 3.5)}
              textAnchor="end"
              fill="#FF5C70"
              fontSize={10.5}
              fontFamily="JetBrains Mono, monospace"
            >
              -{fmtUsd(sim.stakeUsdc, 0)}
            </text>

            {/* X-Axis Timestamps */}
            <text
              x={padL}
              y={H - 6}
              textAnchor="start"
              fill="#7A8394"
              fontSize={10}
              fontFamily="JetBrains Mono, monospace"
            >
              {fmtShortDateTime(sim.entryTime)}
            </text>
            <text
              x={W - padR}
              y={H - 6}
              textAnchor="end"
              fill="#7A8394"
              fontSize={10}
              fontFamily="JetBrains Mono, monospace"
            >
              {fmtShortDateTime(sim.endTime)}
            </text>

            {/* Subtle Muted Underlying Spot-Price Sparkline & Intra-Candle High/Low Wicks */}
            {chartGeometry.spotWicksPath && (
              <path
                d={chartGeometry.spotWicksPath}
                fill="none"
                stroke="#353F54"
                strokeOpacity={0.5}
                strokeWidth={1}
              />
            )}
            <path
              d={chartGeometry.spotSparkPath}
              fill="none"
              stroke="#647087"
              strokeOpacity={0.45}
              strokeWidth={1.25}
              strokeLinejoin="round"
            />

            {/* Shaded Contour Profit Area */}
            <path d={chartGeometry.contourProfitFill} fill="rgba(43, 212, 125, 0.14)" />

            {/* Levered Perp Equity Path (#F0445A) */}
            {chartGeometry.perpPrePath && (
              <path
                d={chartGeometry.perpPrePath}
                fill="none"
                stroke="#F0445A"
                strokeOpacity={0.86}
                strokeWidth={1.65}
                strokeDasharray="4 3"
              />
            )}
            {chartGeometry.perpCliffPath && (
              <path
                d={chartGeometry.perpCliffPath}
                fill="none"
                stroke="#F0445A"
                strokeWidth={2}
              />
            )}
            {chartGeometry.perpDeadPath && (
              <path
                d={chartGeometry.perpDeadPath}
                fill="none"
                stroke="#F0445A"
                strokeWidth={2}
              />
            )}

            {/* CONTOUR Realizable pm-AMM MTM Path (#2BD47D) */}
            <path
              d={chartGeometry.contourPath}
              fill="none"
              stroke="#2BD47D"
              strokeWidth={2.25}
              strokeLinejoin="round"
              strokeLinecap="round"
            />

            {/* Crisp Liquidation Callout Marker */}
            {liq && (
              <g>
                <line
                  x1={liqX}
                  x2={liqX}
                  y1={badgeY + badgeH}
                  y2={liqY}
                  stroke="#F0445A"
                  strokeOpacity={0.65}
                  strokeWidth={1.25}
                  strokeDasharray="2 2"
                />
                <circle
                  cx={liqX}
                  cy={liqY}
                  r={4.5}
                  fill="#F0445A"
                  stroke="#0B0D11"
                  strokeWidth={1.75}
                />
                <rect
                  x={badgeX}
                  y={badgeY}
                  width={badgeW}
                  height={badgeH}
                  rx={5}
                  fill="#180E13"
                  stroke="#F0445A"
                  strokeOpacity={0.75}
                  strokeWidth={1.2}
                />
                <text
                  x={badgeX + 10}
                  y={badgeY + 15}
                  fill="#FF5C70"
                  fontSize={11}
                  fontWeight={600}
                  fontFamily="JetBrains Mono, monospace"
                >
                  {activeLev}x Perp liquidated at {fmtPrice(liq.triggerPrice, sim.asset)}
                </text>
                <text
                  x={badgeX + 10}
                  y={badgeY + 30}
                  fill="#D6DBE5"
                  fontSize={10}
                  fontFamily="JetBrains Mono, monospace"
                >
                  Wick {fmtPrice(liq.wickExtremePrice, sim.asset)} ({fmtSignedPct(liq.wickMovePct, 1)}), locked -{fmtUsd(sim.stakeUsdc, 0)}
                </text>
              </g>
            )}

            {/* Zero-Re-Render Hover Crosshair & Trackers */}
            <line
              ref={crosshairRef}
              x1={padL}
              x2={padL}
              y1={padT}
              y2={H - padB}
              stroke="#4C8DFF"
              strokeOpacity={0.6}
              strokeWidth={1}
              style={{ opacity: 0 }}
            />
            <circle
              ref={perpDotRef}
              cx={padL}
              cy={chartGeometry.zeroY}
              r={3.5}
              fill="#F0445A"
              stroke="#0B0D11"
              strokeWidth={1.5}
              style={{ opacity: 0 }}
            />
            <circle
              ref={contourDotRef}
              cx={padL}
              cy={chartGeometry.zeroY}
              r={4}
              fill="#2BD47D"
              stroke="#0B0D11"
              strokeWidth={1.5}
              style={{ opacity: 0 }}
            />
          </svg>
        </div>

        {/* Right 4 Cols: 4 Summary KPI Cells + Structural Liquidation Proof Footer */}
        <div className="flex flex-col justify-between divide-y divide-[#1D222D] @[860px]:col-span-4">
          <div className="grid flex-1 grid-cols-2 divide-x divide-y divide-[#1D222D]">
            {/* KPI 1: Contour Return */}
            <div className="p-3">
              <div className="text-[11px] text-[#7A8394]">Contour return</div>
              <div
                className={`mt-1 font-num text-[15px] font-semibold ${
                  sim.terminalContourPnlUsdc >= 0 ? "text-[#2BD47D]" : "text-[#D6DBE5]"
                }`}
              >
                {fmtSignedUsd(sim.terminalContourPnlUsdc)}{" "}
                <span className="text-[11.5px] font-normal text-[#8E96A4]">
                  ({fmtSignedPct(sim.terminalContourRoiPct, 1)})
                </span>
              </div>
              <div className="mt-1 font-num text-[10.5px] text-[#8E96A4]">
                Expiry settle {fmtSignedUsd(sim.terminalSettlementPnlUsdc)}
              </div>
            </div>

            {/* KPI 2: Levered Perp Outcome */}
            <div className="p-3">
              <div className="text-[11px] text-[#7A8394]">{activeLev}x Perp outcome</div>
              <div
                className={`mt-1 font-num text-[15px] font-semibold ${
                  liq
                    ? "text-[#FF5C70]"
                    : sim.terminalPerpPnlUsdc >= 0
                      ? "text-[#2BD47D]"
                      : "text-[#FF5C70]"
                }`}
              >
                {fmtSignedUsd(sim.terminalPerpPnlUsdc)}{" "}
                <span className="text-[11.5px] font-normal text-[#8E96A4]">
                  ({fmtSignedPct(sim.terminalPerpRoiPct, 1)})
                </span>
              </div>
              <div className="mt-1 font-num text-[10.5px] text-[#8E96A4]">
                {liq
                  ? `Wiped at ${fmtPrice(liq.triggerPrice, sim.asset)}`
                  : `Liq barrier ${fmtPrice(sim.perpLiqTriggerPrice, sim.asset)}`}
              </div>
            </div>

            {/* KPI 3: Max Intra-Window Wick */}
            <div className="p-3">
              <div className="text-[11px] text-[#7A8394]">Max intra-window wick</div>
              <div
                className={`mt-1 font-num text-[15px] font-semibold ${
                  liq ? "text-[#FF5C70]" : "text-[#F3F5F8]"
                }`}
              >
                {fmtSignedPct(sim.maxAdverseWickPct, 1)}
              </div>
              <div className="mt-1 font-num text-[10.5px] text-[#8E96A4]">
                Extreme {fmtPrice(sim.maxAdverseWickPrice, sim.asset)}
                {sim.doubleWhipsaw ? " (both sides wiped)" : ""}
              </div>
            </div>

            {/* KPI 4: Wick Liquidation Advantage */}
            <div className="p-3">
              <div className="text-[11px] text-[#7A8394]">Wick liquidation advantage</div>
              <div
                className={`mt-1 font-num text-[15px] font-semibold ${
                  sim.advantageUsdc >= 0 ? "text-[#2BD47D]" : "text-[#D6DBE5]"
                }`}
              >
                {fmtSignedUsd(sim.advantageUsdc)}{" "}
                <span className="text-[11.5px] font-normal text-[#8E96A4]">
                  ({fmtSignedPct(sim.advantagePp, 1)} pp)
                </span>
              </div>
              <div className="mt-1 font-num text-[10.5px] text-[#2BD47D]">
                Contour wick liq: $0.00
              </div>
            </div>
          </div>

          <div className="bg-[#0D1016] px-3 py-2 text-[11px] text-[#8E96A4]">
            {liq ? (
              <span>
                {activeLev}x {sim.perpDirection} perp hit -{fmtPct(sim.liqThresholdPct, 1)} margin barrier at{" "}
                <span className="font-num text-[#FF5C70]">
                  {fmtPrice(liq.triggerPrice, sim.asset)}
                </span>{" "}
                and locked at -{fmtUsd(sim.stakeUsdc, 0)}
                {liq.postWickReboundPct > 0.8
                  ? ` before ${sim.asset} reversed +${fmtPct(liq.postWickReboundPct, 1)}`
                  : ""}
                . Contour preserved{" "}
                <span className="font-num text-[#2BD47D]">
                  {fmtUsd(Math.max(0, sim.stakeUsdc + liq.contourPnlAtWick))}
                </span>{" "}
                through the wick.
              </span>
            ) : (
              <span>
                Worst {activeLev}x perp drawdown reached{" "}
                <span className="font-num text-[#D6DBE5]">
                  {fmtSignedUsd(sim.worstPerpPnlUsdc)}
                </span>{" "}
                (barrier {fmtPrice(sim.perpLiqTriggerPrice, sim.asset)}). Switch to 20x (-4.6% liq) to stress-test tighter margin vs Contour $0.00 liquidation.
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default WickBacktesterPanel;
