import React, { useMemo, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import {
  expectedDailyLvr,
  i80f48ToNumber,
  poolValue,
  simulateLpDeposit,
} from "@pm-amm/sdk/math";
import { useUnifiedWallet } from "../context/WalletContext";
import { USDC_MICRO, solscanTx } from "../lib/constants";
import type { ContourStrip } from "../lib/contour-strips";

interface QuantLabPanelProps {
  strip: ContourStrip | null;
  onAfterLpChange: () => Promise<void>;
}

export function QuantLabPanel({ strip, onAfterLpChange }: QuantLabPanelProps) {
  const wallet = useUnifiedWallet();
  const [selectedLegIdx, setSelectedLegIdx] = useState(0);
  const [lpDepositUsdc, setLpDepositUsdc] = useState(25);
  const [depositing, setDepositing] = useState(false);
  const [claimingResiduals, setClaimingResiduals] = useState(false);

  const leg = strip?.legs[selectedLegIdx] ?? strip?.legs[0] ?? null;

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

    return { lEffUsdc, currentPoolVal, dailyLvr, sim, points };
  }, [leg, lpDepositUsdc]);

  const handleDepositLp = async () => {
    if (!leg) return;
    const mintClient = wallet.clientForMint(leg.market.collateralMint);
    if (!mintClient) return;
    setDepositing(true);
    try {
      const sym = wallet.activeCollateralSymbol;
      if ((wallet.balances?.usdc ?? 0) < lpDepositUsdc) {
        toast.error(
          `Requires ${lpDepositUsdc} ${sym} (wallet has ${(wallet.balances?.usdc ?? 0).toFixed(2)} ${sym}).`,
        );
        return;
      }
      const sig = await mintClient.send.depositLiquidity(leg.marketPda, lpDepositUsdc);
      toast.success(`Deposited $${lpDepositUsdc} ${sym} LP into ${leg.label}`, {
        action: {
          label: "Solscan",
          onClick: () => window.open(solscanTx(sig), "_blank", "noopener,noreferrer"),
        },
      });
      await Promise.all([wallet.refreshBalances(), onAfterLpChange()]);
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
      const sig = await mintClient.send.claimLpResiduals(leg.marketPda);
      toast.success(`Claimed LP time-decay residuals for ${leg.label}`, {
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

  const W = 540;
  const H = 174;
  const padL = 44;
  const padR = 14;
  const padT = 14;
  const padB = 22;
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

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-[#1D222D]">
      {/* Left 7 Cols: Dynamic L_eff & Uniform LVR Trajectory */}
      <div className="lg:col-span-7 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-[13px] font-semibold text-[#F3F5F8]">
              Dynamic liquidity decay and LVR profile
            </h3>
            <p className="mt-0.5 text-[11.5px] text-[#8E96A4]">
              Gaussian pm-AMM scales effective depth by √(T−t) to hold LVR flat into expiry.
            </p>
          </div>
          <div className="flex flex-wrap gap-1">
            {strip?.legs.map((l) => (
              <button
                key={l.index}
                onClick={() => setSelectedLegIdx(l.index)}
                className={`rounded-[4px] px-2 py-1 text-[11px] font-medium transition-colors ${
                  leg?.index === l.index
                    ? "bg-[#1C2230] text-[#F3F5F8]"
                    : "text-[#8E96A4] hover:bg-[#141821]"
                }`}
              >
                {l.shortLabel}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-3">
          <div className="mb-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px]">
            <span className="inline-flex items-center gap-1.5 text-[#F0445A]">
              <span className="inline-block h-0.5 w-3 border-t border-dashed border-[#F0445A]" />
              CPMM LVR (diverges near expiry)
            </span>
            <span className="inline-flex items-center gap-1.5 text-[#2BD47D]">
              <span className="inline-block h-0.5 w-3 bg-[#2BD47D]" />
              pm-AMM LVR (uniform)
            </span>
            <span className="inline-flex items-center gap-1.5 text-[#EAB308]">
              <span className="inline-block h-0.5 w-3 bg-[#EAB308]" />
              Effective liquidity L(t)
            </span>
          </div>
          <svg viewBox={`0 0 ${W} ${H}`} className="h-[156px] w-full select-none">
            <line x1={padL} x2={W - padR} y1={H - padB} y2={H - padB} stroke="#1D222D" />
            <line x1={padL} x2={padL} y1={padT} y2={H - padB} stroke="#1D222D" />

            <text x={padL - 6} y={padT + 8} textAnchor="end" fill="#F0445A" fontSize={9.5} fontFamily="JetBrains Mono, monospace">
              6x
            </text>
            <text x={padL - 6} y={yLvr(1) + 3} textAnchor="end" fill="#2BD47D" fontSize={9.5} fontFamily="JetBrains Mono, monospace">
              1x
            </text>
            <text x={padL} y={H - 6} fill="#5C6472" fontSize={9.5} fontFamily="Inter, sans-serif">
              Launch
            </text>
            <text x={W - padR} y={H - 6} textAnchor="end" fill="#5C6472" fontSize={9.5} fontFamily="Inter, sans-serif">
              Expiry
            </text>

            <path d={cpmmPath} fill="none" stroke="#F0445A" strokeWidth={1.75} strokeDasharray="4 3" />
            <path d={decayPath} fill="none" stroke="#EAB308" strokeWidth={1.5} />
            <path d={pmAmmLvrPath} fill="none" stroke="#2BD47D" strokeWidth={2} />
          </svg>
        </div>

        {quantData && leg && (
          <div className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-3 border-t border-[#1D222D] pt-3 font-num text-[12px]">
            <div>
              <div className="font-sans text-[11px] text-[#5C6472]">Effective L</div>
              <div className="mt-0.5 font-semibold text-[#F3F5F8]">
                ${quantData.lEffUsdc.toFixed(1)}
              </div>
            </div>
            <div>
              <div className="font-sans text-[11px] text-[#5C6472]">Pool value</div>
              <div className="mt-0.5 font-semibold text-[#F3F5F8]">
                ${quantData.currentPoolVal.toFixed(2)}
              </div>
            </div>
            <div>
              <div className="font-sans text-[11px] text-[#5C6472]">Daily LVR</div>
              <div className="mt-0.5 font-semibold text-[#2BD47D]">
                ${quantData.dailyLvr.toFixed(3)}/d
              </div>
            </div>
            <div>
              <div className="font-sans text-[11px] text-[#5C6472]">Implied odds</div>
              <div className="mt-0.5 font-semibold text-[#4C8DFF]">
                {(leg.state.price * 100).toFixed(2)}%
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Right 5 Cols: Passive LP Deposit & Residual Yield Claim */}
      <div className="lg:col-span-5 flex flex-col justify-between p-4">
        <div>
          <div className="flex items-center justify-between">
            <h3 className="text-[13px] font-semibold text-[#F3F5F8]">Provide liquidity</h3>
            <span className="text-[11.5px] text-[#8E96A4]">{leg?.label ?? "—"}</span>
          </div>

          <div className="mt-3">
            <label htmlFor="lp-deposit-input" className="text-[11.5px] text-[#8E96A4]">
              Deposit amount ({wallet.activeCollateralSymbol})
            </label>
            <div className="mt-1 flex items-center rounded-[6px] border border-[#252C3A] bg-[#0B0D11] px-3 py-2 focus-within:border-[#4C8DFF]">
              <input
                id="lp-deposit-input"
                type="number"
                min={5}
                max={1000}
                value={lpDepositUsdc}
                onChange={(e) => setLpDepositUsdc(Math.max(1, Number(e.target.value)))}
                className="w-full bg-transparent font-num text-[15px] font-semibold text-[#F3F5F8] focus:outline-none"
              />
              <span className="font-num text-[11.5px] text-[#8E96A4]">
                {wallet.activeCollateralSymbol}
              </span>
            </div>
          </div>

          {quantData && (
            <div className="mt-3 divide-y divide-[#1D222D] border-y border-[#1D222D] text-[12px]">
              <div className="flex justify-between py-2">
                <span className="text-[#8E96A4]">Projected pool share</span>
                <span className="font-num font-medium text-[#F3F5F8]">
                  {quantData.sim.poolSharePct.toFixed(2)}%
                </span>
              </div>
              <div className="flex justify-between py-2">
                <span className="text-[#8E96A4]">Post-deposit pool value</span>
                <span className="font-num text-[#D6DBE5]">
                  ${quantData.sim.newPoolValue.toFixed(2)}
                </span>
              </div>
              <div className="flex justify-between py-2">
                <span className="text-[#8E96A4]">Est. daily LP yield</span>
                <span className="font-num font-medium text-[#2BD47D]">
                  +${quantData.sim.estDailyYield.toFixed(3)}/d
                </span>
              </div>
            </div>
          )}
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2">
          <button
            disabled={depositing || !leg}
            onClick={() => void handleDepositLp()}
            className="flex items-center justify-center gap-1.5 rounded-[6px] bg-[#4C8DFF] py-2 text-[12px] font-semibold text-white hover:bg-[#5c98ff] disabled:opacity-40"
          >
            {depositing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              `Deposit $${lpDepositUsdc}`
            )}
          </button>
          <button
            disabled={claimingResiduals || !leg}
            onClick={() => void handleClaimResiduals()}
            className="flex items-center justify-center gap-1.5 rounded-[6px] border border-[#252C3A] bg-[#161A23] py-2 text-[12px] font-medium text-[#D6DBE5] hover:bg-[#1D2330] disabled:opacity-40"
          >
            {claimingResiduals ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              "Claim residuals"
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
