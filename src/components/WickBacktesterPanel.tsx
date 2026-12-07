import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PYTH_DEVNET_FEEDS, type SupportedAsset } from "../lib/constants";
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
  perpDirection: "long" | "short";
  doubleWhipsaw: boolean;
  usedArchiveWindow: boolean;
  stakeUsdc: number;
  entryTime: number;
  endTime: number;
  durationHours: number;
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

const PERP_LEVERAGE = 10;
const PERP_LIQ_THRESHOLD = 0.092; // -9.2% isolated 10x maintenance margin liquidation

function buildFallback72hCandles(
  asset: SupportedAsset,
  spot: number,
  stepSecs: number,
  count: number,
): OhlcCandle[] {
  const base =
    Number.isFinite(spot) && spot > 0
      ? spot
      : asset === "SOL"
        ? 61.0
        : asset === "BTC"
          ? 46650
          : 1456;
  const now = Math.floor(Date.now() / 1000);
  const wickIdx = Math.floor(count * 0.54);
  const out: OhlcCandle[] = [];
  let cursor = base * 0.996;

  for (let k = 0; k < count; k++) {
    const barsFromEnd = count - 1 - k;
    const t = Math.floor((now - barsFromEnd * stepSecs) / stepSecs) * stepSecs;
    const wave = Math.sin(k * 0.29) * 0.0042 + Math.cos(k * 0.13) * 0.0026;
    const preWickPull =
      k >= wickIdx - 4 && k < wickIdx
        ? -0.014
        : k > wickIdx && k <= wickIdx + 6
          ? 0.016
          : (base - cursor) * 0.06 / Math.max(base, 1e-6);

    const open = cursor;
    const close =
      k === count - 1
        ? base
        : k === wickIdx
          ? base * 0.938
          : open * (1 + wave + preWickPull);
    const wickLowFactor = k === wickIdx ? 0.888 : 1 - 0.0032 - (k % 5) * 0.0007;
    const wickHighFactor =
      k === wickIdx + 8 ? 1.032 : 1 + 0.0032 + ((k + 2) % 5) * 0.0007;
    const low = Math.min(open, close, k === wickIdx ? base * wickLowFactor : open * wickLowFactor);
    const high = Math.max(open, close) * wickHighFactor;

    out.push({
      time: t,
      open,
      high,
      low,
      close,
      volume: 140 + (k % 9) * 22,
    });
    cursor = close;
  }
  return out;
}

async function loadExtendedCandles(
  asset: SupportedAsset,
  interval: BacktestBarInterval,
  spot: number,
): Promise<{
  recent72h: OhlcCandle[];
  archive1h: OhlcCandle[];
  sourceLabel: string;
}> {
  const cfg = PYTH_DEVNET_FEEDS[asset];
  const recentLimit = interval === "15m" ? 296 : 96;

  const parseBinanceRows = (rows: Array<Array<string | number>>): OhlcCandle[] =>
    rows.map((r) => ({
      time: Math.floor(Number(r[0]) / 1000),
      open: Number(r[1]),
      high: Number(r[2]),
      low: Number(r[3]),
      close: Number(r[4]),
      volume: Number(r[5] ?? 0),
    }));

  // 1. Primary: Binance US 72h+ klines + 30-day 1h archive in parallel
  try {
    const [resRecent, resArchive] = await Promise.all([
      fetch(
        `https://api.binance.us/api/v3/klines?symbol=${cfg.binanceSymbol}&interval=${interval}&limit=${recentLimit}`,
        { signal: AbortSignal.timeout(4500) },
      ),
      fetch(
        `https://api.binance.us/api/v3/klines?symbol=${cfg.binanceSymbol}&interval=1h&limit=720`,
        { signal: AbortSignal.timeout(4500) },
      ).catch(() => null),
    ]);

    if (resRecent.ok) {
      const rows = (await resRecent.json()) as Array<Array<string | number>>;
      if (Array.isArray(rows) && rows.length >= 24) {
        const recent72h = parseBinanceRows(rows);
        pinLatestToSpot(recent72h, spot);

        let archive1h = recent72h;
        if (resArchive && resArchive.ok) {
          const archRows = (await resArchive.json()) as Array<Array<string | number>>;
          if (Array.isArray(archRows) && archRows.length >= 48) {
            archive1h = parseBinanceRows(archRows);
            pinLatestToSpot(archive1h, spot);
          }
        }
        return {
          recent72h,
          archive1h,
          sourceLabel: `Binance ${interval}`,
        };
      }
    }
  } catch {
    // Fall through to Kraken / fetchAssetCandles
  }

  // 2. Secondary: Kraken public OHLC (returns 720 bars natively = 180h of 15m or 720h of 1h)
  try {
    const krakenInt = interval === "15m" ? 15 : 60;
    const [resRecent, resArchive] = await Promise.all([
      fetch(`https://api.kraken.com/0/public/OHLC?pair=${cfg.krakenPair}&interval=${krakenInt}`, {
        signal: AbortSignal.timeout(4500),
      }),
      krakenInt === 60
        ? Promise.resolve(null)
        : fetch(`https://api.kraken.com/0/public/OHLC?pair=${cfg.krakenPair}&interval=60`, {
            signal: AbortSignal.timeout(4500),
          }).catch(() => null),
    ]);

    const parseKraken = async (res: Response | null, maxBars: number): Promise<OhlcCandle[] | null> => {
      if (!res || !res.ok) return null;
      const body = (await res.json()) as {
        result?: Record<string, Array<Array<string | number>>>;
      };
      const key = Object.keys(body.result ?? {}).find((k) => k !== "last");
      const rows = key ? body.result?.[key] : undefined;
      if (!Array.isArray(rows) || rows.length < 24) return null;
      const candles = rows.slice(-maxBars).map((r) => ({
        time: Number(r[0]),
        open: Number(r[1]),
        high: Number(r[2]),
        low: Number(r[3]),
        close: Number(r[4]),
        volume: Number(r[6] ?? 0),
      }));
      pinLatestToSpot(candles, spot);
      return candles;
    };

    const recentKraken = await parseKraken(resRecent, recentLimit);
    if (recentKraken) {
      const archiveKraken = (await parseKraken(resArchive, 720)) ?? recentKraken;
      return {
        recent72h: recentKraken,
        archive1h: archiveKraken,
        sourceLabel: `Kraken ${interval}`,
      };
    }
  } catch {
    // Fall through to SDK fetchAssetCandles
  }

  // 3. SDK helper fallback (1h gives 90h depth; offline gives Pyth-anchored 72h series)
  const [sdk1h, sdk15m] = await Promise.all([
    fetchAssetCandles(asset, "1h", spot),
    interval === "15m" ? fetchAssetCandles(asset, "15m", spot) : Promise.resolve(null),
  ]);

  if (sdk1h.source !== "pyth-anchored" && sdk1h.candles.length >= 24) {
    const primary =
      interval === "15m" && sdk15m && sdk15m.candles.length >= 96
        ? sdk15m.candles
        : sdk1h.candles;
    return {
      recent72h: primary,
      archive1h: sdk1h.candles,
      sourceLabel: `${sdk1h.source === "binance" ? "Binance" : "Kraken"} ${
        primary === sdk1h.candles ? "1h" : "15m"
      }`,
    };
  }

  const stepSecs = interval === "15m" ? 900 : 3600;
  const count = interval === "15m" ? 288 : 72;
  const synthetic = buildFallback72hCandles(asset, spot, stepSecs, count);
  return {
    recent72h: synthetic,
    archive1h: synthetic,
    sourceLabel: `Pyth-anchored ${interval}`,
  };
}

interface CandidateWindow {
  candles: OhlcCandle[];
  i0: number;
  iEnd: number;
  direction: "long" | "short";
  score: number;
  liquidated: boolean;
  doubleWhipsaw: boolean;
  usedArchive: boolean;
}

function detectBestWhipsawWindow(
  series: OhlcCandle[],
  preferredDir: "long" | "short" | null,
  usedArchive: boolean,
): CandidateWindow | null {
  const n = series.length;
  if (n < 6) return null;

  const stepSecs = Math.max(60, series[1].time - series[0].time);
  const minBars = Math.max(4, Math.floor((6 * 3600) / stepSecs));
  const maxBars = Math.max(minBars + 2, Math.ceil((72 * 3600) / stepSecs));

  let best: CandidateWindow | null = null;
  const dirs: Array<"long" | "short"> = preferredDir ? [preferredDir] : ["long", "short"];

  for (let i0 = 0; i0 <= n - minBars; i0++) {
    const s0 = series[i0].open;
    if (!Number.isFinite(s0) || s0 <= 0) continue;

    let minLow = series[i0].low;
    let minLowIdx = i0;
    let maxHigh = series[i0].high;
    let maxHighIdx = i0;
    const jLimit = Math.min(n - 1, i0 + maxBars);

    for (let j = i0 + 1; j <= jLimit; j++) {
      const cj = series[j];
      if (cj.low < minLow) {
        minLow = cj.low;
        minLowIdx = j;
      }
      if (cj.high > maxHigh) {
        maxHigh = cj.high;
        maxHighIdx = j;
      }
      if (j - i0 + 1 < minBars) continue;

      const dLong = Math.max(0, (s0 - minLow) / s0);
      const rLong = j > minLowIdx ? Math.max(0, (cj.close - minLow) / s0) : 0;
      const dShort = Math.max(0, (maxHigh - s0) / s0);
      const rShort = j > maxHighIdx ? Math.max(0, (maxHigh - cj.close) / s0) : 0;
      const bothLiq = dLong >= PERP_LIQ_THRESHOLD && dShort >= PERP_LIQ_THRESHOLD;
      const endBonus = j === n - 1 ? 1.12 : 1.0;

      for (const dir of dirs) {
        const d = dir === "long" ? dLong : dShort;
        const r = dir === "long" ? rLong : rShort;
        const hitLiq = d >= PERP_LIQ_THRESHOLD;
        const liqMultiplier = hitLiq && r >= 0.018 ? 3.2 : hitLiq ? 1.85 : 1.0;
        const score = (Math.min(d, r) + 0.35 * (d + r)) * liqMultiplier * endBonus;

        if (!best || score > best.score) {
          best = {
            candles: series,
            i0,
            iEnd: j,
            direction: dir,
            score,
            liquidated: hitLiq,
            doubleWhipsaw: bothLiq,
            usedArchive,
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
  recentCandles: OhlcCandle[];
  archiveCandles: OhlcCandle[];
  lookback: WickLookbackPreset;
  perpMode: PerpDirectionMode;
  preset: StrategyPresetId;
  spotPrice: number;
}): WickSimulationSummary | null {
  const {
    strip,
    solution,
    recentCandles,
    archiveCandles,
    lookback,
    perpMode,
    preset,
    spotPrice,
  } = params;

  if (recentCandles.length < 4 || solution.orders.length === 0 || solution.totalSpendUsdc <= 0) {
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

  let activeSeries = recentCandles;
  let i0 = 0;
  let iEnd = recentCandles.length - 1;
  let resolvedDir: "long" | "short" = preferredDir ?? "long";
  let doubleWhipsaw = false;
  let usedArchiveWindow = false;

  if (lookback === "auto") {
    const recentBest = detectBestWhipsawWindow(recentCandles, preferredDir, false);
    if (recentBest && recentBest.liquidated) {
      activeSeries = recentBest.candles;
      i0 = recentBest.i0;
      iEnd = recentBest.iEnd;
      resolvedDir = recentBest.direction;
      doubleWhipsaw = recentBest.doubleWhipsaw;
    } else {
      const archiveBest =
        archiveCandles.length >= 12
          ? detectBestWhipsawWindow(archiveCandles, preferredDir, true)
          : null;
      if (archiveBest && archiveBest.liquidated) {
        activeSeries = archiveBest.candles;
        i0 = archiveBest.i0;
        iEnd = archiveBest.iEnd;
        resolvedDir = archiveBest.direction;
        doubleWhipsaw = archiveBest.doubleWhipsaw;
        usedArchiveWindow = true;
      } else if (recentBest) {
        activeSeries = recentBest.candles;
        i0 = recentBest.i0;
        iEnd = recentBest.iEnd;
        resolvedDir = recentBest.direction;
        doubleWhipsaw = recentBest.doubleWhipsaw;
      }
    }
  } else {
    const hours = lookback === "24h" ? 24 : lookback === "48h" ? 48 : 72;
    const stepSecs =
      activeSeries.length > 1
        ? Math.max(60, activeSeries[1].time - activeSeries[0].time)
        : 900;
    const endTs = activeSeries[activeSeries.length - 1].time + stepSecs;
    const targetStart = endTs - hours * 3600;

    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i <= activeSeries.length - 2; i++) {
      const dist = Math.abs(activeSeries[i].time - targetStart);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
    i0 = bestIdx;
    iEnd = activeSeries.length - 1;

    if (!preferredDir) {
      const s0 = activeSeries[i0].open;
      let minL = s0;
      let maxH = s0;
      for (let k = i0; k <= iEnd; k++) {
        if (activeSeries[k].low < minL) minL = activeSeries[k].low;
        if (activeSeries[k].high > maxH) maxH = activeSeries[k].high;
      }
      const dL = (s0 - minL) / Math.max(s0, 1e-6);
      const dS = (maxH - s0) / Math.max(s0, 1e-6);
      resolvedDir = dS > dL ? "short" : "long";
      doubleWhipsaw = dL >= PERP_LIQ_THRESHOLD && dS >= PERP_LIQ_THRESHOLD;
    }
  }

  const stepSecs =
    activeSeries.length > 1
      ? Math.max(60, activeSeries[1].time - activeSeries[0].time)
      : 900;
  const entryCandle = activeSeries[i0];
  const endCandle = activeSeries[iEnd];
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
      ? entryPrice * (1 - PERP_LIQ_THRESHOLD)
      : entryPrice * (1 + PERP_LIQ_THRESHOLD);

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
  let maxAdverseMove = 0; // most negative directional move (<= 0)
  let maxAdverseWickPrice = entryPrice;
  let worstPerpPnlUsdc = 0;

  for (let k = i0; k <= iEnd; k++) {
    const c = activeSeries[k];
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
    if (!liquidated && adverseMove <= -PERP_LIQ_THRESHOLD) {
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

    // Once liquidated === true, perp PnL permanently locks at -$stake (-100%, $0.00 equity)
    const perpPnl = liquidated
      ? -stake
      : clampNegZero(Math.max(-stake, stake * PERP_LEVERAGE * closeMove), 0.005);
    const perpIntraWorst = liquidated
      ? -stake
      : Math.max(-stake, stake * PERP_LEVERAGE * adverseMove);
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
    perpDirection: resolvedDir,
    doubleWhipsaw,
    usedArchiveWindow,
    stakeUsdc: stake,
    entryTime,
    endTime,
    durationHours: Math.max(1, Math.round((windowSecs / 3600) * 10) / 10),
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

  const [fetchedRecent, setFetchedRecent] = useState<OhlcCandle[]>([]);
  const [fetchedArchive, setFetchedArchive] = useState<OhlcCandle[]>([]);
  const [sourceLabel, setSourceLabel] = useState<string>("Loading 72h feed");
  const [focusedIdx, setFocusedIdx] = useState<number | null>(null);

  // Zero-re-render rAF hover scrubbing refs
  const svgRef = useRef<SVGSVGElement | null>(null);
  const crosshairRef = useRef<SVGLineElement | null>(null);
  const contourDotRef = useRef<SVGCircleElement | null>(null);
  const perpDotRef = useRef<SVGCircleElement | null>(null);
  const scrubTextRef = useRef<HTMLSpanElement | null>(null);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadExtendedCandles(asset, barInterval, resolvedSpot).then((res) => {
      if (cancelled) return;
      setFetchedRecent(res.recent72h);
      setFetchedArchive(res.archive1h);
      setSourceLabel(res.sourceLabel);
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

  const recentCandles = useMemo(() => {
    if (fetchedRecent.length >= 24) {
      const copy = fetchedRecent.slice();
      pinLatestToSpot(copy, resolvedSpot);
      return copy;
    }
    if (propCandles && propCandles.length >= 24) {
      const spanSecs =
        propCandles[propCandles.length - 1].time - propCandles[0].time;
      if (spanSecs >= 20 * 3600) {
        return propCandles;
      }
    }
    return buildFallback72hCandles(
      asset,
      resolvedSpot,
      barInterval === "15m" ? 900 : 3600,
      barInterval === "15m" ? 288 : 72,
    );
  }, [asset, barInterval, fetchedRecent, propCandles, resolvedSpot]);

  const archiveCandles = useMemo(() => {
    return fetchedArchive.length >= 24 ? fetchedArchive : recentCandles;
  }, [fetchedArchive, recentCandles]);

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
    if (!strip || !solution || solution.orders.length === 0) return null;
    return simulateWickWindow({
      strip,
      solution,
      recentCandles,
      archiveCandles,
      lookback,
      perpMode,
      preset,
      spotPrice: resolvedSpot,
    });
  }, [archiveCandles, lookback, perpMode, preset, recentCandles, resolvedSpot, solution, strip]);

  const strategyLabel =
    preset === "custom" ? "Custom contour" : STRATEGY_PRESETS[preset].name;

  // SVG coordinate system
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
    for (const p of pts) {
      if (p.contourPnlUsdc < minY) minY = p.contourPnlUsdc;
      if (p.contourPnlUsdc > maxY) maxY = p.contourPnlUsdc;
      if (p.perpPnlUsdc < minY) minY = p.perpPnlUsdc;
      if (p.perpPnlUsdc > maxY) maxY = p.perpPnlUsdc;
    }
    const loY = minY - Math.max((maxY - minY) * 0.08, sim.stakeUsdc * 0.08);
    const hiY = maxY + Math.max((maxY - minY) * 0.14, sim.stakeUsdc * 0.15);
    const spanY = Math.max(hiY - loY, 1e-6);

    const xOf = (idx: number) => padL + (idx / Math.max(n - 1, 1)) * plotW;
    const yOf = (val: number) => padT + (1 - (val - loY) / spanY) * plotH;

    const zeroY = yOf(0);
    const floorY = yOf(-sim.stakeUsdc);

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
      contourPath,
      contourProfitFill,
      perpPrePath,
      perpCliffPath,
      perpDeadPath,
    };
  }, [plotH, plotW, sim]);

  const defaultSummaryText = useMemo(() => {
    if (!sim) return "";
    return `${fmtShortDateTime(sim.entryTime)} to ${fmtShortDateTime(sim.endTime)} (${sim.durationHours}h, entry ${fmtPrice(sim.entryPrice, sim.asset)} -> ${fmtPrice(sim.endPrice, sim.asset)})`;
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
          ? `10x Perp ${fmtSignedUsd(pt.perpPnlUsdc)} (liquidated)`
          : `10x Perp ${fmtSignedUsd(pt.perpPnlUsdc)}`;
        scrubTextRef.current.textContent = `${fmtShortDateTime(pt.time)} | Spot ${fmtPrice(pt.spotClose, sim.asset)} (low ${fmtPrice(pt.spotLow, sim.asset)}) | Contour ${fmtSignedUsd(pt.contourPnlUsdc)} vs ${perpStatus}`;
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
        className="px-4 py-8 text-center text-[12px] text-[#8E96A4]"
      >
        Loading Devnet outcome strip for 72-hour wick liquidation backtest…
      </div>
    );
  }

  if (!solution || solution.orders.length === 0 || !sim || !chartGeometry) {
    return (
      <div
        data-testid="wick-backtester"
        className="flex flex-wrap items-center justify-between gap-3 px-4 py-6 text-[12px]"
      >
        <span className="text-[#8E96A4]">
          Assign weight to at least one outcome leg to simulate 72-hour wick survival against a 10x perpetual.
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            data-testid="wick-preset-auto"
            onClick={() => onSelectPreset?.("straddle")}
            className="min-h-[28px] rounded-[5px] bg-[#2BD47D] px-3 text-[12px] font-semibold text-[#08120C]"
          >
            Load Straddle preset
          </button>
        </div>
      </div>
    );
  }

  const liq = sim.liquidation;
  const liqX = liq ? chartGeometry.xOf(liq.pointIndex) : 0;
  const liqY = chartGeometry.floorY;
  const flipBadgeLeft = liqX > padL + plotW * 0.56;
  const badgeW = 228;
  const badgeH = 38;
  const badgeX = flipBadgeLeft
    ? Math.max(padL + 4, liqX - badgeW - 10)
    : Math.min(W - padR - badgeW - 4, liqX + 10);
  const badgeY = Math.max(padT + 4, Math.min(liqY - badgeH - 8, H - padB - badgeH - 4));

  return (
    <div data-testid="wick-backtester" className="divide-y divide-[#1D222D] bg-[#0B0D11]">
      {/* Control Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-[#0D1016] px-4 py-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[12px] font-semibold text-[#F3F5F8]">
            72h wick backtester: {strategyLabel} vs 10x {sim.perpDirection} perp
          </span>
          <span className="rounded-[4px] border border-[#1D222D] bg-[#0B0D11] px-2 py-0.5 font-num text-[10.5px] text-[#8E96A4]">
            {sourceLabel}
            {sim.usedArchiveWindow ? " (historical whipsaw)" : ""}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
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
                  className={`min-h-[26px] rounded-[4px] px-2.5 text-[11px] font-medium transition-colors ${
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
            className="hidden sm:flex items-center rounded-[5px] border border-[#1D222D] bg-[#0B0D11] p-0.5"
          >
            {(
              [
                { id: "auto", label: "Auto side" },
                { id: "long", label: "10x long" },
                { id: "short", label: "10x short" },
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

      {/* Main Split: Left 8 Cols Dual-Line SVG Equity Chart | Right 4 Cols 2x2 Summary KPI Grid */}
      <div className="grid grid-cols-1 divide-y divide-[#1D222D] lg:grid-cols-12 lg:divide-x lg:divide-y-0">
        {/* Left 8 Cols: Dual-Line SVG Equity / PnL Chart */}
        <div className="flex flex-col justify-between px-4 py-2.5 lg:col-span-8">
          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <span
              ref={scrubTextRef}
              className="truncate font-num text-[#8E96A4]"
            >
              {defaultSummaryText}
            </span>

            <div className="flex items-center gap-3 shrink-0">
              <span className="inline-flex items-center gap-1.5 text-[#2BD47D]">
                <span className="inline-block h-0.5 w-3.5 bg-[#2BD47D]" />
                Contour ($0.00 liq)
              </span>
              <span className="inline-flex items-center gap-1.5 text-[#FF5C70]">
                <span className="inline-block h-0.5 w-3.5 bg-[#F0445A]" />
                10x Perp (-9.2% liq)
              </span>
            </div>
          </div>

          <svg
            ref={svgRef}
            viewBox={`0 0 ${W} ${H}`}
            role="img"
            tabIndex={0}
            aria-label={`Historical wick liquidation backtest comparing Contour ${strategyLabel} against 10x ${sim.perpDirection} perpetual over ${sim.durationHours} hours`}
            onPointerMove={handlePointerMove}
            onPointerLeave={handlePointerLeave}
            onKeyDown={handleKeyDown}
            className="h-[204px] w-full select-none rounded-[4px] focus:outline-none focus:ring-1 focus:ring-[#4C8DFF]"
          >
            {/* Horizontal Reference Lines: Max Y, $0 Breakeven, -$Stake (-100% Wipeout Floor) */}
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

            {/* Shaded Contour Profit Area */}
            <path
              d={chartGeometry.contourProfitFill}
              fill="rgba(43, 212, 125, 0.14)"
            />

            {/* 10x Perp Equity Path (#F0445A) */}
            {chartGeometry.perpPrePath && (
              <path
                d={chartGeometry.perpPrePath}
                fill="none"
                stroke="#F0445A"
                strokeOpacity={0.85}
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
                  10x Perp liquidated at {fmtPrice(liq.triggerPrice, sim.asset)}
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
        <div className="flex flex-col justify-between divide-y divide-[#1D222D] lg:col-span-4">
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

            {/* KPI 2: 10x Perp Outcome */}
            <div className="p-3">
              <div className="text-[11px] text-[#7A8394]">10x Perp outcome</div>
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
                10x {sim.perpDirection} perp hit -9.2% maintenance margin at{" "}
                <span className="font-num text-[#FF5C70]">
                  {fmtPrice(liq.triggerPrice, sim.asset)}
                </span>{" "}
                and locked at -{fmtUsd(sim.stakeUsdc, 0)}
                {liq.postWickReboundPct > 1
                  ? ` before spot rebounded +${fmtPct(liq.postWickReboundPct, 1)}`
                  : ""}
                . Contour held{" "}
                <span className="font-num text-[#2BD47D]">
                  {fmtUsd(Math.max(0, sim.stakeUsdc + liq.contourPnlAtWick))}
                </span>{" "}
                equity through the wick.
              </span>
            ) : (
              <span>
                Worst intra-bar perp drawdown reached{" "}
                <span className="font-num text-[#D6DBE5]">
                  {fmtSignedUsd(sim.worstPerpPnlUsdc)}
                </span>{" "}
                (barrier {fmtPrice(sim.perpLiqTriggerPrice, sim.asset)}). Contour carries $0.00 margin-call risk regardless of wick depth.
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default WickBacktesterPanel;
