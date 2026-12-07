import React, { useState } from "react";
import { ChevronDown, ChevronUp, ExternalLink, Loader2 } from "lucide-react";
import { solscanTx } from "../lib/constants";
import type { CoherenceArbAnalysis, ContourSolution } from "../lib/payoff-solver";
import type { BundleExecutionResult } from "../lib/atomic-bundler";

export type TicketMode = "strategy" | "coherence";

interface AtomicExecutionTicketProps {
  ticketMode: TicketMode;
  onChangeTicketMode: (m: TicketMode) => void;
  strategyName: string;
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

const STAKE_CHIPS = [10, 25, 50, 100];
const SLIPPAGE_OPTIONS = [50, 100, 200];

export function AtomicExecutionTicket({
  ticketMode,
  onChangeTicketMode,
  strategyName,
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
  const [showLegs, setShowLegs] = useState(true);

  const insufficientBalance = stakeUsdc > usdcBalance + 0.001;
  const preflightMode = insufficientBalance;
  const hasStrategyLegs = (solution?.orders.length ?? 0) > 0 && stakeUsdc > 0;
  const hasCoherenceLegs = (coherence?.legs.length ?? 0) > 0 && stakeUsdc > 0;

  return (
    <aside className="flex h-full flex-col bg-[#0F1218]">
      {/* Segmented Ticket Mode Header */}
      <div className="grid grid-cols-2 border-b border-[#1D222D]">
        <button
          onClick={() => onChangeTicketMode("strategy")}
          className={`py-2.5 text-[12px] font-medium transition-colors ${
            ticketMode === "strategy"
              ? "border-b-2 border-[#F3F5F8] text-[#F3F5F8]"
              : "text-[#8E96A4] hover:text-[#D6DBE5]"
          }`}
        >
          Trade
        </button>
        <button
          onClick={() => onChangeTicketMode("coherence")}
          className={`flex items-center justify-center gap-1.5 py-2.5 text-[12px] font-medium transition-colors ${
            ticketMode === "coherence"
              ? "border-b-2 border-[#EAB308] text-[#F3F5F8]"
              : "text-[#8E96A4] hover:text-[#D6DBE5]"
          }`}
        >
          <span>Arbitrage</span>
          {coherence?.isRiskFreeDutchBook && (
            <span className="rounded-[4px] bg-[#EAB308]/18 px-1.5 py-0.5 font-num text-[10px] font-semibold text-[#EAB308]">
              +{coherence.netRoiPct.toFixed(1)}%
            </span>
          )}
        </button>
      </div>

      {/* Order Form Body */}
      <div className="flex flex-1 flex-col gap-4 p-4">
        {/* Order Size Input */}
        <div>
          <div className="flex items-center justify-between text-[12px]">
            <label htmlFor="order-size-input" className="font-medium text-[#D6DBE5]">
              Order size
            </label>
            <span className="font-num text-[11px] text-[#8E96A4]">
              Avail.{" "}
              <span className="text-[#F3F5F8]">
                {usdcBalance.toLocaleString("en-US", {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}{" "}
                {collateralSymbol}
              </span>
            </span>
          </div>

          <div className="mt-1.5 flex items-center rounded-[6px] border border-[#252C3A] bg-[#0B0D11] px-3 py-2 focus-within:border-[#4C8DFF]">
            <input
              id="order-size-input"
              name="orderSize"
              type="number"
              inputMode="decimal"
              autoComplete="off"
              min={1}
              max={1000}
              step={1}
              value={stakeUsdc}
              onChange={(e) => onChangeStake(Math.max(0, Number(e.target.value)))}
              className="w-full bg-transparent font-num text-[18px] font-semibold text-[#F3F5F8] focus:outline-none"
            />
            <span className="font-num text-[12px] text-[#8E96A4]">{collateralSymbol}</span>
          </div>

          <div className="mt-2 grid grid-cols-5 gap-1.5">
            {STAKE_CHIPS.map((amt) => (
              <button
                key={amt}
                onClick={() => onChangeStake(amt)}
                className={`rounded-[5px] py-1 font-num text-[11px] transition-colors ${
                  stakeUsdc === amt
                    ? "bg-[#1E2534] font-medium text-[#F3F5F8]"
                    : "bg-[#141821] text-[#8E96A4] hover:bg-[#1A202D] hover:text-[#D6DBE5]"
                }`}
              >
                ${amt}
              </button>
            ))}
            <button
              onClick={() => onChangeStake(Math.max(1, Math.min(250, Math.floor(usdcBalance))))}
              className="rounded-[5px] bg-[#141821] py-1 text-[11px] text-[#8E96A4] hover:bg-[#1A202D] hover:text-[#D6DBE5]"
            >
              Max
            </button>
          </div>
        </div>

        {/* Slippage Tolerance */}
        <div className="flex items-center justify-between text-[12px]">
          <span className="text-[#8E96A4]">Slippage tolerance</span>
          <div className="flex items-center rounded-[5px] border border-[#1D222D] bg-[#0B0D11] p-0.5">
            {SLIPPAGE_OPTIONS.map((bps) => (
              <button
                key={bps}
                onClick={() => onChangeSlippageBps(bps)}
                className={`rounded-[4px] px-2 py-0.5 font-num text-[11px] transition-colors ${
                  slippageBps === bps
                    ? "bg-[#1C2230] font-medium text-[#F3F5F8]"
                    : "text-[#8E96A4] hover:text-[#D6DBE5]"
                }`}
              >
                {(bps / 100).toFixed(1)}%
              </button>
            ))}
          </div>
        </div>

        {/* Hairline Key-Value Summary */}
        {ticketMode === "strategy" ? (
          <div className="divide-y divide-[#1D222D] border-y border-[#1D222D] text-[12px]">
            <div className="flex items-center justify-between py-2">
              <span className="text-[#8E96A4]">Max payout</span>
              <span className="font-num font-semibold text-[#2BD47D]">
                ${(solution?.maxPayoutUsdc ?? 0).toFixed(2)}{" "}
                <span className="text-[11px] font-normal text-[#8E96A4]">
                  ({(solution?.peakMultiple ?? 0).toFixed(2)}x)
                </span>
              </span>
            </div>
            <div className="flex items-center justify-between py-2">
              <span className="text-[#8E96A4]">Profit zone</span>
              <span className="font-num text-[#F3F5F8] truncate max-w-[200px]">
                {solution?.breakevenSummary ?? "—"}
              </span>
            </div>
            <div className="flex items-center justify-between py-2">
              <span className="text-[#8E96A4]">Protocol fee (2%)</span>
              <span className="font-num text-[#D6DBE5]">
                ${(solution?.totalFeeUsdc ?? 0).toFixed(2)}
              </span>
            </div>
            <div className="flex items-center justify-between py-2">
              <span className="text-[#8E96A4]">Execution</span>
              <span className="text-[#D6DBE5]">
                {solution?.canFitSingleAtomicTx ? "Single atomic tx" : "Batched atomic txs"}
              </span>
            </div>
          </div>
        ) : (
          <div className="space-y-3 border-y border-[#1D222D] py-3 text-[12px]">
            <div className="flex items-center justify-between">
              <span className="font-medium text-[#F3F5F8]">
                {coherence?.isRiskFreeDutchBook
                  ? "Risk-free Dutch-Book arb"
                  : "Fair-value rebalance"}
              </span>
              <span className="font-num text-[12px] font-semibold text-[#EAB308]">
                Sum {((coherence?.sumProb ?? 1) * 100).toFixed(1)}%
              </span>
            </div>
            <p className="text-[11.5px] leading-relaxed text-[#8E96A4]">
              {coherence?.explanation}
            </p>
            <div className="grid grid-cols-2 gap-3 pt-1 font-num">
              <div>
                <div className="font-sans text-[11px] text-[#8E96A4]">
                  {coherence?.isRiskFreeDutchBook ? "Guaranteed payout" : "Expected payout"}
                </div>
                <div className="mt-0.5 text-[14px] font-semibold text-[#F3F5F8]">
                  ${(coherence?.guaranteedOrExpectedPayoutUsdc ?? 0).toFixed(2)}
                </div>
              </div>
              <div>
                <div className="font-sans text-[11px] text-[#8E96A4]">
                  {coherence?.isRiskFreeDutchBook ? "Locked profit" : "Estimated edge"}
                </div>
                <div
                  className={`mt-0.5 text-[14px] font-semibold ${
                    (coherence?.netProfitUsdc ?? 0) >= 0 ? "text-[#2BD47D]" : "text-[#EAB308]"
                  }`}
                >
                  {(coherence?.netProfitUsdc ?? 0) >= 0 ? "+" : ""}$
                  {(coherence?.netProfitUsdc ?? 0).toFixed(2)} (
                  {(coherence?.netRoiPct ?? 0).toFixed(1)}%)
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Collapsible Leg Breakdown */}
        <div>
          <button
            onClick={() => setShowLegs((v) => !v)}
            className="flex w-full items-center justify-between text-[12px] font-medium text-[#8E96A4] hover:text-[#F3F5F8]"
          >
            <span>
              Leg breakdown (
              {ticketMode === "strategy"
                ? solution?.orders.length ?? 0
                : coherence?.legs.length ?? 0}
              )
            </span>
            {showLegs ? (
              <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>

          {showLegs && (
            <div className="mt-2 space-y-1.5">
              {ticketMode === "strategy" ? (
                solution?.orders.length ? (
                  solution.orders.map((ord) => (
                    <div
                      key={ord.legIndex}
                      className="flex items-center justify-between text-[11.5px]"
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className={`rounded-[3px] px-1.5 py-0.5 text-[10px] font-medium ${
                            ord.side === "yes"
                              ? "bg-[#2BD47D]/15 text-[#2BD47D]"
                              : "bg-[#F0445A]/15 text-[#F0445A]"
                          }`}
                        >
                          {ord.side === "yes" ? "Yes" : "No"}
                        </span>
                        <span className="truncate text-[#D6DBE5]">{ord.leg.label}</span>
                      </div>
                      <span className="font-num text-[#8E96A4] shrink-0">
                        ${ord.spendUsdc.toFixed(1)} / {ord.expectedTokens.toFixed(1)} sh
                      </span>
                    </div>
                  ))
                ) : (
                  <p className="text-[11.5px] text-[#5C6472]">
                    Allocate at least one outcome band to preview fills.
                  </p>
                )
              ) : (
                coherence?.legs.map((lp) => (
                  <div
                    key={lp.legIndex}
                    className="flex items-center justify-between text-[11.5px]"
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className={`rounded-[3px] px-1.5 py-0.5 text-[10px] font-medium ${
                          lp.direction === "usdcToYes"
                            ? "bg-[#2BD47D]/15 text-[#2BD47D]"
                            : "bg-[#F0445A]/15 text-[#F0445A]"
                        }`}
                      >
                        {lp.direction === "usdcToYes" ? "Yes" : "No"}
                      </span>
                      <span className="truncate text-[#D6DBE5]">{lp.leg.label}</span>
                    </div>
                    <span className="font-num text-[#8E96A4] shrink-0">
                      ${lp.spendUsdc.toFixed(1)} / {lp.expectedTokens.toFixed(1)} sh
                    </span>
                  </div>
                ))
              )}
            </div>
          )}
        </div>

        {/* Notices & Errors */}
        {preflightMode && (
          <p className="rounded-[6px] border border-[#252C3A] bg-[#0B0D11] px-3 py-2 text-[11.5px] leading-relaxed text-[#8E96A4]">
            {faucetError
              ? `External mUSDC faucet capped (${faucetError}). `
              : `Wallet holds ${usdcBalance.toFixed(2)} ${collateralSymbol}. `}
            Switch to a funded cUSDC strip (SOL/BTC/ETH) for live Devnet execution, or run RPC
            preflight simulation here.
          </p>
        )}

        {lastError && (
          <p
            role="alert"
            className="rounded-[6px] border border-[#F0445A]/40 bg-[#F0445A]/10 px-3 py-2 text-[11.5px] text-[#F0445A]"
          >
            {lastError}
          </p>
        )}

        {/* Primary Action CTA + Last Receipt */}
        <div className="mt-auto space-y-2.5 pt-2">
          {ticketMode === "strategy" ? (
            <button
              disabled={executing || !hasStrategyLegs || (!preflightMode && !walletReady)}
              onClick={() => void onExecuteStrategy(preflightMode)}
              className={`flex w-full items-center justify-center gap-2 rounded-[6px] py-2.5 text-[13px] font-semibold transition-colors disabled:cursor-not-allowed disabled:bg-[#1A1F2B] disabled:text-[#5C6472] ${
                preflightMode
                  ? "border border-[#4C8DFF]/60 bg-[#4C8DFF]/15 text-[#4C8DFF] hover:bg-[#4C8DFF]/22"
                  : "bg-[#2BD47D] text-[#08120C] hover:bg-[#35de87]"
              }`}
            >
              {executing ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>{preflightMode ? "Simulating…" : "Confirming…"}</span>
                </>
              ) : preflightMode ? (
                <span>Simulate {strategyName} (${stakeUsdc})</span>
              ) : (
                <span>Buy {strategyName} (${stakeUsdc})</span>
              )}
            </button>
          ) : (
            <button
              disabled={executing || !hasCoherenceLegs || (!preflightMode && !walletReady)}
              onClick={() => void onExecuteCoherence(preflightMode)}
              className={`flex w-full items-center justify-center gap-2 rounded-[6px] py-2.5 text-[13px] font-semibold transition-colors disabled:cursor-not-allowed disabled:bg-[#1A1F2B] disabled:text-[#5C6472] ${
                preflightMode
                  ? "border border-[#EAB308]/60 bg-[#EAB308]/15 text-[#EAB308] hover:bg-[#EAB308]/22"
                  : "bg-[#EAB308] text-[#141004] hover:bg-[#f2bf1c]"
              }`}
            >
              {executing ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>{preflightMode ? "Simulating…" : "Confirming…"}</span>
                </>
              ) : preflightMode ? (
                <span>Simulate arbitrage (${stakeUsdc})</span>
              ) : (
                <span>Execute arbitrage (${stakeUsdc})</span>
              )}
            </button>
          )}

          {lastResult && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-[#1D222D] bg-[#0B0D11] px-3 py-2 text-[11.5px]">
              <span className="font-medium text-[#2BD47D]">{lastResult.label}</span>
              <div className="flex items-center gap-2 font-num text-[11px]">
                {lastResult.result.simulated ? (
                  <span className="text-[#8E96A4]">
                    {lastResult.result.serializedBytes.join("+")}B verified
                  </span>
                ) : (
                  lastResult.result.signatures.map((sig, i) => (
                    <a
                      key={sig}
                      href={solscanTx(sig)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[#4C8DFF] hover:underline"
                    >
                      Tx {lastResult.result.signatures.length > 1 ? `#${i + 1}` : ""}
                      <ExternalLink className="h-3 w-3" aria-hidden="true" />
                    </a>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </aside>
  );
}
