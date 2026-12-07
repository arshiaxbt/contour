import React, { useState } from "react";
import {
  ArrowRight,
  CheckCircle2,
  Cpu,
  ExternalLink,
  Layers,
  Loader2,
  Scale,
  Zap,
} from "lucide-react";
import { solscanTx } from "../lib/constants";
import type { CoherenceArbAnalysis, ContourSolution } from "../lib/payoff-solver";
import type { BundleExecutionResult } from "../lib/atomic-bundler";

export type TicketMode = "strategy" | "coherence";

interface AtomicExecutionTicketProps {
  ticketMode: TicketMode;
  onChangeTicketMode: (m: TicketMode) => void;
  stakeUsdc: number;
  onChangeStake: (v: number) => void;
  slippageBps: number;
  onChangeSlippageBps: (v: number) => void;
  solution: ContourSolution | null;
  coherence: CoherenceArbAnalysis | null;
  walletReady: boolean;
  usdcBalance: number;
  collateralSymbol: string;
  faucetError: string | null;
  executing: boolean;
  lastResult: {
    label: string;
    result: BundleExecutionResult;
    timestamp: number;
  } | null;
  lastError: string | null;
  onExecuteStrategy: (preflightOnly: boolean) => Promise<void>;
  onExecuteCoherence: (preflightOnly: boolean) => Promise<void>;
}

const STAKE_CHIPS = [5, 10, 25, 50, 100];
const SLIPPAGE_OPTIONS = [50, 100, 200];

export function AtomicExecutionTicket({
  ticketMode,
  onChangeTicketMode,
  stakeUsdc,
  onChangeStake,
  slippageBps,
  onChangeSlippageBps,
  solution,
  coherence,
  walletReady,
  usdcBalance,
  collateralSymbol,
  faucetError,
  executing,
  lastResult,
  lastError,
  onExecuteStrategy,
  onExecuteCoherence,
}: AtomicExecutionTicketProps) {
  const [showIxPreview, setShowIxPreview] = useState(true);

  const insufficientBalance = stakeUsdc > usdcBalance + 0.001;
  const preflightMode = insufficientBalance;
  const hasStrategyLegs = (solution?.orders.length ?? 0) > 0 && stakeUsdc > 0;
  const hasCoherenceLegs = (coherence?.legs.length ?? 0) > 0 && stakeUsdc > 0;

  return (
    <div className="flex h-full flex-col rounded-[4px] border border-[#1C212B] bg-[#0E1116]">
      {/* Mode Switcher */}
      <div className="grid grid-cols-2 border-b border-[#1C212B]">
        <button
          onClick={() => onChangeTicketMode("strategy")}
          className={`flex items-center justify-center gap-1.5 py-2.5 text-[11px] font-bold tracking-wider transition-colors ${
            ticketMode === "strategy"
              ? "border-b-2 border-[#00E599] bg-[#141820] text-[#E6EAF2]"
              : "text-[#8A94A6] hover:text-[#E6EAF2]"
          }`}
        >
          <Layers className="h-3.5 w-3.5 text-[#00E599]" />
          ATOMIC CONTOUR
        </button>
        <button
          onClick={() => onChangeTicketMode("coherence")}
          className={`flex items-center justify-center gap-1.5 py-2.5 text-[11px] font-bold tracking-wider transition-colors ${
            ticketMode === "coherence"
              ? "border-b-2 border-[#F5A623] bg-[#141820] text-[#E6EAF2]"
              : "text-[#8A94A6] hover:text-[#E6EAF2]"
          }`}
        >
          <Scale className="h-3.5 w-3.5 text-[#F5A623]" />
          COHERENCE ARB
          {coherence?.isRiskFreeDutchBook && (
            <span className="rounded-[2px] bg-[#F5A623] px-1 text-[9px] font-bold text-[#08090C]">
              +{coherence.netRoiPct.toFixed(1)}%
            </span>
          )}
        </button>
      </div>

      {/* Body */}
      <div className="flex flex-1 flex-col gap-2.5 p-3">
        {/* Stake Input */}
        <div>
          <div className="flex items-center justify-between text-[10px]">
            <span className="font-semibold tracking-wider text-[#8A94A6]">
              TOTAL STAKE (MAX RISK)
            </span>
            <span className="font-mono-num text-[#8A94A6]">
              WALLET:{" "}
              <strong className="text-[#E6EAF2]">
                {usdcBalance.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}{" "}
                {collateralSymbol}
              </strong>
            </span>
          </div>
          <div className="mt-1 flex items-center rounded-[3px] border border-[#2C3545] bg-[#08090C] px-2.5 py-1.5 focus-within:border-[#00E599]">
            <input
              type="number"
              min={1}
              max={500}
              step={1}
              value={stakeUsdc}
              onChange={(e) => onChangeStake(Math.max(0, Number(e.target.value)))}
              className="w-full bg-transparent font-mono-num text-[16px] font-bold text-[#E6EAF2] focus:outline-none"
            />
            <span className="font-mono-num text-[11px] font-semibold text-[#8A94A6]">
              {collateralSymbol}
            </span>
          </div>
          <div className="mt-1.5 grid grid-cols-5 gap-1">
            {STAKE_CHIPS.map((amt) => (
              <button
                key={amt}
                onClick={() => onChangeStake(amt)}
                className={`rounded-[2px] border py-1 font-mono-num text-[10px] font-semibold ${
                  stakeUsdc === amt
                    ? "border-[#00E599]/60 bg-[#00E599]/12 text-[#00E599]"
                    : "border-[#1C212B] bg-[#08090C] text-[#8A94A6] hover:border-[#2C3545] hover:text-[#E6EAF2]"
                }`}
              >
                ${amt}
              </button>
            ))}
          </div>
        </div>

        {/* Slippage Guard */}
        <div className="flex items-center justify-between text-[10px]">
          <span className="text-[#8A94A6]">SLIPPAGE GUARD (ACCRUAL-AWARE)</span>
          <div className="flex gap-1">
            {SLIPPAGE_OPTIONS.map((bps) => (
              <button
                key={bps}
                onClick={() => onChangeSlippageBps(bps)}
                className={`rounded-[2px] border px-1.5 py-0.5 font-mono-num text-[10px] ${
                  slippageBps === bps
                    ? "border-[#38BDF8]/60 bg-[#38BDF8]/15 text-[#38BDF8]"
                    : "border-[#1C212B] bg-[#08090C] text-[#8A94A6]"
                }`}
              >
                {(bps / 100).toFixed(1)}%
              </button>
            ))}
          </div>
        </div>

        {/* Strategy vs Coherence Details */}
        {ticketMode === "strategy" ? (
          <>
            <div className="grid grid-cols-2 gap-1.5 rounded-[3px] border border-[#1C212B] bg-[#08090C] p-2.5">
              <div>
                <div className="text-[9.5px] uppercase text-[#5A6475]">Max Payout</div>
                <div className="font-mono-num text-[14px] font-bold text-[#00E599]">
                  ${(solution?.maxPayoutUsdc ?? 0).toFixed(2)}
                </div>
              </div>
              <div>
                <div className="text-[9.5px] uppercase text-[#5A6475]">Peak Multiple</div>
                <div className="font-mono-num text-[14px] font-bold text-[#E6EAF2]">
                  {(solution?.peakMultiple ?? 0).toFixed(2)}x
                </div>
              </div>
              <div>
                <div className="text-[9.5px] uppercase text-[#5A6475]">Profit Zone(s)</div>
                <div className="truncate font-mono-num text-[11px] font-semibold text-[#38BDF8]">
                  {solution?.breakevenSummary ?? "—"}
                </div>
              </div>
              <div>
                <div className="text-[9.5px] uppercase text-[#5A6475]">2% Protocol Fee</div>
                <div className="font-mono-num text-[11px] text-[#8A94A6]">
                  ${(solution?.totalFeeUsdc ?? 0).toFixed(2)} mUSDC
                </div>
              </div>
            </div>

            <div className="rounded-[3px] border border-[#1C212B] bg-[#08090C]">
              <button
                onClick={() => setShowIxPreview((v) => !v)}
                className="flex w-full items-center justify-between px-2.5 py-1.5 text-[10px] font-semibold text-[#8A94A6] hover:text-[#E6EAF2]"
              >
                <span>
                  ATOMIC TX BUNDLE ({solution?.orders.length ?? 0} LEG
                  {(solution?.orders.length ?? 0) === 1 ? "" : "S"})
                </span>
                <span className="font-mono-num text-[#00E599]">
                  {solution?.canFitSingleAtomicTx ? "1 ATOMIC TX" : "BATCHED TX"}
                </span>
              </button>
              {showIxPreview && (
                <div className="space-y-1 border-t border-[#1C212B] px-2.5 py-2">
                  {solution?.orders.length ? (
                    solution.orders.map((ord) => (
                      <div
                        key={ord.legIndex}
                        className="flex items-center justify-between font-mono-num text-[10.5px]"
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            className={`rounded-[2px] px-1 text-[9px] font-bold ${
                              ord.side === "yes"
                                ? "bg-[#00E599]/15 text-[#00E599]"
                                : "bg-[#FF4D6A]/15 text-[#FF4D6A]"
                            }`}
                          >
                            {ord.side.toUpperCase()}
                          </span>
                          <span className="truncate text-[#E6EAF2]">{ord.leg.shortLabel}</span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="text-[#8A94A6]">${ord.spendUsdc.toFixed(1)}</span>
                          <ArrowRight className="h-2.5 w-2.5 text-[#5A6475]" />
                          <span className="font-semibold text-[#00E599]">
                            {ord.expectedTokens.toFixed(2)} sh
                          </span>
                        </div>
                      </div>
                    ))
                  ) : (
                    <div className="text-[10px] text-[#5A6475]">
                      Allocate weight to at least 1 leg.
                    </div>
                  )}
                </div>
              )}
            </div>
          </>
        ) : (
          <div className="space-y-2">
            <div
              className={`rounded-[3px] border p-2.5 ${
                coherence?.isRiskFreeDutchBook
                  ? "border-[#F5A623]/60 bg-[#F5A623]/10"
                  : "border-[#1C212B] bg-[#08090C]"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-[#F5A623]">
                  {coherence?.headline ?? "Scanning Strip..."}
                </span>
                <span className="font-mono-num text-[11px] font-bold text-[#E6EAF2] shrink-0">
                  ΣP = {((coherence?.sumProb ?? 1) * 100).toFixed(1)}%
                </span>
              </div>
              <p className="mt-1 text-[10.5px] leading-relaxed text-[#8A94A6]">
                {coherence?.explanation}
              </p>
              <div className="mt-2 grid grid-cols-2 gap-2 border-t border-[#1C212B] pt-2 font-mono-num text-[11px]">
                <div>
                  <span className="block text-[9px] text-[#5A6475]">
                    {coherence?.isRiskFreeDutchBook ? "GUARANTEED PAYOUT" : "PYTH EV PAYOUT"}
                  </span>
                  <span className="font-bold text-[#00E599]">
                    ${(coherence?.guaranteedOrExpectedPayoutUsdc ?? 0).toFixed(2)}
                  </span>
                </div>
                <div>
                  <span className="block text-[9px] text-[#5A6475]">
                    {coherence?.isRiskFreeDutchBook ? "LOCKED NET PROFIT" : "EST. EV EDGE"}
                  </span>
                  <span
                    className={`font-bold ${
                      (coherence?.netProfitUsdc ?? 0) >= 0 ? "text-[#00E599]" : "text-[#F5A623]"
                    }`}
                  >
                    {(coherence?.netProfitUsdc ?? 0) >= 0 ? "+" : ""}$
                    {(coherence?.netProfitUsdc ?? 0).toFixed(2)} (
                    {(coherence?.netRoiPct ?? 0).toFixed(1)}%)
                  </span>
                </div>
              </div>
            </div>

            <div className="space-y-1 rounded-[3px] border border-[#1C212B] bg-[#08090C] p-2">
              <div className="text-[9.5px] font-semibold uppercase text-[#5A6475]">
                ATOMIC ARBITRAGE LEG ALLOCATIONS
              </div>
              {coherence?.legs.map((lp) => (
                <div
                  key={lp.legIndex}
                  className="flex items-center justify-between font-mono-num text-[10.5px]"
                >
                  <span className="truncate text-[#E6EAF2]">
                    {lp.leg.shortLabel}{" "}
                    <span className="text-[#F5A623]">
                      ({lp.direction === "usdcToYes" ? "BUY YES" : "BUY NO"})
                    </span>
                  </span>
                  <span className="shrink-0 text-[#8A94A6]">
                    ${lp.spendUsdc.toFixed(1)} → {lp.expectedTokens.toFixed(2)} sh
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Faucet Cap Info Banner (when burner has 0 mUSDC due to global Devnet faucet cap) */}
        {preflightMode && (
          <div className="rounded-[3px] border border-[#38BDF8]/40 bg-[#38BDF8]/8 px-2.5 py-1.5 text-[10px] leading-relaxed text-[#38BDF8]">
            <strong className="font-semibold">
              {faucetError ? `Devnet Faucet Cap (${faucetError})` : "Wallet Balance Below Stake"}:
            </strong>{" "}
            Preflight mode compiles the real Anchor `pm_amm::swap` instructions & verifies Devnet
            packet size against live reserves. Connect funded Solflare/Phantom or claim faucet to
            sign live on-chain.
          </div>
        )}

        {lastError && (
          <div className="rounded-[3px] border border-[#FF4D6A]/50 bg-[#FF4D6A]/10 px-2.5 py-2 font-mono-num text-[10px] text-[#FF4D6A]">
            {lastError}
          </div>
        )}

        {/* Primary Action CTA */}
        <div className="mt-auto space-y-2">
          {ticketMode === "strategy" ? (
            <button
              disabled={executing || !hasStrategyLegs || (!preflightMode && !walletReady)}
              onClick={() => void onExecuteStrategy(preflightMode)}
              className={`flex w-full items-center justify-center gap-2 rounded-[3px] py-2.5 text-[12px] font-bold tracking-wider transition-colors disabled:cursor-not-allowed disabled:bg-[#1C212B] disabled:text-[#5A6475] ${
                preflightMode
                  ? "border border-[#38BDF8] bg-[#38BDF8]/15 text-[#38BDF8] hover:bg-[#38BDF8]/25"
                  : "bg-[#00E599] text-[#08090C] hover:bg-[#00d18c]"
              }`}
            >
              {executing ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  {preflightMode ? "COMPILING DEVNET BUNDLE..." : "CONFIRMING ON SOLANA DEVNET..."}
                </>
              ) : preflightMode ? (
                <>
                  <Cpu className="h-4 w-4" />
                  PREFLIGHT & SIMULATE BUNDLE (${stakeUsdc})
                </>
              ) : (
                <>
                  <Zap className="h-4 w-4" />
                  EXECUTE ATOMIC CONTOUR (${stakeUsdc})
                </>
              )}
            </button>
          ) : (
            <button
              disabled={executing || !hasCoherenceLegs || (!preflightMode && !walletReady)}
              onClick={() => void onExecuteCoherence(preflightMode)}
              className={`flex w-full items-center justify-center gap-2 rounded-[3px] py-2.5 text-[12px] font-bold tracking-wider transition-colors disabled:cursor-not-allowed disabled:bg-[#1C212B] disabled:text-[#5A6475] ${
                preflightMode
                  ? "border border-[#F5A623] bg-[#F5A623]/15 text-[#F5A623] hover:bg-[#F5A623]/25"
                  : "bg-[#F5A623] text-[#08090C] hover:bg-[#e39618]"
              }`}
            >
              {executing ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  {preflightMode ? "COMPILING ARB BUNDLE..." : "EXECUTING ON SOLANA DEVNET..."}
                </>
              ) : preflightMode ? (
                <>
                  <Cpu className="h-4 w-4" />
                  PREFLIGHT COHERENCE ARB (${stakeUsdc})
                </>
              ) : (
                <>
                  <Scale className="h-4 w-4" />
                  EXECUTE COHERENCE ARB (${stakeUsdc})
                </>
              )}
            </button>
          )}

          {/* Confirmed On-Chain or Verified Preflight Receipt */}
          {lastResult && (
            <div
              className={`rounded-[3px] border p-2 ${
                lastResult.result.simulated
                  ? "border-[#38BDF8]/50 bg-[#38BDF8]/10"
                  : "border-[#00E599]/50 bg-[#00E599]/10"
              }`}
            >
              <div
                className={`flex items-center justify-between text-[10.5px] font-bold ${
                  lastResult.result.simulated ? "text-[#38BDF8]" : "text-[#00E599]"
                }`}
              >
                <span className="flex items-center gap-1">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {lastResult.label}
                </span>
                <span className="font-mono-num text-[9.5px]">
                  {lastResult.result.atomic
                    ? `1 ATOMIC TX · ${lastResult.result.serializedBytes[0]}B`
                    : `${lastResult.result.signatures.length} TXS · ${lastResult.result.serializedBytes.join("+")}B`}
                </span>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-2 font-mono-num text-[10px]">
                {lastResult.result.simulated ? (
                  <span className="text-[#E6EAF2]">
                    Verified {lastResult.result.instructionCount} real Anchor ixs (
                    {lastResult.result.ataCreationsNeeded} ATAs + {lastResult.result.totalLegs} swaps)
                    under 1,232B ceiling. Position tracked below.
                  </span>
                ) : (
                  lastResult.result.signatures.map((sig, i) => (
                    <a
                      key={sig}
                      href={solscanTx(sig)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[#E6EAF2] underline decoration-[#00E599]/60 hover:text-[#00E599]"
                    >
                      Solscan Tx {lastResult.result.signatures.length > 1 ? `#${i + 1}` : ""} (
                      {sig.slice(0, 8)}…)
                      <ExternalLink className="h-2.5 w-2.5" />
                    </a>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
