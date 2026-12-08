import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronUp, Loader2 } from "lucide-react";
import { CryptoLogo } from "./CryptoLogo";
import { toast } from "sonner";
import type { LpPositionAccount } from "@pm-amm/sdk";
import { BN } from "@anchor-lang/core";
import {
  expectedDailyLvr,
  i80f48ToNumber,
  lpPositionPnl,
  poolValue,
  simulateLpDeposit,
} from "@pm-amm/sdk/math";
import { useUnifiedWallet } from "../context/WalletContext";
import { USDC_MICRO, solscanTx } from "../lib/constants";
import type { ContourStrip, StripLegDescriptor } from "../lib/contour-strips";

export interface QuantLabPanelProps {
  strip: ContourStrip | null;
  onAfterLpChange: () => Promise<void>;
}

const DEPOSIT_CHIPS = [10, 25, 50, 100] as const;

function fmtStrikeClean(n: number): string {
  if (n >= 1000) {
    return n.toLocaleString("en-US", { maximumFractionDigits: 0 });
  }
  return n % 1 === 0 ? n.toFixed(0) : n.toFixed(2);
}

function friendlyLegPillLabel(leg: StripLegDescriptor): string {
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
  return leg.shortLabel.replace(/[\u00B7\u2014]/g, " ").trim();
}

export function QuantLabPanel({ strip, onAfterLpChange }: QuantLabPanelProps) {
  const wallet = useUnifiedWallet();
  const [selectedLegIdx, setSelectedLegIdx] = useState(0);
  const [lpMode, setLpMode] = useState<"deposit" | "withdraw">("deposit");
  const [lpDepositUsdc, setLpDepositUsdc] = useState(25);
  const [withdrawPct, setWithdrawPct] = useState(100);
  const [lpAccount, setLpAccount] = useState<LpPositionAccount | null>(null);
  const [depositing, setDepositing] = useState(false);
  const [claimingResiduals, setClaimingResiduals] = useState(false);
  const [showMath, setShowMath] = useState(false);

  const uid = useId();
  const depositTabRef = useRef<HTMLButtonElement | null>(null);
  const withdrawTabRef = useRef<HTMLButtonElement | null>(null);

  const selectAndFocusLpTab = (next: "deposit" | "withdraw") => {
    setLpMode(next);
    if (next === "deposit") {
      depositTabRef.current?.focus();
    } else {
      withdrawTabRef.current?.focus();
    }
  };

  const handleLpTabKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      e.preventDefault();
      selectAndFocusLpTab(lpMode === "deposit" ? "withdraw" : "deposit");
    } else if (e.key === "Home") {
      e.preventDefault();
      selectAndFocusLpTab("deposit");
    } else if (e.key === "End") {
      e.preventDefault();
      selectAndFocusLpTab("withdraw");
    }
  };

  const leg = strip?.legs[selectedLegIdx] ?? strip?.legs[0] ?? null;

  useEffect(() => {
    setSelectedLegIdx(0);
  }, [strip?.id]);

  // Fetch user's live on-chain LpPositionAccount for the selected leg
  useEffect(() => {
    let cancelled = false;
    if (!leg || !wallet.publicKey) {
      setLpAccount(null);
      return;
    }
    wallet.readClient
      .fetchLpPosition(leg.marketPda, wallet.publicKey)
      .then((acct) => {
        if (!cancelled) setLpAccount(acct);
      })
      .catch(() => {
        if (!cancelled) setLpAccount(null);
      });
    return () => {
      cancelled = true;
    };
  }, [leg?.marketPda.toBase58(), wallet.publicKey?.toBase58(), wallet.readClient]);

  const quantData = useMemo(() => {
    if (!leg) return null;
    const st = leg.state;
    const lEffUsdc = st.lEff / USDC_MICRO;
    const lZeroUsdc = st.lZero / USDC_MICRO;
    const totalShares = i80f48ToNumber(leg.market.totalLpShares) / USDC_MICRO;
    const currentPoolVal = poolValue(st.price, lEffUsdc);
    const dailyLvr = expectedDailyLvr(st.price, lEffUsdc, Math.max(st.secondsLeft, 60));

    const sim = simulateLpDeposit(
      lpDepositUsdc,
      st.price,
      lEffUsdc,
      Math.max(totalShares, 1),
      Math.max(st.secondsLeft, 60),
      lZeroUsdc,
    );

    const userShares = lpAccount ? i80f48ToNumber(lpAccount.shares) / USDC_MICRO : 0;
    const lpPnl =
      lpAccount && userShares > 0
        ? lpPositionPnl(
            userShares,
            Math.max(totalShares, userShares),
            lpAccount.collateralDeposited.toNumber() / USDC_MICRO,
            st.price,
            lEffUsdc,
            i80f48ToNumber(leg.market.cumYesPerShare),
            i80f48ToNumber(leg.market.cumNoPerShare),
            i80f48ToNumber(lpAccount.yesPerShareCheckpoint),
            i80f48ToNumber(lpAccount.noPerShareCheckpoint),
            (lpAccount.excessYes?.toNumber() ?? 0) / USDC_MICRO,
            (lpAccount.excessNo?.toNumber() ?? 0) / USDC_MICRO,
            st.x / USDC_MICRO,
            st.y / USDC_MICRO,
          )
        : null;

    const points: Array<{
      pctElapsed: number;
      lEffRatio: number;
      pmAmmLvr: number;
      cpmmLvr: number;
    }> = [];
    for (let i = 0; i <= 40; i++) {
      const f = i / 40;
      const remFrac = Math.max(1 - f, 0.015);
      points.push({
        pctElapsed: f * 100,
        lEffRatio: Math.sqrt(remFrac),
        pmAmmLvr: 1.0,
        cpmmLvr: Math.min(1 / Math.sqrt(remFrac), 6.0),
      });
    }

    return { lEffUsdc, currentPoolVal, dailyLvr, sim, lpPnl, userShares, points };
  }, [leg, lpDepositUsdc, lpAccount]);

  const handleDepositLp = async () => {
    if (!leg) return;
    const mintClient = wallet.clientForMint(leg.market.collateralMint);
    if (!mintClient) return;
    setDepositing(true);
    try {
      const zoneName = friendlyLegPillLabel(leg);
      if ((wallet.balances?.usdc ?? 0) < lpDepositUsdc) {
        toast.error(
          `Needs $${lpDepositUsdc} (your balance is $${(wallet.balances?.usdc ?? 0).toFixed(2)}).`,
        );
        return;
      }
      const sig = await mintClient.send.depositLiquidity(leg.marketPda, lpDepositUsdc);
      toast.success(`Added $${lpDepositUsdc} to ${zoneName} pool`, {
        action: {
          label: "Solscan",
          onClick: () => window.open(solscanTx(sig), "_blank", "noopener,noreferrer"),
        },
      });
      await Promise.all([wallet.refreshBalances(), onAfterLpChange()]);
      if (wallet.publicKey) {
        const refreshed = await wallet.readClient.fetchLpPosition(leg.marketPda, wallet.publicKey);
        setLpAccount(refreshed);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setDepositing(false);
    }
  };

  const handleWithdrawLp = async () => {
    if (!leg || !lpAccount) return;
    const mintClient = wallet.clientForMint(leg.market.collateralMint);
    if (!mintClient) return;
    setDepositing(true);
    try {
      const zoneName = friendlyLegPillLabel(leg);
      const rawShares = lpAccount.shares;
      const sharesToBurn =
        withdrawPct >= 100
          ? rawShares
          : rawShares.mul(new BN(withdrawPct)).div(new BN(100));
      if (sharesToBurn.lte(new BN(0))) {
        toast.error("No pool shares available to withdraw.");
        return;
      }
      const sig = await mintClient.send.withdrawLiquidity(leg.marketPda, sharesToBurn);
      toast.success(`Withdrew ${withdrawPct}% from ${zoneName} pool`, {
        action: {
          label: "Solscan",
          onClick: () => window.open(solscanTx(sig), "_blank", "noopener,noreferrer"),
        },
      });
      await Promise.all([wallet.refreshBalances(), onAfterLpChange()]);
      if (wallet.publicKey) {
        const refreshed = await wallet.readClient.fetchLpPosition(leg.marketPda, wallet.publicKey);
        setLpAccount(refreshed);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setDepositing(false);
    }
  };

  const handleClaimResiduals = async () => {
    if (!leg) return;
    const mintClient = wallet.clientForMint(leg.market.collateralMint);
    if (!mintClient) return;
    setClaimingResiduals(true);
    try {
      const zoneName = friendlyLegPillLabel(leg);
      const sig = await mintClient.send.claimLpResiduals(leg.marketPda);
      toast.success(`Collected pool fee rewards for ${zoneName}`, {
        action: {
          label: "Solscan",
          onClick: () => window.open(solscanTx(sig), "_blank", "noopener,noreferrer"),
        },
      });
      await Promise.all([wallet.refreshBalances(), onAfterLpChange()]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setClaimingResiduals(false);
    }
  };

  const W = 520;
  const H = 184;
  const padL = 48;
  const padR = 16;
  const padT = 16;
  const padB = 30;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const xOf = (pct: number) => padL + (pct / 100) * plotW;
  const yLvr = (v: number) => padT + plotH * (1 - Math.min(v, 6) / 6);
  const yDecay = (r: number) => padT + plotH * (1 - r);

  const cpmmPath =
    quantData?.points
      .map(
        (p, i) =>
          `${i === 0 ? "M" : "L"} ${xOf(p.pctElapsed).toFixed(1)} ${yLvr(p.cpmmLvr).toFixed(1)}`,
      )
      .join(" ") ?? "";
  const pmAmmLvrPath =
    quantData?.points
      .map(
        (p, i) =>
          `${i === 0 ? "M" : "L"} ${xOf(p.pctElapsed).toFixed(1)} ${yLvr(p.pmAmmLvr).toFixed(1)}`,
      )
      .join(" ") ?? "";
  const decayPath =
    quantData?.points
      .map(
        (p, i) =>
          `${i === 0 ? "M" : "L"} ${xOf(p.pctElapsed).toFixed(1)} ${yDecay(p.lEffRatio).toFixed(1)}`,
      )
      .join(" ") ?? "";

  const depositTabId = `${uid}-lp-tab-deposit`;
  const withdrawTabId = `${uid}-lp-tab-withdraw`;
  const lpPanelId = `${uid}-lp-tabpanel`;
  const depositInputId = `${uid}-lp-deposit-input`;
  const mathPanelId = `${uid}-lp-math-panel`;

  return (
    <section className="@container wise-card w-full min-w-0 p-6" aria-label="Earn pool fees">
      {/* Header Row */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <CryptoLogo asset={strip?.asset ?? "SOL"} size={22} />
            <h2 className="font-display text-[24px] font-extrabold tracking-[-0.02em] text-[#163300]">
              Earn pool fees
            </h2>

            {lpAccount && quantData && quantData.userShares > 0 && quantData.lpPnl && (
              <button
                type="button"
                data-testid="live-lp-position-badge"
                onClick={() => selectAndFocusLpTab("withdraw")}
                className="inline-flex min-h-[36px] items-center gap-2 rounded-full border border-[#8AD6A6] bg-[#DCF5E4] px-3.5 py-1 font-num text-[14px] font-semibold text-[#054D28] transition-colors hover:bg-[#CBEED7]"
              >
                <span
                  className="inline-block h-2 w-2 rounded-full bg-[#054D28]"
                  aria-hidden="true"
                />
                <span>
                  Your pool share: ${quantData.lpPnl.currentValue.toFixed(2)} (
                  {quantData.lpPnl.poolSharePct.toFixed(1)}%)
                </span>
                {lpMode !== "withdraw" && <span className="underline">Withdraw</span>}
              </button>
            )}
          </div>
          <p className="mt-1 text-[15px] font-medium text-[#454745]">
            Add funds to a price zone and earn a share of every trade.
          </p>
        </div>

        {/* Zone Selector Pills */}
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Select price zone">
          {strip?.legs.map((l) => {
            const active = leg?.index === l.index;
            return (
              <button
                key={l.index}
                type="button"
                aria-pressed={active}
                onClick={() => setSelectedLegIdx(l.index)}
                className={`min-h-[38px] rounded-full px-4 text-[14px] font-semibold transition-colors ${
                  active
                    ? "bg-[#163300] text-[#FFFFFF]"
                    : "border border-[#D5D8D2] bg-[#F3F5F1] text-[#163300] hover:bg-[#E2F6D5]"
                }`}
              >
                {friendlyLegPillLabel(l)}
              </button>
            );
          })}
        </div>
      </div>

      {/* Main 2-Column Body */}
      <div className="mt-6 grid grid-cols-1 gap-5 @[840px]:grid-cols-12">
        {/* Left 7 Cols: Add Funds / Withdraw Controls */}
        <div className="flex flex-col justify-between @[840px]:col-span-7">
          <div>
            <h3 className="sr-only">Manage your pool funds</h3>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div
                role="tablist"
                aria-label="Pool action"
                onKeyDown={handleLpTabKeyDown}
                className="inline-flex items-center rounded-full border border-[#D5D8D2] bg-[#F3F5F1] p-1"
              >
                <button
                  ref={depositTabRef}
                  id={depositTabId}
                  type="button"
                  role="tab"
                  tabIndex={lpMode === "deposit" ? 0 : -1}
                  aria-selected={lpMode === "deposit"}
                  aria-controls={lpMode === "deposit" ? lpPanelId : undefined}
                  onClick={() => setLpMode("deposit")}
                  className={`min-h-[38px] rounded-full px-4 text-[14px] font-semibold transition-colors ${
                    lpMode === "deposit"
                      ? "bg-[#FFFFFF] text-[#163300] shadow-sm"
                      : "text-[#454745] hover:text-[#163300]"
                  }`}
                >
                  Add funds
                </button>
                <button
                  ref={withdrawTabRef}
                  id={withdrawTabId}
                  type="button"
                  role="tab"
                  tabIndex={lpMode === "withdraw" ? 0 : -1}
                  aria-selected={lpMode === "withdraw"}
                  aria-controls={lpMode === "withdraw" ? lpPanelId : undefined}
                  onClick={() => setLpMode("withdraw")}
                  className={`min-h-[38px] rounded-full px-4 text-[14px] font-semibold transition-colors ${
                    lpMode === "withdraw"
                      ? "bg-[#FFFFFF] text-[#163300] shadow-sm"
                      : "text-[#454745] hover:text-[#163300]"
                  }`}
                >
                  Withdraw
                </button>
              </div>

              {leg && (
                <span className="text-[14px] font-semibold text-[#454745]">
                  Zone: {friendlyLegPillLabel(leg)}
                </span>
              )}
            </div>

            <div
              id={lpPanelId}
              role="tabpanel"
              aria-labelledby={lpMode === "deposit" ? depositTabId : withdrawTabId}
              className="mt-4"
            >
              {lpMode === "deposit" ? (
                <div>
                  <label
                    htmlFor={depositInputId}
                    className="block text-[14px] font-semibold text-[#163300]"
                  >
                    Amount (USD)
                  </label>
                  <div className="mt-1.5 flex min-h-[52px] items-center rounded-[16px] border border-[#B9BDB5] bg-[#FFFFFF] px-4 focus-within:border-[#163300] focus-within:ring-2 focus-within:ring-[#163300]/15">
                    <span className="mr-1.5 font-display text-[22px] font-extrabold text-[#163300]">
                      $
                    </span>
                    <input
                      id={depositInputId}
                      type="number"
                      min={1}
                      max={1000}
                      value={lpDepositUsdc}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (Number.isFinite(v)) setLpDepositUsdc(Math.min(1000, Math.max(1, v)));
                      }}
                      className="w-full bg-transparent font-display text-[22px] font-extrabold text-[#0E0F0C] focus:outline-none"
                    />
                    <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[#D5D8D2] bg-[#F3F5F1] px-2.5 py-1 font-num text-[14px] font-semibold text-[#163300]">
                      <CryptoLogo asset="USDC" size={18} />
                      <span>USD</span>
                    </span>
                  </div>

                  {/* Quick Amount Pills */}
                  <div className="mt-2.5 flex flex-wrap items-center gap-2">
                    {DEPOSIT_CHIPS.map((amt) => {
                      const active = lpDepositUsdc === amt;
                      return (
                        <button
                          key={amt}
                          type="button"
                          onClick={() => setLpDepositUsdc(amt)}
                          className={`min-h-[36px] rounded-full px-3.5 font-num text-[14px] font-semibold transition-colors ${
                            active
                              ? "border border-[#163300] bg-[#E2F6D5] text-[#163300]"
                              : "border border-[#D5D8D2] bg-[#F3F5F1] text-[#163300] hover:bg-[#E2F6D5]"
                          }`}
                        >
                          ${amt}
                        </button>
                      );
                    })}
                  </div>

                  {quantData && (
                    <div className="mt-4 space-y-2.5 rounded-[16px] border border-[#D5D8D2] bg-[#F3F5F1] p-4 text-[14px]">
                      <div className="flex items-center justify-between">
                        <span className="font-medium text-[#454745]">Your pool share</span>
                        <span className="font-num font-bold text-[#0E0F0C]">
                          {quantData.sim.poolSharePct.toFixed(2)}%
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="font-medium text-[#454745]">Estimated daily fees</span>
                        <span className="font-num font-bold text-[#054D28]">
                          +${quantData.sim.estDailyYield.toFixed(3)}/day
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-4">
                  {quantData?.lpPnl ? (
                    <>
                      <div className="space-y-2.5 rounded-[16px] border border-[#D5D8D2] bg-[#F3F5F1] p-4 text-[14px]">
                        <div className="flex items-center justify-between">
                          <span className="font-medium text-[#454745]">Your pool share</span>
                          <span className="font-num font-bold text-[#0E0F0C]">
                            {quantData.lpPnl.poolSharePct.toFixed(2)}%
                          </span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="font-medium text-[#454745]">Current value</span>
                          <span className="font-num font-bold text-[#054D28]">
                            ${quantData.lpPnl.currentValue.toFixed(2)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="font-medium text-[#454745]">Unclaimed fee rewards</span>
                          <span className="font-num font-bold text-[#0E0F0C]">
                            ${quantData.lpPnl.residualsValue.toFixed(2)}
                          </span>
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-2">
                        {[25, 50, 100].map((pct) => {
                          const active = withdrawPct === pct;
                          return (
                            <button
                              key={pct}
                              type="button"
                              onClick={() => setWithdrawPct(pct)}
                              className={`min-h-[40px] rounded-full font-num text-[14px] font-semibold transition-colors ${
                                active
                                  ? "bg-[#163300] text-[#FFFFFF]"
                                  : "border border-[#D5D8D2] bg-[#F3F5F1] text-[#163300] hover:bg-[#E2F6D5]"
                              }`}
                            >
                              {pct}%
                            </button>
                          );
                        })}
                      </div>
                    </>
                  ) : (
                    <div className="rounded-[16px] border border-[#D5D8D2] bg-[#F3F5F1] p-4 text-[15px] font-medium text-[#454745]">
                      No active pool funds in this zone yet. Switch to Add funds to start earning
                      trading fees.
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Primary & Secondary Action Pills */}
          <div className="mt-5 flex flex-wrap items-center gap-3">
            {lpMode === "deposit" ? (
              <button
                type="button"
                disabled={depositing || !leg}
                onClick={() => void handleDepositLp()}
                className="wise-cta inline-flex min-h-[46px] flex-1 items-center justify-center gap-2 px-6 text-[16px] disabled:opacity-45"
              >
                {depositing ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  `Add funds ($${lpDepositUsdc})`
                )}
              </button>
            ) : (
              <button
                type="button"
                disabled={depositing || !lpAccount || leg?.state.resolved}
                onClick={() => void handleWithdrawLp()}
                className="wise-cta inline-flex min-h-[46px] flex-1 items-center justify-center gap-2 px-6 text-[16px] disabled:opacity-45"
              >
                {depositing ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  `Withdraw ${withdrawPct}%`
                )}
              </button>
            )}

            <button
              type="button"
              disabled={claimingResiduals || !leg}
              onClick={() => void handleClaimResiduals()}
              className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-full border border-[#D5D8D2] bg-[#F3F5F1] px-5 text-[14px] font-semibold text-[#163300] transition-colors hover:bg-[#E2F6D5] disabled:opacity-45"
            >
              {claimingResiduals ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                "Collect fee rewards"
              )}
            </button>
          </div>
        </div>

        {/* Right 5 Cols: Clean Pool Snapshot + Optional Pool Math Disclosure */}
        <div className="flex flex-col justify-between rounded-[20px] border border-[#D5D8D2] bg-[#F3F5F1] p-5 @[840px]:col-span-5">
          <div>
            <h3 className="font-display text-[18px] font-bold tracking-[-0.015em] text-[#163300]">
              Zone pool snapshot
            </h3>

            {quantData && leg && (
              <div className="mt-4 grid grid-cols-3 gap-2.5">
                <div className="rounded-[14px] border border-[#D5D8D2] bg-[#FFFFFF] p-3">
                  <div className="text-[14px] font-medium text-[#454745]">Pool size</div>
                  <div className="mt-1 font-display text-[18px] font-extrabold text-[#0E0F0C]">
                    ${quantData.currentPoolVal.toFixed(0)}
                  </div>
                </div>
                <div className="rounded-[14px] border border-[#D5D8D2] bg-[#FFFFFF] p-3">
                  <div className="text-[14px] font-medium text-[#454745]">Zone odds</div>
                  <div className="mt-1 font-display text-[18px] font-extrabold text-[#163300]">
                    {(leg.state.price * 100).toFixed(0)}%
                  </div>
                </div>
                <div className="rounded-[14px] border border-[#D5D8D2] bg-[#FFFFFF] p-3">
                  <div className="text-[14px] font-medium text-[#454745]">Active depth</div>
                  <div className="mt-1 font-display text-[18px] font-extrabold text-[#054D28]">
                    ${quantData.lEffUsdc.toFixed(0)}
                  </div>
                </div>
              </div>
            )}

            <p className="mt-4 text-[14px] leading-relaxed text-[#454745]">
              Contour automatically tapers pool exposure near Friday close so late price swings do
              not drain liquidity providers.
            </p>
          </div>

          {/* Progressive Disclosure: Pool Protection Curve */}
          <div className="mt-4 border-t border-[#D5D8D2] pt-3">
            <button
              type="button"
              aria-expanded={showMath}
              aria-controls={showMath ? mathPanelId : undefined}
              onClick={() => setShowMath((s) => !s)}
              className="inline-flex min-h-[38px] w-full items-center justify-between rounded-[12px] px-2 text-[14px] font-semibold text-[#163300] transition-colors hover:bg-[#E2F6D5]"
            >
              <span>Pool protection curve</span>
              {showMath ? (
                <ChevronUp className="h-4 w-4" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-4 w-4" aria-hidden="true" />
              )}
            </button>

            {showMath && (
              <div id={mathPanelId} className="mt-3 rounded-[14px] border border-[#D5D8D2] bg-[#FFFFFF] p-3">
                <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[14px]">
                  <span className="inline-flex items-center gap-1.5 font-medium text-[#A72027]">
                    <span className="inline-block h-0.5 w-3.5 border-t-2 border-dashed border-[#A72027]" />
                    Standard pool risk
                  </span>
                  <span className="inline-flex items-center gap-1.5 font-medium text-[#054D28]">
                    <span className="inline-block h-0.5 w-3.5 bg-[#054D28]" />
                    Contour steady risk
                  </span>
                  <span className="inline-flex items-center gap-1.5 font-medium text-[#684D07]">
                    <span className="inline-block h-0.5 w-3.5 bg-[#684D07]" />
                    Active depth
                  </span>
                </div>

                <svg
                  viewBox={`0 0 ${W} ${H}`}
                  role="img"
                  aria-label="Chart comparing Contour steady pool risk against diverging standard pool risk into expiry"
                  className="h-[156px] w-full select-none"
                >
                  <line x1={padL} x2={W - padR} y1={H - padB} y2={H - padB} stroke="#D5D8D2" />
                  <line x1={padL} x2={padL} y1={padT} y2={H - padB} stroke="#D5D8D2" />

                  <text
                    x={padL - 8}
                    y={padT + 12}
                    textAnchor="end"
                    fill="#A72027"
                    fontSize={14}
                    fontWeight={600}
                    fontFamily="Inter, sans-serif"
                  >
                    6x
                  </text>
                  <text
                    x={padL - 8}
                    y={yLvr(1) + 4}
                    textAnchor="end"
                    fill="#054D28"
                    fontSize={14}
                    fontWeight={600}
                    fontFamily="Inter, sans-serif"
                  >
                    1x
                  </text>
                  <text
                    x={padL}
                    y={H - 8}
                    fill="#454745"
                    fontSize={14}
                    fontWeight={500}
                    fontFamily="Inter, sans-serif"
                  >
                    Start
                  </text>
                  <text
                    x={W - padR}
                    y={H - 8}
                    textAnchor="end"
                    fill="#454745"
                    fontSize={14}
                    fontWeight={500}
                    fontFamily="Inter, sans-serif"
                  >
                    Close
                  </text>

                  <path
                    d={cpmmPath}
                    fill="none"
                    stroke="#A72027"
                    strokeWidth={2}
                    strokeDasharray="5 4"
                  />
                  <path d={decayPath} fill="none" stroke="#684D07" strokeWidth={1.75} />
                  <path d={pmAmmLvrPath} fill="none" stroke="#054D28" strokeWidth={2.25} />
                </svg>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
