import { PublicKey } from "@solana/web3.js";
import type { SupportedAsset } from "../lib/constants";

export type StripKind = "exhaustive_group" | "strike_ladder";

export interface LegPayoffRule {
  op: "lt" | "gt" | "range" | "categorical";
  low?: number;
  high?: number;
}

export interface CuratedLegSpec {
  shortLabel: string;
  displayLabel: string;
  marketPda: string;
  rule: LegPayoffRule;
}

export interface CuratedStripSpec {
  id: string;
  kind: StripKind;
  asset: SupportedAsset;
  title: string;
  shortTitle: string;
  subtitle: string;
  expiryLabel: string;
  groupPda?: string; // present for native on-chain pm-AMM GroupMarket
  anchorPrice: number;
  halfSpanPct: number;
  thresholds: number[];
  legs: CuratedLegSpec[];
}

/**
 * Verified live deep-liquidity Solana Devnet pm-AMM pools (Program GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y)
 * remaining live throughout the Dec 8 - Dec 15, 2026 judging period.
 */
export const CURATED_DEVNET_STRIPS: CuratedStripSpec[] = [
  {
    id: "sol-band-dec19",
    kind: "exhaustive_group",
    asset: "SOL",
    title: "SOL/USD Exhaustive Band Strip · Dec 19",
    shortTitle: "SOL BAND",
    subtitle: "Native 3-leg pm-AMM GroupMarket · Deep L_eff · Live Coherence Arb",
    expiryLabel: "DEC 19",
    groupPda: "GYHUREXPUe4qc1wsXQxsHQrhrUv2fw4bDMjxXEKkDrH3",
    anchorPrice: 57.0,
    halfSpanPct: 8.8,
    thresholds: [52, 62],
    legs: [
      {
        shortLabel: "CRASH <$52",
        displayLabel: "SOL below $52",
        marketPda: "HejiTDoo8Y3oJ6X62DByrYD8QfbFLjYKwiqLGcq9vKQz",
        rule: { op: "lt", high: 52 },
      },
      {
        shortLabel: "RANGE $52-$62",
        displayLabel: "SOL $52 to $62",
        marketPda: "BgNcWuPqfs7ntUe5971kP194zf2dmTybscor6AYLENa8",
        rule: { op: "range", low: 52, high: 62 },
      },
      {
        shortLabel: "SURGE >$62",
        displayLabel: "SOL above $62",
        marketPda: "GuEdeJUWiGEXyhgU4aGhuHFNfxmpxHSaxbgxiKViS4pk",
        rule: { op: "gt", low: 62 },
      },
    ],
  },
  {
    id: "btc-ladder-dec",
    kind: "strike_ladder",
    asset: "BTC",
    title: "BTC/USD 4-Strike Convexity Ladder · Dec 14–20",
    shortTitle: "BTC LADDER",
    subtitle: "Synthetic 4-pool pm-AMM options strip ($38k / $42k / $50.5k / $56k) · L_eff up to 5,293",
    expiryLabel: "DEC 14–20",
    anchorPrice: 46850,
    halfSpanPct: 10.5,
    thresholds: [38000, 42000, 50500, 56000],
    legs: [
      {
        shortLabel: "CRASH <$38k",
        displayLabel: "BTC < $38,000 (Dec 20)",
        marketPda: "RZ62EmGdqKEzqDD3TQv8rBcC8QA1HekJUp6pfXVmudk",
        rule: { op: "lt", high: 38000 },
      },
      {
        shortLabel: "DIP <$42k",
        displayLabel: "BTC < $42,000 (Dec 20)",
        marketPda: "F8VvSW8aAFM9vB22TiBH6dp1FTRAj45tkvjTVMVDAJfx",
        rule: { op: "lt", high: 42000 },
      },
      {
        shortLabel: "RALLY >$50.5k",
        displayLabel: "BTC > $50,500 (Dec 17)",
        marketPda: "5rLRmseuxS1Y8KcDBbJR77ogjJhLWin9C7i36xye2Giy",
        rule: { op: "gt", low: 50500 },
      },
      {
        shortLabel: "SURGE >$56k",
        displayLabel: "BTC > $56,000 (Dec 14)",
        marketPda: "8F2HkUvxz9QVxKTvmFoRAok4hid1g5CEo2GCkTHo5TVj",
        rule: { op: "gt", low: 56000 },
      },
    ],
  },
  {
    id: "eth-ladder-dec",
    kind: "strike_ladder",
    asset: "ETH",
    title: "ETH/USD 4-Strike Convexity Ladder · Dec 14–19",
    shortTitle: "ETH LADDER",
    subtitle: "Synthetic 4-pool pm-AMM strip ($1,435 / $1,450 / $1,500 / $1,575) · L_eff up to 4,099",
    expiryLabel: "DEC 14–19",
    anchorPrice: 1463,
    halfSpanPct: 4.5,
    thresholds: [1435, 1450, 1500, 1575],
    legs: [
      {
        shortLabel: "CRASH <$1,435",
        displayLabel: "ETH < $1,435 (Dec 16)",
        marketPda: "3oDBfpjPD21hFrQ1a5KTYsHFH3rDRnmNoQnYBi2KX3ne",
        rule: { op: "lt", high: 1435 },
      },
      {
        shortLabel: "PIVOT >$1,450",
        displayLabel: "ETH > $1,450 (Fri UTC)",
        marketPda: "2iocZZGUZisi6Z6wRRSFgePr4cAvjCrmPBQAgiLsHxHD",
        rule: { op: "gt", low: 1450 },
      },
      {
        shortLabel: "RALLY >$1,500",
        displayLabel: "ETH > $1,500 (Dec 19)",
        marketPda: "E1eJC4ANMPBfE8VLzqYJ8Wq3J6WabtftX2Tw3jpBefSr",
        rule: { op: "gt", low: 1500 },
      },
      {
        shortLabel: "SURGE >$1,575",
        displayLabel: "ETH > $1,575 (Dec 14)",
        marketPda: "78whdp4S72fK3JKG4q4JWL4quQBh1TpJq3vyHinNrNPq",
        rule: { op: "gt", low: 1575 },
      },
    ],
  },
  {
    id: "crypto-basket-dec25",
    kind: "exhaustive_group",
    asset: "SOL",
    title: "Relative Outperformance Basket · Dec 25",
    shortTitle: "REL PERP",
    subtitle: "Native 4-leg GroupMarket (SOL vs ETH vs BTC vs HYPE) · Live Over-Sum Dutch-Book Arb",
    expiryLabel: "DEC 25",
    groupPda: "9nNCnQ3iaQ2E6hxoMwbGsv3wnbnmzkHHJLwJbiLxQqZn",
    anchorPrice: 61.5,
    halfSpanPct: 5.0,
    thresholds: [58.5, 61.5, 64.5],
    legs: [
      {
        shortLabel: "SOL WINS",
        displayLabel: "SOL outperforms through Dec 25",
        marketPda: "A98knwAuNyaBedRybXeSFJCriwcj2ViUjVHJoBkBmqo9",
        rule: { op: "categorical" },
      },
      {
        shortLabel: "ETH WINS",
        displayLabel: "ETH outperforms through Dec 25",
        marketPda: "AXv2U9AtfT82H7gQwuu2FVhGFQqtSMKS5hpxUfBQGSq3",
        rule: { op: "categorical" },
      },
      {
        shortLabel: "BTC WINS",
        displayLabel: "BTC outperforms through Dec 25",
        marketPda: "BdiYNgTrAGrZwEHXDSQZSJzTR7cMLx2oGfpiVmwdgXEK",
        rule: { op: "categorical" },
      },
      {
        shortLabel: "HYPE WINS",
        displayLabel: "HYPE outperforms through Dec 25",
        marketPda: "3oyiEwgv6qE8PUCcyV34B5ansX8THjs2vydfxh35wtdR",
        rule: { op: "categorical" },
      },
    ],
  },
];

export const CURATED_BET_VAULTS: Array<{ pda: string; asset: SupportedAsset; category: string }> = [
  {
    pda: "pDJnJurrkLU48mVSUzfMF45Jtcx6qZ4Cb27JwjTTzBZ",
    asset: "SOL",
    category: "SOL Breakout",
  },
  {
    pda: "45s58kgrApBphfFikVHJazt8S6cfkWQTDaiG8Kh9C96K",
    asset: "BTC",
    category: "BTC Macro",
  },
  {
    pda: "rTpc41dSLtyZnoQ1F8KUapbbp4cUoPuNMwKs18HXFaN",
    asset: "BTC",
    category: "FOMC Catalyst",
  },
  {
    pda: "35qh5ZfjJkcEQDvTSXMWRQ4jeyUTUPDxgQWoQDBhx6D7",
    asset: "SOL",
    category: "Event Duel",
  },
];

export const VERIFIED_RESOLVED_DEVNET_MARKETS: Array<{
  pda: string;
  asset: SupportedAsset;
  label: string;
}> = [
  {
    pda: "JDqWb4T3t5eFJZxqkiTjJdeMGqK4vby1WrWUtKHkTD7M",
    asset: "SOL",
    label: "SOL > $63 at 12:45 UTC",
  },
  {
    pda: "JDuxHrwuaSKsPXX4pR8eofNBeAFqX6YPGU5wTiuC3Tmm",
    asset: "BTC",
    label: "BTC > $47,900 @ 1796644800",
  },
  {
    pda: "JDoXuvnbxCGrFSvwoicQJyWnyL2ta1xQQEcPnU3Q4MVz",
    asset: "SOL",
    label: "SOL > $51.95 at 12-06 19:00 UTC?",
  },
];

export function collectAllCuratedMarketPdas(): PublicKey[] {
  const seen = new Set<string>();
  const out: PublicKey[] = [];
  for (const strip of CURATED_DEVNET_STRIPS) {
    for (const leg of strip.legs) {
      if (!seen.has(leg.marketPda)) {
        seen.add(leg.marketPda);
        out.push(new PublicKey(leg.marketPda));
      }
    }
  }
  for (const rm of VERIFIED_RESOLVED_DEVNET_MARKETS) {
    if (!seen.has(rm.pda)) {
      seen.add(rm.pda);
      out.push(new PublicKey(rm.pda));
    }
  }
  return out;
}
