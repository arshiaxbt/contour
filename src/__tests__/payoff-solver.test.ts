import { describe, it, expect } from "vitest";
import { PublicKey } from "@solana/web3.js";
import type { ContourStrip } from "../lib/contour-strips";
import { marketState } from "../lib/pm-amm-helpers";
import {
  analyzeCoherenceArb,
  getPresetAllocations,
  solveContourStrategy,
  STRATEGY_PRESETS,
} from "../lib/payoff-solver";
import { makeMockMarket } from "./test-fixtures";

function makeMockStrip(prices: number[]): ContourStrip {
  const now = 1_800_000_000;
  const endTs = now + 86_400;
  const isThree = prices.length === 3;
  const labels = isThree
    ? ["SOL below $52", "SOL $52 to $62", "SOL above $62"]
    : [
        "Crash <$59.65 (-3%)",
        "Dip $59.65-$61.50",
        "Rally $61.50-$63.35",
        "Surge >$63.35 (+3%)",
      ];
  const shortLabels = isThree
    ? ["CRASH <$52", "RANGE $52-$62", "SURGE >$62"]
    : ["CRASH", "DIP", "RALLY", "SURGE"];
  const thresholds = isThree ? [52, 62] : [59.65, 61.5, 63.35];

  return {
    id: "mock-strip",
    kind: "exhaustive_group",
    groupPda: PublicKey.default,
    isNativeGroup: true,
    groupId: 1,
    rawName: "CTR|SOL|61.50|3.0|W1",
    title: "SOL/USD Contour Strip",
    shortTitle: "SOL BAND",
    subtitle: "Mock exhaustive group",
    expiryLabel: "DEC 19",
    asset: "SOL",
    anchorPrice: 61.5,
    halfSpanPct: 3.0,
    tag: "W1",
    startTs: now - 600,
    endTs,
    resolved: false,
    winningLeg: -1,
    authority: PublicKey.default,
    thresholds,
    legs: prices.map((p, i) => {
      const m = makeMockMarket({
        price: p,
        lEffAtLast: 180_000_000,
        lastAccrualTs: now,
        endTs,
        name: labels[i],
      });
      const low = i === 0 ? null : thresholds[i - 1];
      const high = i === thresholds.length ? null : thresholds[i];
      return {
        index: i,
        label: labels[i],
        shortLabel: shortLabels[i],
        marketPda: PublicKey.default,
        market: m,
        state: marketState(m, now),
        rule:
          low == null
            ? { op: "lt", high: high ?? undefined }
            : high == null
              ? { op: "gt", low }
              : { op: "range", low, high: high ?? undefined },
        lowerBound: low,
        upperBound: high,
      };
    }),
  };
}

describe("payoff-solver & coherence arbitrage engine", () => {
  it("computes Breakout Straddle payoff profiting on outer tail buckets", () => {
    const now = 1_800_000_000;
    const strip = makeMockStrip([0.2, 0.3, 0.3, 0.2]);
    const sol = solveContourStrategy(
      strip,
      STRATEGY_PRESETS.straddle.allocations,
      20,
      100,
      61.5,
      "long",
      now,
    );

    expect(sol.orders).toHaveLength(2);
    expect(sol.canFitSingleAtomicTx).toBe(true);
    expect(sol.profitableBuckets).toEqual([0, 3]);
    expect(sol.bucketOutcomes[0].netPnlUsdc).toBeGreaterThan(20);
    expect(sol.bucketOutcomes[3].netPnlUsdc).toBeGreaterThan(20);
    expect(sol.bucketOutcomes[1].grossPayoutUsdc).toBe(0);
    expect(sol.peakMultiple).toBeGreaterThan(2.0);
  });

  it("handles NO legs accurately in exhaustive 4-bucket payout calculations", () => {
    const now = 1_800_000_000;
    const strip = makeMockStrip([0.25, 0.25, 0.25, 0.25]);
    const sol = solveContourStrategy(
      strip,
      [
        { legIndex: 0, weight: 100, side: "no" },
        { legIndex: 1, weight: 0, side: "yes" },
        { legIndex: 2, weight: 0, side: "yes" },
        { legIndex: 3, weight: 0, side: "yes" },
      ],
      10,
      100,
      61.5,
      "long",
      now,
    );
    expect(sol.bucketOutcomes[0].grossPayoutUsdc).toBe(0);
    expect(sol.bucketOutcomes[1].grossPayoutUsdc).toBeGreaterThan(10);
    expect(sol.bucketOutcomes[2].grossPayoutUsdc).toBeGreaterThan(10);
    expect(sol.bucketOutcomes[3].grossPayoutUsdc).toBeGreaterThan(10);
  });

  it("detects live 3-leg SOL Band Dec 19 Over-Sum Dutch-Book arb (sumP = 118.9%)", () => {
    const now = 1_800_000_000;
    const strip3 = makeMockStrip([0.279, 0.487, 0.423]);
    const arb = analyzeCoherenceArb(strip3, 25, 61.48, 100, now);

    expect(arb.isRiskFreeDutchBook).toBe(true);
    expect(arb.mode).toBe("dutch_buy_all_no");
    expect(arb.legs).toHaveLength(3);
    expect(arb.netProfitUsdc).toBeGreaterThan(1.0);
    expect(arb.netRoiPct).toBeGreaterThan(4.0);
  });

  it("detects strict risk-free Dutch-Book arb only when net payout exceeds 2% fee", () => {
    const now = 1_800_000_000;

    const coherent = makeMockStrip([0.25, 0.25, 0.25, 0.25]);
    const resCoherent = analyzeCoherenceArb(coherent, 20, 61.5, 100, now);
    expect(resCoherent.isRiskFreeDutchBook).toBe(false);
    expect(resCoherent.mode).toBe("fair_value_rebalance");

    const underSum = makeMockStrip([0.2, 0.2, 0.2, 0.2]);
    const resUnder = analyzeCoherenceArb(underSum, 20, 61.5, 100, now);
    expect(resUnder.isRiskFreeDutchBook).toBe(true);
    expect(resUnder.mode).toBe("dutch_buy_all_yes");
    expect(resUnder.netProfitUsdc).toBeGreaterThan(2);

    const overSum = makeMockStrip([0.33, 0.33, 0.33, 0.33]);
    const resOver = analyzeCoherenceArb(overSum, 20, 61.5, 100, now);
    expect(resOver.isRiskFreeDutchBook).toBe(true);
    expect(resOver.mode).toBe("dutch_buy_all_no");
    expect(resOver.netProfitUsdc).toBeGreaterThan(1);
  });

  it("evaluates 4-strike BTC convexity ladder Range Condor accurately (both NO legs pay inside range)", () => {
    const now = 1_800_000_000;
    const endTs = now + 86_400 * 7;
    const mk = (p: number, name: string) =>
      makeMockMarket({ price: p, lEffAtLast: 1_000_000_000, lastAccrualTs: now, endTs, name });

    const btcLadder: ContourStrip = {
      id: "btc-ladder",
      kind: "strike_ladder",
      groupPda: PublicKey.default,
      isNativeGroup: false,
      groupId: 0,
      rawName: "BTC Ladder",
      title: "BTC/USD 4-Strike Ladder",
      shortTitle: "BTC",
      subtitle: "Synthetic 4-strike ladder",
      expiryLabel: "DEC 20",
      asset: "BTC",
      anchorPrice: 46850,
      halfSpanPct: 10.5,
      tag: "DEC 20",
      startTs: now - 3600,
      endTs,
      resolved: false,
      winningLeg: -1,
      authority: PublicKey.default,
      thresholds: [38000, 42000, 50500, 56000],
      legs: [
        {
          index: 0,
          label: "BTC < $38k",
          shortLabel: "CRASH <$38k",
          marketPda: PublicKey.default,
          market: mk(0.18, "BTC < $38k"),
          state: marketState(mk(0.18, "BTC < $38k"), now),
          rule: { op: "lt", high: 38000 },
          lowerBound: null,
          upperBound: 38000,
        },
        {
          index: 1,
          label: "BTC < $42k",
          shortLabel: "DIP <$42k",
          marketPda: PublicKey.default,
          market: mk(0.33, "BTC < $42k"),
          state: marketState(mk(0.33, "BTC < $42k"), now),
          rule: { op: "lt", high: 42000 },
          lowerBound: null,
          upperBound: 42000,
        },
        {
          index: 2,
          label: "BTC > $50.5k",
          shortLabel: "RALLY >$50.5k",
          marketPda: PublicKey.default,
          market: mk(0.32, "BTC > $50.5k"),
          state: marketState(mk(0.32, "BTC > $50.5k"), now),
          rule: { op: "gt", low: 50500 },
          lowerBound: 50500,
          upperBound: null,
        },
        {
          index: 3,
          label: "BTC > $56k",
          shortLabel: "SURGE >$56k",
          marketPda: PublicKey.default,
          market: mk(0.12, "BTC > $56k"),
          state: marketState(mk(0.12, "BTC > $56k"), now),
          rule: { op: "gt", low: 56000 },
          lowerBound: 56000,
          upperBound: null,
        },
      ],
    };

    const allocs = getPresetAllocations(btcLadder, "condor");
    const sol = solveContourStrategy(btcLadder, allocs, 20, 100, 46850, "long", now);

    // At $46,850 (inside $42k-$50.5k), BOTH NO(<42k) and NO(>50.5k) pay out!
    const midPt = sol.curve.find((pt) => pt.price >= 46000 && pt.price <= 47500);
    expect(midPt).toBeDefined();
    expect(midPt!.contourPnlUsdc).toBeGreaterThan(5);
  });
});
