import { PublicKey } from "@solana/web3.js";
import { BN } from "@anchor-lang/core";
import type { MarketAccount } from "@pm-amm/sdk";
import { capitalPhi, phi } from "@pm-amm/sdk/math";

/** Encode a float into I80F48 fixed-point BN (48 fractional bits). */
export function toI80F48(val: number): BN {
  const hi = Math.floor(val);
  const frac = Math.round((val - hi) * 2 ** 32);
  return new BN(hi).shln(48).add(new BN(frac).shln(16));
}

export function makeMockMarket(opts: {
  price: number;
  lEffAtLast?: number;
  endTs?: number;
  lastAccrualTs?: number;
  name?: string;
}): MarketAccount {
  const now = 1_800_000_000;
  const endTs = opts.endTs ?? now + 86_400;
  const lastAccrualTs = opts.lastAccrualTs ?? now;
  const lEff = opts.lEffAtLast ?? 50_000_000;
  const lZero = lEff / Math.sqrt(Math.max(endTs - lastAccrualTs, 1));

  let lo = -6;
  let hi = 6;
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2;
    if (capitalPhi(mid) < opts.price) lo = mid;
    else hi = mid;
  }
  const u = (lo + hi) / 2;
  const y = lEff * (u * capitalPhi(u) + phi(u));
  const x = y - u * lEff;

  return {
    authority: PublicKey.default,
    marketId: new BN(1),
    collateralMint: PublicKey.default,
    yesMint: PublicKey.default,
    noMint: PublicKey.default,
    vault: PublicKey.default,
    startTs: new BN(now - 3600),
    endTs: new BN(endTs),
    lZero: toI80F48(lZero),
    reserveYes: toI80F48(x),
    reserveNo: toI80F48(y),
    lastAccrualTs: new BN(lastAccrualTs),
    cumYesPerShare: new BN(0),
    cumNoPerShare: new BN(0),
    totalYesDistributed: new BN(0),
    totalNoDistributed: new BN(0),
    totalLpShares: toI80F48(100),
    resolved: false,
    winningSide: 0,
    bump: 255,
    name: Array.from(new TextEncoder().encode(opts.name ?? "Mock Market")),
    initialPriceBps: Math.round(opts.price * 10_000),
    group: PublicKey.default,
  } as unknown as MarketAccount;
}
