import React from "react";
import { ShieldCheck, Sliders, TrendingUp, Zap, Target } from "lucide-react";
import { PYTH_DEVNET_FEEDS } from "../lib/constants";
import type { ContourStrip } from "../lib/contour-strips";
import {
  STRATEGY_PRESETS,
  type ContourSolution,
  type LegAllocationInput,
  type StrategyPresetId,
} from "../lib/payoff-solver";

interface PayoffContourCanvasProps {
  strip: ContourStrip | null;
  spotPrice: number;
  preset: StrategyPresetId;
  onSelectPreset: (p: StrategyPresetId) => void;
  allocations: LegAllocationInput[];
  onChangeAllocation: (legIndex: number, patch: Partial<LegAllocationInput>) => void;
  solution: ContourSolution | null;
  showPerpComparison: boolean;
  onTogglePerpComparison: () => void;
}

const PRESET_META: Array<{
  id: StrategyPresetId;
  label: string;
  hotkey: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: "straddle", label: "Breakout Straddle", hotkey: "1", icon: Zap },
  { id: "condor", label: "Range Condor", hotkey: "2", icon: Target },
  { id: "bull_turbo", label: "Zero-Liq Bull Turbo", hotkey: "3", icon: TrendingUp },
  { id: "crash_shield", label: "Tail Crash Shield", hotkey: "4", icon: ShieldCheck },
  { id: "custom", label: "Custom Sculpt", hotkey: "5", icon: Sliders },
];

export function PayoffContourCanvas({
  strip,
  spotPrice,
  preset,
  onSelectPreset,
  allocations,
  onChangeAllocation,
  solution,
  showPerpComparison,
  onTogglePerpComparison,
}: PayoffContourCanvasProps) {
  const asset = strip?.asset ?? "SOL";
  const dec = PYTH_DEVNET_FEEDS[asset].decimals;
  const legCount = strip?.legs.length ?? 4;

  const W = 760;
  const H = 182;
  const padL = 52;
  const padR = 16;
  const padT = 14;
  const padB = 22;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const curve = solution?.curve ?? [];
  const minP = curve.length > 0 ? curve[0].price : spotPrice * 0.85;
  const maxP = curve.length > 0 ? curve[curve.length - 1].price : spotPrice * 1.15;

  const allY = curve.flatMap((pt) =>
    showPerpComparison ? [pt.contourPnlUsdc, pt.perp10xPnlUsdc, 0] : [pt.contourPnlUsdc, 0],
  );
  const minY = Math.min(...allY, -(solution?.totalSpendUsdc || 20));
  const maxY = Math.max(...allY, (solution?.totalSpendUsdc || 20) * 1.2);
  const ySpan = Math.max(maxY - minY, 1);

  const xOf = (price: number) =>
    padL + ((price - minP) / Math.max(maxP - minP, 1e-6)) * plotW;
  const yOf = (pnl: number) => padT + plotH * (1 - (pnl - minY) / ySpan);

  const zeroY = yOf(0);
  const spotX = xOf(spotPrice);

  const contourPath = curve
    .map(
      (pt, i) =>
        `${i === 0 ? "M" : "L"} ${xOf(pt.price).toFixed(1)} ${yOf(pt.contourPnlUsdc).toFixed(1)}`,
    )
    .join(" ");

  const perpPath = curve
    .map(
      (pt, i) =>
        `${i === 0 ? "M" : "L"} ${xOf(pt.price).toFixed(1)} ${yOf(pt.perp10xPnlUsdc).toFixed(1)}`,
    )
    .join(" ");

  const liqPoint = curve.find((pt) => pt.perpLiquidated);

  const profitAreaPath =
    curve.length > 1
      ? `M ${xOf(curve[0].price).toFixed(1)} ${zeroY.toFixed(1)} ` +
        curve
          .map(
            (pt) =>
              `L ${xOf(pt.price).toFixed(1)} ${yOf(Math.max(pt.contourPnlUsdc, 0)).toFixed(1)}`,
          )
          .join(" ") +
        ` L ${xOf(curve[curve.length - 1].price).toFixed(1)} ${zeroY.toFixed(1)} Z`
      : "";

  const lossAreaPath =
    curve.length > 1
      ? `M ${xOf(curve[0].price).toFixed(1)} ${zeroY.toFixed(1)} ` +
        curve
          .map(
            (pt) =>
              `L ${xOf(pt.price).toFixed(1)} ${yOf(Math.min(pt.contourPnlUsdc, 0)).toFixed(1)}`,
          )
          .join(" ") +
        ` L ${xOf(curve[curve.length - 1].price).toFixed(1)} ${zeroY.toFixed(1)} Z`
      : "";

  const activePresetInfo = preset !== "custom" ? STRATEGY_PRESETS[preset] : null;

  return (
    <div className="flex flex-col rounded-[4px] border border-[#1C212B] bg-[#0E1116]">
      {/* Strategy Presets Bar */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-[#1C212B] px-3 py-2">
        <div className="flex flex-wrap items-center gap-1">
          {PRESET_META.map((item) => {
            const Icon = item.icon;
            const active = preset === item.id;
            return (
              <button
                key={item.id}
                onClick={() => onSelectPreset(item.id)}
                className={`flex items-center gap-1.5 rounded-[3px] border px-2 py-1 text-[11px] font-semibold transition-colors ${
                  active
                    ? "border-[#00E599]/70 bg-[#00E599]/12 text-[#00E599]"
                    : "border-[#1C212B] bg-[#08090C] text-[#8A94A6] hover:border-[#2C3545] hover:text-[#E6EAF2]"
                }`}
              >
                <Icon className="h-3 w-3" />
                <span>{item.label}</span>
                <span className="hidden sm:inline font-mono-num text-[9px] opacity-60">
                  [{item.hotkey}]
                </span>
              </button>
            );
          })}
        </div>

        <button
          onClick={onTogglePerpComparison}
          className={`rounded-[3px] border px-2 py-1 font-mono-num text-[10px] font-semibold ${
            showPerpComparison
              ? "border-[#FF4D6A]/50 bg-[#FF4D6A]/10 text-[#FF4D6A]"
              : "border-[#1C212B] bg-[#08090C] text-[#5A6475]"
          }`}
        >
          {showPerpComparison ? "VS 10x PERP LIQ: ON" : "VS 10x PERP LIQ: OFF"}
        </button>
      </div>

      {/* Strategy Telemetry Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1C212B]/60 bg-[#08090C]/50 px-3 py-1.5 text-[11px]">
        <span className="text-[#8A94A6]">
          {activePresetInfo
            ? activePresetInfo.tagline
            : "Sculpt any non-linear payoff by adjusting bucket weights & YES/NO polarity below."}
        </span>
        <span className="font-mono-num text-[10px] font-semibold text-[#00E599]">
          WICK LIQUIDATION RISK: $0.00
        </span>
      </div>

      {/* Interactive Payoff Curve SVG */}
      <div className="px-2 pt-1">
        <svg viewBox={`0 0 ${W} ${H}`} className="h-[172px] w-full select-none">
          <line x1={padL} x2={W - padR} y1={zeroY} y2={zeroY} stroke="#2C3545" strokeWidth={1} />
          <text
            x={padL - 6}
            y={zeroY + 3}
            textAnchor="end"
            fill="#8A94A6"
            fontSize={9}
            fontFamily="JetBrains Mono, monospace"
          >
            $0
          </text>
          <text
            x={padL - 6}
            y={padT + 8}
            textAnchor="end"
            fill="#00E599"
            fontSize={9}
            fontFamily="JetBrains Mono, monospace"
          >
            +${maxY.toFixed(0)}
          </text>
          <text
            x={padL - 6}
            y={H - padB}
            textAnchor="end"
            fill="#FF4D6A"
            fontSize={9}
            fontFamily="JetBrains Mono, monospace"
          >
            -${Math.abs(minY).toFixed(0)}
          </text>

          {strip?.thresholds.map((th, i) => {
            const x = xOf(th);
            return (
              <g key={i}>
                <line
                  x1={x}
                  x2={x}
                  y1={padT}
                  y2={H - padB}
                  stroke="#1C212B"
                  strokeDasharray="2 3"
                />
                <text
                  x={x}
                  y={H - 6}
                  textAnchor="middle"
                  fill="#5A6475"
                  fontSize={9}
                  fontFamily="JetBrains Mono, monospace"
                >
                  ${th.toLocaleString("en-US", { maximumFractionDigits: dec })}
                </text>
              </g>
            );
          })}

          {profitAreaPath && <path d={profitAreaPath} fill="#00E599" fillOpacity={0.16} />}
          {lossAreaPath && <path d={lossAreaPath} fill="#FF4D6A" fillOpacity={0.14} />}

          {showPerpComparison && perpPath && (
            <>
              <path
                d={perpPath}
                fill="none"
                stroke="#FF4D6A"
                strokeOpacity={0.55}
                strokeWidth={1.3}
                strokeDasharray="4 4"
              />
              {liqPoint && (
                <g
                  transform={`translate(${Math.min(
                    Math.max(xOf(liqPoint.price), padL + 48),
                    W - padR - 50,
                  )}, ${Math.max(yOf(liqPoint.perp10xPnlUsdc) - 8, padT + 14)})`}
                >
                  <rect
                    x={-44}
                    y={-10}
                    width={88}
                    height={14}
                    rx={2}
                    fill="#FF4D6A"
                    fillOpacity={0.22}
                    stroke="#FF4D6A"
                    strokeOpacity={0.6}
                  />
                  <text
                    x={0}
                    y={0}
                    textAnchor="middle"
                    fill="#FF4D6A"
                    fontSize={8}
                    fontWeight={700}
                    fontFamily="JetBrains Mono, monospace"
                  >
                    10x PERP LIQ
                  </text>
                </g>
              )}
            </>
          )}

          {contourPath && (
            <path
              d={contourPath}
              fill="none"
              stroke="#00E599"
              strokeWidth={2.2}
              strokeLinejoin="round"
            />
          )}

          <line
            x1={spotX}
            x2={spotX}
            y1={padT}
            y2={H - padB}
            stroke="#38BDF8"
            strokeWidth={1.25}
            strokeDasharray="3 2"
          />
          <text
            x={Math.min(Math.max(spotX, padL + 38), W - padR - 38)}
            y={padT + 8}
            textAnchor="middle"
            fill="#38BDF8"
            fontSize={8.5}
            fontWeight={700}
            fontFamily="JetBrains Mono, monospace"
          >
            SPOT ${spotPrice.toLocaleString("en-US", { maximumFractionDigits: dec })}
          </text>
        </svg>
      </div>

      {/* Per-Leg Interactive Sculpt Sliders (adapts to 3-leg or 4-leg strips) */}
      <div
        className={`grid gap-1.5 border-t border-[#1C212B] p-2.5 ${
          legCount === 3 ? "grid-cols-1 sm:grid-cols-3" : "grid-cols-2 sm:grid-cols-4"
        }`}
      >
        {strip?.legs.map((leg) => {
          const alloc = allocations.find((a) => a.legIndex === leg.index) ?? {
            legIndex: leg.index,
            weight: 0,
            side: "yes" as const,
          };
          const outcome = solution?.bucketOutcomes[leg.index];
          const isPositive = (outcome?.netPnlUsdc ?? 0) > 0;

          return (
            <div
              key={leg.index}
              className={`rounded-[3px] border p-2 transition-colors ${
                alloc.weight > 0
                  ? "border-[#2C3545] bg-[#141820]"
                  : "border-[#1C212B] bg-[#08090C]/70"
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="truncate text-[10px] font-bold text-[#E6EAF2]">
                  {leg.shortLabel}
                </span>
                <button
                  onClick={() =>
                    onChangeAllocation(leg.index, {
                      side: alloc.side === "yes" ? "no" : "yes",
                    })
                  }
                  className={`rounded-[2px] px-1.5 py-0.5 font-mono-num text-[9px] font-bold ${
                    alloc.side === "yes"
                      ? "bg-[#00E599]/15 text-[#00E599]"
                      : "bg-[#FF4D6A]/15 text-[#FF4D6A]"
                  }`}
                >
                  {alloc.side.toUpperCase()}
                </button>
              </div>
              <div className="mt-0.5 truncate font-mono-num text-[9.5px] text-[#5A6475]">
                {leg.label}
              </div>

              <div className="mt-2 flex items-center gap-1.5">
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={alloc.weight}
                  onChange={(e) =>
                    onChangeAllocation(leg.index, { weight: Number(e.target.value) })
                  }
                  className="contour-slider w-full"
                />
                <span className="w-7 text-right font-mono-num text-[10px] text-[#E6EAF2]">
                  {alloc.weight}
                </span>
              </div>

              <div className="mt-1.5 flex items-center justify-between font-mono-num text-[10px]">
                <span className="text-[#8A94A6]">{(leg.state.price * 100).toFixed(1)}%</span>
                <span className={isPositive ? "font-semibold text-[#00E599]" : "text-[#FF4D6A]"}>
                  {outcome
                    ? `${outcome.netPnlUsdc >= 0 ? "+" : ""}$${outcome.netPnlUsdc.toFixed(1)}`
                    : "—"}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
