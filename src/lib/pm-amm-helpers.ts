/**
 * Official accrual-aware pm-AMM helpers: exact state rescaling, 6-direction swap quotes
 * (including 2% USDC-leg protocol fee and Z_CLAMP = 5.9), slippage bounds, and batched RPC reads.
 */
import type { PublicKey } from "@solana/web3.js";
import type { MarketAccount, PmAmmClient, SwapDirection } from "@pm-amm/sdk";
import { capitalPhi, i80f48ToNumber, phi } from "@pm-amm/sdk/math";

const FEE_BPS = 200; // 2% on USDC leg; YES<->NO is free
const Z_CLAMP = 5.9; // on-chain program clamps sell-side z to ±5.9

export interface MarketState {
  /** YES / NO reserves rescaled to `now` (raw 6-dp units). */
  x: number;
  y: number;
  lZero: number;
  lEff: number;
  /** YES price in [0, 1] (winning side once resolved). */
  price: number;
  secondsLeft: number;
  expired: boolean;
  resolved: boolean;
  /** Market.winningSide: 0 = unresolved, 1 = YES, 2 = NO. */
  winner: "yes" | "no" | null;
}

export interface SwapQuote {
  /** Net tokens/USDC received in raw 6-dp units (after 2% fee). */
  out: number;
  /** Fee charged on the USDC leg in raw 6-dp units. */
  fee: number;
  /** Effective execution ratio: out / amountIn. */
  avgPrice: number;
  /** Price before swap. */
  priceBefore: number;
  /** Estimated YES price after swap. */
  priceAfter: number;
}

export const nowSecs = () => Math.floor(Date.now() / 1000);

/** Decode fixed-width Anchor byte array name cleanly without trailing null bytes. */
export function decodeOnChainName(bytes: number[] | Uint8Array | string): string {
  if (typeof bytes === "string") return bytes.replace(/\0+$/, "").trim();
  const arr = bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes);
  let end = arr.length;
  while (end > 0 && arr[end - 1] === 0) end--;
  return new TextDecoder().decode(arr.subarray(0, end)).trim();
}

/** State of a market as the on-chain pm-AMM program sees it at `now` (post-accrual). */
export function marketState(m: MarketAccount, now = nowSecs()): MarketState {
  const endTs = m.endTs.toNumber();
  const lZero = i80f48ToNumber(m.lZero);
  const secondsLeft = Math.max(endTs - now, 0);
  const lEff = lZero * Math.sqrt(Math.max(endTs - now, 1));
  const lLast = lZero * Math.sqrt(Math.max(endTs - m.lastAccrualTs.toNumber(), 1));
  const scale = lLast > 0 ? lEff / lLast : 0;
  const x = i80f48ToNumber(m.reserveYes) * scale;
  const y = i80f48ToNumber(m.reserveNo) * scale;
  const winner = m.winningSide === 1 ? "yes" : m.winningSide === 2 ? "no" : null;
  const price = winner
    ? winner === "yes"
      ? 1
      : 0
    : lEff > 0
      ? capitalPhi((y - x) / lEff)
      : 0.5;

  return {
    x,
    y,
    lZero,
    lEff,
    price,
    secondsLeft,
    expired: secondsLeft === 0,
    resolved: m.resolved,
    winner,
  };
}

// pm-AMM Gaussian invariant: x = L(u*Phi(u) + phi(u) - u), y = L(u*Phi(u) + phi(u)), u = (y - x) / L
const base = (u: number) => u * capitalPhi(u) + phi(u);

function solveU(f: (u: number) => number, target: number, increasing: boolean): number {
  let lo = -40;
  let hi = 40;
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    const v = f(mid);
    if (increasing ? v < target : v > target) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

const xFromY = (y: number, L: number) => y - L * solveU(base, y / L, true);
const yFromX = (x: number, L: number) => {
  const u = solveU((v) => base(v) - v, x / L, false);
  return x + u * L;
};

function curveOutAndAfterPrice(
  s: MarketState,
  dir: SwapDirection,
  dIn: number,
): { gross: number; priceAfter: number } {
  const { x, y, lEff: L } = s;
  if (L <= 0 || dIn <= 0) return { gross: 0, priceAfter: s.price };
  const clampZ = (z: number) => Math.max(-Z_CLAMP, Math.min(Z_CLAMP, z));

  switch (dir) {
    case "usdcToYes": {
      const xNew = xFromY(y + dIn, L);
      const yNew = y + dIn;
      return {
        gross: dIn + (x - xNew),
        priceAfter: capitalPhi((yNew - xNew) / L),
      };
    }
    case "usdcToNo": {
      const yNew = yFromX(x + dIn, L);
      const xNew = x + dIn;
      return {
        gross: dIn + (y - yNew),
        priceAfter: capitalPhi((yNew - xNew) / L),
      };
    }
    case "yesToUsdc": {
      const z = clampZ((y - x - dIn) / L);
      const gross = y - L * base(z);
      return { gross, priceAfter: capitalPhi(z) };
    }
    case "noToUsdc": {
      const z = clampZ((y - x + dIn) / L);
      const gross = x - L * (base(z) - z);
      return { gross, priceAfter: capitalPhi(z) };
    }
    case "yesToNo": {
      const yNew = yFromX(x + dIn, L);
      return {
        gross: y - yNew,
        priceAfter: capitalPhi((yNew - (x + dIn)) / L),
      };
    }
    case "noToYes": {
      const xNew = xFromY(y + dIn, L);
      return {
        gross: x - xNew,
        priceAfter: capitalPhi((y + dIn - xNew) / L),
      };
    }
  }
}

/**
 * Exact quote for `client.send.swap` / `client.ix.swap`.
 * `amountIn` is in RAW 6-dp micro-units (e.g. 5_000_000 = 5 mUSDC or 5 outcome tokens).
 */
export function quoteSwap(
  m: MarketAccount,
  direction: SwapDirection,
  amountIn: number,
  now = nowSecs(),
): SwapQuote {
  const s = marketState(m, now);
  if (s.resolved || s.expired) {
    throw new Error("Market is resolved or expired: swaps disabled");
  }
  if (amountIn <= 0) {
    return {
      out: 0,
      fee: 0,
      avgPrice: 0,
      priceBefore: s.price,
      priceAfter: s.price,
    };
  }
  const usdcIn = direction === "usdcToYes" || direction === "usdcToNo";
  const usdcOut = direction === "yesToUsdc" || direction === "noToUsdc";
  const feeIn = usdcIn ? Math.floor((amountIn * FEE_BPS) / 10_000) : 0;
  const { gross: grossFloat, priceAfter } = curveOutAndAfterPrice(
    s,
    direction,
    amountIn - feeIn,
  );
  const gross = Math.max(Math.floor(grossFloat), 0);
  const feeOut = usdcOut ? Math.floor((gross * FEE_BPS) / 10_000) : 0;
  const out = Math.max(gross - feeOut, 0);
  return {
    out,
    fee: feeIn + feeOut,
    avgPrice: amountIn > 0 ? out / amountIn : 0,
    priceBefore: s.price,
    priceAfter,
  };
}

/** Slippage-protected `minOutput` for swap instructions (default 100 bps = 1%). */
export function minOutput(q: SwapQuote, slippageBps = 100): number {
  return Math.max(Math.floor((q.out * (10_000 - slippageBps)) / 10_000), 0);
}

/**
 * Batch-read multiple MarketAccounts in a single RPC call via Anchor fetchMultiple.
 */
export async function fetchMarkets(
  client: PmAmmClient,
  pdas: PublicKey[],
): Promise<(MarketAccount | null)[]> {
  if (pdas.length === 0) return [];
  const ns = client.program.account as unknown as {
    market: { fetchMultiple(a: PublicKey[]): Promise<(MarketAccount | null)[]> };
  };
  return ns.market.fetchMultiple(pdas);
}
