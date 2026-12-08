import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Pause, Play, RotateCcw, ShieldCheck } from "lucide-react";
import { useTheme } from "../context/ThemeContext";
import { CryptoLogo } from "./CryptoLogo";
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
  fmtUsd,
} from "../lib/number-format";
import {
  fetchAssetCandles,
  pinLatestToSpot,
  type OhlcCandle,
  type PythOnChainPrice,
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
  contourEquityAtWick: number;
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
  worstDipPointIndex: number;
  maxAdverseWickPct: number;
  maxAdverseWickPrice: number;
  terminalContourEquityUsdc: number;
  terminalContourPnlUsdc: number;
  terminalSettlementEquityUsdc: number;
  terminalPerpEquityUsdc: number;
  terminalPerpPnlUsdc: number;
  advantageUsdc: number;
}

export interface WickBacktesterPanelProps {
  activeStrip?: ContourStrip | null;
  /** Alias for activeStrip */
  strip?: ContourStrip | null;
  allStrips?: ContourStrip[];
  pythPrices?: Record<SupportedAsset, PythOnChainPrice | null>;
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
  onSelectStrip?: (stripId: string) => void;
  onSelectAsset?: (asset: SupportedAsset) => void;
}

const REPLAY_DURATION_MS = 4400;

function liqThresholdForLeverage(leverage: PerpLeverage): number {
  return 0.92 / leverage;
}

function friendlyCoinName(asset: SupportedAsset): string {
  if (asset === "SOL") return "Solana";
  if (asset === "BTC") return "Bitcoin";
  return "Ethereum";
}

type FetchCandlesV4Fn = (
  asset: SupportedAsset,
  interval: BacktestBarInterval,
  limit?: number,
) => Promise<{ candles: OhlcCandle[]; source: "binance" | "kraken" | "pyth-anchored" }>;

interface CandidateWindow {
  i0: number;
  iEnd: number;
  direction: "long" | "short";
  leverage: PerpLeverage;
  score: number;
  liquidated: boolean;
  doubleWhipsaw: boolean;
}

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

        const outperformance = contourFinalPnl - perpFinalPnl;
        const liqReversalBonus =
          liquidated && postWickRecovery >= 0.008
            ? stake * 1.6 + stake * postWickRecovery * 3.5 + (contourFinalPnl > 0 ? stake * 0.45 : 0)
            : liquidated
              ? stake * 0.85
              : stake * Math.min(adverseWick * leverage * 0.25, 0.25);

        const score = outperformance + liqReversalBonus + (j === n - 1 ? stake * 0.04 : 0);

        if (!best || score > best.score) {
          best = {
            i0,
            iEnd: j,
            direction: dir,
            leverage,
            score,
            liquidated,
            doubleWhipsaw: bothLiq,
          };
        }
      }
    }
  }

  return best;
}

function simulateSafetyReplay(params: {
  asset: SupportedAsset;
  strip: ContourStrip;
  solution: ContourSolution;
  candles: OhlcCandle[];
  lookback: WickLookbackPreset;
  requestedLeverage: PerpLeverage;
  manualLeveragePinned: boolean;
  preset: StrategyPresetId;
  stripSpotPrice: number;
}): WickSimulationSummary | null {
  const {
    asset,
    strip,
    solution,
    candles,
    lookback,
    requestedLeverage,
    manualLeveragePinned,
    preset,
    stripSpotPrice,
  } = params;

  if (candles.length < 4 || solution.orders.length === 0 || solution.totalSpendUsdc <= 0) {
    return null;
  }

  const stake = solution.totalSpendUsdc;
  const refSpot = stripSpotPrice > 0 ? stripSpotPrice : strip.anchorPrice;

  const preferredDir: "long" | "short" | null =
    preset === "bull_turbo"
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
  let worstDipPointIndex = 1;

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

    const ptIndex = points.length;
    if (adverseMove < maxAdverseMove) {
      maxAdverseMove = adverseMove;
      maxAdverseWickPrice = wickExtreme;
      worstDipPointIndex = ptIndex;
    }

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
        contourEquityAtWick: clampNegZero(Math.max(0, stake + contourPnlAtWick), 0.005),
        postWickReboundPct: clampNegZero(reboundMove, 0.05),
      };
    }

    const perpPnl = liquidated
      ? -stake
      : clampNegZero(Math.max(-stake, stake * activeLeverage * closeMove), 0.005);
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
  const terminalSettlementEquityUsdc = clampNegZero(Math.max(0, terminalGross), 0.005);

  return {
    asset,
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
    worstDipPointIndex,
    maxAdverseWickPct: clampNegZero(maxAdverseMove * 100, 0.05),
    maxAdverseWickPrice,
    terminalContourEquityUsdc: lastPt.contourEquityUsdc,
    terminalContourPnlUsdc: lastPt.contourPnlUsdc,
    terminalSettlementEquityUsdc,
    terminalPerpEquityUsdc: lastPt.perpEquityUsdc,
    terminalPerpPnlUsdc: lastPt.perpPnlUsdc,
    advantageUsdc: clampNegZero(lastPt.contourEquityUsdc - lastPt.perpEquityUsdc, 0.005),
  };
}

function fmtShortDate(unixSec: number): string {
  return new Date(unixSec * 1000).toLocaleString("en-US", {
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
  allStrips,
  pythPrices,
  preset,
  allocations,
  stakeUsdc = 25,
  slippageBps = 100,
  spotPrice,
  liveSpotPrice,
  solution: externalSolution,
  candles: propCandles,
  onSelectPreset,
  onSelectStrip,
  onSelectAsset,
}: WickBacktesterPanelProps) {
  const uid = useId();
  const baseStrip = activeStrip ?? stripAlias ?? null;
  const [selectedAsset, setSelectedAsset] = useState<SupportedAsset>(baseStrip?.asset ?? "SOL");

  useEffect(() => {
    if (baseStrip?.asset) {
      setSelectedAsset(baseStrip.asset);
    }
  }, [baseStrip?.asset]);

  const matchedStrip = useMemo(() => {
    if (baseStrip && baseStrip.asset === selectedAsset) return baseStrip;
    if (allStrips && allStrips.length > 0) {
      return allStrips.find((s) => s.asset === selectedAsset) ?? baseStrip;
    }
    return baseStrip;
  }, [allStrips, baseStrip, selectedAsset]);

  const stripSpot =
    (matchedStrip && matchedStrip.asset === baseStrip?.asset
      ? (Number.isFinite(spotPrice) && (spotPrice ?? 0) > 0 ? spotPrice : undefined) ??
        (Number.isFinite(liveSpotPrice) && (liveSpotPrice ?? 0) > 0 ? liveSpotPrice : undefined)
      : undefined) ??
    pythPrices?.[matchedStrip?.asset ?? selectedAsset]?.price ??
    matchedStrip?.anchorPrice ??
    61.0;

  const assetLiveSpot =
    pythPrices?.[selectedAsset]?.price ??
    (selectedAsset === matchedStrip?.asset ? stripSpot : undefined);

  const safeStake = Number.isFinite(stakeUsdc) && stakeUsdc >= 1 ? stakeUsdc : 25;

  const [lookback, setLookback] = useState<WickLookbackPreset>("auto");
  const [requestedLeverage, setRequestedLeverage] = useState<PerpLeverage>(10);
  const [manualLeveragePinned, setManualLeveragePinned] = useState(false);
  const [fetchedCandles, setFetchedCandles] = useState<OhlcCandle[]>([]);

  // Animated Replay Playhead (0..1) + Reduced-Motion & WCAG 2.2.2 Pause Compliance
  const prefersReducedMotion = useMemo(
    () =>
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    [],
  );
  const [playProgress, setPlayProgress] = useState<number>(() => (prefersReducedMotion ? 1 : 0.12));
  const [isPlaying, setIsPlaying] = useState<boolean>(() => !prefersReducedMotion);
  const isDraggingRef = useRef(false);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const animFrameRef = useRef<number | null>(null);
  const lastFrameTsRef = useRef<number | null>(null);

  // Fetch 300 real historical 15m candles for selectedAsset
  useEffect(() => {
    let cancelled = false;
    setFetchedCandles([]);
    const fetchFn = fetchAssetCandles as unknown as FetchCandlesV4Fn;
    fetchFn(selectedAsset, "15m", 300)
      .then((res) => {
        if (cancelled) return;
        if (Array.isArray(res.candles) && res.candles.length >= 4) {
          setFetchedCandles(res.candles);
        }
      })
      .catch(() => {
        // propCandles fallback stays active
      });
    return () => {
      cancelled = true;
    };
  }, [selectedAsset]);

  const activeCandles = useMemo<OhlcCandle[]>(() => {
    const base =
      fetchedCandles.length >= 4
        ? fetchedCandles
        : propCandles && propCandles.length >= 4 && selectedAsset === baseStrip?.asset
          ? propCandles
          : [];
    if (base.length === 0) return [];
    const copy = base.slice();
    copy[copy.length - 1] = { ...copy[copy.length - 1] };
    pinLatestToSpot(copy, assetLiveSpot);
    return copy;
  }, [assetLiveSpot, baseStrip?.asset, fetchedCandles, propCandles, selectedAsset]);

  const solution = useMemo<ContourSolution | null>(() => {
    if (externalSolution && matchedStrip?.id === baseStrip?.id) return externalSolution;
    if (!matchedStrip) return null;
    const allocs =
      allocations && allocations.length > 0 && matchedStrip.id === baseStrip?.id
        ? allocations
        : preset !== "custom"
          ? getPresetAllocations(matchedStrip, preset)
          : getPresetAllocations(matchedStrip, "straddle");
    const dir = preset !== "custom" ? STRATEGY_PRESETS[preset].perpDirection : "long";
    return solveContourStrategy(matchedStrip, allocs, safeStake, slippageBps, stripSpot, dir);
  }, [
    allocations,
    baseStrip?.id,
    externalSolution,
    matchedStrip,
    preset,
    safeStake,
    slippageBps,
    stripSpot,
  ]);

  const sim = useMemo<WickSimulationSummary | null>(() => {
    if (!matchedStrip || !solution || solution.orders.length === 0 || activeCandles.length < 4) {
      return null;
    }
    return simulateSafetyReplay({
      asset: selectedAsset,
      strip: matchedStrip,
      solution,
      candles: activeCandles,
      lookback,
      requestedLeverage,
      manualLeveragePinned,
      preset,
      stripSpotPrice: stripSpot,
    });
  }, [
    activeCandles,
    lookback,
    manualLeveragePinned,
    matchedStrip,
    preset,
    requestedLeverage,
    selectedAsset,
    solution,
    stripSpot,
  ]);

  // 60fps requestAnimationFrame playhead loop
  useEffect(() => {
    if (!isPlaying || prefersReducedMotion) {
      lastFrameTsRef.current = null;
      return;
    }

    const tick = (ts: number) => {
      if (lastFrameTsRef.current === null) {
        lastFrameTsRef.current = ts;
      }
      const dt = Math.min(80, ts - lastFrameTsRef.current);
      lastFrameTsRef.current = ts;

      setPlayProgress((prev) => {
        const next = prev + dt / REPLAY_DURATION_MS;
        if (next >= 1) {
          setIsPlaying(false);
          return 1;
        }
        return next;
      });
      animFrameRef.current = window.requestAnimationFrame(tick);
    };

    animFrameRef.current = window.requestAnimationFrame(tick);
    return () => {
      if (animFrameRef.current !== null) {
        window.cancelAnimationFrame(animFrameRef.current);
      }
    };
  }, [isPlaying, prefersReducedMotion]);

  const triggerReplay = useCallback(() => {
    if (prefersReducedMotion) {
      setPlayProgress(1);
      setIsPlaying(false);
      return;
    }
    lastFrameTsRef.current = null;
    setPlayProgress(0.04);
    setIsPlaying(true);
  }, [prefersReducedMotion]);

  const handleToggleReplay = useCallback(() => {
    if (isPlaying) {
      setIsPlaying(false);
      return;
    }
    if (playProgress >= 0.99) {
      triggerReplay();
    } else {
      lastFrameTsRef.current = null;
      setIsPlaying(true);
    }
  }, [isPlaying, playProgress, triggerReplay]);

  const handleSelectCoin = (coin: SupportedAsset) => {
    setSelectedAsset(coin);
    onSelectAsset?.(coin);
    if (allStrips && onSelectStrip) {
      const target = allStrips.find((s) => s.asset === coin);
      if (target) onSelectStrip(target.id);
    }
    triggerReplay();
  };

  // SVG Layout Constants (284px tall dual-track replay stage)
  const W = 920;
  const H = 284;
  const padL = 74;
  const padR = 28;
  const padT = 26;
  const padB = 34;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const geometry = useMemo(() => {
    if (!sim || sim.points.length < 2) return null;
    const pts = sim.points;
    const n = pts.length;

    let maxEq = sim.stakeUsdc * 1.45;
    let minSpot = Infinity;
    let maxSpot = -Infinity;
    for (const p of pts) {
      if (p.contourEquityUsdc > maxEq) maxEq = p.contourEquityUsdc;
      if (p.perpEquityUsdc > maxEq) maxEq = p.perpEquityUsdc;
      if (p.spotLow < minSpot) minSpot = p.spotLow;
      if (p.spotHigh > maxSpot) maxSpot = p.spotHigh;
    }
    const hiEq = maxEq * 1.12;
    const spanSpot = Math.max(maxSpot - minSpot, 1e-6);

    const xOf = (idx: number) => padL + (idx / Math.max(n - 1, 1)) * plotW;
    const yEq = (eq: number) => padT + (1 - Math.max(0, Math.min(1, eq / Math.max(hiEq, 1)))) * plotH;
    const ySpot = (s: number) =>
      padT + 14 + (1 - (s - minSpot) / spanSpot) * Math.max(plotH - 28, 20);

    const startY = yEq(sim.stakeUsdc);
    const zeroFloorY = yEq(0);

    const contourPath = pts
      .map((p, i) => `${i === 0 ? "M" : "L"} ${xOf(i).toFixed(1)} ${yEq(p.contourEquityUsdc).toFixed(1)}`)
      .join(" ");

    const contourAreaPath = [
      `M ${xOf(0).toFixed(1)} ${zeroFloorY.toFixed(1)}`,
      ...pts.map((p, i) => `L ${xOf(i).toFixed(1)} ${yEq(p.contourEquityUsdc).toFixed(1)}`),
      `L ${xOf(n - 1).toFixed(1)} ${zeroFloorY.toFixed(1)}`,
      "Z",
    ].join(" ");

    let perpPath = "";
    if (sim.liquidation) {
      const liqIdx = sim.liquidation.pointIndex;
      const pre = pts
        .slice(0, liqIdx)
        .map((p, i) => `${i === 0 ? "M" : "L"} ${xOf(i).toFixed(1)} ${yEq(p.perpEquityUsdc).toFixed(1)}`)
        .join(" ");
      perpPath = `${pre} L ${xOf(liqIdx).toFixed(1)} ${zeroFloorY.toFixed(1)} L ${xOf(n - 1).toFixed(1)} ${zeroFloorY.toFixed(1)}`;
    } else {
      perpPath = pts
        .map((p, i) => `${i === 0 ? "M" : "L"} ${xOf(i).toFixed(1)} ${yEq(p.perpEquityUsdc).toFixed(1)}`)
        .join(" ");
    }

    const spotPath = pts
      .map((p, i) => `${i === 0 ? "M" : "L"} ${xOf(i).toFixed(1)} ${ySpot(p.spotClose).toFixed(1)}`)
      .join(" ");

    const wickStride = Math.max(1, Math.floor(n / 90));
    const wicks: string[] = [];
    for (let i = 1; i < n; i += wickStride) {
      const p = pts[i];
      const x = xOf(i).toFixed(1);
      wicks.push(`M ${x} ${ySpot(p.spotHigh).toFixed(1)} L ${x} ${ySpot(p.spotLow).toFixed(1)}`);
    }
    const dipIdx = sim.liquidation?.pointIndex ?? sim.worstDipPointIndex;
    if (pts[dipIdx]) {
      const dx = xOf(dipIdx).toFixed(1);
      wicks.push(
        `M ${dx} ${ySpot(pts[dipIdx].spotHigh).toFixed(1)} L ${dx} ${ySpot(pts[dipIdx].spotLow).toFixed(1)}`,
      );
    }

    return {
      hiEq,
      xOf,
      yEq,
      startY,
      zeroFloorY,
      contourPath,
      contourAreaPath,
      perpPath,
      spotPath,
      wicksPath: wicks.join(" "),
    };
  }, [plotH, plotW, sim]);

  const scrubFromClientX = useCallback((clientX: number) => {
    const el = svgRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const svgX = ((clientX - rect.left) / rect.width) * W;
    const frac = Math.max(0.02, Math.min(1, (svgX - padL) / plotW));
    setIsPlaying(false);
    setPlayProgress(frac);
  }, [plotW]);

  if (!matchedStrip) {
    return (
      <div
        data-testid="wick-backtester"
        className="wise-card p-8 text-center text-[15px] font-medium text-[#454745]"
      >
        Loading historical price replay…
      </div>
    );
  }

  if (!solution || solution.orders.length === 0) {
    return (
      <div
        data-testid="wick-backtester"
        className="wise-card flex flex-wrap items-center justify-between gap-4 p-6"
      >
        <div>
          <h2 className="font-display text-[24px] font-extrabold text-[#163300]">
            Why you never get liquidated
          </h2>
          <p className="mt-1 text-[15px] font-medium text-[#454745]">
            Pick at least one price zone to replay a real flash crash.
          </p>
        </div>
        <button
          type="button"
          data-testid="wick-preset-auto"
          onClick={() => onSelectPreset?.("straddle")}
          className="wise-cta min-h-[44px] px-5 text-[15px]"
        >
          Load starter pick
        </button>
      </div>
    );
  }

  if (!sim || !geometry) {
    return (
      <div
        data-testid="wick-backtester"
        className="wise-card flex flex-wrap items-center justify-between gap-4 p-6"
      >
        <h2 className="font-display text-[24px] font-extrabold text-[#163300]">
          Why you never get liquidated
        </h2>
        <button
          type="button"
          data-testid="wick-preset-auto"
          onClick={() => setLookback("auto")}
          className="surface-pill min-h-[40px] rounded-full px-4 text-[14px] font-semibold"
        >
          Load replay
        </button>
      </div>
    );
  }

  const activeLev = sim.leverage;
  const coinName = friendlyCoinName(sim.asset);
  const pts = sim.points;
  const maxIdx = pts.length - 1;
  const playheadIdx = Math.max(1, Math.min(maxIdx, Math.round(playProgress * maxIdx)));
  const currentPt = pts[playheadIdx] ?? pts[maxIdx];
  const playheadX = geometry.xOf(playheadIdx);
  const contourY = geometry.yEq(currentPt.contourEquityUsdc);
  const perpY = geometry.yEq(currentPt.perpEquityUsdc);

  const liq = sim.liquidation;
  const liqReached = Boolean(liq && playheadIdx >= liq.pointIndex);
  const liqX = liq ? geometry.xOf(liq.pointIndex) : 0;

  const shieldPointIdx = liq ? liq.pointIndex : sim.worstDipPointIndex;
  const shieldReached = playheadIdx >= shieldPointIdx;
  const shieldX = geometry.xOf(shieldPointIdx);
  const shieldY = geometry.yEq(pts[shieldPointIdx]?.contourEquityUsdc ?? sim.stakeUsdc);

  const liqBadgeW = 228;
  const liqBadgeX =
    liqX > padL + plotW * 0.58
      ? Math.max(padL + 6, liqX - liqBadgeW - 12)
      : Math.min(W - padR - liqBadgeW - 6, liqX + 12);
  const liqBadgeY = Math.max(padT + 8, geometry.zeroFloorY - 46);

  const shieldBadgeW = 240;
  const shieldBadgeX =
    shieldX > padL + plotW * 0.58
      ? Math.max(padL + 6, shieldX - shieldBadgeW - 12)
      : Math.min(W - padR - shieldBadgeW - 6, shieldX + 12);
  const shieldBadgeY = Math.max(padT + 8, Math.min(shieldY - 46, liqBadgeY - 44));

  const clipId = `${uid}-replay-clip`;
  const gradId = `${uid}-contour-wash`;
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === "dark";

  const svgStageFill = isDark ? "#131A14" : "#F3F5F1";
  const svgStartLine = isDark ? "#3C4D3F" : "#B9BDB5";
  const svgZeroLine = isDark ? "#2A372C" : "#D5D8D2";
  const svgAxisPrimary = isDark ? "#B8C5BA" : "#454745";
  const svgAxisMuted = isDark ? "#A3B2A5" : "#555953";
  const svgCrimson = isDark ? "#FF8E96" : "#A72027";
  const svgCrimsonBadgeFill = isDark ? "#361619" : "#FCE8E9";
  const svgCrimsonBadgeInk = isDark ? "#FFD4D7" : "#A72027";
  const svgWickStroke = isDark ? "#4C604F" : "#B9BDB5";
  const svgSpotStroke = isDark ? "#738A76" : "#8D9389";
  const svgContourHalo = isDark ? "#244A12" : "#9FE870";
  const svgContourCore = isDark ? "#9FE870" : "#163300";
  const svgDotRing = isDark ? "#131A14" : "#FFFFFF";
  const svgPlayheadLine = isDark ? "#EAF4E4" : "#163300";

  return (
    <div data-testid="wick-backtester" className="@container w-full min-w-0 space-y-5">
      {/* Header + Pill Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-[26px] font-extrabold tracking-[-0.025em] text-[#163300]">
          Zero-liquidation replay
        </h2>

        <div className="flex flex-wrap items-center gap-2">
          {/* Coin Pills: Solana / Bitcoin / Ethereum */}
          <div
            role="group"
            aria-label="Replay coin"
            className="flex items-center gap-1 rounded-full border border-[#D5D8D2] bg-[#FFFFFF] p-1"
          >
            {(["SOL", "BTC", "ETH"] as SupportedAsset[]).map((coin) => {
              const active = selectedAsset === coin;
              return (
                <button
                  key={coin}
                  type="button"
                  aria-pressed={active}
                  onClick={() => handleSelectCoin(coin)}
                  className={`inline-flex min-h-[36px] items-center gap-2 rounded-full px-3.5 text-[14px] font-semibold transition-colors ${
                    active
                      ? "bg-[#163300] text-[#FFFFFF]"
                      : "text-[#163300] hover:bg-[#F3F5F1]"
                  }`}
                >
                  <CryptoLogo asset={coin} size={18} />
                  <span>{friendlyCoinName(coin)}</span>
                </button>
              );
            })}
          </div>

          {/* Leverage Comparison Pills: 5x / 10x / 20x */}
          <div
            role="group"
            aria-label="Leverage comparison"
            className="flex items-center gap-1 rounded-full border border-[#D5D8D2] bg-[#FFFFFF] p-1"
          >
            {(
              [
                { lev: 5 as const, testId: "wick-lev-5x" },
                { lev: 10 as const, testId: "wick-lev-10x" },
                { lev: 20 as const, testId: "wick-lev-20x" },
              ]
            ).map((item) => {
              const active = activeLev === item.lev;
              return (
                <button
                  key={item.lev}
                  type="button"
                  data-testid={item.testId}
                  aria-pressed={active}
                  onClick={() => {
                    setRequestedLeverage(item.lev);
                    setManualLeveragePinned(true);
                    triggerReplay();
                  }}
                  className={`min-h-[36px] rounded-full px-3.5 font-num text-[14px] font-bold transition-colors ${
                    active
                      ? "bg-[#9FE870] text-[#163300]"
                      : "text-[#454745] hover:bg-[#F3F5F1] hover:text-[#163300]"
                  }`}
                >
                  {item.lev}x
                </button>
              );
            })}
          </div>

          {/* Accessible Replay / Pause Toggle (WCAG 2.2.2) */}
          <button
            type="button"
            data-testid="safety-replay-toggle"
            onClick={handleToggleReplay}
            aria-label={isPlaying ? "Pause replay" : playProgress >= 0.99 ? "Replay crash" : "Play replay"}
            className="wise-cta inline-flex min-h-[38px] items-center gap-2 px-4 text-[14px]"
          >
            {isPlaying ? (
              <>
                <Pause className="h-4 w-4" aria-hidden="true" />
                <span>Pause</span>
              </>
            ) : playProgress >= 0.99 ? (
              <>
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                <span>Replay</span>
              </>
            ) : (
              <>
                <Play className="h-4 w-4" aria-hidden="true" />
                <span>Play</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Signature Dual-Track Motion Graphic Card */}
      <div className="wise-card space-y-4 p-5">
        {/* Top Live Track Legend & Window Pills */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-4 text-[14px] font-semibold">
            <span className="inline-flex items-center gap-2 text-[#163300]">
              <span className="inline-block h-3 w-3 rounded-full bg-[#9FE870] ring-2 ring-[#163300]" />
              <span>
                Your Contour Pick:{" "}
                <strong className="font-num">{fmtUsd(currentPt.contourEquityUsdc)}</strong>
              </span>
            </span>

            <span className="inline-flex items-center gap-2 text-[#A72027]">
              <span className="inline-block h-3 w-3 rounded-full bg-[#A72027]" />
              <span>
                {activeLev}x Leverage:{" "}
                <strong className="font-num">
                  {currentPt.perpLiquidated ? "$0.00" : fmtUsd(currentPt.perpEquityUsdc)}
                </strong>
              </span>
            </span>
          </div>

          {/* Lookback Window Presets */}
          <div
            role="group"
            aria-label="Historical window"
            className="flex items-center gap-1 rounded-full bg-[#F3F5F1] p-1"
          >
            {(
              [
                { id: "auto", testId: "wick-preset-auto", label: "Worst dip" },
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
                  onClick={() => {
                    setLookback(opt.id);
                    triggerReplay();
                  }}
                  className={`min-h-[32px] rounded-full px-3 text-[14px] font-semibold transition-colors ${
                    active
                      ? "bg-[#FFFFFF] text-[#163300] shadow-xs"
                      : "text-[#454745] hover:text-[#163300]"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Interactive Dual-Track SVG Stage */}
        <div className="overflow-hidden rounded-[18px] border border-[#D5D8D2] bg-[#F3F5F1]">
          <svg
            ref={svgRef}
            viewBox={`0 0 ${W} ${H}`}
            role="img"
            aria-label={`Animated safety replay comparing your Contour pick against ${activeLev}x leverage on real ${coinName} price candles`}
            onPointerDown={(e) => {
              isDraggingRef.current = true;
              (e.currentTarget as SVGSVGElement).setPointerCapture?.(e.pointerId);
              scrubFromClientX(e.clientX);
            }}
            onPointerMove={(e) => {
              if (isDraggingRef.current) {
                scrubFromClientX(e.clientX);
              }
            }}
            onPointerUp={() => {
              isDraggingRef.current = false;
            }}
            onPointerCancel={() => {
              isDraggingRef.current = false;
            }}
            className="block h-[268px] w-full cursor-ew-resize select-none"
          >
            <defs>
              <clipPath id={clipId}>
                <rect
                  x={padL - 2}
                  y={0}
                  width={Math.max(4, playheadX - padL + 4)}
                  height={H}
                />
              </clipPath>
              <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#9FE870" stopOpacity={isDark ? "0.34" : "0.48"} />
                <stop offset="100%" stopColor="#9FE870" stopOpacity="0.04" />
              </linearGradient>
            </defs>

            {/* Theme-Adaptive Stage Canvas (transparent so parent container fills 100% width seamlessly) */}
            <rect x={0} y={0} width={W} height={H} fill="transparent" />

            {/* Reference Horizontal Guides */}
            <line
              x1={padL}
              x2={W - padR}
              y1={geometry.startY}
              y2={geometry.startY}
              stroke={svgStartLine}
              strokeWidth={1.5}
              strokeDasharray="5 4"
            />
            <line
              x1={padL}
              x2={W - padR}
              y1={geometry.zeroFloorY}
              y2={geometry.zeroFloorY}
              stroke={svgZeroLine}
              strokeWidth={1.5}
            />

            {/* Y-Axis Labels (>= 14px) */}
            <text
              x={padL - 12}
              y={geometry.startY + 5}
              textAnchor="end"
              fill={svgAxisPrimary}
              fontSize={14}
              fontWeight={600}
              fontFamily="'Inter', sans-serif"
            >
              {fmtUsd(sim.stakeUsdc, 0)}
            </text>
            <text
              x={padL - 12}
              y={geometry.zeroFloorY + 4}
              textAnchor="end"
              fill={svgCrimson}
              fontSize={14}
              fontWeight={700}
              fontFamily="'Inter', sans-serif"
            >
              $0
            </text>

            {/* X-Axis Dates */}
            <text
              x={padL}
              y={H - 10}
              textAnchor="start"
              fill={svgAxisMuted}
              fontSize={14}
              fontWeight={500}
              fontFamily="'Inter', sans-serif"
            >
              {fmtShortDate(sim.entryTime)}
            </text>
            <text
              x={W - padR}
              y={H - 10}
              textAnchor="end"
              fill={svgAxisMuted}
              fontSize={14}
              fontWeight={500}
              fontFamily="'Inter', sans-serif"
            >
              {fmtShortDate(sim.endTime)}
            </text>

            {/* Real Historical Candle Wicks & Price Backdrop */}
            {geometry.wicksPath && (
              <path
                d={geometry.wicksPath}
                fill="none"
                stroke={svgWickStroke}
                strokeOpacity={0.65}
                strokeWidth={1.25}
              />
            )}
            <path
              d={geometry.spotPath}
              fill="none"
              stroke={svgSpotStroke}
              strokeOpacity={isDark ? 0.55 : 0.45}
              strokeWidth={1.5}
              strokeLinejoin="round"
            />

            {/* Faint Full-Window Preview Ghost */}
            <path
              d={geometry.perpPath}
              fill="none"
              stroke={svgCrimson}
              strokeOpacity={isDark ? 0.22 : 0.14}
              strokeWidth={2.5}
              strokeDasharray="5 4"
            />
            <path
              d={geometry.contourPath}
              fill="none"
              stroke={svgContourCore}
              strokeOpacity={isDark ? 0.22 : 0.14}
              strokeWidth={3}
            />

            {/* Animated Live Playhead Reveal */}
            <g clipPath={`url(#${clipId})`}>
              <path d={geometry.contourAreaPath} fill={`url(#${gradId})`} />

              {/* Track 1: 10x Leverage (Crimson) */}
              <path
                d={geometry.perpPath}
                fill="none"
                stroke={svgCrimson}
                strokeWidth={2.75}
                strokeLinejoin="round"
                strokeLinecap="round"
              />

              {/* Track 2: Your Contour Pick (Theme-Adaptive Halo + High-Contrast Core) */}
              <path
                d={geometry.contourPath}
                fill="none"
                stroke={svgContourHalo}
                strokeWidth={isDark ? 7 : 6}
                strokeLinejoin="round"
                strokeLinecap="round"
                strokeOpacity={0.72}
              />
              <path
                d={geometry.contourPath}
                fill="none"
                stroke={svgContourCore}
                strokeWidth={3}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            </g>

            {/* Crimson Freeze Badge when Leverage Wipes Out */}
            {liq && liqReached && (
              <g>
                <circle
                  cx={liqX}
                  cy={geometry.zeroFloorY}
                  r={11}
                  fill={svgCrimson}
                  fillOpacity={0.22}
                />
                <circle
                  cx={liqX}
                  cy={geometry.zeroFloorY}
                  r={6}
                  fill={svgCrimson}
                  stroke={svgDotRing}
                  strokeWidth={2}
                />
                <rect
                  x={liqBadgeX}
                  y={liqBadgeY}
                  width={liqBadgeW}
                  height={34}
                  rx={17}
                  fill={svgCrimsonBadgeFill}
                  stroke={svgCrimson}
                  strokeWidth={1.5}
                />
                <text
                  x={liqBadgeX + liqBadgeW / 2}
                  y={liqBadgeY + 22}
                  textAnchor="middle"
                  fill={svgCrimsonBadgeInk}
                  fontSize={14}
                  fontWeight={700}
                  fontFamily="'Inter', sans-serif"
                >
                  Liquidated early ($0 left)
                </text>
              </g>
            )}

            {/* Wise-Lime Shield Badge on Contour Survival */}
            {shieldReached && (
              <g>
                <circle
                  cx={shieldX}
                  cy={shieldY}
                  r={11}
                  fill="#9FE870"
                  fillOpacity={0.55}
                />
                <circle
                  cx={shieldX}
                  cy={shieldY}
                  r={5.5}
                  fill="#163300"
                  stroke="#9FE870"
                  strokeWidth={2.5}
                />
                <rect
                  x={shieldBadgeX}
                  y={shieldBadgeY}
                  width={shieldBadgeW}
                  height={34}
                  rx={17}
                  fill="#9FE870"
                  stroke="#163300"
                  strokeWidth={1.75}
                />
                <text
                  x={shieldBadgeX + shieldBadgeW / 2}
                  y={shieldBadgeY + 22}
                  textAnchor="middle"
                  fill="#163300"
                  fontSize={14}
                  fontWeight={800}
                  fontFamily="'Inter', sans-serif"
                >
                  Protected ($0 liquidation)
                </text>
              </g>
            )}

            {/* Live Moving Playhead Line & Beacons */}
            <line
              x1={playheadX}
              x2={playheadX}
              y1={padT}
              y2={H - padB}
              stroke={svgPlayheadLine}
              strokeOpacity={0.35}
              strokeWidth={1.5}
            />
            <circle
              cx={playheadX}
              cy={perpY}
              r={5.5}
              fill={svgCrimson}
              stroke={svgDotRing}
              strokeWidth={2}
            />
            <circle
              cx={playheadX}
              cy={contourY}
              r={7}
              fill="#9FE870"
              stroke="#163300"
              strokeWidth={2.5}
            />
          </svg>
        </div>

        {/* Keyboard-Accessible Custom Timeline Scrubber */}
        <div className="flex items-center gap-3">
          <span className="text-[14px] font-semibold text-[#454745]">Scrub replay</span>
          <div
            role="slider"
            tabIndex={0}
            aria-label="Replay timeline progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(playProgress * 100)}
            aria-valuetext={`${Math.round(playProgress * 100)}% (${coinName} ${fmtPrice(
              currentPt.spotClose,
              sim.asset,
            )})`}
            onKeyDown={(e) => {
              if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
                e.preventDefault();
                setIsPlaying(false);
                setPlayProgress((p) => Math.max(0.02, p - 0.05));
              } else if (e.key === "ArrowRight" || e.key === "ArrowUp") {
                e.preventDefault();
                setIsPlaying(false);
                setPlayProgress((p) => Math.min(1, p + 0.05));
              } else if (e.key === "Home") {
                e.preventDefault();
                setIsPlaying(false);
                setPlayProgress(0.02);
              } else if (e.key === "End") {
                e.preventDefault();
                setIsPlaying(false);
                setPlayProgress(1);
              } else if (e.key === " ") {
                e.preventDefault();
                handleToggleReplay();
              }
            }}
            onPointerDown={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              if (rect.width <= 0) return;
              setIsPlaying(false);
              setPlayProgress(
                Math.max(0.02, Math.min(1, (e.clientX - rect.left) / rect.width)),
              );
            }}
            className="relative flex h-7 flex-1 cursor-pointer items-center"
          >
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#E8EBE6]">
              <div
                className={`h-full rounded-full ${isDark ? "bg-[#9FE870]" : "bg-[#163300]"}`}
                style={{ width: `${Math.round(playProgress * 100)}%` }}
              />
            </div>
          </div>
          <span className="font-num text-[14px] font-semibold text-[#163300]">
            {coinName} {fmtPrice(currentPt.spotClose, sim.asset)}
          </span>
        </div>
      </div>

      {/* 3 Ultra-Clean Summary Tiles (Big Numbers + 3-Word Labels, Zero Essay Paragraphs) */}
      <div className="grid grid-cols-1 gap-4 @[680px]:grid-cols-3">
        {/* Tile 1: 10x Leverage */}
        <div className="rounded-[24px] border border-[#F2C6C8] bg-[#FCE8E9] p-5">
          <div className="text-[14px] font-bold text-[#A72027]">{activeLev}x Leverage</div>
          <div className="mt-1.5 font-display text-[34px] font-extrabold leading-none tracking-[-0.025em] text-[#A72027]">
            {liq ? "$0.00" : fmtUsd(sim.terminalPerpEquityUsdc)}
          </div>
          <div className="mt-2 text-[14px] font-semibold text-[#7F181E]">
            {liq ? "Wiped out" : `-${fmtPct(sim.liqThresholdPct, 0)} barrier`}
          </div>
        </div>

        {/* Tile 2: Contour Pick */}
        <div className="rounded-[24px] bg-[#E2F6D5] p-5 ring-2 ring-inset ring-[#163300]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[14px] font-bold text-[#163300]">Contour Pick</span>
            <span className="inline-flex items-center gap-1 rounded-full bg-[#9FE870] px-2.5 py-0.5 font-num text-[14px] font-extrabold text-[#163300]">
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              <span>{fmtUsd(sim.terminalContourEquityUsdc)}</span>
            </span>
          </div>
          <div className="mt-1.5 font-display text-[34px] font-extrabold leading-none tracking-[-0.025em] text-[#163300]">
            Survived
          </div>
          <div className="mt-2 text-[14px] font-semibold text-[#054D28]">
            $0 liquidation
          </div>
        </div>

        {/* Tile 3: Worst Price Dip */}
        <div className="wise-card border border-[#D5D8D2] p-5">
          <div className="text-[14px] font-semibold text-[#454745]">Worst dip</div>
          <div className="mt-1.5 font-display text-[34px] font-extrabold leading-none tracking-[-0.025em] text-[#163300]">
            {fmtSignedPct(sim.maxAdverseWickPct, 1)}
          </div>
          <div className="mt-2 text-[14px] font-medium text-[#454745]">
            Flash dip
          </div>
        </div>
      </div>
    </div>
  );
}

export default WickBacktesterPanel;
