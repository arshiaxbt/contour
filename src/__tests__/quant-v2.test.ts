import { describe, expect, it } from "vitest";
import { PublicKey } from "@solana/web3.js";
import { makeMockMarket } from "./test-fixtures";
import {
  clampNegZero,
  fmtPct,
  fmtPrice,
  fmtSignedPct,
  fmtSignedUsd,
  fmtUsd,
} from "../lib/number-format";
import {
  computeStripImpliedVol,
  marketState,
  quoteSwap,
  quoteSwapMemoized,
  quoteVirtualLadderRungs,
} from "../lib/pm-amm-helpers";
import {
  computePayoffHeatmapGrid,
  computePerpWickLiqProbPct,
  getPresetAllocations,
  solveContourStrategy,
  solveUsdcForTargetTokens,
} from "../lib/payoff-solver";
import type { ContourStrip } from "../lib/contour-strips";

function makeMockStrip(): ContourStrip {
  const now = 1_800_000_000;
  const endTs = now + 86_400 * 7;
  const prices = [0.22, 0.28, 0.28, 0.22];
  const labels = ["Crash <$58", "Dip $58-$60", "Rally $60-$62", "Surge >$62"];
  const rules = [
    { op: "lt" as const, high: 58 },
    { op: "range" as const, low: 58, high: 60 },
    { op: "range" as const, low: 60, high: 62 },
    { op: "gt" as const, low: 62 },
  ];

  const legs = prices.map((p, idx) => {
    const market = makeMockMarket({ price: p, lEffAtLast: 300_000_000, endTs, lastAccrualTs: now, name: labels[idx] });
    return {
      index: idx,
      label: labels[idx],
      shortLabel: ["Crash", "Dip", "Rally", "Surge"][idx],
      marketPda: PublicKey.unique(),
      market,
      state: marketState(market, now),
      rule: rules[idx],
      lowerBound: rules[idx].low ?? null,
      upperBound: rules[idx].high ?? null,
    };
  });

  return {
    id: "mock-sol",
    kind: "exhaustive_group",
    groupPda: PublicKey.unique(),
    isNativeGroup: true,
    groupId: 1,
    rawName: "CTR|SOL|60.00|3.3|DEC16",
    title: "SOL/USD ±3.3% Contour Strip",
    shortTitle: "SOL Dec 16",
    subtitle: "Mock 4-leg strip",
    expiryLabel: "Dec 16",
    asset: "SOL",
    anchorPrice: 60,
    halfSpanPct: 3.33,
    tag: "DEC16",
    startTs: now - 3600,
    endTs,
    resolved: false,
    winningLeg: -1,
    authority: PublicKey.default,
    thresholds: [58, 60, 62],
    legs,
  };
}

describe("number-format institutional rules", () => {
  it("clamps -0.00 and handles non-finite inputs cleanly", () => {
    expect(clampNegZero(-0.0000000001)).toBe(0);
    expect(fmtSignedUsd(-0.0001)).toBe("$0.00");
    expect(fmtUsd(-0.0001)).toBe("$0.00");
    expect(fmtPct(NaN)).toBe("--");
    expect(fmtSignedPct(-0.001)).toBe("0.0%");
    expect(fmtPrice(46740.4, "BTC")).toBe("$46,740");
    expect(fmtPrice(61.06, "SOL")).toBe("$61.06");
  });
});

describe("pm-AMM closed-form quant v2 engine", () => {
  const now = 1_800_000_000;

  it("matches exact quoteSwap via memoized Newton solver and O(1) closed-form target-token inverse", () => {
    const strip = makeMockStrip();
    const leg = strip.legs[0];

    const qDirect = quoteSwap(leg.market, "usdcToYes", 25_000_000, now);
    const qMemo = quoteSwapMemoized(leg.marketPda.toBase58(), leg.market, "usdcToYes", 25_000_000, now);
    expect(qMemo.out).toBe(qDirect.out);

    const invYes = solveUsdcForTargetTokens(leg, "usdcToYes", 40_000_000, now);
    expect(invYes.quote.out).toBeGreaterThanOrEqual(40_000_000);
    expect(invYes.quote.out - 40_000_000).toBeLessThan(25);

    const invNo = solveUsdcForTargetTokens(leg, "usdcToNo", 40_000_000, now);
    expect(invNo.quote.out).toBeGreaterThanOrEqual(40_000_000);
    expect(invNo.quote.out - 40_000_000).toBeLessThan(25);
  });

  it("produces monotone closed-form virtual CLOB depth ladder rungs and positive strip IV", () => {
    const strip = makeMockStrip();
    const rungs = quoteVirtualLadderRungs(strip.legs[0].market, "yes", now);
    expect(rungs.length).toBeGreaterThanOrEqual(4);
    for (let i = 1; i < rungs.length; i++) {
      expect(rungs[i].cumUsdc).toBeGreaterThan(rungs[i - 1].cumUsdc);
      expect(rungs[i].impactBps).toBeGreaterThanOrEqual(rungs[i - 1].impactBps);
    }

    const iv = computeStripImpliedVol(
      strip.thresholds,
      strip.legs.map((l) => l.state.price),
      60,
      86_400 * 7,
      true,
    );
    expect(iv).toBeGreaterThan(0.2);
    expect(iv).toBeLessThan(2.2);
  });

  it("computes pre-expiry MTM curves, 2D heatmap, Greeks, PoP%, scenarios, and Brownian wick-liq risk", () => {
    const strip = makeMockStrip();
    const allocs = getPresetAllocations(strip, "straddle");
    const sol = solveContourStrategy(strip, allocs, 25, 100, 60, "long", now);

    // At-spot early-exit now reflects round-trip entry/exit fees (< 0), while wings stay profitable at expiry
    const spotPt = sol.curve.reduce((best, p) =>
      Math.abs(p.price - 60) < Math.abs(best.price - 60) ? p : best,
    );
    expect(spotPt.mtmNowPnlUsdc).toBeLessThan(0);
    expect(sol.maxNetPnlUsdc).toBeGreaterThan(15);

    // Straddle should have positive convexity (Gamma > 0) and non-zero PoP%
    expect(sol.analytics.popExpiryPct).toBeGreaterThan(25);
    expect(sol.analytics.popExpiryPct).toBeLessThan(95);
    expect(sol.analytics.netGamma).toBeGreaterThan(0);
    expect(sol.analytics.scenarios).toHaveLength(3);
    expect(sol.analytics.breakevenPrices.length).toBeGreaterThanOrEqual(2);

    // 10x long perp over 7d at 75% vol has substantial intra-period wick liquidation probability
    const wickLiq = computePerpWickLiqProbPct(0.75, 86_400 * 7, "long");
    expect(wickLiq).toBeGreaterThan(25);
    expect(wickLiq).toBeLessThan(80);

    // 2D heatmap returns complete matrix
    const hm = computePayoffHeatmapGrid(strip, sol, 60, 16, 12, now);
    expect(hm.gridPnl).toHaveLength(16);
    expect(hm.gridPnl[0]).toHaveLength(12);
    expect(hm.maxPnl).toBeGreaterThan(0);
  });
});
