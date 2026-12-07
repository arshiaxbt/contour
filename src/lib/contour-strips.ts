import { PublicKey } from "@solana/web3.js";
import type { GroupMarketAccount, MarketAccount } from "@pm-amm/sdk";
import type {
  CuratedStripSpec,
  LegPayoffRule,
  StripKind,
} from "../config/curated-devnet-strips";
import type { SupportedAsset } from "./constants";
import { decodeOnChainName, marketState, type MarketState } from "./pm-amm-helpers";

export interface StripLegDescriptor {
  index: number;
  label: string;
  shortLabel: string;
  marketPda: PublicKey;
  market: MarketAccount;
  state: MarketState;
  rule: LegPayoffRule;
  lowerBound: number | null;
  upperBound: number | null;
}

export interface ContourStrip {
  id: string;
  kind: StripKind;
  groupPda: PublicKey;
  isNativeGroup: boolean;
  groupId: number;
  rawName: string;
  title: string;
  shortTitle: string;
  subtitle: string;
  expiryLabel: string;
  asset: SupportedAsset;
  anchorPrice: number;
  halfSpanPct: number;
  tag: string;
  startTs: number;
  endTs: number;
  resolved: boolean;
  winningLeg: number;
  authority: PublicKey;
  thresholds: number[];
  legs: StripLegDescriptor[];
}

export function formatStrike(price: number, asset: SupportedAsset): string {
  if (asset === "BTC") return `$${Math.round(price).toLocaleString("en-US")}`;
  if (price >= 1000) return `$${price.toFixed(0)}`;
  return `$${price.toFixed(2)}`;
}

/**
 * Build self-describing on-chain names within pm-AMM byte limits:
 * Group name <= 64 bytes, each leg name <= 32 bytes.
 */
export function buildContourStripNames(
  asset: SupportedAsset,
  anchorPrice: number,
  halfSpanPct = 3.0,
  tag = "W1",
): {
  groupName: string;
  legNames: [string, string, string, string];
  thresholds: [number, number, number];
} {
  const decimals = asset === "BTC" ? 0 : 2;
  const anchorRounded = Number(anchorPrice.toFixed(decimals));
  const delta = anchorRounded * (halfSpanPct / 100);
  const b1 = Number((anchorRounded - delta).toFixed(decimals));
  const b2 = anchorRounded;
  const b3 = Number((anchorRounded + delta).toFixed(decimals));

  const groupName = `CTR|${asset}|${anchorRounded.toFixed(decimals)}|${halfSpanPct.toFixed(1)}|${tag}`;
  const pctStr =
    halfSpanPct % 1 === 0 ? `${halfSpanPct.toFixed(0)}%` : `${halfSpanPct.toFixed(1)}%`;
  const fmt = (n: number) => (asset === "BTC" ? `$${Math.round(n)}` : `$${n.toFixed(2)}`);

  const legNames: [string, string, string, string] = [
    `Crash <${fmt(b1)} (-${pctStr})`,
    `Dip ${fmt(b1)}-${fmt(b2)}`,
    `Rally ${fmt(b2)}-${fmt(b3)}`,
    `Surge >${fmt(b3)} (+${pctStr})`,
  ];

  if (new TextEncoder().encode(groupName).length > 64) {
    throw new Error(`Group name exceeds 64 bytes: ${groupName}`);
  }
  for (const ln of legNames) {
    if (new TextEncoder().encode(ln).length > 32) {
      throw new Error(`Leg name exceeds 32 bytes: ${ln}`);
    }
  }

  return { groupName, legNames, thresholds: [b1, b2, b3] };
}

export function parseContourGroupName(rawName: string): {
  isContour: boolean;
  asset: SupportedAsset;
  anchorPrice: number;
  halfSpanPct: number;
  tag: string;
} {
  const cleaned = rawName.trim();
  const parts = cleaned.split("|");
  if (parts[0] === "CTR" && parts.length >= 4) {
    const assetRaw = parts[1].toUpperCase();
    const asset: SupportedAsset =
      assetRaw === "BTC" ? "BTC" : assetRaw === "ETH" ? "ETH" : "SOL";
    const anchorPrice = Number(parts[2]);
    const halfSpanPct = Number(parts[3]);
    const tag = parts[4] || "LIVE";
    if (
      Number.isFinite(anchorPrice) &&
      anchorPrice > 0 &&
      Number.isFinite(halfSpanPct) &&
      halfSpanPct > 0
    ) {
      return { isContour: true, asset, anchorPrice, halfSpanPct, tag };
    }
  }
  return {
    isContour: false,
    asset: cleaned.toUpperCase().includes("BTC")
      ? "BTC"
      : cleaned.toUpperCase().includes("ETH")
        ? "ETH"
        : "SOL",
    anchorPrice: 61.5,
    halfSpanPct: 3.0,
    tag: "LIVE",
  };
}

/**
 * Deterministic Pyth oracle settlement rule for N-bucket exhaustive strips.
 */
export function determineWinningLeg(settledPrice: number, thresholds: number[]): number {
  for (let i = 0; i < thresholds.length; i++) {
    if (settledPrice < thresholds[i]) return i;
  }
  return thresholds.length;
}

/**
 * Evaluate whether a leg resolves YES at settlement price S_T.
 */
export function doesLegResolveYesAtPrice(
  leg: StripLegDescriptor,
  settledPrice: number,
  strip: ContourStrip,
): boolean {
  if (strip.kind === "exhaustive_group") {
    if (leg.rule.op === "categorical") {
      // Map price quantiles across N legs for visual payoff plotting
      const winIdx = determineWinningLeg(settledPrice, strip.thresholds);
      return winIdx === leg.index;
    }
    const winIdx = determineWinningLeg(settledPrice, strip.thresholds);
    return winIdx === leg.index;
  }

  // Independent binary strike pool in a strike_ladder
  if (leg.rule.op === "lt" && leg.rule.high != null) {
    return settledPrice < leg.rule.high;
  }
  if (leg.rule.op === "gt" && leg.rule.low != null) {
    return settledPrice > leg.rule.low;
  }
  if (leg.rule.op === "range" && leg.rule.low != null && leg.rule.high != null) {
    return settledPrice >= leg.rule.low && settledPrice < leg.rule.high;
  }
  return false;
}

export function buildContourStripFromCurated(
  spec: CuratedStripSpec,
  marketMap: Map<string, MarketAccount>,
  now?: number,
): ContourStrip | null {
  const legs: StripLegDescriptor[] = [];
  let minEndTs = Infinity;
  let minStartTs = Infinity;
  let firstAuthority = PublicKey.default;

  spec.legs.forEach((legSpec, idx) => {
    const m = marketMap.get(legSpec.marketPda);
    if (!m) return;
    const pda = new PublicKey(legSpec.marketPda);
    const st = marketState(m, now);
    const endTs = m.endTs.toNumber();
    const startTs = m.startTs.toNumber();
    if (endTs < minEndTs) minEndTs = endTs;
    if (startTs < minStartTs) minStartTs = startTs;
    if (idx === 0) firstAuthority = m.authority;

    legs.push({
      index: legs.length,
      label: decodeOnChainName(m.name) || legSpec.displayLabel,
      shortLabel: legSpec.shortLabel,
      marketPda: pda,
      market: m,
      state: st,
      rule: legSpec.rule,
      lowerBound: legSpec.rule.low ?? null,
      upperBound: legSpec.rule.high ?? null,
    });
  });

  if (legs.length < 2) return null;

  return {
    id: spec.id,
    kind: spec.kind,
    groupPda: spec.groupPda ? new PublicKey(spec.groupPda) : legs[0].marketPda,
    isNativeGroup: Boolean(spec.groupPda),
    groupId: 0,
    rawName: spec.title,
    title: spec.title,
    shortTitle: spec.shortTitle,
    subtitle: spec.subtitle,
    expiryLabel: spec.expiryLabel,
    asset: spec.asset,
    anchorPrice: spec.anchorPrice,
    halfSpanPct: spec.halfSpanPct,
    tag: spec.expiryLabel,
    startTs: Number.isFinite(minStartTs) ? minStartTs : Math.floor(Date.now() / 1000) - 3600,
    endTs: Number.isFinite(minEndTs) ? minEndTs : Math.floor(Date.now() / 1000) + 86400 * 7,
    resolved: legs.every((l) => l.state.resolved),
    winningLeg: -1,
    authority: firstAuthority,
    thresholds: spec.thresholds,
    legs,
  };
}

export function buildContourStripFromAccounts(
  groupPda: PublicKey,
  group: GroupMarketAccount,
  legPdas: PublicKey[],
  legMarkets: (MarketAccount | null)[],
  now?: number,
): ContourStrip | null {
  const rawName = decodeOnChainName(group.name);
  const parsed = parseContourGroupName(rawName);
  const validLegs: StripLegDescriptor[] = [];

  const decimals = parsed.asset === "BTC" ? 0 : 2;
  const delta = parsed.anchorPrice * (parsed.halfSpanPct / 100);
  const b1 = Number((parsed.anchorPrice - delta).toFixed(decimals));
  const b2 = Number(parsed.anchorPrice.toFixed(decimals));
  const b3 = Number((parsed.anchorPrice + delta).toFixed(decimals));
  const thresholds = legPdas.length === 3 ? [b1, b3] : [b1, b2, b3];

  const shortLabels =
    legPdas.length === 3 ? ["Crash", "Range", "Surge"] : ["Crash", "Dip", "Rally", "Surge"];

  for (let i = 0; i < legPdas.length; i++) {
    const m = legMarkets[i];
    if (!m) continue;
    const label = decodeOnChainName(m.name);
    const low = i === 0 ? null : thresholds[i - 1] ?? null;
    const high = i === thresholds.length ? null : thresholds[i] ?? null;
    const rule: LegPayoffRule =
      low == null
        ? { op: "lt", high: high ?? undefined }
        : high == null
          ? { op: "gt", low }
          : { op: "range", low, high };

    validLegs.push({
      index: validLegs.length,
      label,
      shortLabel: shortLabels[i] ?? `LEG ${i + 1}`,
      marketPda: legPdas[i],
      market: m,
      state: marketState(m, now),
      rule,
      lowerBound: low,
      upperBound: high,
    });
  }

  if (validLegs.length < 2) return null;

  return {
    id: groupPda.toBase58(),
    kind: "exhaustive_group",
    groupPda,
    isNativeGroup: true,
    groupId: group.groupId.toNumber(),
    rawName,
    title: parsed.isContour
      ? `${parsed.asset}/USD ±${parsed.halfSpanPct.toFixed(1)}% Contour Strip`
      : rawName,
    shortTitle: `${parsed.asset} ${parsed.tag.replace(/^DEC(\d+)$/i, "Dec $1")}`,
    subtitle: `Native ${validLegs.length}-leg pm-AMM GroupMarket`,
    expiryLabel: parsed.tag.replace(/^DEC(\d+)$/i, "Dec $1"),
    asset: parsed.asset,
    anchorPrice: parsed.anchorPrice,
    halfSpanPct: parsed.halfSpanPct,
    tag: parsed.tag,
    startTs: group.startTs.toNumber(),
    endTs: group.endTs.toNumber(),
    resolved: group.resolved,
    winningLeg: group.winningLeg,
    authority: group.authority,
    thresholds,
    legs: validLegs,
  };
}
