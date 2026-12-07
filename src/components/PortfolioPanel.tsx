import React, { useMemo, useState } from "react";
import { ExternalLink, Loader2 } from "lucide-react";
import type { MarketAccount } from "@pm-amm/sdk";
import seededManifestRaw from "../config/seeded-markets.json";
import {
  PYTH_DEVNET_FEEDS,
  USDC_MICRO,
  shortenAddr,
  solscanAccount,
  solscanTx,
  type SupportedAsset,
} from "../lib/constants";
import type { StripLegDescriptor } from "../lib/contour-strips";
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

interface PortfolioPanelProps {
  positions: HeldLegPosition[];
  redeemablePairs: RedeemPairSpec[];
  sessionTrades: SessionTradeRecord[];
  pythPrices: Record<SupportedAsset, PythOnChainPrice | null>;
  resolvedProofMarkets: Array<{ pda: string; asset: SupportedAsset; market: MarketAccount }>;
  onSellPosition: (pos: HeldLegPosition) => Promise<void>;
  onClaimPosition: (pos: HeldLegPosition) => Promise<void>;
  onFlattenAll: () => Promise<void>;
  onRedeemPairs: () => Promise<void>;
}

export function PortfolioPanel({
  positions,
  redeemablePairs,
  sessionTrades,
  pythPrices,
  resolvedProofMarkets,
  onSellPosition,
  onClaimPosition,
  onFlattenAll,
  onRedeemPairs,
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
        // Expired but awaiting Pyth oracle resolution: show pre-expiry implied estimate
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

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-[#1D222D]">
      {/* Left 8 Cols: Action Bar, Open Positions & Recent Fills Table */}
      <div className="lg:col-span-8 flex flex-col divide-y divide-[#1D222D]">
        {/* Portfolio Action Bar (Flatten All + Zero-Fee Redeem Pairs) */}
        {(positions.length > 0 || redeemablePairs.length > 0) && (
          <div className="flex flex-wrap items-center justify-between gap-2 bg-[#0D1016] px-4 py-2 text-[11.5px]">
            <div className="flex items-center gap-3 font-num">
              <span className="font-sans text-[#8E96A4]">Est. exit value</span>
              <span className="font-semibold text-[#2BD47D]">${totalExitValue.toFixed(2)}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {redeemablePairs.length > 0 && (
                <button
                  type="button"
                  disabled={busyId !== null}
                  onClick={() => void handleAction("redeem-pairs", onRedeemPairs)}
                  className="inline-flex items-center gap-1.5 rounded-[4px] bg-[#2BD47D]/15 px-2.5 py-1 text-[11px] font-semibold text-[#2BD47D] hover:bg-[#2BD47D]/25 disabled:opacity-40"
                >
                  {busyId === "redeem-pairs" && <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />}
                  Redeem pairs (${totalPairUsdc.toFixed(2)} · 0% fee)
                </button>
              )}
              {openLiveTradeableCount >= 2 && (
                <button
                  type="button"
                  disabled={busyId !== null}
                  onClick={() => void handleAction("flatten-all", onFlattenAll)}
                  className="inline-flex items-center gap-1.5 rounded-[4px] border border-[#F0445A]/45 bg-[#F0445A]/12 px-2.5 py-1 text-[11px] font-medium text-[#FF5C70] hover:bg-[#F0445A]/22 disabled:opacity-40"
                >
                  {busyId === "flatten-all" && <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />}
                  Flatten all ({openLiveTradeableCount} legs)
                </button>
              )}
            </div>
          </div>
        )}

        <div className="overflow-x-auto">
          {positions.length === 0 ? (
            <div className="px-4 py-8 text-center text-[12px] text-[#7A8394]">
              No open outcome positions. Pick a strategy above and execute an atomic bundle to open
              positions on Solana Devnet.
            </div>
          ) : (
            <table className="w-full text-left text-[12px]">
              <thead className="border-b border-[#1D222D] text-[11px] font-medium text-[#7A8394]">
                <tr>
                  <th scope="col" className="px-4 py-2 font-medium">Outcome</th>
                  <th scope="col" className="px-3 py-2 font-medium">Side</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">Shares</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">Exit value</th>
                  <th scope="col" className="px-4 py-2 text-right font-medium">Action</th>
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
                      <td className="px-4 py-2.5">
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-[#F3F5F8]">{pos.leg.label}</span>
                          {pos.simulated && (
                            <span className="rounded-[3px] bg-[#4C8DFF]/18 px-1.5 py-0.5 text-[10px] text-[#9BC0FF]">
                              Simulated
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-[#7A8394]">{pos.stripTitle}</div>
                      </td>
                      <td className="px-3 py-2.5">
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
                      <td className="px-3 py-2.5 text-right font-num text-[#F3F5F8]">
                        {pos.tokens.toFixed(2)}
                      </td>
                      <td
                        className={`px-3 py-2.5 text-right font-num font-medium ${
                          isLoser ? "text-[#7A8394]" : "text-[#2BD47D]"
                        }`}
                      >
                        ${exitVal.toFixed(2)}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        {isWinner ? (
                          <button
                            type="button"
                            disabled={isBusy || pos.simulated}
                            onClick={() => void handleAction(pos.id, () => onClaimPosition(pos))}
                            className="rounded-[4px] bg-[#2BD47D] px-2.5 py-1 text-[11px] font-semibold text-[#08120C] hover:bg-[#35de87] disabled:opacity-40"
                          >
                            {isBusy ? (
                              <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                            ) : (
                              `Claim $${exitVal.toFixed(2)}`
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
                            className="rounded-[4px] border border-[#252C3A] bg-[#161A23] px-2.5 py-1 text-[11px] text-[#D6DBE5] hover:border-[#F0445A]/60 hover:text-[#FF5C70]"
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
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* Recent Session Fills */}
        {sessionTrades.length > 0 && (
          <div className="px-4 py-2.5">
            <div className="text-[11px] font-medium text-[#7A8394] mb-1.5">Recent fills</div>
            <div className="space-y-1.5">
              {sessionTrades.map((tr) => (
                <div
                  key={tr.id}
                  className="flex flex-wrap items-center justify-between gap-2 text-[11.5px]"
                >
                  <div className="flex items-center gap-2">
                    <span className="font-medium text-[#F3F5F8]">{tr.label}</span>
                    <span className="font-num text-[#8E96A4]">
                      ${tr.stakeUsdc.toFixed(0)} across {tr.legsCount} legs
                    </span>
                  </div>
                  <div className="flex items-center gap-2 font-num text-[11px]">
                    {tr.simulated ? (
                      <span className="text-[#8E96A4]">{tr.serializedBytes.join("+")}B sim</span>
                    ) : (
                      tr.signatures.map((sig) => (
                        <a
                          key={sig}
                          href={solscanTx(sig)}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-[#4C8DFF] hover:underline"
                        >
                          {shortenAddr(sig, 5)}
                          <ExternalLink className="h-3 w-3" aria-hidden="true" />
                        </a>
                      ))
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Right 4 Cols: On-Chain Pyth Oracles & Live Settlement Proofs */}
      <div className="lg:col-span-4 divide-y divide-[#1D222D]">
        <div className="px-4 py-3">
          <div className="text-[12px] font-semibold text-[#F3F5F8]">On-chain Pyth oracles</div>
          <div className="mt-2 space-y-1.5 text-[12px]">
            {(["SOL", "BTC", "ETH"] as SupportedAsset[]).map((asset) => {
              const p = pythPrices[asset];
              const cfg = PYTH_DEVNET_FEEDS[asset];
              return (
                <div key={asset} className="flex items-center justify-between">
                  <a
                    href={solscanAccount(cfg.account)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 text-[#8E96A4] hover:text-[#F3F5F8]"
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

        <div className="px-4 py-3">
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-semibold text-[#F3F5F8]">Recent settlements</span>
            {fastProof?.resolutionProof && (
              <span className="font-num text-[10.5px] text-[#2BD47D]">Verified on Devnet</span>
            )}
          </div>
          <div className="mt-2 space-y-2 text-[11.5px]">
            {fastProof?.resolutionProof && (
              <div className="rounded-[6px] border border-[#2BD47D]/30 bg-[#2BD47D]/[0.06] p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-[#F3F5F8]">
                    SOL &gt; ${fastProof.strikePrice.toFixed(2)} (5m Pyth round)
                  </span>
                  <span className="font-num text-[11px] font-semibold text-[#2BD47D]">
                    {fastProof.resolutionProof.winningSide.toUpperCase()} won
                  </span>
                </div>
                <div className="mt-1 font-num text-[11px] text-[#8E96A4]">
                  Settled at ${fastProof.resolutionProof.settledPrice.toFixed(4)}
                </div>
                <div className="mt-1.5 flex items-center gap-3 font-num text-[11px]">
                  <a
                    href={solscanTx(fastProof.resolutionProof.resolveSignature)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[#4C8DFF] hover:underline"
                  >
                    Resolve tx
                    <ExternalLink className="h-2.5 w-2.5" aria-hidden="true" />
                  </a>
                  <a
                    href={solscanTx(fastProof.resolutionProof.claimSignature)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[#2BD47D] hover:underline"
                  >
                    Claim tx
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
                  className="truncate text-[#8E96A4] hover:text-[#F3F5F8]"
                >
                  {decodeOnChainName(rm.market.name)}
                </a>
                <span className="font-num text-[11px] text-[#2BD47D] shrink-0">
                  {rm.market.winningSide === 1 ? "Yes $1" : "No $1"}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
