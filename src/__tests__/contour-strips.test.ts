import { describe, it, expect } from "vitest";
import {
  buildContourStripNames,
  determineWinningLeg,
  parseContourGroupName,
} from "../lib/contour-strips";

describe("contour-strips encoding & deterministic Pyth resolution", () => {
  it("encodes valid on-chain group names (<=64B) and leg names (<=32B)", () => {
    for (const [asset, spot, span] of [
      ["SOL", 61.48, 3.0],
      ["BTC", 46866, 3.5],
      ["ETH", 1463.19, 3.0],
    ] as const) {
      const built = buildContourStripNames(asset, spot, span, "W1");
      expect(new TextEncoder().encode(built.groupName).length).toBeLessThanOrEqual(64);
      for (const leg of built.legNames) {
        expect(new TextEncoder().encode(leg).length).toBeLessThanOrEqual(32);
      }
      const parsed = parseContourGroupName(built.groupName);
      expect(parsed.isContour).toBe(true);
      expect(parsed.asset).toBe(asset);
      expect(parsed.halfSpanPct).toBeCloseTo(span, 1);
      expect(parsed.anchorPrice).toBeCloseTo(spot, asset === "BTC" ? 0 : 2);
    }
  });

  it("maps settled Pyth prices into mutually exclusive exhaustive buckets", () => {
    const thresholds: [number, number, number] = [59.65, 61.5, 63.35];
    expect(determineWinningLeg(55.0, thresholds)).toBe(0);
    expect(determineWinningLeg(59.64, thresholds)).toBe(0);
    expect(determineWinningLeg(59.65, thresholds)).toBe(1);
    expect(determineWinningLeg(61.49, thresholds)).toBe(1);
    expect(determineWinningLeg(61.5, thresholds)).toBe(2);
    expect(determineWinningLeg(63.34, thresholds)).toBe(2);
    expect(determineWinningLeg(63.35, thresholds)).toBe(3);
    expect(determineWinningLeg(95.0, thresholds)).toBe(3);
  });
});
