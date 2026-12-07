import React, { useEffect, useId, useRef, useState } from "react";
import { ChevronDown, ChevronUp, ExternalLink, Loader2 } from "lucide-react";
import { solscanTx } from "../lib/constants";
import { fmtPct } from "../lib/number-format";
import type { CoherenceArbAnalysis, ContourSolution } from "../lib/payoff-solver";
import type { BundleExecutionResult, XRayDiagnostics } from "../lib/atomic-bundler";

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
  xrayOpen: boolean;
  onToggleXray: () => void;
  xrayLoading: boolean;
  xrayData: XRayDiagnostics | null;
  lastResult: {
    label: string;
    result: BundleExecutionResult;
    timestamp: number;
  } | null;
  lastError: string | null;
  onExecuteStrategy: (preflightOnly: boolean) => Promise<void>;
  onExecuteCoherence: (preflightOnly: boolean) => Promise<void>;
  inputId?: string;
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
  xrayOpen,
  onToggleXray,
  xrayLoading,
  xrayData,
  lastResult,
  lastError,
  onExecuteStrategy,
  onExecuteCoherence,
  inputId = "order-size-input",
}: AtomicExecutionTicketProps) {
  const [showLegs, setShowLegs] = useState(true);
  const [draftStake, setDraftStake] = useState(String(stakeUsdc));
  const uid = useId();
  const strategyTabRef = useRef<HTMLButtonElement | null>(null);
  const coherenceTabRef = useRef<HTMLButtonElement | null>(null);

  const selectAndFocusTicketTab = (nextMode: TicketMode) => {
    onChangeTicketMode(nextMode);
    if (nextMode === "strategy") {
      strategyTabRef.current?.focus();
    } else {
      coherenceTabRef.current?.focus();
    }
  };

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      e.preventDefault();
      selectAndFocusTicketTab(ticketMode === "strategy" ? "coherence" : "strategy");
    } else if (e.key === "Home") {
      e.preventDefault();
      selectAndFocusTicketTab("strategy");
    } else if (e.key === "End") {
      e.preventDefault();
      selectAndFocusTicketTab("coherence");
    }
  };

  useEffect(() => {
    setDraftStake((prev) => (Number(prev) === stakeUsdc ? prev : String(stakeUsdc)));
  }, [stakeUsdc]);

  const insufficientBalance = stakeUsdc > usdcBalance + 0.001;
  const preflightMode = insufficientBalance;
  const hasStrategyLegs = (solution?.orders.length ?? 0) > 0 && stakeUsdc > 0;
  const hasCoherenceLegs = (coherence?.legs.length ?? 0) > 0 && stakeUsdc > 0;

  const firstPacket = xrayData?.packets[0];
  const totalPackets = xrayData?.packets.length ?? (solution?.canFitSingleAtomicTx ? 1 : 2);
  const maxCuPacket = xrayData?.packets.reduce(
    (best, p) => (p.unitsConsumed > best.unitsConsumed ? p : best),
    xrayData.packets[0],
  );

  const headingId = `${uid}-ticket-heading`;
  const strategyTabId = `${uid}-tab-strategy`;
  const coherenceTabId = `${uid}-tab-coherence`;
  const panelId = `${uid}-ticket-panel`;

  return (
    <aside aria-labelledby={headingId} className="flex h-full flex-col bg-[#0F1218]">
      <div className="@container flex h-full min-w-0 flex-col">
        <h2 id={headingId} className="sr-only">
          Order execution ticket
        </h2>

        {/* Segmented Ticket Mode Header (WAI-ARIA Roving Tablist) */}
        <div
          role="tablist"
          aria-label="Order ticket mode"
          onKeyDown={handleTabKeyDown}
          className="grid grid-cols-2 border-b border-[#1D222D]"
        >
          <button
            ref={strategyTabRef}
            id={strategyTabId}
            type="button"
            role="tab"
            tabIndex={ticketMode === "strategy" ? 0 : -1}
            aria-selected={ticketMode === "strategy"}
            aria-controls={ticketMode === "strategy" ? panelId : undefined}
            onClick={() => onChangeTicketMode("strategy")}
            className={`min-h-[38px] border-b-2 py-2.5 text-[12px] font-medium transition-colors ${
              ticketMode === "strategy"
                ? "border-[#F3F5F8] text-[#F3F5F8]"
                : "border-transparent text-[#8E96A4] hover:text-[#D6DBE5]"
            }`}
          >
            Trade
          </button>
          <button
            ref={coherenceTabRef}
            id={coherenceTabId}
            type="button"
            role="tab"
            tabIndex={ticketMode === "coherence" ? 0 : -1}
            aria-selected={ticketMode === "coherence"}
            aria-controls={ticketMode === "coherence" ? panelId : undefined}
            onClick={() => onChangeTicketMode("coherence")}
            className={`flex min-h-[38px] items-center justify-center gap-1.5 border-b-2 py-2.5 text-[12px] font-medium transition-colors ${
              ticketMode === "coherence"
                ? "border-[#EAB308] text-[#F3F5F8]"
                : "border-transparent text-[#8E96A4] hover:text-[#D6DBE5]"
            }`}
          >
            <span>Arbitrage</span>
            {coherence?.isRiskFreeDutchBook && (
              <span className="rounded-[3px] bg-[#EAB308]/18 px-1.5 py-0.5 font-num text-[10px] font-semibold text-[#EAB308]">
                +{coherence.netRoiPct.toFixed(1)}%
              </span>
            )}
          </button>
        </div>

        {/* Order Form Body (Active Tabpanel) */}
        <div
          id={panelId}
          role="tabpanel"
          aria-labelledby={ticketMode === "strategy" ? strategyTabId : coherenceTabId}
          className="flex flex-1 flex-col gap-3.5 p-4"
        >
        {/* Order Size Input (String-Draft Safe) */}
        <div>
          <div className="flex items-center justify-between text-[12px]">
            <label htmlFor={inputId} className="font-medium text-[#D6DBE5]">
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

          <div className="mt-1.5 flex items-center rounded-[6px] border border-[#252C3A] bg-[#0B0D11] px-3 py-2 focus-within:border-[#4C8DFF] focus-within:ring-1 focus-within:ring-[#4C8DFF]">
            <input
              id={inputId}
              name="orderSize"
              type="text"
              inputMode="decimal"
              autoComplete="off"
              value={draftStake}
              onChange={(e) => {
                const raw = e.target.value.replace(/[^0-9.]/g, "");
                setDraftStake(raw);
                const parsed = Number(raw);
                if (raw !== "" && Number.isFinite(parsed) && parsed >= 0) {
                  onChangeStake(Math.min(10_000, parsed));
                }
              }}
              onBlur={() => {
                const parsed = Number(draftStake);
                const clean = Number.isFinite(parsed) && parsed >= 1 ? Math.min(10_000, parsed) : 1;
                onChangeStake(clean);
                setDraftStake(String(clean));
              }}
              className="w-full bg-transparent font-num text-[18px] font-semibold text-[#F3F5F8] focus:outline-none"
            />
            <span className="font-num text-[12px] text-[#8E96A4]">{collateralSymbol}</span>
          </div>

          <div className="mt-2 grid grid-cols-3 gap-1.5 @[280px]:grid-cols-5">
            {STAKE_CHIPS.map((amt) => (
              <button
                key={amt}
                type="button"
                onClick={() => onChangeStake(amt)}
                className={`min-h-[28px] rounded-[5px] py-1 font-num text-[11px] transition-colors ${
                  stakeUsdc === amt
                    ? "bg-[#1E2534] font-medium text-[#F3F5F8]"
                    : "bg-[#141821] text-[#8E96A4] hover:bg-[#1A202D] hover:text-[#D6DBE5]"
                }`}
              >
                ${amt}
              </button>
            ))}
            <button
              type="button"
              onClick={() => onChangeStake(Math.max(1, Math.min(250, Math.floor(usdcBalance))))}
              title="Cap quick-max at $250 per ticket to protect pool slippage"
              className="min-h-[28px] rounded-[5px] bg-[#141821] py-1 text-[11px] text-[#8E96A4] hover:bg-[#1A202D] hover:text-[#D6DBE5]"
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
                type="button"
                aria-pressed={slippageBps === bps}
                onClick={() => onChangeSlippageBps(bps)}
                className={`min-h-[26px] rounded-[4px] px-2.5 py-0.5 font-num text-[11px] transition-colors ${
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
              <span className="text-[#8E96A4]">Win prob. (PoP)</span>
              <span className="font-num font-medium text-[#F3F5F8]">
                {fmtPct(solution?.analytics.popExpiryPct, 1)}
              </span>
            </div>
            <div className="flex items-center justify-between py-2">
              <span className="text-[#8E96A4]">Profit zone</span>
              <span className="font-num text-[#F3F5F8] truncate max-w-[195px]">
                {solution?.breakevenSummary ?? "--"}
              </span>
            </div>
            <div className="flex items-center justify-between py-2">
              <span className="text-[#8E96A4]">Protocol fee (2%)</span>
              <span className="font-num text-[#D6DBE5]">
                ${(solution?.totalFeeUsdc ?? 0).toFixed(2)}
              </span>
            </div>
          </div>
        ) : (
          <div className="space-y-2.5 border-y border-[#1D222D] py-3 text-[12px]">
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

        {/* Live Solana Devnet Transaction X-Ray Preflight Drawer */}
        <div className="rounded-[6px] border border-[#1D222D] bg-[#0B0D11]">
          <button
            type="button"
            data-testid="preflight-xray-trigger"
            aria-expanded={xrayOpen}
            onClick={onToggleXray}
            className="flex min-h-[34px] w-full items-center justify-between px-3 py-2 text-left text-[11.5px] hover:bg-[#131722]"
          >
            <span className="font-medium text-[#D6DBE5]">Transaction X-Ray</span>
            <span className="flex items-center gap-1.5 font-num text-[11px] text-[#8E96A4]">
              {xrayLoading ? (
                <Loader2 className="h-3 w-3 animate-spin text-[#4C8DFF]" aria-hidden="true" />
              ) : maxCuPacket ? (
                <>
                  <span className={xrayData?.allPassed ? "text-[#2BD47D]" : "text-[#FF5C70]"}>
                    {totalPackets} tx
                  </span>
                  <span>{(maxCuPacket.unitsConsumed / 1_000_000).toFixed(2)}M CU</span>
                  <span>{firstPacket?.serializedBytes ?? 0}B</span>
                </>
              ) : (
                <span>Inspect BPF</span>
              )}
              {xrayOpen ? (
                <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </span>
          </button>

          {xrayOpen && (
            <div
              data-testid="preflight-xray"
              aria-live="polite"
              className="border-t border-[#1D222D] px-3 py-2.5 space-y-2.5 text-[11px]"
            >
              {xrayLoading && !xrayData ? (
                <div className="flex items-center gap-2 text-[#8E96A4]">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#4C8DFF]" aria-hidden="true" />
                  <span>Simulating instructions on Solana Devnet…</span>
                </div>
              ) : xrayData ? (
                <>
                  {xrayData.packets.map((pkt) => {
                    const cuPct = Math.min(100, (pkt.unitsConsumed / pkt.cuLimit) * 100);
                    const bytePct = Math.min(100, (pkt.serializedBytes / pkt.byteLimit) * 100);
                    return (
                      <div key={pkt.packetIndex} className="space-y-1.5 pb-2 border-b border-[#1D222D]/70 last:border-b-0 last:pb-0">
                        <div className="flex items-center justify-between">
                          <span className="font-medium text-[#D6DBE5]">
                            Tx #{pkt.packetIndex + 1} ({pkt.label})
                          </span>
                          <span
                            className={`font-num text-[10.5px] font-semibold ${
                              pkt.err ? "text-[#FF5C70]" : "text-[#2BD47D]"
                            }`}
                          >
                            {pkt.err
                              ? "Sim error"
                              : pkt.simulatedLive
                                ? "Devnet sim passed"
                                : "Post-ATA est."}
                          </span>
                        </div>

                        {/* BPF CU Bar */}
                        <div>
                          <div className="flex justify-between font-num text-[10.5px] text-[#8E96A4]">
                            <span>BPF compute</span>
                            <span className="text-[#F3F5F8]">
                              {pkt.unitsConsumed.toLocaleString("en-US")} / {(pkt.cuLimit / 1_000_000).toFixed(1)}M CU
                            </span>
                          </div>
                          <div className="mt-1 h-1 w-full rounded-full bg-[#191F2C] overflow-hidden">
                            <div
                              className={cuPct > 98 ? "h-full bg-[#EAB308]" : "h-full bg-[#4C8DFF]"}
                              style={{ width: `${cuPct}%` }}
                            />
                          </div>
                        </div>

                        {/* Legacy Packet Byte Bar */}
                        <div>
                          <div className="flex justify-between font-num text-[10.5px] text-[#8E96A4]">
                            <span>Packet size</span>
                            <span className="text-[#F3F5F8]">
                              {pkt.serializedBytes} / {pkt.byteLimit} B
                            </span>
                          </div>
                          <div className="mt-1 h-1 w-full rounded-full bg-[#191F2C] overflow-hidden">
                            <div
                              className="h-full bg-[#2BD47D]"
                              style={{ width: `${bytePct}%` }}
                            />
                          </div>
                        </div>

                        {pkt.err && (
                          <div className="font-num text-[10px] text-[#FF5C70] break-all">
                            {pkt.err}
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {/* Fee Split, Priority Fee & Rent */}
                  <div className="space-y-1 border-t border-[#1D222D] pt-2 font-num text-[10.5px]">
                    {typeof (xrayData as { priorityFeeMicroLamports?: number }).priorityFeeMicroLamports ===
                      "number" && (
                      <div className="flex justify-between text-[#8E96A4]">
                        <span className="font-sans">Priority fee</span>
                        <span className="text-[#D6DBE5]">
                          {(
                            (xrayData as { priorityFeeMicroLamports: number })
                              .priorityFeeMicroLamports
                          ).toLocaleString("en-US")}{" "}
                          µL/CU
                        </span>
                      </div>
                    )}
                    <div className="flex justify-between text-[#8E96A4]">
                      <span className="font-sans">DAO fee (1.0%) / Creator (1.0%)</span>
                      <span className="text-[#D6DBE5]">
                        ${xrayData.daoFeeUsdc.toFixed(2)} / ${xrayData.creatorFeeUsdc.toFixed(2)}
                      </span>
                    </div>
                    <div className="flex justify-between text-[#8E96A4]">
                      <span className="font-sans">Missing ATAs ({xrayData.ataCountToCreate})</span>
                      <span className="text-[#D6DBE5]">
                        {xrayData.estRentSol.toFixed(4)} SOL rent
                      </span>
                    </div>
                  </div>
                </>
              ) : (
                <div className="text-[#7A8394]">Allocate at least one leg to inspect BPF telemetry.</div>
              )}
            </div>
          )}
        </div>

        {/* Collapsible Leg Breakdown */}
        <div>
          <button
            type="button"
            aria-expanded={showLegs}
            onClick={() => setShowLegs((v) => !v)}
            className="flex min-h-[28px] w-full items-center justify-between py-1 text-[12px] font-medium text-[#8E96A4] hover:text-[#F3F5F8]"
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
                              : "bg-[#F0445A]/15 text-[#FF5C70]"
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
                  <p className="text-[11.5px] text-[#7A8394]">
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
                            : "bg-[#F0445A]/15 text-[#FF5C70]"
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
            className="rounded-[6px] border border-[#F0445A]/40 bg-[#F0445A]/10 px-3 py-2 text-[11.5px] text-[#FF5C70]"
          >
            {lastError}
          </p>
        )}

        {/* Primary Action CTA + Last Receipt */}
        <div className="mt-auto space-y-2.5 pt-1">
          {ticketMode === "strategy" ? (
            <button
              type="button"
              disabled={executing || !hasStrategyLegs || (!preflightMode && !walletReady)}
              onClick={() => void onExecuteStrategy(preflightMode)}
              className={`flex w-full items-center justify-center gap-2 rounded-[6px] py-2.5 text-[13px] font-semibold transition-colors disabled:cursor-not-allowed disabled:bg-[#1A1F2B] disabled:text-[#5C6472] ${
                preflightMode
                  ? "border border-[#4C8DFF]/60 bg-[#4C8DFF]/15 text-[#9BC0FF] hover:bg-[#4C8DFF]/22"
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
              type="button"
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
            <div
              role="status"
              aria-live="polite"
              className="flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-[#1D222D] bg-[#0B0D11] px-3 py-2 text-[11.5px]"
            >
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
                      className="inline-flex min-h-[24px] items-center gap-1 text-[#4C8DFF] hover:underline"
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
      </div>
    </aside>
  );
}
