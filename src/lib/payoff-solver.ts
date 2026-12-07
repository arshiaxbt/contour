import type { SwapDirection } from "@pm-amm/sdk";
import { sumProbabilities, groupDriftPct, capitalPhi } from "@pm-amm/sdk/math";
import { USDC_MICRO } from "./constants";
import {
  doesLegResolveYesAtPrice,
  type ContourStrip,
  type StripLegDescriptor,
} from "./contour-strips";
import { quoteSwap, minOutput, type SwapQuote } from "./pm-amm-helpers";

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
    shortName: "STRADDLE",
    tagline: "Profit from a violent move in EITHER direction; immune to whipsaw liquidations.",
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
    shortName: "CONDOR",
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
    shortName: "BULL TURBO",
    tagline: "Convex leveraged upside with strict capped downside and ZERO wick liquidation.",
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
    shortName: "CRASH SHIELD",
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

/**
 * Build optimal preset leg weights & YES/NO polarity dynamically for ANY strip
 * (3-leg exhaustive group, 4-leg exhaustive group, or 4-strike convexity ladder).
 */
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
    // Find bearish (<) vs bullish (>) legs dynamically
    const hasTwoDownTwoUp =
      strip.legs[0].rule.op === "lt" &&
      strip.legs[1].rule.op === "lt" &&
      strip.legs[2].rule.op === "gt" &&
      strip.legs[3].rule.op === "gt";

    if (hasTwoDownTwoUp) {
      // e.g. BTC: <38k, <42k, >50.5k, >56k
      if (preset === "straddle") {
        base[1] = { legIndex: 1, weight: 50, side: "yes" }; // <42k YES
        base[2] = { legIndex: 2, weight: 50, side: "yes" }; // >50.5k YES
      } else if (preset === "condor") {
        base[1] = { legIndex: 1, weight: 50, side: "no" }; // >=42k
        base[2] = { legIndex: 2, weight: 50, side: "no" }; // <=50.5k
      } else if (preset === "bull_turbo") {
        base[2] = { legIndex: 2, weight: 45, side: "yes" }; // >50.5k YES
        base[3] = { legIndex: 3, weight: 55, side: "yes" }; // >56k YES
      } else if (preset === "crash_shield") {
        base[0] = { legIndex: 0, weight: 55, side: "yes" }; // <38k YES
        base[1] = { legIndex: 1, weight: 45, side: "yes" }; // <42k YES
      }
      return base;
    }

    // e.g. ETH: <1435, >1450, >1500, >1575
    if (preset === "straddle") {
      base[0] = { legIndex: 0, weight: 50, side: "yes" }; // <1435 YES
      base[2] = { legIndex: 2, weight: 50, side: "yes" }; // >1500 YES
    } else if (preset === "condor") {
      base[0] = { legIndex: 0, weight: 50, side: "no" }; // >=1435
      base[2] = { legIndex: 2, weight: 50, side: "no" }; // <=1500
    } else if (preset === "bull_turbo") {
      base[2] = { legIndex: 2, weight: 45, side: "yes" };
      base[3] = { legIndex: 3, weight: 55, side: "yes" };
    } else if (preset === "crash_shield") {
      base[0] = { legIndex: 0, weight: 65, side: "yes" };
      base[1] = { legIndex: 1, weight: 35, side: "no" };
    }
    return base;
  }

  // 3-leg exhaustive group (e.g. SOL Band Dec 19: <$52, $52-$62, >$62)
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

  // Default 4-leg exhaustive group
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
  perp10xPnlUsdc: number;
  perpLiquidated: boolean;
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

export function solveContourStrategy(
  strip: ContourStrip,
  allocations: LegAllocationInput[],
  totalUsdc: number,
  slippageBps = 100,
  spotPrice?: number,
  perpDirection: "long" | "short" = "long",
  now?: number,
): ContourSolution {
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
      const quote = quoteSwap(leg.market, direction, spendRaw, now);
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

  // Build representative test price for each leg / bucket outcome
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
      // Representative settlement price triggering this strike region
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

  // Evaluate continuous PnL curve across all thresholds and ±15..25% around spot
  const minThreshold = strip.thresholds.length ? Math.min(...strip.thresholds) : refSpot * 0.88;
  const maxThreshold = strip.thresholds.length ? Math.max(...strip.thresholds) : refSpot * 1.12;
  const minPrice = Math.min(minThreshold * 0.9, refSpot * 0.84);
  const maxPrice = Math.max(maxThreshold * 1.1, refSpot * 1.16);
  const steps = 110;
  const curve: PayoffCurvePoint[] = [];

  for (let i = 0; i <= steps; i++) {
    const price = minPrice + ((maxPrice - minPrice) * i) / steps;
    const pctFromSpot = ((price - refSpot) / refSpot) * 100;
    const contourPayoutUsdc = evalPayoutAtPrice(strip, orders, price);
    const contourPnlUsdc = contourPayoutUsdc - actualSpendUsdc;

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
  };
}

function describeCurveProfitZone(curve: PayoffCurvePoint[], strip: ContourStrip): string {
  const winPoints = curve.filter((pt) => pt.contourPnlUsdc > 0.01);
  if (winPoints.length === 0) return "Adjust stake / legs";
  if (winPoints.length === curve.length) return "All prices profitable";

  const fmt = (n: number) =>
    strip.asset === "BTC" ? `$${Math.round(n).toLocaleString("en-US")}` : `$${n.toFixed(0)}`;

  // Detect contiguous profit intervals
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

// ---- Multi-Outcome Coherence Arbitrage Engine --------------------------------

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

function solveUsdcForTargetTokens(
  leg: StripLegDescriptor,
  direction: "usdcToYes" | "usdcToNo",
  targetTokensRaw: number,
  now?: number,
): { spendRaw: number; quote: SwapQuote } {
  let lo = 10_000;
  let hi = Math.max(targetTokensRaw * 2, 1_000_000);
  for (let k = 0; k < 14; k++) {
    const q = quoteSwap(leg.market, direction, hi, now);
    if (q.out >= targetTokensRaw) break;
    hi *= 2;
  }
  for (let i = 0; i < 36; i++) {
    const mid = Math.floor((lo + hi) / 2);
    const q = quoteSwap(leg.market, direction, mid, now);
    if (q.out < targetTokensRaw) lo = mid + 1;
    else hi = mid;
  }
  const spendRaw = hi;
  const quote = quoteSwap(leg.market, direction, spendRaw, now);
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
  const tauYears = remSecs / (365.25 * 86400);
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

  // Categorical basket (equal prior normalized)
  if (strip.legs.every((l) => l.rule.op === "categorical")) {
    const sum = strip.legs.reduce((s, l) => s + l.state.price, 0) || 1;
    return strip.legs.map((l) => l.state.price / sum);
  }

  // N-leg price band exhaustive group
  const cdfs = strip.thresholds.map((th) => cdf(th));
  const probs: number[] = [];
  for (let i = 0; i < strip.legs.length; i++) {
    const prev = i === 0 ? 0 : cdfs[i - 1] ?? 1;
    const next = i === strip.legs.length - 1 ? 1 : cdfs[i] ?? 1;
    probs.push(Math.max(0.01, next - prev));
  }
  return probs;
}

/**
 * Analyze an N-leg strip for:
 * - Strict risk-free Dutch-Book arbitrage after 2% swap fees on exhaustive GroupMarkets (N >= 3):
 *   * Under-sum (sumP < 1): Buy Q YES on all N legs -> guaranteed payout Q mUSDC.
 *   * Over-sum (sumP > 1): Buy Q NO on all N legs -> guaranteed payout (N - 1) * Q mUSDC.
 * - Live Pyth Gaussian Fair-Value Stat-Arb Rebalance on strike ladders or fee-bounded groups.
 */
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
      headline: "Strip Inactive",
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

    // 1. Under-sum Buy All N YES -> guaranteed payout Q
    const testQ = Math.max(Math.floor(budgetUsdc * USDC_MICRO), 1_000_000);
    const yesSolves = activeLegs.map((leg) => solveUsdcForTargetTokens(leg, "usdcToYes", testQ, now));
    const yesCost0 = yesSolves.reduce((s, r) => s + r.spendRaw, 0);
    const yesScaledQ = Math.max(Math.floor(testQ * ((budgetUsdc * USDC_MICRO) / Math.max(yesCost0, 1))), 100_000);
    const yesFinal = activeLegs.map((leg) => solveUsdcForTargetTokens(leg, "usdcToYes", yesScaledQ, now));
    const yesCostUsdc = yesFinal.reduce((s, r) => s + r.spendRaw, 0) / USDC_MICRO;
    const yesGuaranteed = Math.min(...yesFinal.map((r) => r.quote.out)) / USDC_MICRO;
    yesNetProfit = yesGuaranteed - yesCostUsdc;

    // 2. Over-sum Buy All N NO -> guaranteed payout (N - 1) * Q
    const testNoQ = Math.max(Math.floor((budgetUsdc / nMinus1) * USDC_MICRO), 1_000_000);
    const noSolves = activeLegs.map((leg) => solveUsdcForTargetTokens(leg, "usdcToNo", testNoQ, now));
    const noCost0 = noSolves.reduce((s, r) => s + r.spendRaw, 0);
    const noScaledQ = Math.max(Math.floor(testNoQ * ((budgetUsdc * USDC_MICRO) / Math.max(noCost0, 1))), 100_000);
    const noFinal = activeLegs.map((leg) => solveUsdcForTargetTokens(leg, "usdcToNo", noScaledQ, now));
    const noCostUsdc = noFinal.reduce((s, r) => s + r.spendRaw, 0) / USDC_MICRO;
    const noGuaranteed = (nMinus1 * Math.min(...noFinal.map((r) => r.quote.out))) / USDC_MICRO;
    noNetProfit = noGuaranteed - noCostUsdc;

    if (yesNetProfit > 0.01 && yesNetProfit >= noNetProfit) {
      return {
        sumProb,
        driftPct,
        mode: "dutch_buy_all_yes",
        isRiskFreeDutchBook: true,
        headline: `LIVE DUTCH-BOOK ARB (+${((yesNetProfit / yesCostUsdc) * 100).toFixed(2)}% LOCKED)`,
        explanation: `ΣP = ${(sumProb * 100).toFixed(1)}% < 100% on ${n}-leg exhaustive GroupMarket. Buying equal YES across all ${n} legs locks in guaranteed $${yesGuaranteed.toFixed(2)} for $${yesCostUsdc.toFixed(2)} net of 2% fees.`,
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
        headline: `LIVE DUTCH-BOOK ARB (+${((noNetProfit / noCostUsdc) * 100).toFixed(2)}% LOCKED)`,
        explanation: `ΣP = ${(sumProb * 100).toFixed(1)}% > 100% on ${n}-leg exhaustive GroupMarket! Buying equal NO across all ${n} legs guarantees ${nMinus1} winning NO payouts = $${noGuaranteed.toFixed(2)} for $${noCostUsdc.toFixed(2)} net of 2% fees.`,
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

  // Fallback / Strike-Ladder Mode: Top 2 legs with strongest Pyth Gaussian Fair-Value Divergence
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
        ? `Pyth Fair-Value Vol Edge (${netEv >= 0 ? "+" : ""}${((netEv / Math.max(totalCost, 1)) * 100).toFixed(1)}% EV)`
        : `Strip Near-Coherent (ΣP = ${(sumProb * 100).toFixed(1)}%) · Pyth EV Rebalance`,
    explanation:
      strip.kind === "strike_ladder"
        ? `Independent strike ladder compared against live on-chain Pyth spot ($${refSpot.toFixed(strip.asset === "BTC" ? 0 : 2)}) at 72% implied volatility. Targeting the 2 widest mispriced strikes in 1 atomic tx.`
        : `Within 2% swap fee band (buy-all-YES net ${yesNetProfit >= 0 ? "+" : ""}$${yesNetProfit.toFixed(2)}, buy-all-NO net ${noNetProfit >= 0 ? "+" : ""}$${noNetProfit.toFixed(2)}). Targeting top 2 Pyth-divergent legs.`,
    totalCostUsdc: totalCost,
    guaranteedOrExpectedPayoutUsdc: expectedEv,
    netProfitUsdc: netEv,
    netRoiPct: totalCost > 0 ? (netEv / totalCost) * 100 : 0,
    legs: legPlans,
  };
}
