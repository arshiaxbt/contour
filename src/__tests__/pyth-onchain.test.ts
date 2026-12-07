import { describe, it, expect } from "vitest";
import { parsePythPriceUpdateV2 } from "../lib/pyth-onchain";

describe("parsePythPriceUpdateV2", () => {
  it("decodes little-endian PriceUpdateV2 bytes at offset 73 accurately", () => {
    const buf = new Uint8Array(134);
    const view = new DataView(buf.buffer);
    // Simulate SOL/USD = $61.4775 +/- $0.0172, exponent = -8, ts = 1796648274
    view.setBigInt64(73, 6147750000n, true);
    view.setBigUint64(81, 1720000n, true);
    view.setInt32(89, -8, true);
    view.setBigInt64(93, 1796648274n, true);

    const parsed = parsePythPriceUpdateV2(
      buf,
      "SOL",
      "7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE",
    );

    expect(parsed).not.toBeNull();
    expect(parsed!.asset).toBe("SOL");
    expect(parsed!.price).toBeCloseTo(61.4775, 4);
    expect(parsed!.confidence).toBeCloseTo(0.0172, 4);
    expect(parsed!.exponent).toBe(-8);
    expect(parsed!.publishTime).toBe(1796648274);
  });

  it("rejects truncated or corrupted account buffers", () => {
    expect(parsePythPriceUpdateV2(new Uint8Array(40), "SOL", "test")).toBeNull();
    const zeroBuf = new Uint8Array(134);
    expect(parsePythPriceUpdateV2(zeroBuf, "BTC", "test")).toBeNull();
  });
});
