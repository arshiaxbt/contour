import React, { useMemo, useRef, useState } from "react";
import { PYTH_DEVNET_FEEDS } from "../lib/constants";
import type { ContourStrip } from "../lib/contour-strips";
import {
  STRATEGY_PRESETS,
  type ContourSolution,
  type LegAllocationInput,
  type PayoffCurvePoint,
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

const PRESET_TABS: Array<{ id: StrategyPresetId; label: string }> = [
  { id: "straddle", label: "Straddle" },
  { id: "condor", label: "Condor" },
  { id: "bull_turbo", label: "Bull turbo" },
  { id: "crash_shield", label: "Crash shield" },
  { id: "custom", label: "Custom" },
];

const WEIGHT_STEPS = [0, 25, 50, 100];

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
  const svgRef = useRef<SVGSVGElement>(null);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const asset = strip?.asset ?? "SOL";
  const dec = PYTH_DEVNET_FEEDS[asset].decimals;
  const legCount = strip?.legs.length ?? 4;
  const curve = solution?.curve ?? [];

  const W = 820;
  const H = 196;
  const padL = 56;
  const padR = 18;
  const padT = 18;
  const padB = 24;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const { minP, maxP, minY, maxY, zeroY, spotX } = useMemo(() => {
    const mp = curve.length > 0 ? curve[0].price : spotPrice * 0.88;
    const xp = curve.length > 0 ? curve[curve.length - 1].price : spotPrice * 1.12;
    const ys = curve.flatMap((pt) =>
      showPerpComparison ? [pt.contourPnlUsdc, pt.perp10xPnlUsdc, 0] : [pt.contourPnlUsdc, 0],
    );
    const loY = Math.min(...ys, -(solution?.totalSpendUsdc || 25));
    const hiY = Math.max(...ys, (solution?.totalSpendUsdc || 25) * 1.15);
    const span = Math.max(hiY - loY, 1);
    const zY = padT + plotH * (1 - (0 - loY) / span);
    const sX = padL + ((spotPrice - mp) / Math.max(xp - mp, 1e-6)) * plotW;
    return { minP: mp, maxP: xp, minY: loY, maxY: hiY, zeroY: zY, spotX: sX };
  }, [curve, spotPrice, showPerpComparison, solution?.totalSpendUsdc, plotH, plotW]);

  const xOf = (price: number) =>
    padL + ((price - minP) / Math.max(maxP - minP, 1e-6)) * plotW;
  const yOf = (pnl: number) =>
    padT + plotH * (1 - (pnl - minY) / Math.max(maxY - minY, 1));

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

  const liqPoint = curve.find((pt) => pt.perpLiquidated);
  const hoveredPt: PayoffCurvePoint | null =
    hoverIdx != null && curve[hoverIdx] ? curve[hoverIdx] : null;

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const svg = svgRef.current;
    if (!svg || curve.length === 0) return;
    const rect = svg.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / Math.max(rect.width, 1)) * W;
    const norm = Math.max(0, Math.min(1, (relX - padL) / plotW));
    const idx = Math.round(norm * (curve.length - 1));
    setHoverIdx(idx);
  };

  const presetDescription =
    preset !== "custom"
      ? STRATEGY_PRESETS[preset].tagline
      : "Adjust weights and Yes/No polarity on each outcome band below.";

  return (
    <div className="flex flex-col bg-[#0F1218]">
      {/* Header Row: Strategy Presets + 10x Perp Comparison Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1D222D] px-4 py-2">
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-[13px] font-semibold text-[#F3F5F8]">Payoff profile</span>
          <div className="flex items-center rounded-[5px] border border-[#1D222D] bg-[#0B0D11] p-0.5">
            {PRESET_TABS.map((tab) => {
              const active = preset === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => onSelectPreset(tab.id)}
                  className={`rounded-[4px] px-2.5 py-1 text-[11.5px] font-medium transition-colors ${
                    active
                      ? "bg-[#1C2230] text-[#F3F5F8]"
                      : "text-[#8E96A4] hover:text-[#D6DBE5]"
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        <label className="flex cursor-pointer items-center gap-2 text-[11.5px] text-[#8E96A4] select-none">
          <input
            type="checkbox"
            checked={showPerpComparison}
            onChange={onTogglePerpComparison}
            className="h-3.5 w-3.5 rounded border-[#2B3242] bg-[#0B0D11] accent-[#F0445A]"
          />
          <span>Compare 10x linear perp</span>
        </label>
      </div>

      {/* Live Interactive Scrub Readout Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1D222D]/60 bg-[#0B0D11]/60 px-4 py-1.5 text-[11.5px]">
        {hoveredPt ? (
          <div className="flex flex-wrap items-center gap-4 font-num">
            <span className="text-[#8E96A4]">
              At expiry{" "}
              <strong className="text-[#F3F5F8]">
                ${hoveredPt.price.toLocaleString("en-US", { maximumFractionDigits: dec })} (
                {hoveredPt.pctFromSpot >= 0 ? "+" : ""}
                {hoveredPt.pctFromSpot.toFixed(1)}%)
              </strong>
            </span>
            <span className={hoveredPt.contourPnlUsdc >= 0 ? "text-[#2BD47D]" : "text-[#F0445A]"}>
              Contour {hoveredPt.contourPnlUsdc >= 0 ? "+" : ""}$
              {hoveredPt.contourPnlUsdc.toFixed(2)}
            </span>
            {showPerpComparison && (
              <span className="text-[#8E96A4]">
                10x Perp{" "}
                <strong
                  className={
                    hoveredPt.perpLiquidated
                      ? "text-[#F0445A]"
                      : hoveredPt.perp10xPnlUsdc >= 0
                        ? "text-[#D6DBE5]"
                        : "text-[#F0445A]"
                  }
                >
                  {hoveredPt.perpLiquidated
                    ? `Liquidated (-$${(solution?.totalSpendUsdc ?? 0).toFixed(0)})`
                    : `${hoveredPt.perp10xPnlUsdc >= 0 ? "+" : ""}$${hoveredPt.perp10xPnlUsdc.toFixed(2)}`}
                </strong>
              </span>
            )}
          </div>
        ) : (
          <span className="text-[#8E96A4]">{presetDescription}</span>
        )}
        <span className="font-num text-[11px] text-[#2BD47D]">Wick liquidation $0</span>
      </div>

      {/* Cursor-Scrubbing Payoff SVG */}
      <div className="px-3 pt-2 pb-1">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${W} ${H}`}
          onMouseMove={handleMouseMove}
          onMouseLeave={() => setHoverIdx(null)}
          className="h-[188px] w-full cursor-crosshair select-none"
          role="img"
          aria-label="Settlement payoff curve comparing structured position against 10x linear perp"
        >
          {/* Horizontal Zero Breakeven Line */}
          <line x1={padL} x2={W - padR} y1={zeroY} y2={zeroY} stroke="#283040" strokeWidth={1} />
          <text
            x={padL - 8}
            y={zeroY + 3.5}
            textAnchor="end"
            fill="#8E96A4"
            fontSize={10}
            fontFamily="JetBrains Mono, monospace"
          >
            $0
          </text>
          <text
            x={padL - 8}
            y={padT + 8}
            textAnchor="end"
            fill="#2BD47D"
            fontSize={10}
            fontFamily="JetBrains Mono, monospace"
          >
            +${maxY.toFixed(0)}
          </text>
          <text
            x={padL - 8}
            y={H - padB}
            textAnchor="end"
            fill="#F0445A"
            fontSize={10}
            fontFamily="JetBrains Mono, monospace"
          >
            -${Math.abs(minY).toFixed(0)}
          </text>

          {/* Strike Gridlines */}
          {strip?.thresholds.map((th, i) => {
            const x = xOf(th);
            return (
              <g key={i}>
                <line
                  x1={x}
                  x2={x}
                  y1={padT}
                  y2={H - padB}
                  stroke="#1B202B"
                  strokeDasharray="2 3"
                />
                <text
                  x={x}
                  y={H - 6}
                  textAnchor="middle"
                  fill="#5C6472"
                  fontSize={10}
                  fontFamily="JetBrains Mono, monospace"
                >
                  ${th.toLocaleString("en-US", { maximumFractionDigits: dec })}
                </text>
              </g>
            );
          })}

          {profitAreaPath && <path d={profitAreaPath} fill="#2BD47D" fillOpacity={0.13} />}
          {lossAreaPath && <path d={lossAreaPath} fill="#F0445A" fillOpacity={0.11} />}

          {/* Equivalent 10x Linear Perp Comparison */}
          {showPerpComparison && perpPath && (
            <>
              <path
                d={perpPath}
                fill="none"
                stroke="#F0445A"
                strokeOpacity={0.55}
                strokeWidth={1.3}
                strokeDasharray="4 4"
              />
              {liqPoint && (
                <text
                  x={Math.min(Math.max(xOf(liqPoint.price), padL + 42), W - padR - 42)}
                  y={Math.max(yOf(liqPoint.perp10xPnlUsdc) - 7, padT + 14)}
                  textAnchor="middle"
                  fill="#F0445A"
                  fontSize={9.5}
                  fontWeight={500}
                  fontFamily="Inter, sans-serif"
                >
                  10x perp liquidated
                </text>
              )}
            </>
          )}

          {/* Contour Payoff Curve */}
          {contourPath && (
            <path
              d={contourPath}
              fill="none"
              stroke="#2BD47D"
              strokeWidth={2}
              strokeLinejoin="round"
            />
          )}

          {/* Current Pyth Spot Reference */}
          <line
            x1={spotX}
            x2={spotX}
            y1={padT}
            y2={H - padB}
            stroke="#4C8DFF"
            strokeOpacity={0.75}
            strokeWidth={1}
            strokeDasharray="3 3"
          />

          {/* Interactive Mouse Scrub Crosshair */}
          {hoveredPt && (
            <g>
              <line
                x1={xOf(hoveredPt.price)}
                x2={xOf(hoveredPt.price)}
                y1={padT}
                y2={H - padB}
                stroke="#8E96A4"
                strokeWidth={1}
              />
              <circle
                cx={xOf(hoveredPt.price)}
                cy={yOf(hoveredPt.contourPnlUsdc)}
                r={4}
                fill={hoveredPt.contourPnlUsdc >= 0 ? "#2BD47D" : "#F0445A"}
                stroke="#0B0D11"
                strokeWidth={1.5}
              />
            </g>
          )}
        </svg>
      </div>

      {/* Tactile Border-Collapse Leg Allocation Strip (No Raw HTML Range Sliders) */}
      <div
        className={`grid border-t border-[#1D222D] divide-y sm:divide-y-0 sm:divide-x divide-[#1D222D] ${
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
          const isActive = alloc.weight > 0;

          return (
            <div
              key={leg.index}
              className={`px-3 py-2.5 transition-colors ${
                isActive ? "bg-[#141822]" : "bg-[#0F1218]"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-[12px] font-medium text-[#F3F5F8]">
                  {leg.label}
                </span>
                <button
                  onClick={() =>
                    onChangeAllocation(leg.index, {
                      side: alloc.side === "yes" ? "no" : "yes",
                    })
                  }
                  className={`rounded-[4px] px-1.5 py-0.5 text-[10.5px] font-medium ${
                    alloc.side === "yes"
                      ? "bg-[#2BD47D]/15 text-[#2BD47D]"
                      : "bg-[#F0445A]/15 text-[#F0445A]"
                  }`}
                >
                  {alloc.side === "yes" ? "Yes" : "No"}
                </button>
              </div>

              <div className="mt-1.5 flex items-center justify-between font-num text-[11px]">
                <span className="text-[#8E96A4]">{(leg.state.price * 100).toFixed(1)}%</span>
                <span className={isPositive ? "font-medium text-[#2BD47D]" : "text-[#F0445A]"}>
                  {outcome
                    ? `${outcome.netPnlUsdc >= 0 ? "+" : ""}$${outcome.netPnlUsdc.toFixed(1)}`
                    : "—"}
                </span>
              </div>

              {/* Clean Segmented Allocation Buttons */}
              <div className="mt-2 grid grid-cols-4 gap-1">
                {WEIGHT_STEPS.map((step) => {
                  const selected = alloc.weight === step;
                  return (
                    <button
                      key={step}
                      onClick={() => onChangeAllocation(leg.index, { weight: step })}
                      className={`rounded-[4px] py-0.5 font-num text-[10.5px] transition-colors ${
                        selected
                          ? "bg-[#4C8DFF] font-medium text-white"
                          : "bg-[#1A1F2B] text-[#8E96A4] hover:bg-[#232A39] hover:text-[#F3F5F8]"
                      }`}
                    >
                      {step}%
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
