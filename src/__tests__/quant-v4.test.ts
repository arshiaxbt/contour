import { describe, expect, it } from "vitest";
import { PublicKey } from "@solana/web3.js";
import { makeMockMarket } from "./test-fixtures";
import { marketState } from "../lib/pm-amm-helpers";
import {
  analyzeStripPythAlpha,
  getPresetAllocations,
  solveContourStrategy,
  solveEqualPayoutWeights,
  solveKellyEdgeWeights,
  type LegAllocationInput,
} from "../lib/payoff-solver";
import type { ContourStrip } from "../lib/contour-strips";

const NOW_TS = 1_800_000_000;

function makeSkewedStrip(
  prices: number[],
  depths: number[] = [180_000_000, 320_000_000, 290_000_000, 520_000_000],
  kind: "exhaustive_group" | "strike_ladder" = "exhaustive_group",
): ContourStrip {
  const endTs = NOW_TS + 86_400 * 7;
  const thresholds = [56, 60, 64];
  const labels = ["Crash <$56", "Dip $56-$60", "Rally $60-$64", "Surge >$64"];
  const exhaustiveRules = [
    { op: "lt" as const, high: 56 },
    { op: "range" as const, low: 56, high: 60 },
    { op: "range" as const, low: 60, high: 64 },
    { op: "gt" as const, low: 64 },
  ];
  const ladderRules = [
    { op: "lt" as const, high: 54 },
    { op: "lt" as const, high: 58 },
    { op: "gt" as const, low: 62 },
    { op: "gt" as const, low: 66 },
  ];
  const rules = kind === "exhaustive_group" ? exhaustiveRules : ladderRules;

  const legs = prices.map((p, idx) => {
    const market = makeMockMarket({
      price: p,
      lEffAtLast: depths[idx] ?? 250_000_000,
      endTs,
      lastAccrualTs: NOW_TS,
      name: labels[idx] ?? `Leg ${idx}`,
    });
    return {
      index: idx,
      label: labels[idx] ?? `Leg ${idx}`,
      shortLabel: ["Crash", "Dip", "Rally", "Surge"][idx] ?? `L${idx}`,
      marketPda: PublicKey.unique(),
      market,
      state: marketState(market, NOW_TS),
      rule: rules[idx],
      lowerBound: rules[idx].low ?? null,
      upperBound: rules[idx].high ?? null,
    };
  });

  return {
    id: `mock-v4-${kind}`,
    kind,
    groupPda: PublicKey.unique(),
    isNativeGroup: kind === "exhaustive_group",
    groupId: 4,
    rawName: "CTR|SOL|60.00|6.6|DEC16",
    title: "SOL/USD v4 Quant Test Strip",
    shortTitle: "SOL v4",
    subtitle: "Skewed multi-leg test strip",
    expiryLabel: "Dec 16",
    asset: "SOL",
    anchorPrice: 60,
    halfSpanPct: 6.67,
    tag: "DEC16",
    startTs: NOW_TS - 3600,
    endTs,
    resolved: false,
    winningLeg: -1,
    authority: PublicKey.default,
    thresholds: kind === "exhaustive_group" ? thresholds : [54, 58, 62, 66],
    legs,
  };
}

describe("CONTOUR v4 quantitative payoff & Pyth Kelly alpha optimizers", () => {
  it("equalizes multi-leg payouts within < 2% on skewed odds and unequal L_eff pools", () => {
    const strip = makeSkewedStrip([0.13, 0.34, 0.39, 0.42], [110_000_000, 300_000_000, 260_000_000, 540_000_000]);
    const naiveStraddle = getPresetAllocations(strip, "straddle");
    const naiveSol = solveContourStrategy(strip, naiveStraddle, 40, 100, 60, "long", NOW_TS);
    const naiveOuts = naiveSol.orders.map((o) => o.expectedTokens);
    const naiveSpread = (Math.max(...naiveOuts) - Math.min(...naiveOuts)) / Math.max(...naiveOuts);
    expect(naiveSpread).toBeGreaterThan(0.4);

    const equalized = solveEqualPayoutWeights(strip, naiveStraddle, 40, NOW_TS);
    expect(equalized).toHaveLength(4);
    expect(equalized[1].weight).toBe(0);
    expect(equalized[2].weight).toBe(0);
    expect(equalized[0].weight).toBeGreaterThanOrEqual(1);
    expect(equalized[3].weight).toBeGreaterThan(equalized[0].weight);

    for (const item of equalized) {
      expect(Number.isInteger(item.weight)).toBe(true);
      expect(item.weight).toBeGreaterThanOrEqual(0);
      expect(item.weight).toBeLessThanOrEqual(100);
    }

    const eqSol = solveContourStrategy(strip, equalized, 40, 100, 60, "long", NOW_TS);
    const eqOuts = eqSol.orders.map((o) => o.expectedTokens);
    expect(eqOuts).toHaveLength(2);
    const eqSpread = (Math.max(...eqOuts) - Math.min(...eqOuts)) / Math.max(...eqOuts);
    expect(eqSpread).toBeLessThan(0.02);

    // Also equalizes 3-leg mixed Yes/No allocations and defaults all-zero allocations to outer wings
    const mixed: LegAllocationInput[] = [
      { legIndex: 0, weight: 40, side: "yes" },
      { legIndex: 1, weight: 30, side: "no" },
      { legIndex: 2, weight: 0, side: "yes" },
      { legIndex: 3, weight: 30, side: "yes" },
    ];
    const eqMixed = solveEqualPayoutWeights(strip, mixed, 60, NOW_TS);
    expect(eqMixed[1].side).toBe("no");
    const mixedSol = solveContourStrategy(strip, eqMixed, 60, 100, 60, "long", NOW_TS);
    const mixedOuts = mixedSol.orders.map((o) => o.expectedTokens);
    const mixedSpread = (Math.max(...mixedOuts) - Math.min(...mixedOuts)) / Math.max(...mixedOuts);
    expect(mixedSpread).toBeLessThan(0.02);

    const zeroAllocs = strip.legs.map((l) => ({ legIndex: l.index, weight: 0, side: "yes" as const }));
    const fallbackWings = solveEqualPayoutWeights(strip, zeroAllocs, 25, NOW_TS);
    expect(fallbackWings[0].weight).toBeGreaterThan(0);
    expect(fallbackWings[3].weight).toBeGreaterThan(0);
    expect(fallbackWings[1].weight).toBe(0);
    expect(fallbackWings[2].weight).toBe(0);
  });

  it("selects positive-EV mispriced Yes and No legs via solveKellyEdgeWeights and never returns all-zero", () => {
    // Spot surged to $67 while Surge >$64 is stale at 12% and Crash <$56 is overpriced at 62%
    const mispriced = makeSkewedStrip([0.62, 0.24, 0.22, 0.12]);
    const kelly = solveKellyEdgeWeights(mispriced, 25, 67, NOW_TS);

    expect(kelly).toHaveLength(4);
    const totalW = kelly.reduce((s, a) => s + a.weight, 0);
    expect(totalW).toBeGreaterThan(0);

    // Leg 0 (Crash <$56 priced at 62% when spot is $67) has strong NO edge; Leg 3 (Surge >$64 at 12%) has strong YES edge
    expect(kelly[0].weight).toBeGreaterThan(0);
    expect(kelly[0].side).toBe("no");
    expect(kelly[3].weight).toBeGreaterThan(0);
    expect(kelly[3].side).toBe("yes");

    // Near-efficient strip where all post-2%-fee edges <= 0.5%: fallback still allocates 100% to single least-drag leg
    const preliminary = analyzeStripPythAlpha(makeSkewedStrip([0.22, 0.28, 0.28, 0.22]), 25, 60, NOW_TS);
    const efficientStrip = makeSkewedStrip(preliminary.fairProbs);
    const fallbackKelly = solveKellyEdgeWeights(efficientStrip, 25, 60, NOW_TS);
    const activeFallback = fallbackKelly.filter((a) => a.weight > 0);
    expect(activeFallback).toHaveLength(1);
    expect(activeFallback[0].weight).toBe(100);
  });

  it("returns finite NaN-free metrics from analyzeStripPythAlpha across exhaustive and strike_ladder strips", () => {
    const exhaustive = makeSkewedStrip([0.14, 0.25, 0.25, 0.14]);
    const alpha = analyzeStripPythAlpha(exhaustive, 50, 64.5, NOW_TS);

    expect(Number.isFinite(alpha.impliedVol)).toBe(true);
    expect(alpha.impliedVol).toBeGreaterThan(0);
    expect(Number.isFinite(alpha.kellyEvUsdc)).toBe(true);
    expect(alpha.kellyEvUsdc).toBeGreaterThan(0);
    expect(Number.isFinite(alpha.kellyRoiPct)).toBe(true);
    expect(alpha.kellyRoiPct).toBeGreaterThan(0);
    expect(Number.isFinite(alpha.bestEdgePct)).toBe(true);
    expect(alpha.bestEdgePct).toBeGreaterThan(0);
    expect(alpha.bestLegIndex).toBe(3);
    expect(alpha.bestSide).toBe("yes");
    expect(alpha.fairProbs).toHaveLength(4);
    expect(alpha.marketProbs).toHaveLength(4);

    // Degenerate / non-finite stake & spot inputs on a strike_ladder never emit NaN, Infinity, or -0
    const ladder = makeSkewedStrip([0.18, 0.32, 0.31, 0.16], undefined, "strike_ladder");
    const ladderAlpha = analyzeStripPythAlpha(ladder, Number.NaN, 0, NOW_TS);
    for (const num of [
      ladderAlpha.impliedVol,
      ladderAlpha.kellyEvUsdc,
      ladderAlpha.kellyRoiPct,
      ladderAlpha.bestEdgePct,
      ...ladderAlpha.fairProbs,
      ...ladderAlpha.marketProbs,
    ]) {
      expect(Number.isFinite(num)).toBe(true);
      expect(Object.is(num, -0)).toBe(false);
    }
    expect(ladderAlpha.kellyAllocations.some((a) => a.weight > 0)).toBe(true);
  });
});
