import React, { useMemo, useState } from "react";
import { ExternalLink, Loader2, Share2 } from "lucide-react";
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
  if (!Number.isFinite(rawTs) || rawTs <= 0) return "confirmed";
  const sec = rawTs > 1e12 ? Math.floor(rawTs / 1000) : Math.floor(rawTs);
  const nowSec = Math.floor(Date.now() / 1000);
  const diff = Math.max(0, nowSec - sec);
  if (diff < 60) return `${diff}s ago`;
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
}

function actionBadgeClasses(action: string): string {
  const lower = action.toLowerCase();
  if (lower.includes("claim") || lower.includes("redeem")) {
    return "bg-[#2BD47D]/15 text-[#2BD47D]";
  }
  if (lower.includes("commit") || lower.includes("duel") || lower.includes("arb")) {
    return "bg-[#EAB308]/15 text-[#EAB308]";
  }
  if (lower.includes("resolve") || lower.includes("liquidity") || lower.includes("lp")) {
    return "bg-[#4C8DFF]/15 text-[#9BC0FF]";
  }
  return "bg-[#161A23] text-[#D6DBE5]";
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

  // Merge live global pm-AMM tape with confirmed session trades & verified Devnet proof fallback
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
          action: tr.legsCount > 1 ? "Atomic swap" : "Swap",
          summary: `${tr.label} (${tr.legsCount} legs)`,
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
        out.push(item);
      }
    }

    if (out.length === 0 && fastProof?.resolutionProof) {
      out.push(
        {
          id: `${fastProof.resolutionProof.claimSignature}:claim`,
          signature: fastProof.resolutionProof.claimSignature,
          timestamp: 0,
          action: "Claim",
          summary: `SOL > $${fastProof.strikePrice.toFixed(2)} payout`,
          amountUsdc: 0,
          marketPda: fastProof.marketPda,
          feePayer: fastProof.marketPda,
        },
        {
          id: `${fastProof.resolutionProof.resolveSignature}:resolve`,
          signature: fastProof.resolutionProof.resolveSignature,
          timestamp: 0,
          action: "Resolve",
          summary: `Pyth settled $${fastProof.resolutionProof.settledPrice.toFixed(2)}`,
          amountUsdc: 0,
          marketPda: fastProof.marketPda,
          feePayer: fastProof.marketPda,
        },
      );
    }

    return out.slice(0, 8);
  }, [globalTape, sessionTrades]);

  return (
    <div className="@container w-full min-w-0">
      <h2 className="sr-only">Positions, on-chain pm-AMM tape, and Pyth oracle proofs</h2>
      <div className="grid grid-cols-1 divide-y divide-[#1D222D] @[900px]:grid-cols-12 @[900px]:divide-x @[900px]:divide-y-0">
        {/* Col 1 (5 Cols): Portfolio Header, Open Positions & Session Fills */}
        <div className="flex flex-col divide-y divide-[#1D222D] @[900px]:col-span-5">
          {/* Portfolio Header Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 bg-[#0D1016] px-4 py-2 text-[11.5px]">
            <div className="flex items-center gap-2.5 font-num">
              <h3 className="sr-only">Open outcome positions</h3>
              <span className="font-sans text-[#8E96A4]">Est. exit value</span>
            <span className="font-semibold text-[#2BD47D]">{fmtUsd(totalExitValue)}</span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {redeemablePairs.length > 0 && (
              <button
                type="button"
                disabled={busyId !== null}
                onClick={() => void handleAction("redeem-pairs", onRedeemPairs)}
                className="inline-flex min-h-[28px] items-center gap-1.5 rounded-[4px] bg-[#2BD47D]/15 px-2.5 text-[11px] font-semibold text-[#2BD47D] hover:bg-[#2BD47D]/25 disabled:opacity-40"
              >
                {busyId === "redeem-pairs" && (
                  <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                )}
                <span>Redeem pairs ({fmtUsd(totalPairUsdc)}, 0% fee)</span>
              </button>
            )}

            {openLiveTradeableCount >= 2 && (
              <button
                type="button"
                disabled={busyId !== null}
                onClick={() => void handleAction("flatten-all", onFlattenAll)}
                className="inline-flex min-h-[28px] items-center gap-1.5 rounded-[4px] border border-[#F0445A]/45 bg-[#F0445A]/12 px-2.5 text-[11px] font-medium text-[#FF5C70] hover:bg-[#F0445A]/22 disabled:opacity-40"
              >
                {busyId === "flatten-all" && (
                  <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                )}
                <span>Flatten all ({openLiveTradeableCount})</span>
              </button>
            )}

            {onOpenShareCard && (
              <button
                type="button"
                data-testid="portfolio-open-share-card"
                onClick={onOpenShareCard}
                className="inline-flex min-h-[28px] items-center gap-1.5 rounded-[4px] border border-[#252C3A] bg-[#161A23] px-2.5 text-[11px] font-medium text-[#D6DBE5] transition-colors hover:border-[#353F54] hover:text-[#F3F5F8]"
              >
                <Share2 className="h-3 w-3" aria-hidden="true" />
                <span>Share card</span>
              </button>
            )}
          </div>
        </div>

        {/* Open Positions Table */}
        <div className="overflow-x-auto">
          {positions.length === 0 ? (
            <div className="px-4 py-5 text-[12px] leading-relaxed text-[#7A8394]">
              No open outcome positions. Pick a strategy above and execute an atomic bundle to open
              positions on Solana Devnet.
            </div>
          ) : (
            <table className="w-full text-left text-[12px]">
              <caption className="sr-only">
                Open outcome positions and mark-to-market exit values
              </caption>
              <thead className="border-b border-[#1D222D] text-[11px] font-medium text-[#7A8394]">
                <tr>
                  <th scope="col" className="px-4 py-2 font-medium">
                    Outcome
                  </th>
                  <th scope="col" className="px-2.5 py-2 font-medium">
                    Side
                  </th>
                  <th scope="col" className="px-2.5 py-2 text-right font-medium">
                    Shares
                  </th>
                  <th scope="col" className="px-2.5 py-2 text-right font-medium">
                    Exit
                  </th>
                  <th scope="col" className="px-4 py-2 text-right font-medium">
                    Action
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1D222D]/60">
                {valuedPositions.map(({ pos, exitVal }) => {
                  const isBusy = busyId === pos.id;
                  const { resolved, expired, winner } = pos.leg.state;
                  const isWinner = resolved && winner === pos.side;
                  const isLoser = resolved && winner !== pos.side;

                  return (
                    <tr key={pos.id} className="hover:bg-[#141821]">
                      <td className="px-4 py-2">
                        <div className="flex items-center gap-1.5">
                          <span className="font-medium text-[#F3F5F8]">{pos.leg.label}</span>
                          {pos.simulated && (
                            <span className="rounded-[3px] bg-[#4C8DFF]/18 px-1.5 py-0.5 text-[10px] text-[#9BC0FF]">
                              Sim
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-[#7A8394]">{pos.stripTitle}</div>
                      </td>
                      <td className="px-2.5 py-2">
                        <span
                          className={`rounded-[3px] px-1.5 py-0.5 text-[10.5px] font-medium ${
                            pos.side === "yes"
                              ? "bg-[#2BD47D]/15 text-[#2BD47D]"
                              : "bg-[#F0445A]/15 text-[#FF5C70]"
                          }`}
                        >
                          {pos.side === "yes" ? "Yes" : "No"}
                        </span>
                      </td>
                      <td className="px-2.5 py-2 text-right font-num text-[#F3F5F8]">
                        {pos.tokens.toFixed(2)}
                      </td>
                      <td
                        className={`px-2.5 py-2 text-right font-num font-medium ${
                          isLoser ? "text-[#7A8394]" : "text-[#2BD47D]"
                        }`}
                      >
                        {fmtUsd(exitVal)}
                      </td>
                      <td className="px-4 py-2 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {isWinner ? (
                            <button
                              type="button"
                              disabled={isBusy || pos.simulated}
                              onClick={() => void handleAction(pos.id, () => onClaimPosition(pos))}
                              className="inline-flex min-h-[28px] items-center justify-center rounded-[4px] bg-[#2BD47D] px-2.5 text-[11px] font-semibold text-[#08120C] hover:bg-[#35de87] disabled:opacity-40"
                            >
                              {isBusy ? (
                                <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                              ) : (
                                `Claim ${fmtUsd(exitVal)}`
                              )}
                            </button>
                          ) : isLoser ? (
                            <span className="font-num text-[11px] text-[#7A8394]">Settled ($0)</span>
                          ) : expired ? (
                            <span className="text-[11px] text-[#7A8394]">Awaiting resolve</span>
                          ) : (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleAction(pos.id, () => onSellPosition(pos))}
                              className="inline-flex min-h-[28px] items-center justify-center rounded-[4px] border border-[#252C3A] bg-[#161A23] px-2.5 text-[11px] text-[#D6DBE5] hover:border-[#F0445A]/60 hover:text-[#FF5C70]"
                            >
                              {isBusy ? (
                                <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                              ) : pos.simulated ? (
                                "Remove"
                              ) : (
                                "Close"
                              )}
                            </button>
                          )}

                          {onSharePosition && (
                            <button
                              type="button"
                              onClick={() => onSharePosition(pos, exitVal)}
                              aria-label={`Share ${pos.leg.label} position card`}
                              title="Share position card"
                              className="inline-flex h-7 w-7 items-center justify-center rounded-[4px] border border-[#252C3A] bg-[#161A23] text-[#8E96A4] hover:border-[#353F54] hover:text-[#F3F5F8]"
                            >
                              <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* Simulated Session Fills Summary */}
        {sessionTrades.some((t) => t.simulated) && (
          <div className="px-4 py-2">
            <div className="mb-1 text-[11px] font-medium text-[#7A8394]">Simulated preflight fills</div>
            <div className="space-y-1">
              {sessionTrades
                .filter((t) => t.simulated)
                .slice(0, 3)
                .map((tr) => (
                  <div
                    key={tr.id}
                    className="flex items-center justify-between gap-2 text-[11.5px]"
                  >
                    <span className="truncate text-[#D6DBE5]">
                      {tr.label} ({fmtUsd(tr.stakeUsdc, 0)}, {tr.legsCount} legs)
                    </span>
                    <span className="shrink-0 font-num text-[11px] text-[#8E96A4]">
                      {tr.serializedBytes.join("+")}B sim
                    </span>
                  </div>
                ))}
            </div>
          </div>
        )}
      </div>

      {/* Col 2 (4 Cols): Live pm-AMM On-Chain Tape */}
      <div
        data-testid="pm-amm-global-tape"
        className="flex flex-col divide-y divide-[#1D222D] @[900px]:col-span-4"
      >
        <div className="flex items-center justify-between bg-[#0D1016] px-4 py-2">
          <div className="flex items-center gap-2">
            <span
              className="inline-block h-1.5 w-1.5 rounded-full bg-[#2BD47D]"
              aria-hidden="true"
            />
            <h3 className="text-[12px] font-semibold text-[#F3F5F8]">
              Live pm-AMM on-chain tape
            </h3>
          </div>
          <a
            href={solscanAccount(DEVNET_PROGRAM_ID)}
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-h-[24px] items-center gap-1 font-num text-[11px] text-[#8E96A4] hover:text-[#4C8DFF]"
          >
            <span>{shortenAddr(DEVNET_PROGRAM_ID.toBase58(), 4)}</span>
            <ExternalLink className="h-3 w-3" aria-hidden="true" />
          </a>
        </div>

        <div className="divide-y divide-[#1D222D]/60">
          {tapeRows.map((entry, idx) => {
            const rowKey = entry.id ?? `${entry.signature}-${idx}`;
            const hasAmount = Number.isFinite(entry.amountUsdc) && entry.amountUsdc > 0;
            const payerLabel =
              entry.feePayer === "You"
                ? "You"
                : entry.feePayer
                  ? shortenAddr(entry.feePayer, 3)
                  : "Devnet";

            return (
              <div
                key={rowKey}
                className="flex items-center justify-between gap-2 px-4 py-2 text-[11.5px] hover:bg-[#141821]"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`shrink-0 rounded-[3px] px-1.5 py-0.5 text-[10px] font-medium ${actionBadgeClasses(
                        entry.action,
                      )}`}
                    >
                      {entry.action}
                    </span>
                    <span className="truncate font-medium text-[#D6DBE5]" title={entry.summary}>
                      {entry.summary}
                    </span>
                  </div>
                  <div className="mt-0.5 flex items-center gap-2 font-num text-[10.5px] text-[#7A8394]">
                    {hasAmount && <span className="text-[#8E96A4]">{fmtUsd(entry.amountUsdc)}</span>}
                    <span>{payerLabel}</span>
                    <span>{fmtRelativeAge(entry.timestamp)}</span>
                  </div>
                </div>

                <a
                  href={solscanTx(entry.signature)}
                  target="_blank"
                  rel="noreferrer"
                  aria-label={`View ${entry.action} transaction ${shortenAddr(entry.signature, 4)} on Solscan`}
                  className="inline-flex min-h-[24px] shrink-0 items-center gap-1 font-num text-[11px] text-[#4C8DFF] hover:underline"
                >
                  <span>{shortenAddr(entry.signature, 4)}</span>
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
              </div>
            );
          })}
        </div>
      </div>

      {/* Col 3 (3 Cols): On-Chain Pyth Oracles & Live Settlement Proofs */}
      <div className="divide-y divide-[#1D222D] @[900px]:col-span-3">
        <div className="px-4 py-2.5">
          <h3 className="text-[12px] font-semibold text-[#F3F5F8]">On-chain Pyth oracles</h3>
          <div className="mt-1.5 space-y-1 text-[12px]">
            {(["SOL", "BTC", "ETH"] as SupportedAsset[]).map((asset) => {
              const p = pythPrices[asset];
              const cfg = PYTH_DEVNET_FEEDS[asset];
              return (
                <div key={asset} className="flex items-center justify-between">
                  <a
                    href={solscanAccount(cfg.account)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex min-h-[24px] items-center gap-1.5 text-[#8E96A4] hover:text-[#F3F5F8]"
                  >
                    <span className="font-medium text-[#D6DBE5]">{cfg.symbol}</span>
                    <span className="font-num text-[11px] text-[#7A8394]">
                      {shortenAddr(cfg.account.toBase58(), 4)}
                    </span>
                    <ExternalLink className="h-3 w-3 text-[#7A8394]" aria-hidden="true" />
                  </a>
                  <span className="font-num font-medium text-[#F3F5F8]">
                    {p
                      ? `$${p.price.toLocaleString("en-US", {
                          minimumFractionDigits: cfg.decimals,
                          maximumFractionDigits: cfg.decimals,
                        })}`
                      : "--"}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="px-4 py-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-[12px] font-semibold text-[#F3F5F8]">Recent settlements</h3>
            {fastProof?.resolutionProof && (
              <span className="font-num text-[10.5px] text-[#2BD47D]">Verified on Devnet</span>
            )}
          </div>
          <div className="mt-1.5 space-y-1.5 text-[11.5px]">
            {fastProof?.resolutionProof && (
              <div className="rounded-[6px] border border-[#2BD47D]/30 bg-[#2BD47D]/[0.06] p-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-[#F3F5F8]">
                    SOL &gt; ${fastProof.strikePrice.toFixed(2)} (5m Pyth)
                  </span>
                  <span className="font-num text-[11px] font-semibold text-[#2BD47D]">
                    {fastProof.resolutionProof.winningSide.toUpperCase()} won
                  </span>
                </div>
                <div className="mt-0.5 font-num text-[11px] text-[#8E96A4]">
                  Settled at ${fastProof.resolutionProof.settledPrice.toFixed(4)}
                </div>
                <div className="mt-1 flex items-center gap-3 font-num text-[11px]">
                  <a
                    href={solscanTx(fastProof.resolutionProof.resolveSignature)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex min-h-[24px] items-center gap-1 text-[#4C8DFF] hover:underline"
                  >
                    <span>Resolve tx</span>
                    <ExternalLink className="h-2.5 w-2.5" aria-hidden="true" />
                  </a>
                  <a
                    href={solscanTx(fastProof.resolutionProof.claimSignature)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex min-h-[24px] items-center gap-1 text-[#2BD47D] hover:underline"
                  >
                    <span>Claim tx</span>
                    <ExternalLink className="h-2.5 w-2.5" aria-hidden="true" />
                  </a>
                </div>
              </div>
            )}

            {resolvedProofMarkets.slice(0, 2).map((rm) => (
              <div key={rm.pda} className="flex items-center justify-between gap-2">
                <a
                  href={solscanAccount(rm.pda)}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-[24px] items-center truncate text-[#8E96A4] hover:text-[#F3F5F8]"
                >
                  {decodeOnChainName(rm.market.name)}
                </a>
                <span className="shrink-0 font-num text-[11px] text-[#2BD47D]">
                  {rm.market.winningSide === 1 ? "Yes $1" : "No $1"}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
      </div>
    </div>
  );
}
