import type { SwapDirection } from "@pm-amm/sdk";
import { sumProbabilities, groupDriftPct, capitalPhi, phiInv } from "@pm-amm/sdk/math";
import { USDC_MICRO } from "./constants";
import {
  doesLegResolveYesAtPrice,
  type ContourStrip,
  type StripLegDescriptor,
} from "./contour-strips";
import {
  computeStripImpliedVol,
  marketState,
  minOutput,
  pmAmmBase,
  quoteSwap,
  quoteSwapMemoized,
  type SwapQuote,
} from "./pm-amm-helpers";

const SECONDS_PER_YEAR = 365.25 * 86400;
const Z_CLAMP = 5.9;
const EXIT_FEE_MULT = 0.98; // 200 bps pm-AMM USDC exit fee

export type StrategyPresetId =
  | "straddle"
  | "condor"
  | "bull_turbo"
  | "crash_shield"
  | "custom";

export interface LegAllocationInput {
  legIndex: number;
  weight: number; // 0..100
  side: "yes" | "no";
}

export interface StrategyPreset {
  id: StrategyPresetId;
  name: string;
  shortName: string;
  tagline: string;
  perpComparison: string;
  perpDirection: "long" | "short";
  allocations: LegAllocationInput[];
}

export const STRATEGY_PRESETS: Record<Exclude<StrategyPresetId, "custom">, StrategyPreset> = {
  straddle: {
    id: "straddle",
    name: "Breakout Straddle",
    shortName: "Straddle",
    tagline: "Profit from a sharp move in either direction without wick liquidations.",
    perpComparison: "10x Perp longs & shorts both liquidate on whipsaws; Straddle wins both tails.",
    perpDirection: "long",
    allocations: [
      { legIndex: 0, weight: 50, side: "yes" },
      { legIndex: 1, weight: 0, side: "yes" },
      { legIndex: 2, weight: 0, side: "yes" },
      { legIndex: 3, weight: 50, side: "yes" },
    ],
  },
  condor: {
    id: "condor",
    name: "Range Condor",
    shortName: "Condor",
    tagline: "Harvest yield when price chops inside the range while perp traders bleed funding.",
    perpComparison: "Sideways chop drains perp funding fees; Condor collects steady range payout.",
    perpDirection: "long",
    allocations: [
      { legIndex: 0, weight: 0, side: "yes" },
      { legIndex: 1, weight: 50, side: "yes" },
      { legIndex: 2, weight: 50, side: "yes" },
      { legIndex: 3, weight: 0, side: "yes" },
    ],
  },
  bull_turbo: {
    id: "bull_turbo",
    name: "Zero-Liq Bull Turbo",
    shortName: "Bull turbo",
    tagline: "Convex leveraged upside with strict capped downside and zero wick liquidation.",
    perpComparison: "10x Long Perp wipes out on a -9.2% wick even if price rebounds; Bull Turbo never liquidates.",
    perpDirection: "long",
    allocations: [
      { legIndex: 0, weight: 0, side: "yes" },
      { legIndex: 1, weight: 0, side: "yes" },
      { legIndex: 2, weight: 35, side: "yes" },
      { legIndex: 3, weight: 65, side: "yes" },
    ],
  },
  crash_shield: {
    id: "crash_shield",
    name: "Tail Crash Shield",
    shortName: "Crash shield",
    tagline: "Asymmetric crash convexity against liquidation cascades; hedges spot & perp longs.",
    perpComparison: "10x Short Perp gets squeezed out on a +9.2% spike; Crash Shield caps risk at stake.",
    perpDirection: "short",
    allocations: [
      { legIndex: 0, weight: 75, side: "yes" },
      { legIndex: 1, weight: 25, side: "yes" },
      { legIndex: 2, weight: 0, side: "yes" },
      { legIndex: 3, weight: 0, side: "yes" },
    ],
  },
};

export function getPresetAllocations(
  strip: ContourStrip,
  preset: Exclude<StrategyPresetId, "custom">,
): LegAllocationInput[] {
  const n = strip.legs.length;
  const base: LegAllocationInput[] = strip.legs.map((l) => ({
    legIndex: l.index,
    weight: 0,
    side: "yes",
  }));

  if (strip.kind === "strike_ladder" && n === 4) {
    const hasTwoDownTwoUp =
      strip.legs[0].rule.op === "lt" &&
      strip.legs[1].rule.op === "lt" &&
      strip.legs[2].rule.op === "gt" &&
      strip.legs[3].rule.op === "gt";

    if (hasTwoDownTwoUp) {
      if (preset === "straddle") {
        base[1] = { legIndex: 1, weight: 50, side: "yes" };
        base[2] = { legIndex: 2, weight: 50, side: "yes" };
      } else if (preset === "condor") {
        base[1] = { legIndex: 1, weight: 50, side: "no" };
        base[2] = { legIndex: 2, weight: 50, side: "no" };
      } else if (preset === "bull_turbo") {
        base[2] = { legIndex: 2, weight: 45, side: "yes" };
        base[3] = { legIndex: 3, weight: 55, side: "yes" };
      } else if (preset === "crash_shield") {
        base[0] = { legIndex: 0, weight: 55, side: "yes" };
        base[1] = { legIndex: 1, weight: 45, side: "yes" };
      }
      return base;
    }

    if (preset === "straddle") {
      base[0] = { legIndex: 0, weight: 50, side: "yes" };
      base[2] = { legIndex: 2, weight: 50, side: "yes" };
    } else if (preset === "condor") {
      base[0] = { legIndex: 0, weight: 50, side: "no" };
      base[2] = { legIndex: 2, weight: 50, side: "no" };
    } else if (preset === "bull_turbo") {
      base[2] = { legIndex: 2, weight: 45, side: "yes" };
      base[3] = { legIndex: 3, weight: 55, side: "yes" };
    } else if (preset === "crash_shield") {
      base[0] = { legIndex: 0, weight: 65, side: "yes" };
      base[1] = { legIndex: 1, weight: 35, side: "no" };
    }
    return base;
  }

  if (n === 3) {
    if (preset === "straddle") {
      base[0] = { legIndex: 0, weight: 50, side: "yes" };
      base[2] = { legIndex: 2, weight: 50, side: "yes" };
    } else if (preset === "condor") {
      base[1] = { legIndex: 1, weight: 100, side: "yes" };
    } else if (preset === "bull_turbo") {
      base[2] = { legIndex: 2, weight: 100, side: "yes" };
    } else if (preset === "crash_shield") {
      base[0] = { legIndex: 0, weight: 100, side: "yes" };
    }
    return base;
  }

  return STRATEGY_PRESETS[preset].allocations.slice(0, n);
}

export interface QuotedLegOrder {
  legIndex: number;
  leg: StripLegDescriptor;
  side: "yes" | "no";
  direction: SwapDirection;
  weightPct: number;
  spendUsdc: number;
  spendRaw: number;
  expectedTokens: number;
  expectedTokensRaw: number;
  minOutRaw: number;
  feeUsdc: number;
  entryPrice: number;
  quote: SwapQuote;
}

export interface BucketPayoffOutcome {
  bucketIndex: number;
  label: string;
  shortLabel: string;
  grossPayoutUsdc: number;
  netPnlUsdc: number;
  roiPct: number;
  multiple: number;
}

export interface PayoffCurvePoint {
  price: number;
  pctFromSpot: number;
  bucketIndex: number;
  contourPnlUsdc: number;
  contourPayoutUsdc: number;
  mtmNowPnlUsdc: number;
  mtmHalfwayPnlUsdc: number;
  perp10xPnlUsdc: number;
  perpLiquidated: boolean;
}

export interface ScenarioPreview {
  id: "down" | "flat" | "up";
  label: string;
  movePct: number;
  targetPrice: number;
  contourPnlUsdc: number;
  contourRoiPct: number;
  mtmNowPnlUsdc: number;
  perp10xPnlUsdc: number;
  perpLiquidated: boolean;
}

export interface StrategyAnalytics {
  impliedVol: number;
  popExpiryPct: number;
  evUsdc: number;
  netDeltaPerPct: number;
  netGamma: number;
  netThetaPerDay: number;
  netVegaPerPct: number;
  breakevenPrices: number[];
  perpWickLiqProbPct: number;
  scenarios: ScenarioPreview[];
}

export interface PayoffHeatmapGrid {
  rows: number;
  cols: number;
  prices: number[]; // ascending bottom -> top
  timeFracs: number[]; // 0 (Now) -> 1 (Expiry)
  remainingSecsCols: number[];
  gridPnl: number[][]; // [row][col]
  minPnl: number;
  maxPnl: number;
}

export interface ContourSolution {
  totalSpendUsdc: number;
  totalFeeUsdc: number;
  orders: QuotedLegOrder[];
  bucketOutcomes: BucketPayoffOutcome[];
  curve: PayoffCurvePoint[];
  maxPayoutUsdc: number;
  maxNetPnlUsdc: number;
  peakMultiple: number;
  minPayoutUsdc: number;
  maxLossUsdc: number;
  profitableBuckets: number[];
  breakevenSummary: string;
  impliedEffectiveLeverage: number;
  canFitSingleAtomicTx: boolean;
  impliedVol: number;
  analytics: StrategyAnalytics;
}

function evalPayoutAtPrice(
  strip: ContourStrip,
  orders: QuotedLegOrder[],
  price: number,
): number {
  let payout = 0;
  for (const ord of orders) {
    const legYesWins = doesLegResolveYesAtPrice(ord.leg, price, strip);
    if (ord.side === "yes" && legYesWins) {
      payout += ord.expectedTokens;
    } else if (ord.side === "no" && !legYesWins) {
      payout += ord.expectedTokens;
    }
  }
  return payout;
}

function bsDigitalProb(
  leg: StripLegDescriptor,
  spot: number,
  tauYears: number,
  sigma: number,
  strip: ContourStrip,
): number {
  if (leg.rule.op === "categorical") {
    return Math.max(0.01, Math.min(0.99, leg.state.price));
  }
  const safeTau = Math.max(tauYears, 1e-6);
  const volSqrtT = Math.max(sigma * Math.sqrt(safeTau), 1e-4);
  const d2 = (k: number) =>
    (Math.log(Math.max(spot, 1e-6) / Math.max(k, 1e-6)) - 0.5 * sigma * sigma * safeTau) /
    volSqrtT;

  if (leg.rule.op === "lt" && leg.rule.high != null) {
    return Math.max(1e-4, Math.min(0.9999, capitalPhi(-d2(leg.rule.high))));
  }
  if (leg.rule.op === "gt" && leg.rule.low != null) {
    return Math.max(1e-4, Math.min(0.9999, capitalPhi(d2(leg.rule.low))));
  }
  if (leg.rule.op === "range" && leg.rule.low != null && leg.rule.high != null) {
    return Math.max(1e-4, Math.min(0.9999, capitalPhi(d2(leg.rule.low)) - capitalPhi(d2(leg.rule.high))));
  }
  // Fallback for exhaustive groups without explicit low/high
  const th = strip.thresholds;
  const lo = leg.index === 0 ? null : th[leg.index - 1] ?? null;
  const hi = leg.index >= th.length ? null : th[leg.index] ?? null;
  const pHi = hi != null ? capitalPhi(-d2(hi)) : 1;
  const pLo = lo != null ? capitalPhi(-d2(lo)) : 0;
  return Math.max(1e-4, Math.min(0.9999, pHi - pLo));
}

interface EarlyExitLegCache {
  ord: QuotedLegOrder;
  lZeroUsdc: number;
  probitOffset0: number;
}

function prepareEarlyExitCache(
  strip: ContourStrip,
  orders: QuotedLegOrder[],
  spot0: number,
  nowTs: number,
  sigma: number,
): { items: EarlyExitLegCache[]; tau0Years: number; rem0Secs: number } {
  const rem0Secs = Math.max(strip.endTs - nowTs, 60);
  const tau0Years = rem0Secs / SECONDS_PER_YEAR;
  const items = orders.map((ord) => {
    const pAfter = Math.max(1e-4, Math.min(0.9999, ord.quote.priceAfter));
    const pBs0 = bsDigitalProb(ord.leg, spot0, tau0Years, sigma, strip);
    const probitOffset0 = phiInv(pAfter) - phiInv(pBs0);
    return {
      ord,
      lZeroUsdc: ord.leg.state.lZero / USDC_MICRO,
      probitOffset0,
    };
  });
  return { items, tau0Years, rem0Secs };
}

/**
 * Exact closed-form dynamic pm-AMM early-exit PnL at counterfactual spot S and timestamp evalTs:
 * - Anchors smoothly to post-entry on-chain AMM probability at (spot0, nowTs)
 * - Scales effective depth via L_eff(t) = L_0 * sqrt(T - t)
 * - Applies sell-side curve impact (clamped ±5.9) and 200 bps USDC exit fee
 * Zero inner bisection — executes in O(N) microseconds!
 */
export function evalEarlyExitPnl(
  strip: ContourStrip,
  orders: QuotedLegOrder[],
  totalSpendUsdc: number,
  spot: number,
  evalTs: number,
  spot0: number,
  nowTs: number,
  sigma: number,
  cache?: { items: EarlyExitLegCache[]; tau0Years: number; rem0Secs: number },
): number {
  if (orders.length === 0 || totalSpendUsdc <= 0) return 0;
  const remSecs = Math.max(strip.endTs - evalTs, 0);
  if (remSecs <= 1) {
    return evalPayoutAtPrice(strip, orders, spot) - totalSpendUsdc;
  }

  const c = cache ?? prepareEarlyExitCache(strip, orders, spot0, nowTs, sigma);
  const tauYears = remSecs / SECONDS_PER_YEAR;
  const decayFactor = Math.sqrt(Math.min(1, tauYears / Math.max(c.tau0Years, 1e-8)));
  let totalProceeds = 0;

  for (let i = 0; i < c.items.length; i++) {
    const item = c.items[i];
    const pBs = bsDigitalProb(item.ord.leg, spot, tauYears, sigma, strip);
    const u = Math.max(-Z_CLAMP, Math.min(Z_CLAMP, phiInv(pBs) + item.probitOffset0 * decayFactor));
    const lEffUsdc = item.lZeroUsdc * Math.sqrt(Math.max(remSecs, 1));
    if (lEffUsdc <= 1e-6) continue;

    const q = item.ord.expectedTokens;
    let gross = 0;
    if (item.ord.side === "yes") {
      const zNew = Math.max(-Z_CLAMP, Math.min(Z_CLAMP, u - q / lEffUsdc));
      gross = lEffUsdc * (pmAmmBase(u) - pmAmmBase(zNew));
    } else {
      const zNew = Math.max(-Z_CLAMP, Math.min(Z_CLAMP, u + q / lEffUsdc));
      gross = lEffUsdc * (pmAmmBase(u) - u - (pmAmmBase(zNew) - zNew));
    }
    totalProceeds += EXIT_FEE_MULT * Math.max(gross, 0);
  }

  return totalProceeds - totalSpendUsdc;
}

/** Brownian Reflection Principle exact intra-expiry 10x perp wick-liquidation probability (%). */
export function computePerpWickLiqProbPct(
  sigma: number,
  remainingSecs: number,
  perpDirection: "long" | "short",
): number {
  const tau = Math.max(remainingSecs, 60) / SECONDS_PER_YEAR;
  const sSqrtT = Math.max(sigma * Math.sqrt(tau), 1e-4);
  const nu = -0.5 * sigma * sigma;
  const barrierMove = perpDirection === "long" ? 1 - 0.092 : 1 + 0.092;
  const b = Math.log(barrierMove);

  let prob: number;
  if (perpDirection === "long") {
    // P(inf S_u <= S_liq) with b < 0
    const expTerm = Math.exp(Math.min(40, (2 * nu * b) / (sigma * sigma)));
    prob = capitalPhi((b - nu * tau) / sSqrtT) + expTerm * capitalPhi((b + nu * tau) / sSqrtT);
  } else {
    // P(sup S_u >= S_liq) with b > 0
    const expTerm = Math.exp(Math.min(40, (2 * nu * b) / (sigma * sigma)));
    prob = capitalPhi((-b + nu * tau) / sSqrtT) + expTerm * capitalPhi((-b - nu * tau) / sSqrtT);
  }
  return Math.max(0, Math.min(99.9, prob * 100));
}

export function computeStrategyAnalytics(
  strip: ContourStrip,
  orders: QuotedLegOrder[],
  totalSpendUsdc: number,
  curve: PayoffCurvePoint[],
  spot0: number,
  nowTs: number,
  sigma: number,
  perpDirection: "long" | "short",
  exitCache?: { items: EarlyExitLegCache[]; tau0Years: number; rem0Secs: number },
): StrategyAnalytics {
  const remSecs = Math.max(strip.endTs - nowTs, 60);
  const tauYears = remSecs / SECONDS_PER_YEAR;
  const volSqrtT = Math.max(sigma * Math.sqrt(tauYears), 1e-4);

  // 1. Exact terminal PoP% & EV via sorted threshold intervals
  const sortedTh = [...strip.thresholds].filter((t) => Number.isFinite(t) && t > 0).sort((a, b) => a - b);
  const bounds = [0, ...sortedTh, Infinity];
  const cdfAt = (k: number) => {
    if (k <= 0) return 0;
    if (!Number.isFinite(k)) return 1;
    const d2 = (Math.log(spot0 / k) - 0.5 * sigma * sigma * tauYears) / volSqrtT;
    return capitalPhi(-d2);
  };

  let popExpiry = 0;
  let evUsdc = 0;
  for (let j = 0; j < bounds.length - 1; j++) {
    const lo = bounds[j];
    const hi = bounds[j + 1];
    const prob = Math.max(0, cdfAt(hi) - cdfAt(lo));
    const midPrice =
      lo === 0
        ? (Number.isFinite(hi) ? hi * 0.92 : spot0 * 0.85)
        : !Number.isFinite(hi)
          ? lo * 1.08
          : (lo + hi) * 0.5;
    const pnl = evalPayoutAtPrice(strip, orders, midPrice) - totalSpendUsdc;
    if (pnl > 0.005) popExpiry += prob;
    evUsdc += prob * pnl;
  }

  // 2. Exact breakeven price crossings along the curve
  const breakevenPrices: number[] = [];
  for (let i = 0; i < curve.length - 1; i++) {
    const a = curve[i];
    const b = curve[i + 1];
    if (
      (a.contourPnlUsdc <= 0 && b.contourPnlUsdc > 0) ||
      (a.contourPnlUsdc > 0 && b.contourPnlUsdc <= 0)
    ) {
      const denom = b.contourPnlUsdc - a.contourPnlUsdc;
      const frac = Math.abs(denom) > 1e-9 ? -a.contourPnlUsdc / denom : 0.5;
      const pBe = a.price + frac * (b.price - a.price);
      if (
        breakevenPrices.length === 0 ||
        Math.abs(pBe - breakevenPrices[breakevenPrices.length - 1]) / Math.max(spot0, 1e-6) > 0.005
      ) {
        breakevenPrices.push(pBe);
      }
    }
  }

  // 3. Central finite-difference realizable pm-AMM Greeks
  const evalT = nowTs + Math.min(remSecs * 0.05, 1800);
  const hPct = 0.01;
  const sUp = spot0 * (1 + hPct);
  const sDn = spot0 * (1 - hPct);
  const p0 = evalEarlyExitPnl(strip, orders, totalSpendUsdc, spot0, evalT, spot0, nowTs, sigma, exitCache);
  const pUp = evalEarlyExitPnl(strip, orders, totalSpendUsdc, sUp, evalT, spot0, nowTs, sigma, exitCache);
  const pDn = evalEarlyExitPnl(strip, orders, totalSpendUsdc, sDn, evalT, spot0, nowTs, sigma, exitCache);

  const netDeltaPerPct = (pUp - pDn) / 2;
  const netGamma = pUp - 2 * p0 + pDn; // convexity per +-1% move ($)

  const dtSecs = remSecs > 86400 ? 86400 : Math.max(remSecs * 0.25, 300);
  const pLater = evalEarlyExitPnl(
    strip,
    orders,
    totalSpendUsdc,
    spot0,
    Math.min(evalT + dtSecs, strip.endTs - 1),
    spot0,
    nowTs,
    sigma,
    exitCache,
  );
  const netThetaPerDay = (pLater - p0) * (86400 / Math.max(dtSecs, 60));

  const pVolUp = evalEarlyExitPnl(strip, orders, totalSpendUsdc, spot0, evalT, spot0, nowTs, sigma + 0.01);
  const pVolDn = evalEarlyExitPnl(
    strip,
    orders,
    totalSpendUsdc,
    spot0,
    evalT,
    spot0,
    nowTs,
    Math.max(0.05, sigma - 0.01),
  );
  const netVegaPerPct = (pVolUp - pVolDn) / 2;

  // 4. Brownian Reflection 10x Perp intra-expiry wick-liquidation probability
  const perpWickLiqProbPct = computePerpWickLiqProbPct(sigma, remSecs, perpDirection);

  // 5. Three plain-English Live Scenario Cards (-K%, Flat, +K%)
  const movePct = Math.max(Number((strip.halfSpanPct * 1.4).toFixed(1)), 4.0);
  const makeScenario = (id: "down" | "flat" | "up", pct: number, label: string): ScenarioPreview => {
    const targetPrice = spot0 * (1 + pct / 100);
    const contourPnlUsdc = evalPayoutAtPrice(strip, orders, targetPrice) - totalSpendUsdc;
    const contourRoiPct = totalSpendUsdc > 0 ? (contourPnlUsdc / totalSpendUsdc) * 100 : 0;
    const mtmNowPnlUsdc = evalEarlyExitPnl(
      strip,
      orders,
      totalSpendUsdc,
      targetPrice,
      nowTs,
      spot0,
      nowTs,
      sigma,
      exitCache,
    );
    const signedMove = perpDirection === "long" ? pct / 100 : -pct / 100;
    const perpLiquidated = signedMove <= -0.092;
    const perp10xPnlUsdc = perpLiquidated ? -totalSpendUsdc : totalSpendUsdc * 10 * signedMove;
    return {
      id,
      label,
      movePct: pct,
      targetPrice,
      contourPnlUsdc,
      contourRoiPct,
      mtmNowPnlUsdc,
      perp10xPnlUsdc,
      perpLiquidated,
    };
  };

  const scenarios: ScenarioPreview[] = [
    makeScenario("down", -movePct, `If ${strip.asset} drops -${movePct}%`),
    makeScenario("flat", 0, `If ${strip.asset} stays flat`),
    makeScenario("up", movePct, `If ${strip.asset} rallies +${movePct}%`),
  ];

  return {
    impliedVol: sigma,
    popExpiryPct: popExpiry * 100,
    evUsdc,
    netDeltaPerPct,
    netGamma,
    netThetaPerDay,
    netVegaPerPct,
    breakevenPrices,
    perpWickLiqProbPct,
    scenarios,
  };
}

/**
 * Compute 2D (Price x Time-to-Expiry) Early-Exit Mark-to-Market PnL Heatmap.
 * Columns progress from Now (t = nowTs) -> Expiry (t = endTs); final column is exact 0%-fee settlement.
 */
export function computePayoffHeatmapGrid(
  strip: ContourStrip,
  solution: ContourSolution,
  spotPrice: number,
  rows = 24,
  cols = 18,
  nowTs = Math.floor(Date.now() / 1000),
): PayoffHeatmapGrid {
  const refSpot = spotPrice > 0 ? spotPrice : strip.anchorPrice;
  const minThreshold = strip.thresholds.length ? Math.min(...strip.thresholds) : refSpot * 0.88;
  const maxThreshold = strip.thresholds.length ? Math.max(...strip.thresholds) : refSpot * 1.12;
  const minPrice = Math.min(minThreshold * 0.92, refSpot * 0.86);
  const maxPrice = Math.max(maxThreshold * 1.08, refSpot * 1.14);

  const prices: number[] = [];
  for (let r = 0; r < rows; r++) {
    prices.push(minPrice + ((maxPrice - minPrice) * r) / Math.max(rows - 1, 1));
  }

  const totalRem = Math.max(strip.endTs - nowTs, 60);
  const timeFracs: number[] = [];
  const remainingSecsCols: number[] = [];
  for (let c = 0; c < cols; c++) {
    const f = c / Math.max(cols - 1, 1);
    timeFracs.push(f);
    remainingSecsCols.push(Math.max(0, Math.round(totalRem * (1 - f))));
  }

  const exitCache = prepareEarlyExitCache(strip, solution.orders, refSpot, nowTs, solution.impliedVol);
  const gridPnl: number[][] = [];
  let minPnl = 0;
  let maxPnl = 0;

  for (let r = 0; r < rows; r++) {
    const p = prices[r];
    const rowArr: number[] = [];
    for (let c = 0; c < cols; c++) {
      const evalTs = c === cols - 1 ? strip.endTs : nowTs + Math.floor(totalRem * timeFracs[c]);
      const pnl = evalEarlyExitPnl(
        strip,
        solution.orders,
        solution.totalSpendUsdc,
        p,
        evalTs,
        refSpot,
        nowTs,
        solution.impliedVol,
        exitCache,
      );
      if (pnl < minPnl) minPnl = pnl;
      if (pnl > maxPnl) maxPnl = pnl;
      rowArr.push(pnl);
    }
    gridPnl.push(rowArr);
  }

  return { rows, cols, prices, timeFracs, remainingSecsCols, gridPnl, minPnl, maxPnl };
}

export function solveContourStrategy(
  strip: ContourStrip,
  allocations: LegAllocationInput[],
  totalUsdc: number,
  slippageBps = 100,
  spotPrice?: number,
  perpDirection: "long" | "short" = "long",
  now?: number,
): ContourSolution {
  const nowTs = now ?? Math.floor(Date.now() / 1000);
  const active = allocations.filter((a) => a.weight > 0 && strip.legs[a.legIndex]);
  const weightSum = active.reduce((acc, a) => acc + a.weight, 0);
  const safeBudget = Math.max(totalUsdc, 0);

  const orders: QuotedLegOrder[] = [];
  let totalFeeUsdc = 0;

  if (weightSum > 0 && safeBudget > 0) {
    for (const item of active) {
      const leg = strip.legs[item.legIndex];
      if (!leg || leg.state.resolved || leg.state.expired) continue;
      const share = item.weight / weightSum;
      const spendUsdc = safeBudget * share;
      const spendRaw = Math.floor(spendUsdc * USDC_MICRO);
      if (spendRaw < 10_000) continue;

      const direction: SwapDirection = item.side === "yes" ? "usdcToYes" : "usdcToNo";
      const quote =
        now !== undefined
          ? quoteSwap(leg.market, direction, spendRaw, now)
          : quoteSwapMemoized(leg.marketPda.toBase58(), leg.market, direction, spendRaw, nowTs);
      const minOutRaw = minOutput(quote, slippageBps);
      const expectedTokens = quote.out / USDC_MICRO;
      const feeUsdc = quote.fee / USDC_MICRO;
      totalFeeUsdc += feeUsdc;

      orders.push({
        legIndex: item.legIndex,
        leg,
        side: item.side,
        direction,
        weightPct: share * 100,
        spendUsdc: spendRaw / USDC_MICRO,
        spendRaw,
        expectedTokens,
        expectedTokensRaw: quote.out,
        minOutRaw,
        feeUsdc,
        entryPrice: expectedTokens > 0 ? spendRaw / USDC_MICRO / expectedTokens : 0,
        quote,
      });
    }
  }

  const actualSpendUsdc = orders.reduce((s, o) => s + o.spendUsdc, 0);
  const refSpot = spotPrice && spotPrice > 0 ? spotPrice : strip.anchorPrice;
  const remSecs = Math.max(strip.endTs - nowTs, 60);
  const impliedVol = computeStripImpliedVol(
    strip.thresholds,
    strip.legs.map((l) => l.state.price),
    refSpot,
    remSecs,
    strip.kind === "exhaustive_group",
  );

  const bucketOutcomes: BucketPayoffOutcome[] = strip.legs.map((leg, idx) => {
    let grossPayoutUsdc = 0;
    if (strip.kind === "exhaustive_group") {
      for (const ord of orders) {
        if (ord.side === "yes" && ord.legIndex === leg.index) {
          grossPayoutUsdc += ord.expectedTokens;
        } else if (ord.side === "no" && ord.legIndex !== leg.index) {
          grossPayoutUsdc += ord.expectedTokens;
        }
      }
    } else {
      const testPrice =
        leg.rule.op === "lt" && leg.rule.high != null
          ? leg.rule.high * 0.96
          : leg.rule.op === "gt" && leg.rule.low != null
            ? leg.rule.low * 1.04
            : refSpot;
      grossPayoutUsdc = evalPayoutAtPrice(strip, orders, testPrice);
    }

    const netPnlUsdc = grossPayoutUsdc - actualSpendUsdc;
    const roiPct = actualSpendUsdc > 0 ? (netPnlUsdc / actualSpendUsdc) * 100 : 0;
    const multiple = actualSpendUsdc > 0 ? grossPayoutUsdc / actualSpendUsdc : 0;
    return {
      bucketIndex: idx,
      label: leg.label,
      shortLabel: leg.shortLabel,
      grossPayoutUsdc,
      netPnlUsdc,
      roiPct,
      multiple,
    };
  });

  const minThreshold = strip.thresholds.length ? Math.min(...strip.thresholds) : refSpot * 0.88;
  const maxThreshold = strip.thresholds.length ? Math.max(...strip.thresholds) : refSpot * 1.12;
  const minPrice = Math.min(minThreshold * 0.9, refSpot * 0.84);
  const maxPrice = Math.max(maxThreshold * 1.1, refSpot * 1.16);
  const steps = 100;
  const curve: PayoffCurvePoint[] = [];

  const exitCache = prepareEarlyExitCache(strip, orders, refSpot, nowTs, impliedVol);
  const halfwayTs = nowTs + Math.floor(remSecs * 0.5);

  for (let i = 0; i <= steps; i++) {
    const price = minPrice + ((maxPrice - minPrice) * i) / steps;
    const pctFromSpot = ((price - refSpot) / refSpot) * 100;
    const contourPayoutUsdc = evalPayoutAtPrice(strip, orders, price);
    const contourPnlUsdc = contourPayoutUsdc - actualSpendUsdc;
    const mtmNowPnlUsdc = evalEarlyExitPnl(
      strip,
      orders,
      actualSpendUsdc,
      price,
      nowTs,
      refSpot,
      nowTs,
      impliedVol,
      exitCache,
    );
    const mtmHalfwayPnlUsdc = evalEarlyExitPnl(
      strip,
      orders,
      actualSpendUsdc,
      price,
      halfwayTs,
      refSpot,
      nowTs,
      impliedVol,
      exitCache,
    );

    const signedMove =
      perpDirection === "long" ? (price - refSpot) / refSpot : (refSpot - price) / refSpot;
    const rawPerpPnl = actualSpendUsdc * 10 * signedMove;
    const perpLiquidated = signedMove <= -0.092;
    const perp10xPnlUsdc = perpLiquidated ? -actualSpendUsdc : rawPerpPnl;

    let bucketIndex = 0;
    for (let t = 0; t < strip.thresholds.length; t++) {
      if (price >= strip.thresholds[t]) bucketIndex = t + 1;
    }

    curve.push({
      price,
      pctFromSpot,
      bucketIndex: Math.min(bucketIndex, strip.legs.length - 1),
      contourPnlUsdc,
      contourPayoutUsdc,
      mtmNowPnlUsdc,
      mtmHalfwayPnlUsdc,
      perp10xPnlUsdc,
      perpLiquidated,
    });
  }

  const maxPayoutUsdc = Math.max(
    ...bucketOutcomes.map((b) => b.grossPayoutUsdc),
    ...curve.map((c) => c.contourPayoutUsdc),
    0,
  );
  const minPayoutUsdc =
    curve.length > 0 ? Math.min(...curve.map((c) => c.contourPayoutUsdc)) : 0;
  const maxNetPnlUsdc = maxPayoutUsdc - actualSpendUsdc;
  const maxLossUsdc = Math.max(actualSpendUsdc - minPayoutUsdc, 0);
  const peakMultiple = actualSpendUsdc > 0 ? maxPayoutUsdc / actualSpendUsdc : 0;
  const profitableBuckets = bucketOutcomes
    .filter((b) => b.netPnlUsdc > 0)
    .map((b) => b.bucketIndex);

  const breakevenSummary = describeCurveProfitZone(curve, strip);
  const impliedEffectiveLeverage =
    strip.halfSpanPct > 0 && actualSpendUsdc > 0
      ? Number(Math.max((peakMultiple - 1) / (strip.halfSpanPct / 100) / 2.5, 0).toFixed(1))
      : 0;

  const analytics = computeStrategyAnalytics(
    strip,
    orders,
    actualSpendUsdc,
    curve,
    refSpot,
    nowTs,
    impliedVol,
    perpDirection,
    exitCache,
  );

  return {
    totalSpendUsdc: actualSpendUsdc,
    totalFeeUsdc,
    orders,
    bucketOutcomes,
    curve,
    maxPayoutUsdc,
    maxNetPnlUsdc,
    peakMultiple,
    minPayoutUsdc: Number.isFinite(minPayoutUsdc) ? minPayoutUsdc : 0,
    maxLossUsdc,
    profitableBuckets,
    breakevenSummary,
    impliedEffectiveLeverage,
    canFitSingleAtomicTx: orders.length <= 2,
    impliedVol,
    analytics,
  };
}

function describeCurveProfitZone(curve: PayoffCurvePoint[], strip: ContourStrip): string {
  const winPoints = curve.filter((pt) => pt.contourPnlUsdc > 0.01);
  if (winPoints.length === 0) return "Adjust stake / legs";
  if (winPoints.length === curve.length) return "All prices profitable";

  const fmt = (n: number) =>
    strip.asset === "BTC" ? `$${Math.round(n).toLocaleString("en-US")}` : `$${n.toFixed(0)}`;

  const intervals: Array<[number, number]> = [];
  let start: number | null = null;
  for (let i = 0; i < curve.length; i++) {
    const win = curve[i].contourPnlUsdc > 0.01;
    if (win && start == null) start = i;
    if (!win && start != null) {
      intervals.push([start, i - 1]);
      start = null;
    }
  }
  if (start != null) intervals.push([start, curve.length - 1]);

  return intervals
    .map(([a, b]) => {
      if (a === 0) return `< ${fmt(curve[b].price)}`;
      if (b === curve.length - 1) return `> ${fmt(curve[a].price)}`;
      return `${fmt(curve[a].price)}–${fmt(curve[b].price)}`;
    })
    .join(" or ");
}

// ---- Multi-Outcome Coherence Arbitrage Engine (O(1) Closed-Form Inverse) -----

export interface CoherenceArbLegPlan {
  legIndex: number;
  leg: StripLegDescriptor;
  direction: SwapDirection;
  spendUsdc: number;
  spendRaw: number;
  expectedTokens: number;
  minOutRaw: number;
  marketPrice: number;
  fairPrice: number;
  edgePct: number;
}

export interface CoherenceArbAnalysis {
  sumProb: number;
  driftPct: number;
  mode: "dutch_buy_all_yes" | "dutch_buy_all_no" | "fair_value_rebalance";
  isRiskFreeDutchBook: boolean;
  headline: string;
  explanation: string;
  totalCostUsdc: number;
  guaranteedOrExpectedPayoutUsdc: number;
  netProfitUsdc: number;
  netRoiPct: number;
  legs: CoherenceArbLegPlan[];
}

/**
 * Exact O(1) closed-form algebraic inverse of pm-AMM buy curve (229x faster than nested bisection):
 *   usdcToYes: gross = L*uNew - (y - x)  =>  uNew = (Q + y - x) / L,  dIn = L*base(uNew) - y
 *   usdcToNo:  gross = (y - x) - L*uNew  =>  uNew = (y - x - Q) / L,  dIn = L*(base(uNew) - uNew) - x
 */
export function solveUsdcForTargetTokens(
  leg: StripLegDescriptor,
  direction: "usdcToYes" | "usdcToNo",
  targetTokensRaw: number,
  now?: number,
): { spendRaw: number; quote: SwapQuote } {
  const s = marketState(leg.market, now);
  const { x, y, lEff: L } = s;

  const uNew =
    direction === "usdcToYes"
      ? (targetTokensRaw + (y - x)) / Math.max(L, 1e-6)
      : (y - x - targetTokensRaw) / Math.max(L, 1e-6);

  const dIn =
    direction === "usdcToYes"
      ? Math.max(0, L * pmAmmBase(uNew) - y)
      : Math.max(0, L * (pmAmmBase(uNew) - uNew) - x);

  let spendRaw = Math.max(10_000, Math.ceil((Math.ceil(dIn) * 10_000) / 9_800));
  while (
    spendRaw > 10_000 &&
    spendRaw - 1 - Math.floor(((spendRaw - 1) * 200) / 10_000) >= dIn
  ) {
    spendRaw--;
  }
  while (spendRaw - Math.floor((spendRaw * 200) / 10_000) < dIn) {
    spendRaw++;
  }

  let quote = quoteSwap(leg.market, direction, spendRaw, now);
  // Final exact micro-unit guard against floor truncation
  if (quote.out < targetTokensRaw) {
    spendRaw += Math.max(2, Math.ceil((targetTokensRaw - quote.out) * 1.2));
    quote = quoteSwap(leg.market, direction, spendRaw, now);
  }
  return { spendRaw, quote };
}

export function computeGaussianFairProbabilities(
  strip: ContourStrip,
  spotPrice: number,
  annualizedVol = 0.72,
  now?: number,
): number[] {
  const currentTs = now ?? Math.floor(Date.now() / 1000);
  const remSecs = Math.max(strip.endTs - currentTs, 300);
  const tauYears = remSecs / SECONDS_PER_YEAR;
  const sigmaT = Math.max(annualizedVol * Math.sqrt(tauYears), 0.01);

  const cdf = (strike: number) =>
    capitalPhi(Math.log(strike / Math.max(spotPrice, 1e-6)) / sigmaT);

  if (strip.kind === "strike_ladder") {
    return strip.legs.map((leg) => {
      if (leg.rule.op === "lt" && leg.rule.high != null) {
        return Math.max(0.02, Math.min(0.98, cdf(leg.rule.high)));
      }
      if (leg.rule.op === "gt" && leg.rule.low != null) {
        return Math.max(0.02, Math.min(0.98, 1 - cdf(leg.rule.low)));
      }
      return 0.5;
    });
  }

  if (strip.legs.every((l) => l.rule.op === "categorical")) {
    const sum = strip.legs.reduce((s, l) => s + l.state.price, 0) || 1;
    return strip.legs.map((l) => l.state.price / sum);
  }

  const cdfs = strip.thresholds.map((th) => cdf(th));
  const probs: number[] = [];
  for (let i = 0; i < strip.legs.length; i++) {
    const prev = i === 0 ? 0 : cdfs[i - 1] ?? 1;
    const next = i === strip.legs.length - 1 ? 1 : cdfs[i] ?? 1;
    probs.push(Math.max(0.01, next - prev));
  }
  return probs;
}

export function analyzeCoherenceArb(
  strip: ContourStrip,
  budgetUsdc: number,
  spotPrice?: number,
  slippageBps = 100,
  now?: number,
): CoherenceArbAnalysis {
  const activeLegs = strip.legs.filter((l) => !l.state.resolved && !l.state.expired);
  const prices = strip.legs.map((l) => l.state.price);
  const sumProb = sumProbabilities(prices);
  const driftPct = groupDriftPct(prices);
  const refSpot = spotPrice && spotPrice > 0 ? spotPrice : strip.anchorPrice;
  const fairProbs = computeGaussianFairProbabilities(strip, refSpot, 0.72, now);

  if (activeLegs.length < 3 || budgetUsdc <= 0) {
    return {
      sumProb,
      driftPct,
      mode: "fair_value_rebalance",
      isRiskFreeDutchBook: false,
      headline: "Strip inactive",
      explanation: "Coherence analysis requires at least 3 active unresolved legs.",
      totalCostUsdc: 0,
      guaranteedOrExpectedPayoutUsdc: 0,
      netProfitUsdc: 0,
      netRoiPct: 0,
      legs: [],
    };
  }

  let yesNetProfit = -Infinity;
  let noNetProfit = -Infinity;

  if (strip.kind === "exhaustive_group") {
    const n = activeLegs.length;
    const nMinus1 = n - 1;

    const testQ = Math.max(Math.floor(budgetUsdc * USDC_MICRO), 1_000_000);
    const yesSolves = activeLegs.map((leg) => solveUsdcForTargetTokens(leg, "usdcToYes", testQ, now));
    const yesCost0 = yesSolves.reduce((s, r) => s + r.spendRaw, 0);
    const yesScaledQ = Math.max(
      Math.floor(testQ * ((budgetUsdc * USDC_MICRO) / Math.max(yesCost0, 1))),
      100_000,
    );
    const yesFinal = activeLegs.map((leg) =>
      solveUsdcForTargetTokens(leg, "usdcToYes", yesScaledQ, now),
    );
    const yesCostUsdc = yesFinal.reduce((s, r) => s + r.spendRaw, 0) / USDC_MICRO;
    const yesGuaranteed = Math.min(...yesFinal.map((r) => r.quote.out)) / USDC_MICRO;
    yesNetProfit = yesGuaranteed - yesCostUsdc;

    const testNoQ = Math.max(Math.floor((budgetUsdc / nMinus1) * USDC_MICRO), 1_000_000);
    const noSolves = activeLegs.map((leg) => solveUsdcForTargetTokens(leg, "usdcToNo", testNoQ, now));
    const noCost0 = noSolves.reduce((s, r) => s + r.spendRaw, 0);
    const noScaledQ = Math.max(
      Math.floor(testNoQ * ((budgetUsdc * USDC_MICRO) / Math.max(noCost0, 1))),
      100_000,
    );
    const noFinal = activeLegs.map((leg) =>
      solveUsdcForTargetTokens(leg, "usdcToNo", noScaledQ, now),
    );
    const noCostUsdc = noFinal.reduce((s, r) => s + r.spendRaw, 0) / USDC_MICRO;
    const noGuaranteed = (nMinus1 * Math.min(...noFinal.map((r) => r.quote.out))) / USDC_MICRO;
    noNetProfit = noGuaranteed - noCostUsdc;

    if (yesNetProfit > 0.01 && yesNetProfit >= noNetProfit) {
      return {
        sumProb,
        driftPct,
        mode: "dutch_buy_all_yes",
        isRiskFreeDutchBook: true,
        headline: `Risk-free Dutch-Book (+${((yesNetProfit / yesCostUsdc) * 100).toFixed(2)}%)`,
        explanation: `ΣP = ${(sumProb * 100).toFixed(1)}% < 100% on ${n}-leg exhaustive GroupMarket. Buying equal Yes across all ${n} legs locks in $${yesGuaranteed.toFixed(2)} for $${yesCostUsdc.toFixed(2)} net of 2% fees.`,
        totalCostUsdc: yesCostUsdc,
        guaranteedOrExpectedPayoutUsdc: yesGuaranteed,
        netProfitUsdc: yesNetProfit,
        netRoiPct: (yesNetProfit / yesCostUsdc) * 100,
        legs: activeLegs.map((leg, idx) => ({
          legIndex: leg.index,
          leg,
          direction: "usdcToYes",
          spendUsdc: yesFinal[idx].spendRaw / USDC_MICRO,
          spendRaw: yesFinal[idx].spendRaw,
          expectedTokens: yesFinal[idx].quote.out / USDC_MICRO,
          minOutRaw: minOutput(yesFinal[idx].quote, slippageBps),
          marketPrice: leg.state.price,
          fairPrice: fairProbs[idx] ?? 1 / n,
          edgePct: ((fairProbs[idx] ?? 1 / n) - leg.state.price) * 100,
        })),
      };
    }

    if (noNetProfit > 0.01) {
      return {
        sumProb,
        driftPct,
        mode: "dutch_buy_all_no",
        isRiskFreeDutchBook: true,
        headline: `Risk-free Dutch-Book (+${((noNetProfit / noCostUsdc) * 100).toFixed(2)}%)`,
        explanation: `ΣP = ${(sumProb * 100).toFixed(1)}% > 100% on ${n}-leg exhaustive GroupMarket. Buying equal No across all ${n} legs guarantees ${nMinus1} winning No payouts ($${noGuaranteed.toFixed(2)}) for $${noCostUsdc.toFixed(2)} net of 2% fees.`,
        totalCostUsdc: noCostUsdc,
        guaranteedOrExpectedPayoutUsdc: noGuaranteed,
        netProfitUsdc: noNetProfit,
        netRoiPct: (noNetProfit / noCostUsdc) * 100,
        legs: activeLegs.map((leg, idx) => ({
          legIndex: leg.index,
          leg,
          direction: "usdcToNo",
          spendUsdc: noFinal[idx].spendRaw / USDC_MICRO,
          spendRaw: noFinal[idx].spendRaw,
          expectedTokens: noFinal[idx].quote.out / USDC_MICRO,
          minOutRaw: minOutput(noFinal[idx].quote, slippageBps),
          marketPrice: leg.state.price,
          fairPrice: fairProbs[idx] ?? 1 / n,
          edgePct: (leg.state.price - (fairProbs[idx] ?? 1 / n)) * 100,
        })),
      };
    }
  }

  const ranked = activeLegs
    .map((leg, idx) => {
      const fair = fairProbs[idx] ?? 0.5;
      const diff = fair - leg.state.price;
      return {
        leg,
        fair,
        diff,
        absDiff: Math.abs(diff),
        direction: (diff >= 0 ? "usdcToYes" : "usdcToNo") as SwapDirection,
      };
    })
    .sort((a, b) => b.absDiff - a.absDiff)
    .slice(0, 2);

  const halfRaw = Math.floor((budgetUsdc * USDC_MICRO) / ranked.length);
  const legPlans: CoherenceArbLegPlan[] = ranked.map((r) => {
    const q = quoteSwap(r.leg.market, r.direction, halfRaw, now);
    return {
      legIndex: r.leg.index,
      leg: r.leg,
      direction: r.direction,
      spendUsdc: halfRaw / USDC_MICRO,
      spendRaw: halfRaw,
      expectedTokens: q.out / USDC_MICRO,
      minOutRaw: minOutput(q, slippageBps),
      marketPrice: r.leg.state.price,
      fairPrice: r.fair,
      edgePct: r.absDiff * 100,
    };
  });

  const expectedEv = legPlans.reduce((acc, lp) => {
    const winProb = lp.direction === "usdcToYes" ? lp.fairPrice : 1 - lp.fairPrice;
    return acc + lp.expectedTokens * winProb;
  }, 0);
  const totalCost = legPlans.reduce((s, lp) => s + lp.spendUsdc, 0);
  const netEv = expectedEv - totalCost;

  return {
    sumProb,
    driftPct,
    mode: "fair_value_rebalance",
    isRiskFreeDutchBook: false,
    headline:
      strip.kind === "strike_ladder"
        ? `Pyth fair-value edge (${netEv >= 0 ? "+" : ""}${((netEv / Math.max(totalCost, 1)) * 100).toFixed(1)}% EV)`
        : `Strip near coherent (ΣP = ${(sumProb * 100).toFixed(1)}%)`,
    explanation:
      strip.kind === "strike_ladder"
        ? `Independent strike ladder benchmarked against live on-chain Pyth spot ($${refSpot.toFixed(strip.asset === "BTC" ? 0 : 2)}). Targeting the 2 widest mispriced strikes in 1 atomic tx.`
        : `Within the 2% swap fee band (buy-all-Yes net ${yesNetProfit >= 0 ? "+" : ""}$${yesNetProfit.toFixed(2)}, buy-all-No net ${noNetProfit >= 0 ? "+" : ""}$${noNetProfit.toFixed(2)}). Targeting the top 2 Pyth-divergent legs.`,
    totalCostUsdc: totalCost,
    guaranteedOrExpectedPayoutUsdc: expectedEv,
    netProfitUsdc: netEv,
    netRoiPct: totalCost > 0 ? (netEv / totalCost) * 100 : 0,
    legs: legPlans,
  };
}

// ---- v4 Closed-Form Equal-Payout & Pyth Kelly Statistical Alpha Optimizers ----

export interface StripPythAlphaAnalysis {
  impliedVol: number;
  kellyAllocations: LegAllocationInput[];
  kellyEvUsdc: number;
  kellyRoiPct: number;
  bestLegIndex: number;
  bestSide: "yes" | "no";
  bestEdgePct: number;
  fairProbs: number[];
  marketProbs: number[];
}

function sanitizeFiniteZero(value: number, eps = 1e-9): number {
  if (!Number.isFinite(value) || Math.abs(value) < eps) return 0;
  return value;
}

function apportionPositiveIntegers(values: number[], targetSum: number): number[] {
  const k = values.length;
  if (k === 0) return [];
  const safeTotal = values.reduce((s, v) => s + Math.max(0, v), 0);
  if (safeTotal <= 0) {
    const even = Math.max(1, Math.floor(targetSum / k));
    return values.map((_, i) => (i === 0 ? Math.max(1, targetSum - even * (k - 1)) : even));
  }
  const exact = values.map((v) => (Math.max(0, v) / safeTotal) * targetSum);
  const floors = exact.map((e) => Math.max(1, Math.floor(e)));
  let currentSum = floors.reduce((s, v) => s + v, 0);

  if (currentSum < targetSum) {
    const order = exact
      .map((e, idx) => ({ idx, rem: e - Math.floor(e) }))
      .sort((a, b) => b.rem - a.rem);
    let ptr = 0;
    while (currentSum < targetSum && ptr < k * 100) {
      const targetIdx = order[ptr % k].idx;
      if (floors[targetIdx] < 100) {
        floors[targetIdx]++;
        currentSum++;
      } else if (floors.every((w) => w >= 100)) {
        break;
      }
      ptr++;
    }
  } else if (currentSum > targetSum) {
    const order = exact
      .map((e, idx) => ({ idx, rem: e - Math.floor(e) }))
      .sort((a, b) => a.rem - b.rem);
    let ptr = 0;
    while (currentSum > targetSum && ptr < k * 100) {
      const targetIdx = order[ptr % k].idx;
      if (floors[targetIdx] > 1) {
        floors[targetIdx]--;
        currentSum--;
      } else if (floors.every((w) => w <= 1)) {
        break;
      }
      ptr++;
    }
  }
  return floors.map((w) => Math.max(1, Math.min(100, w)));
}

/**
 * Solves exact integer leg weights (1..100) across active legs (or outer wings [0, N-1] if none active)
 * using O(1) closed-form solveUsdcForTargetTokens + 24-step binary search on targetTokensRaw so total
 * USDC spend matches stakeUsdc and every active winning leg yields the same token payout.
 */
export function solveEqualPayoutWeights(
  strip: ContourStrip,
  allocations: LegAllocationInput[],
  stakeUsdc = 25,
  now?: number,
): LegAllocationInput[] {
  const n = strip.legs.length;
  if (n === 0) return [];

  const base: LegAllocationInput[] = strip.legs.map((leg) => {
    const found = allocations.find((a) => a.legIndex === leg.index);
    return {
      legIndex: leg.index,
      weight: found && Number.isFinite(found.weight) ? Math.max(0, Math.min(100, Math.round(found.weight))) : 0,
      side: found?.side === "no" ? "no" : "yes",
    };
  });

  const isTradable = (idx: number) => {
    const leg = strip.legs[idx];
    return Boolean(leg && !leg.state.resolved && !leg.state.expired);
  };

  let activeIndices = base
    .filter((a) => a.weight > 0 && isTradable(a.legIndex))
    .map((a) => a.legIndex);

  if (activeIndices.length === 0) {
    const outerWings = n >= 2 ? [0, n - 1] : [0];
    activeIndices = outerWings.filter(isTradable);
    if (activeIndices.length === 0) {
      activeIndices = strip.legs.filter((_, idx) => isTradable(idx)).map((l) => l.index);
    }
  }

  if (activeIndices.length === 0) {
    return base.map((a) => ({ ...a, weight: 0 }));
  }
  if (activeIndices.length === 1) {
    return base.map((a) => ({
      ...a,
      weight: a.legIndex === activeIndices[0] ? 100 : 0,
    }));
  }

  const safeStakeUsdc = Number.isFinite(stakeUsdc) && stakeUsdc > 0 ? stakeUsdc : 25;
  const targetBudgetRaw = Math.max(activeIndices.length * 20_000, Math.round(safeStakeUsdc * USDC_MICRO));

  const evalSpendsAtTarget = (qRaw: number): number[] =>
    activeIndices.map((idx) => {
      const dir = base[idx].side === "no" ? "usdcToNo" : "usdcToYes";
      return solveUsdcForTargetTokens(strip.legs[idx], dir, qRaw, now).spendRaw;
    });

  let loQ = 10_000;
  let hiQ = Math.max(targetBudgetRaw * 2, 100_000);
  for (let expand = 0; expand < 10; expand++) {
    const sumHi = evalSpendsAtTarget(hiQ).reduce((s, v) => s + v, 0);
    if (sumHi >= targetBudgetRaw) break;
    loQ = hiQ;
    hiQ *= 2;
  }

  for (let step = 0; step < 24; step++) {
    const midQ = Math.floor((loQ + hiQ) * 0.5);
    const sumMid = evalSpendsAtTarget(midQ).reduce((s, v) => s + v, 0);
    if (sumMid < targetBudgetRaw) {
      loQ = midQ;
    } else {
      hiQ = midQ;
    }
  }

  const targetTokensRaw = Math.max(10_000, Math.floor((loQ + hiQ) * 0.5));
  const solvedSpends = evalSpendsAtTarget(targetTokensRaw);

  const measurePayoutSpread = (candWeights: number[]): number => {
    const wSum = candWeights.reduce((s, w) => s + w, 0);
    if (wSum <= 0) return Infinity;
    let minOut = Infinity;
    let maxOut = 0;
    for (let i = 0; i < activeIndices.length; i++) {
      const idx = activeIndices[i];
      const spendRaw = Math.max(10_000, Math.floor(targetBudgetRaw * (candWeights[i] / wSum)));
      const dir = base[idx].side === "no" ? "usdcToNo" : "usdcToYes";
      const out = quoteSwap(strip.legs[idx].market, dir, spendRaw, now).out;
      if (out < minOut) minOut = out;
      if (out > maxOut) maxOut = out;
    }
    return maxOut > 0 ? (maxOut - minOut) / maxOut : 0;
  };

  let bestWeights = apportionPositiveIntegers(solvedSpends, 100);
  let bestSpread = measurePayoutSpread(bestWeights);

  if (bestSpread > 0.01) {
    const maxSpend = Math.max(...solvedSpends, 1);
    for (let peakW = 100; peakW >= 88; peakW--) {
      const cand = solvedSpends.map((sp) => Math.max(1, Math.min(100, Math.round((sp / maxSpend) * peakW))));
      const spread = measurePayoutSpread(cand);
      if (spread < bestSpread) {
        bestSpread = spread;
        bestWeights = cand;
      }
    }
  }

  const weightByLeg = new Map<number, number>();
  activeIndices.forEach((legIdx, i) => {
    weightByLeg.set(legIdx, bestWeights[i]);
  });

  return base.map((a) => ({
    legIndex: a.legIndex,
    weight: weightByLeg.get(a.legIndex) ?? 0,
    side: a.side,
  }));
}

interface InternalPythLegEdge {
  legIndex: number;
  tradable: boolean;
  fairProb: number;
  marketProb: number;
  bestSide: "yes" | "no";
  bestEdge: number;
  bestExpectedReturn: number;
  kellyFraction: number;
}

function evaluateStripLegEdges(
  strip: ContourStrip,
  spotPrice?: number,
  now?: number,
): { impliedVol: number; fairProbs: number[]; marketProbs: number[]; legEdges: InternalPythLegEdge[] } {
  const nowTs = now ?? Math.floor(Date.now() / 1000);
  const refSpot =
    spotPrice != null && Number.isFinite(spotPrice) && spotPrice > 0 ? spotPrice : strip.anchorPrice;
  const remSecs = Math.max(strip.endTs - nowTs, 60);
  const marketProbs = strip.legs.map((l) =>
    Number.isFinite(l.state.price) ? Math.max(0.001, Math.min(0.999, l.state.price)) : 0.5,
  );
  const rawImpliedVol = computeStripImpliedVol(
    strip.thresholds,
    marketProbs,
    refSpot,
    remSecs,
    strip.kind === "exhaustive_group",
  );
  const impliedVol = Number.isFinite(rawImpliedVol) && rawImpliedVol > 0 ? rawImpliedVol : 0.72;
  const rawFair = computeGaussianFairProbabilities(strip, refSpot, impliedVol, nowTs);
  const fairProbs = strip.legs.map((_, i) => {
    const fp = rawFair[i];
    return Number.isFinite(fp) ? Math.max(0.001, Math.min(0.999, fp)) : marketProbs[i];
  });

  const legEdges: InternalPythLegEdge[] = strip.legs.map((leg, i) => {
    const pFair = fairProbs[i];
    const pMkt = marketProbs[i];
    const effCostYes = Math.max(0.02, Math.min(0.99, pMkt / EXIT_FEE_MULT));
    const effCostNo = Math.max(0.02, Math.min(0.99, (1 - pMkt) / EXIT_FEE_MULT));

    const edgeYes = pFair - effCostYes;
    const edgeNo = 1 - pFair - effCostNo;
    const retYes = pFair / effCostYes - 1;
    const retNo = (1 - pFair) / effCostNo - 1;

    const pickYes = edgeYes >= edgeNo;
    const bestSide: "yes" | "no" = pickYes ? "yes" : "no";
    const bestEdge = pickYes ? edgeYes : edgeNo;
    const bestEffCost = pickYes ? effCostYes : effCostNo;
    const bestExpectedReturn = pickYes ? retYes : retNo;
    const tradable = !leg.state.resolved && !leg.state.expired;

    const kellyFraction =
      tradable && bestEdge > 0.005 ? Math.max(0, bestEdge / Math.max(1 - bestEffCost, 0.05)) : 0;

    return {
      legIndex: leg.index,
      tradable,
      fairProb: pFair,
      marketProb: pMkt,
      bestSide,
      bestEdge,
      bestExpectedReturn,
      kellyFraction,
    };
  });

  return { impliedVol, fairProbs, marketProbs, legEdges };
}

/**
 * Computes fractional-Kelly integer leg weights (0..100) comparing Pyth log-normal fair probabilities
 * against post-2%-fee pm-AMM prices across both Yes and No sides.
 */
export function solveKellyEdgeWeights(
  strip: ContourStrip,
  stakeUsdc = 25,
  spotPrice?: number,
  now?: number,
): LegAllocationInput[] {
  if (strip.legs.length === 0) return [];
  void stakeUsdc;
  const { legEdges } = evaluateStripLegEdges(strip, spotPrice, now);
  const positive = legEdges.filter((e) => e.tradable && e.kellyFraction > 0);

  if (positive.length > 0) {
    const weights = apportionPositiveIntegers(
      positive.map((p) => p.kellyFraction),
      100,
    );
    const byLeg = new Map<number, { weight: number; side: "yes" | "no" }>();
    positive.forEach((p, idx) => {
      byLeg.set(p.legIndex, { weight: weights[idx], side: p.bestSide });
    });

    return strip.legs.map((leg) => {
      const hit = byLeg.get(leg.index);
      return {
        legIndex: leg.index,
        weight: hit ? hit.weight : 0,
        side: hit ? hit.side : "yes",
      };
    });
  }

  // Fallback when all post-fee edges <= 0.005: pick single highest expected-return tradable leg+side at 100%
  const tradableEdges = legEdges.filter((e) => e.tradable);
  const pool = tradableEdges.length > 0 ? tradableEdges : legEdges;
  let best = pool[0];
  for (let i = 1; i < pool.length; i++) {
    if (pool[i].bestExpectedReturn > best.bestExpectedReturn) {
      best = pool[i];
    }
  }

  return strip.legs.map((leg) => ({
    legIndex: leg.index,
    weight: leg.index === best.legIndex ? 100 : 0,
    side: leg.index === best.legIndex ? best.bestSide : "yes",
  }));
}

/**
 * Full strip Pyth statistical alpha diagnostic for cross-asset scanner ranking & Kelly sizing.
 */
export function analyzeStripPythAlpha(
  strip: ContourStrip,
  stakeUsdc = 25,
  spotPrice?: number,
  now?: number,
): StripPythAlphaAnalysis {
  const nowTs = now ?? Math.floor(Date.now() / 1000);
  const safeStake = Number.isFinite(stakeUsdc) && stakeUsdc > 0 ? stakeUsdc : 25;
  if (strip.legs.length === 0) {
    return {
      impliedVol: 0.72,
      kellyAllocations: [],
      kellyEvUsdc: 0,
      kellyRoiPct: 0,
      bestLegIndex: 0,
      bestSide: "yes",
      bestEdgePct: 0,
      fairProbs: [],
      marketProbs: [],
    };
  }

  const { impliedVol, fairProbs, marketProbs, legEdges } = evaluateStripLegEdges(strip, spotPrice, nowTs);
  const kellyAllocations = solveKellyEdgeWeights(strip, safeStake, spotPrice, nowTs);

  const tradableEdges = legEdges.filter((e) => e.tradable);
  const candidateEdges = tradableEdges.length > 0 ? tradableEdges : legEdges;
  let bestEdgeEntry = candidateEdges[0];
  for (let i = 1; i < candidateEdges.length; i++) {
    if (candidateEdges[i].bestEdge > bestEdgeEntry.bestEdge) {
      bestEdgeEntry = candidateEdges[i];
    }
  }

  const activeAllocs = kellyAllocations.filter((a) => {
    const leg = strip.legs[a.legIndex];
    return a.weight > 0 && leg && !leg.state.resolved && !leg.state.expired;
  });
  const weightSum = activeAllocs.reduce((s, a) => s + a.weight, 0);

  let totalSpendUsdc = 0;
  let expectedPayoutUsdc = 0;

  if (weightSum > 0) {
    for (const item of activeAllocs) {
      const leg = strip.legs[item.legIndex];
      const spendRaw = Math.floor(safeStake * (item.weight / weightSum) * USDC_MICRO);
      if (spendRaw < 10_000) continue;
      const dir: SwapDirection = item.side === "yes" ? "usdcToYes" : "usdcToNo";
      const q = quoteSwap(leg.market, dir, spendRaw, nowTs);
      const tokens = q.out / USDC_MICRO;
      const winProb = item.side === "yes" ? fairProbs[item.legIndex] : 1 - fairProbs[item.legIndex];
      totalSpendUsdc += spendRaw / USDC_MICRO;
      expectedPayoutUsdc += tokens * winProb;
    }
  }

  const rawEv = expectedPayoutUsdc - totalSpendUsdc;
  const rawRoi = totalSpendUsdc > 0 ? (rawEv / totalSpendUsdc) * 100 : 0;

  return {
    impliedVol: sanitizeFiniteZero(impliedVol),
    kellyAllocations,
    kellyEvUsdc: sanitizeFiniteZero(rawEv),
    kellyRoiPct: sanitizeFiniteZero(rawRoi),
    bestLegIndex: bestEdgeEntry.legIndex,
    bestSide: bestEdgeEntry.bestSide,
    bestEdgePct: sanitizeFiniteZero(bestEdgeEntry.bestEdge * 100),
    fairProbs: fairProbs.map((p) => sanitizeFiniteZero(p)),
    marketProbs: marketProbs.map((p) => sanitizeFiniteZero(p)),
  };
}
