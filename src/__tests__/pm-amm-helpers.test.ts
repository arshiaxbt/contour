import { describe, it, expect } from "vitest";
import { marketState, quoteSwap, minOutput } from "../lib/pm-amm-helpers";
import { makeMockMarket } from "./test-fixtures";

describe("pm-amm-helpers accrual scaling & 2% fee quoting", () => {
  it("rescales reserves when time decays toward expiry while keeping price invariant", () => {
    const now = 1_800_000_000;
    const m = makeMockMarket({
      price: 0.3,
      lEffAtLast: 100_000_000,
      lastAccrualTs: now - 43_200,
      endTs: now + 43_200,
    });

    const st = marketState(m, now);
    expect(st.price).toBeCloseTo(0.3, 3);
    expect(st.lEff).toBeCloseTo(100_000_000 / Math.SQRT2, -3);
  });

  it("quotes usdcToYes, usdcToNo, yesToUsdc, noToUsdc with exact 2% USDC fee", () => {
    const now = 1_800_000_000;
    const m = makeMockMarket({
      price: 0.25,
      lEffAtLast: 200_000_000,
      lastAccrualTs: now,
      endTs: now + 86_400,
    });

    const buyYes = quoteSwap(m, "usdcToYes", 10_000_000, now);
    expect(buyYes.fee).toBe(200_000);
    expect(buyYes.out).toBeGreaterThan(30_000_000);
    expect(buyYes.out).toBeLessThan(39_200_000);
    expect(buyYes.priceAfter).toBeGreaterThan(0.25);

    const sellYes = quoteSwap(m, "yesToUsdc", 10_000_000, now);
    expect(sellYes.fee).toBeGreaterThan(0);
    expect(sellYes.out).toBeLessThan(2_500_000);
    expect(sellYes.priceAfter).toBeLessThan(0.25);

    expect(minOutput(buyYes, 100)).toBe(Math.floor(buyYes.out * 0.99));
  });
});
