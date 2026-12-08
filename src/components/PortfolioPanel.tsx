import React, { useMemo, useState } from "react";
import { ExternalLink, Loader2, Share2 } from "lucide-react";
import { CryptoLogo, inferCryptoAsset } from "./CryptoLogo";
import type { MarketAccount } from "@pm-amm/sdk";
import seededManifestRaw from "../config/seeded-markets.json";
import {
  DEVNET_PROGRAM_ID,
  PYTH_DEVNET_FEEDS,
  USDC_MICRO,
  shortenAddr,
  solscanAccount,
  solscanTx,
  type SupportedAsset,
} from "../lib/constants";
import type { StripLegDescriptor } from "../lib/contour-strips";
import { fmtUsd } from "../lib/number-format";
import { decodeOnChainName, quoteSwapMemoized } from "../lib/pm-amm-helpers";
import type { PythOnChainPrice } from "../lib/pyth-onchain";
import type { RedeemPairSpec } from "../lib/atomic-bundler";

export interface HeldLegPosition {
  id: string;
  stripId: string;
  stripTitle: string;
  leg: StripLegDescriptor;
  side: "yes" | "no";
  tokens: number;
  tokensRaw: number;
  simulated: boolean;
  entrySpendUsdc?: number;
}

export interface SessionTradeRecord {
  id: string;
  label: string;
  asset: SupportedAsset;
  stakeUsdc: number;
  legsCount: number;
  signatures: string[];
  simulated: boolean;
  serializedBytes: number[];
  timestamp: number;
}

export interface GlobalTapeEntry {
  id?: string;
  signature: string;
  timestamp: number;
  action: string;
  summary: string;
  amountUsdc: number;
  marketPda?: string;
  feePayer: string;
}

interface FastProofLike {
  marketPda: string;
  name: string;
  strikePrice: number;
  resolved: boolean;
  resolutionProof?: {
    settledPrice: number;
    confidence: number;
    winningSide: string;
    resolveSignature: string;
    claimSignature: string;
  } | null;
}

const fastProof = (seededManifestRaw as { fastPythMarket?: FastProofLike | null }).fastPythMarket;

export interface PortfolioPanelProps {
  positions: HeldLegPosition[];
  redeemablePairs: RedeemPairSpec[];
  sessionTrades: SessionTradeRecord[];
  globalTape?: GlobalTapeEntry[];
  pythPrices: Record<SupportedAsset, PythOnChainPrice | null>;
  resolvedProofMarkets: Array<{ pda: string; asset: SupportedAsset; market: MarketAccount }>;
  onSellPosition: (pos: HeldLegPosition) => Promise<void>;
  onClaimPosition: (pos: HeldLegPosition) => Promise<void>;
  onFlattenAll: () => Promise<void>;
  onRedeemPairs: () => Promise<void>;
  onOpenShareCard?: () => void;
  onSharePosition?: (pos: HeldLegPosition, exitValueUsdc: number) => void;
}

function fmtRelativeAge(rawTs: number): string {
  if (!Number.isFinite(rawTs) || rawTs <= 0) return "Verified";
  const sec = rawTs > 1e12 ? Math.floor(rawTs / 1000) : Math.floor(rawTs);
  const nowSec = Math.floor(Date.now() / 1000);
  const diff = Math.max(0, nowSec - sec);
  if (diff < 60) return `${diff}s ago`;
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
}

function fmtStrikeClean(n: number): string {
  if (n >= 1000) {
    return n.toLocaleString("en-US", { maximumFractionDigits: 0 });
  }
  return n % 1 === 0 ? n.toFixed(0) : n.toFixed(2);
}

function sanitizeConsumerText(raw: string): string {
  return raw
    .replace(/pm-AMM\s+pool:\s*/gi, "")
    .replace(/pm-AMM\s+/gi, "")
    .replace(/(\d+(?:\.\d+)?)\s*(?:cUSDC|mUSDC|USDC)\b/gi, "$$$1")
    .replace(/\b(?:cUSDC|mUSDC)\b/gi, "USD")
    .replace(/[\u00B7\u2014]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function friendlyCoinFromText(stripTitle: string, legLabel: string): string {
  const hay = `${stripTitle} ${legLabel}`.toUpperCase();
  if (hay.includes("BTC") || hay.includes("BITCOIN")) return "Bitcoin";
  if (hay.includes("ETH") || hay.includes("ETHEREUM")) return "Ethereum";
  if (hay.includes("SOL") || hay.includes("SOLANA")) return "Solana";
  return "Crypto";
}

function friendlyLegZoneTitle(leg: StripLegDescriptor): string {
  const rule = leg.rule;
  if (rule.op === "lt" && rule.high != null) {
    return `Under $${fmtStrikeClean(rule.high)}`;
  }
  if (rule.op === "gt" && rule.low != null) {
    return `Above $${fmtStrikeClean(rule.low)}`;
  }
  if (rule.op === "range" && rule.low != null && rule.high != null) {
    return `$${fmtStrikeClean(rule.low)} to $${fmtStrikeClean(rule.high)}`;
  }
  return sanitizeConsumerText(leg.label);
}

function friendlyCoinName(asset: SupportedAsset): string {
  if (asset === "SOL") return "Solana";
  if (asset === "BTC") return "Bitcoin";
  return "Ethereum";
}

function friendlyActionPill(action: string): { label: string; classes: string } {
  const lower = action.toLowerCase();
  if (lower.includes("claim") || lower.includes("redeem")) {
    return {
      label: lower.includes("redeem") ? "Cash out" : "Claim",
      classes: "border border-[#8AD6A6] bg-[#DCF5E4] text-[#054D28]",
    };
  }
  if (lower.includes("commit") || lower.includes("duel") || lower.includes("1v1")) {
    return {
      label: "1v1",
      classes: "border border-[#E5C97B] bg-[#FFF4CC] text-[#684D07]",
    };
  }
  if (lower.includes("resolve")) {
    return {
      label: "Settled",
      classes: "border border-[#B6CEF8] bg-[#E8F0FE] text-[#1D4ED8]",
    };
  }
  if (lower.includes("liquidity") || lower.includes("lp")) {
    return {
      label: "Pool",
      classes: "border border-[#B6CEF8] bg-[#E8F0FE] text-[#1D4ED8]",
    };
  }
  if (lower.includes("atomic") || lower.includes("bundle")) {
    return {
      label: "Bundle",
      classes: "border border-[#A7DF82] bg-[#E2F6D5] text-[#163300]",
    };
  }
  return {
    label: "Pick",
    classes: "border border-[#D5D8D2] bg-[#F3F5F1] text-[#163300]",
  };
}

export function PortfolioPanel({
  positions,
  redeemablePairs,
  sessionTrades,
  globalTape,
  pythPrices,
  resolvedProofMarkets,
  onSellPosition,
  onClaimPosition,
  onFlattenAll,
  onRedeemPairs,
  onOpenShareCard,
  onSharePosition,
}: PortfolioPanelProps) {
  const [busyId, setBusyId] = useState<string | null>(null);

  const handleAction = async (id: string, fn: () => Promise<void>) => {
    setBusyId(id);
    try {
      await fn();
    } finally {
      setBusyId(null);
    }
  };

  // Memoize live mark-to-market exit valuations across held positions
  const valuedPositions = useMemo(() => {
    return positions.map((pos) => {
      let exitVal = 0;
      const { resolved, expired, winner, price } = pos.leg.state;
      if (!resolved && !expired && pos.tokensRaw > 1000) {
        try {
          const q = quoteSwapMemoized(
            pos.leg.marketPda.toBase58(),
            pos.leg.market,
            pos.side === "yes" ? "yesToUsdc" : "noToUsdc",
            pos.tokensRaw,
          );
          exitVal = q.out / USDC_MICRO;
        } catch {
          exitVal = pos.tokens * (pos.side === "yes" ? price : 1 - price);
        }
      } else if (resolved) {
        exitVal = winner === pos.side ? pos.tokens : 0;
      } else if (expired) {
        exitVal = pos.tokens * (pos.side === "yes" ? price : 1 - price);
      }
      return { pos, exitVal };
    });
  }, [positions]);

  const totalExitValue = valuedPositions.reduce((s, v) => s + v.exitVal, 0);
  const openLiveTradeableCount = positions.filter(
    (p) => !p.simulated && !p.leg.state.resolved && !p.leg.state.expired,
  ).length;
  const totalPairUsdc = redeemablePairs.reduce((s, p) => s + p.pairRaw / USDC_MICRO, 0);

  // Merge live global tape with confirmed session trades & verified Devnet proof fallback
  const tapeRows = useMemo<GlobalTapeEntry[]>(() => {
    const out: GlobalTapeEntry[] = [];
    const seen = new Set<string>();

    for (const tr of sessionTrades) {
      if (tr.simulated) continue;
      for (const sig of tr.signatures) {
        const key = `${sig}:session`;
        if (seen.has(sig)) continue;
        seen.add(sig);
        out.push({
          id: key,
          signature: sig,
          timestamp: tr.timestamp,
          action: tr.legsCount > 1 ? "Bundle" : "Pick",
          summary: `${sanitizeConsumerText(tr.label)} (${tr.legsCount} ${
            tr.legsCount === 1 ? "zone" : "zones"
          })`,
          amountUsdc: tr.stakeUsdc,
          feePayer: "You",
        });
      }
    }

    if (globalTape && globalTape.length > 0) {
      for (let i = 0; i < globalTape.length; i++) {
        const item = globalTape[i];
        const dedupeKey = item.id ?? `${item.signature}:${i}`;
        if (seen.has(dedupeKey) || seen.has(item.signature)) continue;
        seen.add(dedupeKey);
        out.push({
          ...item,
          summary: sanitizeConsumerText(item.summary),
        });
      }
    }

    if (out.length === 0 && fastProof?.resolutionProof) {
      out.push(
        {
          id: `${fastProof.resolutionProof.claimSignature}:claim`,
          signature: fastProof.resolutionProof.claimSignature,
          timestamp: 0,
          action: "Claim",
          summary: `Solana above $${fastProof.strikePrice.toFixed(2)} payout`,
          amountUsdc: 0,
          marketPda: fastProof.marketPda,
          feePayer: fastProof.marketPda,
        },
        {
          id: `${fastProof.resolutionProof.resolveSignature}:resolve`,
          signature: fastProof.resolutionProof.resolveSignature,
          timestamp: 0,
          action: "Resolve",
          summary: `Closed at $${fastProof.resolutionProof.settledPrice.toFixed(2)}`,
          amountUsdc: 0,
          marketPda: fastProof.marketPda,
          feePayer: fastProof.marketPda,
        },
      );
    }

    return out.slice(0, 7);
  }, [globalTape, sessionTrades]);

  const demoPreviews = useMemo(
    () => sessionTrades.filter((t) => t.simulated).slice(0, 3),
    [sessionTrades],
  );

  return (
    <section className="@container w-full min-w-0 space-y-5" aria-label="My picks">
      {/* Top Wise Header Row */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-[28px] font-extrabold leading-tight tracking-[-0.025em] text-[#163300]">
            My picks
          </h2>
          <p className="mt-1 text-[15px] font-medium text-[#454745]">
            Cash out anytime or collect winnings after close.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex min-h-[40px] items-center gap-2 rounded-full border border-[#D5D8D2] bg-[#FFFFFF] px-4 py-1.5">
            <span className="text-[14px] font-medium text-[#454745]">Cash-out value</span>
            <span className="font-display text-[17px] font-extrabold text-[#163300]">
              {fmtUsd(totalExitValue)}
            </span>
          </div>

          {redeemablePairs.length > 0 && (
            <button
              type="button"
              disabled={busyId !== null}
              onClick={() => void handleAction("redeem-pairs", onRedeemPairs)}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-full border border-[#8AD6A6] bg-[#DCF5E4] px-4 text-[14px] font-semibold text-[#054D28] transition-colors hover:bg-[#CBEED7] disabled:opacity-45"
            >
              {busyId === "redeem-pairs" && (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              )}
              <span>Redeem matched ({fmtUsd(totalPairUsdc)})</span>
            </button>
          )}

          {openLiveTradeableCount >= 2 && (
            <button
              type="button"
              disabled={busyId !== null}
              onClick={() => void handleAction("flatten-all", onFlattenAll)}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-full border border-[#E6B8BC] bg-[#FFFFFF] px-4 text-[14px] font-semibold text-[#A72027] transition-colors hover:bg-[#FCE8E9] disabled:opacity-45"
            >
              {busyId === "flatten-all" && (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              )}
              <span>Cash out all ({openLiveTradeableCount})</span>
            </button>
          )}

          {onOpenShareCard && (
            <button
              type="button"
              data-testid="portfolio-open-share-card"
              onClick={onOpenShareCard}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-full border border-[#D5D8D2] bg-[#FFFFFF] px-4 text-[14px] font-semibold text-[#163300] transition-colors hover:bg-[#F3F5F1]"
            >
              <Share2 className="h-4 w-4" aria-hidden="true" />
              <span>Share</span>
            </button>
          )}
        </div>
      </div>

      {/* Main 2-Column Wise Cards Grid */}
      <div className="grid grid-cols-1 items-start gap-5 @[880px]:grid-cols-12">
        {/* Left Card: Active Picks */}
        <div className="wise-card p-6 @[880px]:col-span-7">
          <div className="flex items-center justify-between gap-3">
            <h3 className="font-display text-[20px] font-bold tracking-[-0.02em] text-[#163300]">
              Active picks
            </h3>
            {positions.length > 0 && (
              <span className="inline-flex min-h-[28px] items-center rounded-full border border-[#D5D8D2] bg-[#F3F5F1] px-3 font-num text-[14px] font-semibold text-[#163300]">
                {positions.length} {positions.length === 1 ? "pick" : "picks"}
              </span>
            )}
          </div>

          {positions.length === 0 ? (
            <div className="mt-4 rounded-[18px] border border-[#D5D8D2] bg-[#F3F5F1] p-5 text-[15px] font-medium text-[#454745]">
              No picks yet. Pick a price zone to start.
            </div>
          ) : (
            <div className="mt-4 space-y-3">
              {valuedPositions.map(({ pos, exitVal }) => {
                const isBusy = busyId === pos.id;
                const { resolved, expired, winner } = pos.leg.state;
                const isWinner = resolved && winner === pos.side;
                const isLoser = resolved && winner !== pos.side;
                const coinLabel = friendlyCoinFromText(pos.stripTitle, pos.leg.label);
                const zoneTitle = friendlyLegZoneTitle(pos.leg);

                return (
                  <div
                    key={pos.id}
                    className="flex flex-wrap items-center justify-between gap-4 rounded-[18px] border border-[#D5D8D2] bg-[#F3F5F1]/75 p-4 transition-colors hover:border-[#B9BDB5] hover:bg-[#F3F5F1]"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-[#D5D8D2] bg-[#FFFFFF] px-2.5 py-0.5 text-[14px] font-semibold text-[#163300]">
                          <CryptoLogo asset={inferCryptoAsset(coinLabel)} size={18} />
                          <span>{coinLabel}</span>
                        </span>
                        <span
                          className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[14px] font-semibold ${
                            pos.side === "yes"
                              ? "border border-[#8AD6A6] bg-[#DCF5E4] text-[#054D28]"
                              : "border border-[#E6B8BC] bg-[#FCE8E9] text-[#A72027]"
                          }`}
                        >
                          {pos.side === "yes" ? "Yes" : "No"}
                        </span>
                        {pos.simulated && (
                          <span className="inline-flex items-center rounded-full border border-[#B6CEF8] bg-[#E8F0FE] px-2.5 py-0.5 text-[14px] font-semibold text-[#1D4ED8]">
                            Demo
                          </span>
                        )}
                      </div>

                      <div className="mt-2 font-display text-[19px] font-extrabold tracking-[-0.015em] text-[#0E0F0C]">
                        {zoneTitle}
                      </div>
                      <div className="mt-0.5 font-num text-[14px] font-medium text-[#454745]">
                        {pos.tokens.toFixed(2)} shares
                      </div>
                    </div>

                    <div className="flex items-center gap-3">
                      <div className="text-right">
                        <div className="text-[14px] font-medium text-[#555953]">Value</div>
                        <div
                          className={`font-display text-[20px] font-extrabold ${
                            isLoser ? "text-[#555953]" : "text-[#163300]"
                          }`}
                        >
                          {fmtUsd(exitVal)}
                        </div>
                      </div>

                      {isWinner ? (
                        <button
                          type="button"
                          disabled={isBusy || pos.simulated}
                          onClick={() => void handleAction(pos.id, () => onClaimPosition(pos))}
                          className="wise-cta inline-flex min-h-[40px] items-center justify-center px-4 text-[14px] disabled:opacity-45"
                        >
                          {isBusy ? (
                            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                          ) : (
                            `Claim ${fmtUsd(exitVal)}`
                          )}
                        </button>
                      ) : isLoser ? (
                        <span className="inline-flex min-h-[40px] items-center rounded-full border border-[#D5D8D2] bg-[#FFFFFF] px-3.5 font-num text-[14px] font-semibold text-[#555953]">
                          Settled ($0)
                        </span>
                      ) : expired ? (
                        <span className="inline-flex min-h-[40px] items-center rounded-full border border-[#E5C97B] bg-[#FFF4CC] px-3.5 text-[14px] font-semibold text-[#684D07]">
                          Closing soon
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={isBusy}
                          aria-label={
                            pos.simulated
                              ? `Remove (${coinLabel} ${zoneTitle})`
                              : `Cash out (${coinLabel} ${zoneTitle})`
                          }
                          onClick={() => void handleAction(pos.id, () => onSellPosition(pos))}
                          className="wise-cta inline-flex min-h-[40px] items-center justify-center px-4 text-[14px] disabled:opacity-45"
                        >
                          {isBusy ? (
                            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                          ) : pos.simulated ? (
                            "Remove"
                          ) : (
                            "Cash out"
                          )}
                        </button>
                      )}

                      {onSharePosition && (
                        <button
                          type="button"
                          onClick={() => onSharePosition(pos, exitVal)}
                          aria-label={`Share ${coinLabel} ${zoneTitle} pick`}
                          title="Share pick"
                          className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[#D5D8D2] bg-[#FFFFFF] text-[#163300] transition-colors hover:bg-[#E2F6D5]"
                        >
                          <Share2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Demo Preview Summary (only when simulated picks were tested) */}
          {demoPreviews.length > 0 && (
            <div className="mt-5 rounded-[16px] border border-[#D5D8D2] bg-[#F3F5F1] p-4">
              <div className="text-[14px] font-semibold text-[#163300]">Recent demo previews</div>
              <div className="mt-2 space-y-1.5">
                {demoPreviews.map((tr) => (
                  <div
                    key={tr.id}
                    className="flex items-center justify-between gap-2 text-[14px]"
                  >
                    <span className="truncate font-medium text-[#0E0F0C]">
                      {sanitizeConsumerText(tr.label)} ({fmtUsd(tr.stakeUsdc, 0)})
                    </span>
                    <span className="shrink-0 font-num text-[#454745]">
                      {tr.legsCount} {tr.legsCount === 1 ? "zone" : "zones"}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Right Card: Recent Solana Activity & Live Prices */}
        <div
          data-testid="pm-amm-global-tape"
          className="wise-card flex flex-col justify-between p-6 @[880px]:col-span-5"
        >
          <div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span
                  className="inline-block h-2.5 w-2.5 rounded-full bg-[#054D28]"
                  aria-hidden="true"
                />
                <h3 className="font-display text-[20px] font-bold tracking-[-0.02em] text-[#163300]">
                  Recent Solana activity
                </h3>
              </div>
              <a
                href={solscanAccount(DEVNET_PROGRAM_ID)}
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-h-[36px] items-center gap-1 rounded-full border border-[#D5D8D2] bg-[#F3F5F1] px-3 font-num text-[14px] font-semibold text-[#163300] transition-colors hover:bg-[#E2F6D5]"
              >
                <span>{shortenAddr(DEVNET_PROGRAM_ID.toBase58(), 4)}</span>
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            </div>

            {/* Compact Live Prices Strip */}
            <div className="mt-4 grid grid-cols-3 gap-2 rounded-[16px] border border-[#D5D8D2] bg-[#F3F5F1] p-3">
              {(["SOL", "BTC", "ETH"] as SupportedAsset[]).map((asset) => {
                const p = pythPrices[asset];
                const cfg = PYTH_DEVNET_FEEDS[asset];
                const label = friendlyCoinName(asset);
                return (
                  <a
                    key={asset}
                    href={solscanAccount(cfg.account)}
                    target="_blank"
                    rel="noreferrer"
                    className="rounded-[12px] bg-[#FFFFFF] px-2.5 py-2 transition-colors hover:bg-[#E2F6D5]"
                  >
                    <div className="flex items-center justify-between gap-1 text-[14px] font-medium text-[#454745]">
                      <span className="inline-flex items-center gap-1.5">
                        <CryptoLogo asset={asset} size={18} />
                        <span>{label}</span>
                      </span>
                      <ExternalLink className="h-3 w-3 shrink-0 text-[#555953]" aria-hidden="true" />
                    </div>
                    <div className="mt-0.5 font-num text-[15px] font-bold text-[#0E0F0C]">
                      {p
                        ? `$${p.price.toLocaleString("en-US", {
                            minimumFractionDigits: asset === "SOL" ? 2 : 0,
                            maximumFractionDigits: asset === "SOL" ? 2 : 0,
                          })}`
                        : "$0"}
                    </div>
                  </a>
                );
              })}
            </div>

            {/* 1-Line Live Activity Feed */}
            <div className="scroll-pane mt-3 max-h-[212px] divide-y divide-[#D5D8D2] overflow-y-auto pr-1">
              {tapeRows.map((entry, idx) => {
                const rowKey = entry.id ?? `${entry.signature}-${idx}`;
                const hasAmount = Number.isFinite(entry.amountUsdc) && entry.amountUsdc > 0;
                const pill = friendlyActionPill(entry.action);
                const shortSig = shortenAddr(entry.signature, 4);

                return (
                  <div
                    key={rowKey}
                    className="flex items-center justify-between gap-3 py-2.5 text-[14px]"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span
                          className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-[14px] font-semibold ${pill.classes}`}
                        >
                          {pill.label}
                        </span>
                        <span
                          className="truncate font-semibold text-[#0E0F0C]"
                          title={entry.summary}
                        >
                          {entry.summary}
                        </span>
                      </div>
                      <div className="mt-1 flex items-center gap-2.5 font-num text-[14px] text-[#555953]">
                        {hasAmount && (
                          <span className="font-semibold text-[#163300]">
                            {fmtUsd(entry.amountUsdc)}
                          </span>
                        )}
                        <span>{fmtRelativeAge(entry.timestamp)}</span>
                      </div>
                    </div>

                    <a
                      href={solscanTx(entry.signature)}
                      target="_blank"
                      rel="noreferrer"
                      aria-label={`${shortSig} on Solscan`}
                      className="inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-full border border-[#D5D8D2] bg-[#F3F5F1] px-3 font-num text-[14px] font-semibold text-[#1D4ED8] transition-colors hover:bg-[#E8F0FE]"
                    >
                      <span>{shortSig}</span>
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    </a>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Verified Payout Footer */}
          {(fastProof?.resolutionProof || resolvedProofMarkets.length > 0) && (
            <div className="mt-4 rounded-[16px] border border-[#8AD6A6] bg-[#DCF5E4]/65 p-3.5">
              {fastProof?.resolutionProof ? (
                <div className="flex flex-wrap items-center justify-between gap-2 text-[14px]">
                  <div>
                    <div className="font-semibold text-[#054D28]">
                      Verified payout: Solana above ${fastProof.strikePrice.toFixed(2)}
                    </div>
                    <div className="font-num text-[#163300]">
                      Closed at ${fastProof.resolutionProof.settledPrice.toFixed(2)}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <a
                      href={solscanTx(fastProof.resolutionProof.resolveSignature)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex min-h-[34px] items-center gap-1 rounded-full border border-[#8AD6A6] bg-[#FFFFFF] px-3 text-[14px] font-semibold text-[#163300] hover:bg-[#E2F6D5]"
                    >
                      <span>Close tx</span>
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    </a>
                    <a
                      href={solscanTx(fastProof.resolutionProof.claimSignature)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex min-h-[34px] items-center gap-1 rounded-full border border-[#8AD6A6] bg-[#FFFFFF] px-3 text-[14px] font-semibold text-[#054D28] hover:bg-[#E2F6D5]"
                    >
                      <span>Payout tx</span>
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    </a>
                  </div>
                </div>
              ) : (
                <div className="space-y-1.5 text-[14px]">
                  {resolvedProofMarkets.slice(0, 2).map((rm) => (
                    <div key={rm.pda} className="flex items-center justify-between gap-2">
                      <a
                        href={solscanAccount(rm.pda)}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex min-h-[32px] items-center truncate font-semibold text-[#163300] hover:underline"
                      >
                        {sanitizeConsumerText(decodeOnChainName(rm.market.name))}
                      </a>
                      <span className="shrink-0 font-num font-semibold text-[#054D28]">
                        {rm.market.winningSide === 1 ? "Yes paid $1" : "No paid $1"}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
