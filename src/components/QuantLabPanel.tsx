import React, { useMemo, useState } from "react";
import { Droplets, ExternalLink, FlaskConical, Loader2 } from "lucide-react";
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
  const [lpMsg, setLpMsg] = useState<{ ok: boolean; text: string; tx?: string } | null>(null);

  const leg = strip?.legs[selectedLegIdx] ?? strip?.legs[0] ?? null;

  const quantData = useMemo(() => {
    if (!leg) return null;
    const st = leg.state;
    const totalSecs = Math.max(leg.market.endTs.toNumber() - leg.market.startTs.toNumber(), 3600);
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

    // Build time-decay trajectory from t=0 to expiry T comparing pm-AMM Uniform LVR vs CPMM Terminal Blow-Up
    const points: Array<{
      pctElapsed: number;
      lEffRatio: number;
      pmAmmLvr: number;
      cpmmLvr: number;
    }> = [];
    for (let i = 0; i <= 40; i++) {
      const f = i / 40; // 0 -> 1
      const remFrac = Math.max(1 - f, 0.015);
      const lEffRatio = Math.sqrt(remFrac); // L_t / L_0 = sqrt((T-t)/T)
      // pm-AMM keeps LVR uniform (flat normalized = 1.0); CPMM LVR diverges as 1/sqrt(T-t) near expiry!
      const pmAmmLvr = 1.0;
      const cpmmLvr = Math.min(1 / Math.sqrt(remFrac), 6.0);
      points.push({ pctElapsed: f * 100, lEffRatio, pmAmmLvr, cpmmLvr });
    }

    return {
      totalSecs,
      lEffUsdc,
      currentPoolVal,
      dailyLvr,
      sim,
      points,
    };
  }, [leg, lpDepositUsdc]);

  const handleDepositLp = async () => {
    if (!leg) return;
    const mintClient = wallet.clientForMint(leg.market.collateralMint);
    if (!mintClient) return;
    setDepositing(true);
    setLpMsg(null);
    try {
      const sym = wallet.activeCollateralSymbol;
      if ((wallet.balances?.usdc ?? 0) < lpDepositUsdc) {
        setLpMsg({
          ok: false,
          text: `Need ${lpDepositUsdc} ${sym} to deposit LP on-chain (wallet has ${(wallet.balances?.usdc ?? 0).toFixed(2)} ${sym}). LP math simulation above is live against real Devnet reserves.`,
        });
        return;
      }
      const sig = await mintClient.send.depositLiquidity(leg.marketPda, lpDepositUsdc);
      setLpMsg({
        ok: true,
        text: `Deposited ${lpDepositUsdc} ${sym} LP into ${leg.shortLabel}!`,
        tx: sig,
      });
      await Promise.all([wallet.refreshBalances(), onAfterLpChange()]);
    } catch (err) {
      setLpMsg({
        ok: false,
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setDepositing(false);
    }
  };

  const W = 540;
  const H = 175;
  const padL = 40;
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
      .map((p, i) => `${i === 0 ? "M" : "L"} ${xOf(p.pctElapsed).toFixed(1)} ${yLvr(p.cpmmLvr).toFixed(1)}`)
      .join(" ") ?? "";

  const pmAmmLvrPath =
    quantData?.points
      .map((p, i) => `${i === 0 ? "M" : "L"} ${xOf(p.pctElapsed).toFixed(1)} ${yLvr(p.pmAmmLvr).toFixed(1)}`)
      .join(" ") ?? "";

  const decayPath =
    quantData?.points
      .map((p, i) => `${i === 0 ? "M" : "L"} ${xOf(p.pctElapsed).toFixed(1)} ${yDecay(p.lEffRatio).toFixed(1)}`)
      .join(" ") ?? "";

  return (
    <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
      {/* Left 7 Cols: Live LVR & Time-Decay Proof */}
      <div className="lg:col-span-7 rounded-[4px] border border-[#1C212B] bg-[#0E1116] p-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1C212B] pb-2">
          <div className="flex items-center gap-1.5">
            <FlaskConical className="h-4 w-4 text-[#F5A623]" />
            <span className="text-[12px] font-bold tracking-wide text-[#E6EAF2]">
              WHY PM-AMM BEATS CPMM & CLOB FOR STRUCTURED STRIPS
            </span>
          </div>
          <div className="flex gap-1">
            {strip?.legs.map((l) => (
              <button
                key={l.index}
                onClick={() => setSelectedLegIdx(l.index)}
                className={`rounded-[2px] border px-2 py-0.5 font-mono-num text-[10px] ${
                  leg?.index === l.index
                    ? "border-[#00E599]/60 bg-[#00E599]/12 text-[#00E599]"
                    : "border-[#1C212B] bg-[#08090C] text-[#8A94A6]"
                }`}
              >
                {l.shortLabel}
              </button>
            ))}
          </div>
        </div>

        <p className="mt-2 text-[11px] leading-relaxed text-[#8A94A6]">
          Standard CPMM pools (<code className="text-[#FF4D6A]">x·y=k</code>) suffer catastrophic
          Loss-Versus-Rebalancing (LVR) as binary outcome tokens converge to 0 or 1 near expiry.
          Paradigm&apos;s <strong className="text-[#E6EAF2]">pm-AMM</strong> decays liquidity via{" "}
          <code className="font-mono-num text-[#F5A623]">L_eff(t) = L₀·√(T−t)</code> on a Gaussian
          invariant, holding LP LVR strictly uniform all the way to settlement — making passive
          multi-strike structured perps viable on-chain without market makers.
        </p>

        {/* SVG Chart: CPMM LVR Blow-up vs pm-AMM Uniform LVR + L_eff(t) Decay */}
        <div className="mt-2 rounded-[3px] border border-[#1C212B] bg-[#08090C] p-1.5">
          <svg viewBox={`0 0 ${W} ${H}`} className="h-[175px] w-full select-none">
            <line x1={padL} x2={W - padR} y1={H - padB} y2={H - padB} stroke="#1C212B" />
            <line x1={padL} x2={padL} y1={padT} y2={H - padB} stroke="#1C212B" />

            {/* Labels */}
            <text x={padL - 5} y={padT + 8} textAnchor="end" fill="#FF4D6A" fontSize={8.5} fontFamily="JetBrains Mono, monospace">
              6x LVR
            </text>
            <text x={padL - 5} y={yLvr(1) + 3} textAnchor="end" fill="#00E599" fontSize={8.5} fontFamily="JetBrains Mono, monospace">
              1x LVR
            </text>
            <text x={padL} y={H - 6} fill="#5A6475" fontSize={8.5} fontFamily="JetBrains Mono, monospace">
              t = 0 (Launch)
            </text>
            <text x={W - padR} y={H - 6} textAnchor="end" fill="#5A6475" fontSize={8.5} fontFamily="JetBrains Mono, monospace">
              t → T (Expiry)
            </text>

            {/* Curves */}
            <path d={cpmmPath} fill="none" stroke="#FF4D6A" strokeWidth={2} strokeDasharray="4 3" />
            <path d={decayPath} fill="none" stroke="#F5A623" strokeWidth={1.6} />
            <path d={pmAmmLvrPath} fill="none" stroke="#00E599" strokeWidth={2.2} />

            {/* Legend */}
            <g transform={`translate(${padL + 10}, ${padT + 8})`} fontSize={8.5} fontFamily="JetBrains Mono, monospace">
              <text x={0} y={0} fill="#FF4D6A">--- Uniswap CPMM LVR (Diverges at Expiry)</text>
              <text x={0} y={13} fill="#00E599">─── pm-AMM Uniform LVR (Constant)</text>
              <text x={0} y={26} fill="#F5A623">─── Dynamic Liquidity Decay L_eff = L₀√(T-t)</text>
            </g>
          </svg>
        </div>

        {/* Live Telemetry from Selected Devnet Pool */}
        {quantData && leg && (
          <div className="mt-2.5 grid grid-cols-2 gap-2 sm:grid-cols-4 font-mono-num">
            <div className="rounded-[3px] border border-[#1C212B] bg-[#08090C] p-2">
              <div className="text-[9px] text-[#5A6475]">LIVE L_eff</div>
              <div className="text-[12px] font-bold text-[#F5A623]">
                {quantData.lEffUsdc.toFixed(1)} mUSDC
              </div>
            </div>
            <div className="rounded-[3px] border border-[#1C212B] bg-[#08090C] p-2">
              <div className="text-[9px] text-[#5A6475]">GAUSSIAN POOL V(P)</div>
              <div className="text-[12px] font-bold text-[#E6EAF2]">
                ${quantData.currentPoolVal.toFixed(2)}
              </div>
            </div>
            <div className="rounded-[3px] border border-[#1C212B] bg-[#08090C] p-2">
              <div className="text-[9px] text-[#5A6475]">EST. DAILY LVR</div>
              <div className="text-[12px] font-bold text-[#00E599]">
                ${quantData.dailyLvr.toFixed(3)}/d
              </div>
            </div>
            <div className="rounded-[3px] border border-[#1C212B] bg-[#08090C] p-2">
              <div className="text-[9px] text-[#5A6475]">LIVE YES PRICE</div>
              <div className="text-[12px] font-bold text-[#38BDF8]">
                {(leg.state.price * 100).toFixed(2)}%
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Right 5 Cols: Interactive LP Vault Deposit & Yield Simulator */}
      <div className="lg:col-span-5 flex flex-col justify-between rounded-[4px] border border-[#1C212B] bg-[#0E1116] p-3">
        <div>
          <div className="flex items-center justify-between border-b border-[#1C212B] pb-2">
            <span className="flex items-center gap-1.5 text-[12px] font-bold tracking-wide text-[#E6EAF2]">
              <Droplets className="h-4 w-4 text-[#38BDF8]" />
              LP LIQUIDITY SIMULATOR & VAULT
            </span>
            <span className="font-mono-num text-[10px] text-[#8A94A6]">
              {leg?.shortLabel ?? "—"}
            </span>
          </div>

          <p className="mt-2 text-[11px] text-[#8A94A6]">
            Simulate and deposit passive mUSDC liquidity into the selected pm-AMM leg pool via{" "}
            <code className="font-mono-num text-[#38BDF8]">simulateLpDeposit</code> and{" "}
            <code className="font-mono-num text-[#38BDF8]">client.send.depositLiquidity</code>.
          </p>

          <div className="mt-3">
            <label className="text-[10px] font-semibold uppercase text-[#8A94A6]">
              Deposit Amount (mUSDC)
            </label>
            <div className="mt-1 flex items-center rounded-[3px] border border-[#2C3545] bg-[#08090C] px-2.5 py-1.5">
              <input
                type="number"
                min={5}
                max={1000}
                value={lpDepositUsdc}
                onChange={(e) => setLpDepositUsdc(Math.max(1, Number(e.target.value)))}
                className="w-full bg-transparent font-mono-num text-[15px] font-bold text-[#E6EAF2] focus:outline-none"
              />
              <span className="font-mono-num text-[11px] text-[#8A94A6]">mUSDC</span>
            </div>
          </div>

          {quantData && (
            <div className="mt-3 space-y-1.5 rounded-[3px] border border-[#1C212B] bg-[#08090C] p-2.5 font-mono-num text-[11px]">
              <div className="flex justify-between">
                <span className="text-[#8A94A6]">Projected Pool Share</span>
                <span className="font-bold text-[#E6EAF2]">
                  {quantData.sim.poolSharePct.toFixed(2)}%
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#8A94A6]">Post-Deposit Pool Value</span>
                <span className="text-[#E6EAF2]">${quantData.sim.newPoolValue.toFixed(2)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#8A94A6]">Continuous LP Yield (dC_t)</span>
                <span className="font-bold text-[#00E599]">
                  +${quantData.sim.estDailyYield.toFixed(3)} / day
                </span>
              </div>
            </div>
          )}

          {lpMsg && (
            <div
              className={`mt-2.5 rounded-[3px] border p-2 text-[10.5px] ${
                lpMsg.ok
                  ? "border-[#00E599]/50 bg-[#00E599]/10 text-[#00E599]"
                  : "border-[#FF4D6A]/50 bg-[#FF4D6A]/10 text-[#FF4D6A]"
              }`}
            >
              <div>{lpMsg.text}</div>
              {lpMsg.tx && (
                <a
                  href={solscanTx(lpMsg.tx)}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-1 inline-flex items-center gap-1 font-mono-num underline"
                >
                  View Deposit on Solscan <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>
          )}
        </div>

        <button
          disabled={depositing || !leg}
          onClick={() => void handleDepositLp()}
          className="mt-3 flex w-full items-center justify-center gap-2 rounded-[3px] border border-[#38BDF8] bg-[#38BDF8]/15 py-2 text-[11px] font-bold tracking-wider text-[#38BDF8] hover:bg-[#38BDF8]/25 disabled:opacity-40"
        >
          {depositing ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              DEPOSITING ON DEVNET...
            </>
          ) : (
            <>
              <Droplets className="h-3.5 w-3.5" />
              DEPOSIT ${lpDepositUsdc} LP TO {leg?.shortLabel ?? "POOL"}
            </>
          )}
        </button>
      </div>
    </div>
  );
}
