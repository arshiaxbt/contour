import React, { useEffect, useId, useRef, useState } from "react";
import NumberFlow, { NumberFlowGroup, type Format } from "@number-flow/react";
import { motion } from "motion/react";
import { Check, ChevronDown, ChevronUp, ExternalLink, Loader2, Share2 } from "lucide-react";
import { solscanTx } from "../lib/constants";
import { clampNegZero, fmtSignedUsd } from "../lib/number-format";
import type { BundleExecutionResult, XRayDiagnostics } from "../lib/atomic-bundler";
import type { CoherenceArbAnalysis, ContourSolution } from "../lib/payoff-solver";
import { CryptoLogo } from "./CryptoLogo";

export type TicketMode = "strategy" | "coherence";

export interface AtomicExecutionTicketProps {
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
  proMode?: boolean;
  onOpenShareCard?: () => void;
}

const STAKE_CHIPS = [10, 25, 50, 100] as const;
const SLIPPAGE_OPTIONS: ReadonlyArray<{ bps: number; label: string }> = [
  { bps: 50, label: "0.5%" },
  { bps: 100, label: "1%" },
  { bps: 200, label: "2%" },
];

const USD_FORMAT: Format = {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
};

const MULT_FORMAT: Format = {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
};

const INT_PCT_FORMAT: Format = {
  maximumFractionDigits: 0,
};

const FLOW_TIMING: EffectTiming = {
  duration: 160,
  easing: "cubic-bezier(0.23, 1, 0.32, 1)",
};

function safeFlow(value: number | null | undefined, eps = 0.005): number {
  if (value == null || !Number.isFinite(value)) return 0;
  const cleaned = clampNegZero(value, eps);
  return Number.isFinite(cleaned) ? cleaned : 0;
}

function formatStakeLabel(stake: number): string {
  if (!Number.isFinite(stake) || stake <= 0) return "0";
  const rounded = Math.round(stake * 100) / 100;
  return Number.isInteger(rounded) ? rounded.toFixed(0) : rounded.toFixed(2);
}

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
  xrayOpen,
  onToggleXray,
  xrayLoading,
  xrayData,
  lastResult,
  lastError,
  onExecuteStrategy,
  onExecuteCoherence,
  inputId = "order-size-input",
  proMode = false,
  onOpenShareCard,
}: AtomicExecutionTicketProps) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const [draftStake, setDraftStake] = useState(String(stakeUsdc));
  const [detailsOpen, setDetailsOpen] = useState<boolean>(
    Boolean(proMode || xrayOpen || ticketMode === "coherence"),
  );
  const [animateNumbers, setAnimateNumbers] = useState(false);

  const rollTimerRef = useRef<number>(0);
  const strategyTabRef = useRef<HTMLButtonElement | null>(null);
  const coherenceTabRef = useRef<HTMLButtonElement | null>(null);

  const triggerRoll = () => {
    if (rollTimerRef.current) window.clearTimeout(rollTimerRef.current);
    setAnimateNumbers(true);
    rollTimerRef.current = window.setTimeout(() => {
      rollTimerRef.current = 0;
      setAnimateNumbers(false);
    }, 180);
  };

  useEffect(() => {
    return () => {
      if (rollTimerRef.current) window.clearTimeout(rollTimerRef.current);
    };
  }, []);

  useEffect(() => {
    setDraftStake((prev) => (Number(prev) === stakeUsdc ? prev : String(stakeUsdc)));
  }, [stakeUsdc]);

  // Auto-expand Order details whenever proMode, xrayOpen, or coherence mode activates
  useEffect(() => {
    if (proMode || xrayOpen || ticketMode === "coherence") {
      setDetailsOpen(true);
    }
  }, [proMode, xrayOpen, ticketMode]);

  const selectAndFocusTicketTab = (nextMode: TicketMode) => {
    triggerRoll();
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

  const insufficientBalance = stakeUsdc > usdcBalance + 0.001;
  const preflightMode = insufficientBalance;
  const hasStrategyLegs = (solution?.orders.length ?? 0) > 0 && stakeUsdc > 0;
  const hasCoherenceLegs = (coherence?.legs.length ?? 0) > 0 && stakeUsdc > 0;

  // Live telemetry values for Wise Put-In -> Get-Back calculator
  const isCoherence = ticketMode === "coherence";
  const getBackUsdc = isCoherence
    ? safeFlow(coherence?.guaranteedOrExpectedPayoutUsdc, 0.005)
    : safeFlow(solution?.maxPayoutUsdc, 0.005);

  const netProfitUsdc = isCoherence
    ? safeFlow(coherence?.netProfitUsdc, 0.005)
    : safeFlow(solution?.maxNetPnlUsdc, 0.005);

  const multiplierVal = isCoherence
    ? safeFlow(
        (coherence?.totalCostUsdc ?? 0) > 0
          ? (coherence?.guaranteedOrExpectedPayoutUsdc ?? 0) / (coherence?.totalCostUsdc ?? 1)
          : 0,
        0.005,
      )
    : safeFlow(solution?.peakMultiple, 0.005);

  const winChancePct = isCoherence
    ? coherence?.isRiskFreeDutchBook
      ? 100
      : safeFlow(
          coherence && coherence.legs.length > 0
            ? Math.min(
                99,
                Math.max(
                  1,
                  (coherence.legs.reduce(
                    (acc, lp) =>
                      acc + (lp.direction === "usdcToYes" ? lp.fairPrice : 1 - lp.fairPrice),
                    0,
                  ) /
                    coherence.legs.length) *
                    100,
                ),
              )
            : 50,
          0.5,
        )
    : Math.max(1, Math.min(99, Math.round(safeFlow(solution?.analytics.popExpiryPct, 0.5))));

  const firstPacket = xrayData?.packets[0];
  const totalPackets = xrayData?.packets.length ?? (solution?.canFitSingleAtomicTx ? 1 : 2);
  const maxCuPacket = xrayData?.packets.reduce(
    (best, p) => (p.unitsConsumed > best.unitsConsumed ? p : best),
    xrayData.packets[0],
  );

  const headingId = `${uid}-ticket-heading`;
  const strategyTabId = `${uid}-tab-strategy`;
  const coherenceTabId = `${uid}-tab-coherence`;
  const detailsPanelId = `${uid}-details-panel`;
  const modePanelId = `${uid}-mode-panel`;
  const stakePillLayoutId =
    inputId === "order-size-input" ? "wise-stake-pill" : `wise-stake-pill-${inputId}`;

  const ctaDisabled = isCoherence
    ? executing || !hasCoherenceLegs || (!preflightMode && !walletReady)
    : executing || !hasStrategyLegs || (!preflightMode && !walletReady);

  const stakeText = formatStakeLabel(stakeUsdc);

  return (
    <aside
      aria-labelledby={headingId}
      className="wise-ticket flex w-full flex-col border border-[#D5D8D2] bg-[#FFFFFF] p-5 sm:p-6"
    >
      <NumberFlowGroup>
        {/* 1. Top Row: "Your pick" + Compact Share Icon Pill */}
        <div className="flex items-center justify-between gap-3">
          <h2
            id={headingId}
            className="font-display text-[24px] font-black leading-[1.1] tracking-[-0.025em] text-[#163300]"
          >
            Your pick
          </h2>

          {onOpenShareCard && (
            <button
              type="button"
              data-testid="share-strategy-btn"
              aria-label="Share pick"
              title="Share pick"
              onClick={onOpenShareCard}
              className="inline-flex h-[36px] w-[36px] min-h-[36px] min-w-[36px] items-center justify-center rounded-full border border-[#D5D8D2] bg-[#F3F5F1] text-[#163300] transition-colors duration-150 hover:border-[#163300] hover:bg-[#E2F6D5]"
            >
              <span data-testid="open-share-card" className="inline-flex items-center justify-center">
                <Share2 className="h-4 w-4" aria-hidden="true" />
              </span>
            </button>
          )}
        </div>

        {/* 2. "You put in" Wise Input Box + $10 / $25 / $50 / $100 Quick Pills */}
        <div className="mt-4">
          <div className="rounded-[16px] bg-[#FFFFFF] px-4 py-3 shadow-[inset_0_0_0_2px_#163300]">
            <label
              htmlFor={inputId}
              className="block text-[14px] font-semibold leading-[1.2] text-[#454745]"
            >
              You put in
            </label>
            <div className="mt-1 flex items-center justify-between gap-2">
              <div className="flex min-w-0 flex-1 items-baseline gap-1">
                <span
                  aria-hidden="true"
                  className="select-none font-display text-[28px] font-extrabold leading-none text-[#0E0F0C]"
                >
                  $
                </span>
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
                    const clean =
                      Number.isFinite(parsed) && parsed >= 1 ? Math.min(10_000, parsed) : 1;
                    onChangeStake(clean);
                    setDraftStake(String(clean));
                  }}
                  className="min-w-0 w-full bg-transparent font-display text-[30px] font-extrabold leading-[1.08] tracking-[-0.02em] text-[#0E0F0C] focus:outline-none"
                />
              </div>
              <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[#F3F5F1] py-1 pr-3 pl-2 font-display text-[14px] font-extrabold text-[#163300]">
                <CryptoLogo asset="USDC" size={18} />
                <span>USD</span>
              </span>
            </div>
          </div>

          <div
            role="group"
            aria-label="Quick stake amounts"
            className="mt-2.5 grid grid-cols-4 gap-2"
          >
            {STAKE_CHIPS.map((amt) => {
              const active = stakeUsdc === amt;
              return (
                <button
                  key={amt}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    triggerRoll();
                    onChangeStake(amt);
                  }}
                  className={`relative flex min-h-[36px] items-center justify-center rounded-full px-2 py-1 font-num text-[14px] font-bold transition-colors duration-150 ${
                    active
                      ? "bg-[#9FE870] text-[#163300]"
                      : "bg-[#F3F5F1] text-[#163300] hover:bg-[#E4E8E1]"
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId={stakePillLayoutId}
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 rounded-full bg-[#9FE870]"
                      transition={{ type: "spring", stiffness: 520, damping: 38 }}
                    />
                  )}
                  <span className="relative z-10">${amt}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* 3. 2-Line Wise Connector Timeline */}
        <div className="relative my-2.5 ml-4 space-y-1.5 border-l-2 border-[#C9CCC6] py-1.5 pl-4">
          <span
            aria-hidden="true"
            className="absolute -left-[6px] top-1/2 h-2.5 w-2.5 -translate-y-1/2 rounded-full border-2 border-[#163300] bg-[#9FE870]"
          />
          <div className="flex items-center justify-between gap-2 text-[14px]">
            <span className="font-medium text-[#454745]">Win chance</span>
            <span className="font-num font-bold text-[#163300]">
              <NumberFlow
                value={winChancePct}
                locales="en-US"
                format={INT_PCT_FORMAT}
                suffix="%"
                animated={animateNumbers}
                respectMotionPreference
                trend={0}
                transformTiming={FLOW_TIMING}
                spinTiming={FLOW_TIMING}
              />
            </span>
          </div>
          <div className="flex items-center justify-between gap-2 text-[14px]">
            <span className="font-medium text-[#454745]">Multiplier</span>
            <span className="font-num font-bold text-[#163300]">
              <NumberFlow
                value={multiplierVal}
                locales="en-US"
                format={MULT_FORMAT}
                suffix="x"
                animated={animateNumbers}
                respectMotionPreference
                trend={0}
                transformTiming={FLOW_TIMING}
                spinTiming={FLOW_TIMING}
              />
            </span>
          </div>
        </div>

        {/* 4. "You get back" Wise Output Box */}
        <div className="rounded-[16px] border border-[#D5D8D2] bg-[#F3F5F1] px-4 py-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[14px] font-semibold leading-[1.2] text-[#454745]">
              You get back
            </span>
            <span
              className={`inline-flex items-center rounded-full px-2.5 py-0.5 font-num text-[14px] font-bold ${
                netProfitUsdc >= 0
                  ? "bg-[#DCF5E4] text-[#054D28]"
                  : "bg-[#FCE8E9] text-[#A72027]"
              }`}
            >
              {fmtSignedUsd(netProfitUsdc)}
            </span>
          </div>
          <div className="mt-1.5 flex items-center justify-between gap-2">
            <span className="font-display text-[32px] font-extrabold leading-[1.05] tracking-[-0.025em] text-[#0E0F0C]">
              <NumberFlow
                value={getBackUsdc}
                locales="en-US"
                format={USD_FORMAT}
                prefix="$"
                animated={animateNumbers}
                respectMotionPreference
                trend={0}
                transformTiming={FLOW_TIMING}
                spinTiming={FLOW_TIMING}
              />
            </span>

            <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[#D5D8D2] bg-[#FFFFFF] py-1 pr-3 pl-2 font-display text-[14px] font-extrabold text-[#163300]">
              <CryptoLogo asset="USDC" size={18} />
              <span>USD</span>
            </span>
          </div>
        </div>

        {/* 5. 2-Chip Trust Row (Strictly 6 Words Total) */}
        <div className="mt-3.5 flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 rounded-full bg-[#F3F5F1] px-3 py-1 text-[14px] font-semibold text-[#163300]">
            <span aria-hidden="true">✓</span>
            <span>No liquidation</span>
          </span>
          <span className="inline-flex items-center gap-1 rounded-full bg-[#F3F5F1] px-3 py-1 text-[14px] font-semibold text-[#163300]">
            <span aria-hidden="true">✓</span>
            <span>Cash out anytime</span>
          </span>
        </div>

        {/* Preflight Notice or Error Alert */}
        {preflightMode && (
          <p className="mt-3 rounded-[14px] border border-[#D5D8D2] bg-[#F3F5F1] px-3.5 py-2 text-[14px] leading-snug text-[#454745]">
            {faucetError
              ? `Test faucet limit reached, simulating $${stakeText} on Solana Devnet.`
              : `Balance ${usdcBalance.toFixed(2)} ${collateralSymbol}, simulating $${stakeText} on Solana Devnet.`}
          </p>
        )}

        {lastError && (
          <p
            role="alert"
            className="mt-3 rounded-[14px] border border-[#F3B5B8] bg-[#FCE8E9] px-3.5 py-2.5 text-[14px] font-medium leading-snug text-[#A72027]"
          >
            {lastError}
          </p>
        )}

        {/* 6. Single Primary Wise Lime CTA */}
        <div className="mt-4 space-y-2.5">
          <button
            type="button"
            data-testid="primary-execute-btn"
            disabled={ctaDisabled}
            onClick={() =>
              void (isCoherence
                ? onExecuteCoherence(preflightMode)
                : onExecuteStrategy(preflightMode))
            }
            className="wise-cta flex h-[54px] w-full items-center justify-center gap-2 px-5 text-[18px] disabled:cursor-not-allowed disabled:bg-[#E4E8E1] disabled:text-[#555953] disabled:shadow-none"
          >
            {executing ? (
              <>
                <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                <span>{preflightMode ? "Simulating…" : "Locking in…"}</span>
              </>
            ) : preflightMode ? (
              <span>Simulate ${stakeText}</span>
            ) : (
              <span>Lock in ${stakeText}</span>
            )}
          </button>

          {lastResult && (
            <div
              role="status"
              aria-live="polite"
              className="flex flex-wrap items-center justify-between gap-2 rounded-[16px] border border-[#A8E5BE] bg-[#DCF5E4] px-3.5 py-2.5 text-[14px] text-[#054D28]"
            >
              <span className="inline-flex items-center gap-1.5 font-bold">
                <Check className="h-4 w-4 shrink-0 stroke-[2.5]" aria-hidden="true" />
                <span>{lastResult.label}</span>
              </span>
              <div className="flex items-center gap-2 font-num text-[14px]">
                {lastResult.result.simulated ? (
                  <span className="font-semibold text-[#054D28]">
                    {lastResult.result.serializedBytes.join("+")}B verified
                  </span>
                ) : (
                  lastResult.result.signatures.map((sig, i) => (
                    <a
                      key={sig}
                      href={solscanTx(sig)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex min-h-[28px] items-center gap-1 font-bold text-[#163300] underline hover:opacity-80"
                    >
                      Tx {lastResult.result.signatures.length > 1 ? `#${i + 1}` : ""}
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    </a>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        {/* 7. Collapsible "Order details" Accordion */}
        <div className="mt-4 border-t border-[#D5D8D2] pt-3">
          <button
            type="button"
            data-testid="order-details-toggle"
            aria-expanded={detailsOpen}
            aria-controls={detailsOpen ? detailsPanelId : undefined}
            onClick={() => setDetailsOpen((prev) => !prev)}
            className="flex min-h-[34px] w-full items-center justify-between rounded-[10px] px-1 py-1 text-left text-[14px] font-bold text-[#163300] transition-colors duration-150 hover:text-[#0E0F0C]"
          >
            <span>Order details</span>
            <span className="inline-flex items-center gap-1 text-[14px] font-medium text-[#454745]">
              <span>
                {isCoherence
                  ? `${coherence?.legs.length ?? 0} legs`
                  : `${solution?.orders.length ?? 0} zones`}
              </span>
              {detailsOpen ? (
                <ChevronUp className="h-4 w-4 text-[#163300]" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-4 w-4 text-[#163300]" aria-hidden="true" />
              )}
            </span>
          </button>

          {detailsOpen && (
            <div id={detailsPanelId} className="mt-3 space-y-3.5 text-[14px]">
              {/* Mode Roving Tablist: Pick / Full-set deal */}
              <div
                role="tablist"
                aria-label="Order mode"
                onKeyDown={handleTabKeyDown}
                className="grid grid-cols-2 gap-1 rounded-full border border-[#D5D8D2] bg-[#F3F5F1] p-1"
              >
                <button
                  ref={strategyTabRef}
                  id={strategyTabId}
                  type="button"
                  role="tab"
                  tabIndex={ticketMode === "strategy" ? 0 : -1}
                  aria-selected={ticketMode === "strategy"}
                  aria-controls={ticketMode === "strategy" ? modePanelId : undefined}
                  onClick={() => onChangeTicketMode("strategy")}
                  className={`min-h-[34px] rounded-full px-3 py-1 text-[14px] font-bold transition-colors duration-150 ${
                    ticketMode === "strategy"
                      ? "bg-[#163300] text-[#FFFFFF]"
                      : "text-[#163300] hover:bg-[#E4E8E1]"
                  }`}
                >
                  Pick
                </button>
                <button
                  ref={coherenceTabRef}
                  id={coherenceTabId}
                  type="button"
                  role="tab"
                  tabIndex={ticketMode === "coherence" ? 0 : -1}
                  aria-selected={ticketMode === "coherence"}
                  aria-controls={ticketMode === "coherence" ? modePanelId : undefined}
                  onClick={() => onChangeTicketMode("coherence")}
                  className={`flex min-h-[34px] items-center justify-center gap-1.5 rounded-full px-3 py-1 text-[14px] font-bold transition-colors duration-150 ${
                    ticketMode === "coherence"
                      ? "bg-[#163300] text-[#FFFFFF]"
                      : "text-[#163300] hover:bg-[#E4E8E1]"
                  }`}
                >
                  <span>Full-set deal</span>
                  {coherence?.isRiskFreeDutchBook && (
                    <span
                      className={`rounded-full px-2 py-0.5 font-num text-[14px] font-extrabold ${
                        ticketMode === "coherence"
                          ? "bg-[#9FE870] text-[#163300]"
                          : "bg-[#FFF4CC] text-[#684D07]"
                      }`}
                    >
                      +{coherence.netRoiPct.toFixed(1)}%
                    </span>
                  )}
                </button>
              </div>

              <div
                id={modePanelId}
                role="tabpanel"
                aria-labelledby={ticketMode === "strategy" ? strategyTabId : coherenceTabId}
                className="space-y-3"
              >
                {/* Available Balance + Slippage Pills */}
                <div className="flex items-center justify-between gap-2 text-[14px]">
                  <span className="text-[#454745]">Balance</span>
                  <span className="font-num font-semibold text-[#0E0F0C]">
                    {usdcBalance.toLocaleString("en-US", {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}{" "}
                    {collateralSymbol}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2 text-[14px]">
                  <span className="text-[#454745]">Slippage</span>
                  <div
                    role="group"
                    aria-label="Slippage tolerance"
                    className="flex items-center gap-1 rounded-full border border-[#D5D8D2] bg-[#F3F5F1] p-0.5"
                  >
                    {SLIPPAGE_OPTIONS.map((opt) => {
                      const selected = slippageBps === opt.bps;
                      return (
                        <button
                          key={opt.bps}
                          type="button"
                          aria-pressed={selected}
                          onClick={() => onChangeSlippageBps(opt.bps)}
                          className={`min-h-[30px] rounded-full px-2.5 py-0.5 font-num text-[14px] font-semibold transition-colors duration-150 ${
                            selected
                              ? "bg-[#163300] text-[#FFFFFF]"
                              : "text-[#163300] hover:bg-[#E4E8E1]"
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Compact Leg Breakdown */}
                <div className="space-y-1.5 rounded-[14px] border border-[#D5D8D2] bg-[#F3F5F1] p-3">
                  {ticketMode === "strategy" ? (
                    solution?.orders.length ? (
                      solution.orders.map((ord) => (
                        <div
                          key={ord.legIndex}
                          className="flex items-center justify-between gap-2 text-[14px]"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <span
                              className={`shrink-0 rounded-full px-2 py-0.5 text-[14px] font-bold ${
                                ord.side === "yes"
                                  ? "bg-[#DCF5E4] text-[#054D28]"
                                  : "bg-[#FCE8E9] text-[#A72027]"
                              }`}
                            >
                              {ord.side === "yes" ? "Yes" : "No"}
                            </span>
                            <span className="truncate font-medium text-[#0E0F0C]">
                              {ord.leg.shortLabel || ord.leg.label}
                            </span>
                          </div>
                          <span className="shrink-0 font-num text-[14px] font-semibold text-[#454745]">
                            ${ord.spendUsdc.toFixed(1)} → {ord.expectedTokens.toFixed(1)} sh
                          </span>
                        </div>
                      ))
                    ) : (
                      <p className="text-[14px] text-[#454745]">
                        Pick at least one price zone to preview payout shares.
                      </p>
                    )
                  ) : (
                    coherence?.legs.map((lp) => (
                      <div
                        key={lp.legIndex}
                        className="flex items-center justify-between gap-2 text-[14px]"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <span
                            className={`shrink-0 rounded-full px-2 py-0.5 text-[14px] font-bold ${
                              lp.direction === "usdcToYes"
                                ? "bg-[#DCF5E4] text-[#054D28]"
                                : "bg-[#FCE8E9] text-[#A72027]"
                            }`}
                          >
                            {lp.direction === "usdcToYes" ? "Yes" : "No"}
                          </span>
                          <span className="truncate font-medium text-[#0E0F0C]">
                            {lp.leg.shortLabel || lp.leg.label}
                          </span>
                        </div>
                        <span className="shrink-0 font-num text-[14px] font-semibold text-[#454745]">
                          ${lp.spendUsdc.toFixed(1)} → {lp.expectedTokens.toFixed(1)} sh
                        </span>
                      </div>
                    ))
                  )}
                </div>

                {/* Live Solana Devnet Transaction X-Ray Preflight */}
                <div className="overflow-hidden rounded-[14px] border border-[#D5D8D2] bg-[#F3F5F1]">
                  <button
                    type="button"
                    data-testid="xray-toggle"
                    aria-expanded={xrayOpen}
                    onClick={onToggleXray}
                    className="flex min-h-[38px] w-full items-center justify-between px-3.5 py-2 text-left text-[14px] transition-colors duration-150 hover:bg-[#E4E8E1]"
                  >
                    <span
                      data-testid="preflight-xray-trigger"
                      className="flex w-full items-center justify-between gap-2"
                    >
                      <span className="font-bold text-[#163300]">Solana CU X-Ray</span>
                      <span className="flex items-center gap-1.5 font-num text-[14px] text-[#454745]">
                        {xrayLoading ? (
                          <Loader2
                            className="h-4 w-4 animate-spin text-[#1D4ED8]"
                            aria-hidden="true"
                          />
                        ) : maxCuPacket ? (
                          <>
                            <span
                              className={`font-bold ${
                                xrayData?.allPassed ? "text-[#054D28]" : "text-[#A72027]"
                              }`}
                            >
                              {totalPackets} tx
                            </span>
                            <span>{(maxCuPacket.unitsConsumed / 1_000_000).toFixed(2)}M CU</span>
                            <span>{firstPacket?.serializedBytes ?? 0}B</span>
                          </>
                        ) : (
                          <span>Inspect</span>
                        )}
                        {xrayOpen ? (
                          <ChevronUp className="h-4 w-4 text-[#163300]" aria-hidden="true" />
                        ) : (
                          <ChevronDown className="h-4 w-4 text-[#163300]" aria-hidden="true" />
                        )}
                      </span>
                    </span>
                  </button>

                  {xrayOpen && (
                    <div
                      data-testid="preflight-xray"
                      aria-live="polite"
                      className="space-y-3 border-t border-[#D5D8D2] bg-[#FFFFFF] px-3.5 py-3 text-[14px]"
                    >
                      {xrayLoading && !xrayData ? (
                        <div className="flex items-center gap-2 text-[#454745]">
                          <Loader2
                            className="h-4 w-4 animate-spin text-[#1D4ED8]"
                            aria-hidden="true"
                          />
                          <span>Simulating on Solana Devnet…</span>
                        </div>
                      ) : xrayData ? (
                        <>
                          {xrayData.packets.map((pkt) => {
                            const cuPct = Math.min(100, (pkt.unitsConsumed / pkt.cuLimit) * 100);
                            const bytePct = Math.min(
                              100,
                              (pkt.serializedBytes / pkt.byteLimit) * 100,
                            );
                            return (
                              <div
                                key={pkt.packetIndex}
                                className="space-y-2 border-b border-[#D5D8D2] pb-2.5 last:border-b-0 last:pb-0"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-semibold text-[#0E0F0C]">
                                    Tx #{pkt.packetIndex + 1} ({pkt.label})
                                  </span>
                                  <span
                                    className={`rounded-full px-2 py-0.5 font-num text-[14px] font-bold ${
                                      pkt.err
                                        ? "bg-[#FCE8E9] text-[#A72027]"
                                        : "bg-[#DCF5E4] text-[#054D28]"
                                    }`}
                                  >
                                    {pkt.err
                                      ? "Sim error"
                                      : pkt.simulatedLive
                                        ? "Sim passed"
                                        : "Estimated"}
                                  </span>
                                </div>

                                <div>
                                  <div className="flex justify-between font-num text-[14px] text-[#454745]">
                                    <span>Compute</span>
                                    <span className="font-semibold text-[#0E0F0C]">
                                      {pkt.unitsConsumed.toLocaleString("en-US")} /{" "}
                                      {(pkt.cuLimit / 1_000_000).toFixed(1)}M CU
                                    </span>
                                  </div>
                                  <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-[#E8EBE6]">
                                    <div
                                      className={
                                        cuPct > 98
                                          ? "h-full bg-[#684D07]"
                                          : "h-full bg-[#1D4ED8]"
                                      }
                                      style={{ width: `${cuPct}%` }}
                                    />
                                  </div>
                                </div>

                                <div>
                                  <div className="flex justify-between font-num text-[14px] text-[#454745]">
                                    <span>Packet size</span>
                                    <span className="font-semibold text-[#0E0F0C]">
                                      {pkt.serializedBytes} / {pkt.byteLimit} B
                                    </span>
                                  </div>
                                  <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-[#E8EBE6]">
                                    <div
                                      className="h-full bg-[#1F7A34]"
                                      style={{ width: `${bytePct}%` }}
                                    />
                                  </div>
                                </div>

                                {pkt.err && (
                                  <div className=" break-all font-num text-[14px] text-[#A72027]">
                                    {pkt.err}
                                  </div>
                                )}
                              </div>
                            );
                          })}

                          <div className="space-y-1 border-t border-[#D5D8D2] pt-2 font-num text-[14px]">
                            {typeof (xrayData as { priorityFeeMicroLamports?: number })
                              .priorityFeeMicroLamports === "number" && (
                              <div className="flex justify-between text-[#454745]">
                                <span className="font-sans">Priority fee</span>
                                <span className="font-semibold text-[#0E0F0C]">
                                  {(
                                    (xrayData as { priorityFeeMicroLamports: number })
                                      .priorityFeeMicroLamports
                                  ).toLocaleString("en-US")}{" "}
                                  µL/CU
                                </span>
                              </div>
                            )}
                            <div className="flex justify-between text-[#454745]">
                              <span className="font-sans">Protocol fee (2%)</span>
                              <span className="font-semibold text-[#0E0F0C]">
                                ${(xrayData.daoFeeUsdc + xrayData.creatorFeeUsdc).toFixed(2)}
                              </span>
                            </div>
                            <div className="flex justify-between text-[#454745]">
                              <span className="font-sans">
                                New token accounts ({xrayData.ataCountToCreate})
                              </span>
                              <span className="font-semibold text-[#0E0F0C]">
                                {xrayData.estRentSol.toFixed(4)} SOL
                              </span>
                            </div>
                          </div>
                        </>
                      ) : (
                        <div className="text-[#454745]">
                          Pick at least one price zone to inspect packet compute.
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </NumberFlowGroup>
    </aside>
  );
}

export default AtomicExecutionTicket;
