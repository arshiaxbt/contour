import React, { useState } from "react";
import {
  CheckCircle2,
  ExternalLink,
  Loader2,
  Radio,
  ShieldCheck,
  TrendingUp,
} from "lucide-react";
import type { MarketAccount } from "@pm-amm/sdk";
import {
  PYTH_DEVNET_FEEDS,
  USDC_MICRO,
  shortenAddr,
  solscanAccount,
  solscanTx,
  type SupportedAsset,
} from "../lib/constants";
import type { ContourStrip, StripLegDescriptor } from "../lib/contour-strips";
import { decodeOnChainName, minOutput, quoteSwap } from "../lib/pm-amm-helpers";
import type { PythOnChainPrice } from "../lib/pyth-onchain";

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

interface PortfolioPanelProps {
  positions: HeldLegPosition[];
  sessionTrades: SessionTradeRecord[];
  pythPrices: Record<SupportedAsset, PythOnChainPrice | null>;
  resolvedProofMarkets: Array<{ pda: string; asset: SupportedAsset; market: MarketAccount }>;
  onSellPosition: (pos: HeldLegPosition) => Promise<void>;
  onClaimPosition: (pos: HeldLegPosition) => Promise<void>;
}

export function PortfolioPanel({
  positions,
  sessionTrades,
  pythPrices,
  resolvedProofMarkets,
  onSellPosition,
  onClaimPosition,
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

  return (
    <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
      {/* Left 7 cols: Active & Simulated Positions */}
      <div className="lg:col-span-7 flex flex-col gap-3">
        <div className="rounded-[4px] border border-[#1C212B] bg-[#0E1116]">
          <div className="flex items-center justify-between border-b border-[#1C212B] px-3 py-2">
            <span className="text-[11px] font-bold tracking-wider text-[#E6EAF2]">
              OPEN OUTCOME LEG POSITIONS ({positions.length})
            </span>
            <span className="font-mono-num text-[10px] text-[#8A94A6]">
              LIVE ACCRUAL-AWARE MARK-TO-MARKET
            </span>
          </div>

          {positions.length === 0 ? (
            <div className="p-6 text-center text-[11px] text-[#5A6475]">
              No open outcome tokens yet. Select a strategy preset above (Breakout Straddle, Range
              Condor, Bull Turbo) and click Execute or Preflight Simulate to open a multi-leg
              position.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[11px]">
                <thead className="border-b border-[#1C212B] bg-[#08090C] font-mono-num text-[9.5px] uppercase text-[#5A6475]">
                  <tr>
                    <th className="px-3 py-2">Leg / Market</th>
                    <th className="px-2 py-2">Side</th>
                    <th className="px-2 py-2 text-right">Shares</th>
                    <th className="px-2 py-2 text-right">Live Exit</th>
                    <th className="px-3 py-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1C212B]/60 font-mono-num">
                  {positions.map((pos) => {
                    let exitVal = 0;
                    if (!pos.leg.state.resolved && !pos.leg.state.expired && pos.tokensRaw > 1000) {
                      try {
                        const q = quoteSwap(
                          pos.leg.market,
                          pos.side === "yes" ? "yesToUsdc" : "noToUsdc",
                          pos.tokensRaw,
                        );
                        exitVal = q.out / USDC_MICRO;
                      } catch {
                        exitVal = pos.tokens * (pos.side === "yes" ? pos.leg.state.price : 1 - pos.leg.state.price);
                      }
                    } else if (pos.leg.state.resolved) {
                      exitVal = pos.leg.state.winner === pos.side ? pos.tokens : 0;
                    }

                    const isBusy = busyId === pos.id;
                    return (
                      <tr key={pos.id} className="hover:bg-[#141820]/60">
                        <td className="px-3 py-2">
                          <div className="flex items-center gap-1.5">
                            <span className="font-sans font-semibold text-[#E6EAF2]">
                              {pos.leg.shortLabel}
                            </span>
                            {pos.simulated && (
                              <span className="rounded-[2px] border border-[#38BDF8]/40 bg-[#38BDF8]/10 px-1 text-[8.5px] text-[#38BDF8]">
                                PREFLIGHT SIM
                              </span>
                            )}
                          </div>
                          <div className="text-[9.5px] text-[#5A6475]">{pos.stripTitle}</div>
                        </td>
                        <td className="px-2 py-2">
                          <span
                            className={`rounded-[2px] px-1.5 py-0.5 text-[9.5px] font-bold ${
                              pos.side === "yes"
                                ? "bg-[#00E599]/15 text-[#00E599]"
                                : "bg-[#FF4D6A]/15 text-[#FF4D6A]"
                            }`}
                          >
                            {pos.side.toUpperCase()}
                          </span>
                        </td>
                        <td className="px-2 py-2 text-right text-[#E6EAF2]">
                          {pos.tokens.toFixed(2)}
                        </td>
                        <td className="px-2 py-2 text-right font-semibold text-[#00E599]">
                          ${exitVal.toFixed(2)}
                        </td>
                        <td className="px-3 py-2 text-right">
                          {pos.leg.state.resolved ? (
                            <button
                              disabled={isBusy || pos.simulated}
                              onClick={() => void handleAction(pos.id, () => onClaimPosition(pos))}
                              className="rounded-[2px] bg-[#00E599] px-2 py-1 text-[10px] font-bold text-[#08090C] hover:bg-[#00cf89] disabled:opacity-40"
                            >
                              {isBusy ? <Loader2 className="h-3 w-3 animate-spin" /> : "Claim $1"}
                            </button>
                          ) : (
                            <button
                              disabled={isBusy}
                              onClick={() => void handleAction(pos.id, () => onSellPosition(pos))}
                              className="rounded-[2px] border border-[#2C3545] bg-[#141820] px-2 py-1 text-[10px] text-[#E6EAF2] hover:border-[#FF4D6A] hover:text-[#FF4D6A]"
                            >
                              {isBusy ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : pos.simulated ? (
                                "Close Sim"
                              ) : (
                                "Exit to mUSDC"
                              )}
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Session Execution Ledger */}
        <div className="rounded-[4px] border border-[#1C212B] bg-[#0E1116]">
          <div className="flex items-center justify-between border-b border-[#1C212B] px-3 py-2">
            <span className="text-[11px] font-bold tracking-wider text-[#E6EAF2]">
              SESSION ATOMIC BUNDLE LEDGER ({sessionTrades.length})
            </span>
            <span className="font-mono-num text-[10px] text-[#5A6475]">SOLANA DEVNET</span>
          </div>
          {sessionTrades.length === 0 ? (
            <div className="p-4 text-[11px] text-[#5A6475]">
              Atomic multi-leg execution receipts and packet sizes appear here immediately after
              submission.
            </div>
          ) : (
            <div className="divide-y divide-[#1C212B]/60">
              {sessionTrades.map((tr) => (
                <div
                  key={tr.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-[11px]"
                >
                  <div className="flex items-center gap-2">
                    <TrendingUp className="h-3.5 w-3.5 text-[#00E599]" />
                    <span className="font-semibold text-[#E6EAF2]">{tr.label}</span>
                    <span className="font-mono-num text-[10px] text-[#8A94A6]">
                      ${tr.stakeUsdc.toFixed(1)} · {tr.legsCount} legs ·{" "}
                      {tr.serializedBytes.join("+")}B
                    </span>
                  </div>
                  <div className="flex items-center gap-2 font-mono-num text-[10px]">
                    {tr.simulated ? (
                      <span className="rounded-[2px] border border-[#38BDF8]/40 bg-[#38BDF8]/10 px-1.5 py-0.5 text-[#38BDF8]">
                        PREFLIGHT VERIFIED
                      </span>
                    ) : (
                      tr.signatures.map((sig) => (
                        <a
                          key={sig}
                          href={solscanTx(sig)}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-[#00E599] hover:underline"
                        >
                          {shortenAddr(sig, 5)}
                          <ExternalLink className="h-2.5 w-2.5" />
                        </a>
                      ))
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Right 5 cols: Direct On-Chain Pyth Oracle Telemetry & Verified Resolved Markets */}
      <div className="lg:col-span-5 flex flex-col gap-3">
        <div className="rounded-[4px] border border-[#1C212B] bg-[#0E1116]">
          <div className="flex items-center justify-between border-b border-[#1C212B] px-3 py-2">
            <span className="flex items-center gap-1.5 text-[11px] font-bold tracking-wider text-[#38BDF8]">
              <Radio className="h-3.5 w-3.5" />
              DIRECT ON-CHAIN PYTH PRICEUPDATEV2 FEEDS
            </span>
            <span className="font-mono-num text-[9.5px] text-[#5A6475]">OFFSET 73 · 134B</span>
          </div>
          <div className="divide-y divide-[#1C212B]/60 p-2.5 space-y-2">
            {(["SOL", "BTC", "ETH"] as SupportedAsset[]).map((asset) => {
              const p = pythPrices[asset];
              const cfg = PYTH_DEVNET_FEEDS[asset];
              return (
                <div key={asset} className="flex items-center justify-between pt-1.5 first:pt-0">
                  <div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] font-bold text-[#E6EAF2]">{cfg.symbol}</span>
                      <a
                        href={solscanAccount(cfg.account)}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-0.5 font-mono-num text-[9.5px] text-[#38BDF8] hover:underline"
                      >
                        {shortenAddr(cfg.account.toBase58(), 5)}
                        <ExternalLink className="h-2.5 w-2.5" />
                      </a>
                    </div>
                    <div className="font-mono-num text-[9.5px] text-[#5A6475]">
                      {p
                        ? `Published ${new Date(p.publishTime * 1000).toISOString().slice(11, 19)} UTC · ±$${p.confidence.toFixed(cfg.decimals)}`
                        : "Reading Devnet account..."}
                    </div>
                  </div>
                  <div className="font-mono-num text-[13px] font-bold text-[#E6EAF2]">
                    {p
                      ? `$${p.price.toLocaleString("en-US", {
                          minimumFractionDigits: cfg.decimals,
                          maximumFractionDigits: cfg.decimals,
                        })}`
                      : "—"}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="rounded-[4px] border border-[#1C212B] bg-[#0E1116]">
          <div className="flex items-center justify-between border-b border-[#1C212B] px-3 py-2">
            <span className="flex items-center gap-1.5 text-[11px] font-bold tracking-wider text-[#00E599]">
              <ShieldCheck className="h-3.5 w-3.5" />
              VERIFIED SETTLED DEVNET PM-AMM MARKETS
            </span>
          </div>
          <div className="divide-y divide-[#1C212B]/60">
            {resolvedProofMarkets.length === 0 ? (
              <div className="p-3 text-[11px] text-[#5A6475]">
                Loading settled Devnet market proofs...
              </div>
            ) : (
              resolvedProofMarkets.map((rm) => {
                const winLabel =
                  rm.market.winningSide === 1
                    ? "YES ($1.00)"
                    : rm.market.winningSide === 2
                      ? "NO ($1.00)"
                      : "PENDING";
                return (
                  <div
                    key={rm.pda}
                    className="flex items-center justify-between gap-2 px-3 py-2 text-[11px]"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-semibold text-[#E6EAF2]">
                        {decodeOnChainName(rm.market.name)}
                      </div>
                      <a
                        href={solscanAccount(rm.pda)}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-mono-num text-[9.5px] text-[#8A94A6] hover:text-[#38BDF8]"
                      >
                        {shortenAddr(rm.pda, 6)}
                        <ExternalLink className="h-2.5 w-2.5" />
                      </a>
                    </div>
                    <span className="inline-flex items-center gap-1 rounded-[2px] border border-[#00E599]/40 bg-[#00E599]/10 px-1.5 py-0.5 font-mono-num text-[10px] font-bold text-[#00E599] shrink-0">
                      <CheckCircle2 className="h-3 w-3" />
                      {winLabel}
                    </span>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
