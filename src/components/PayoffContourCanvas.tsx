import React, { useEffect, useMemo, useRef, useState } from "react";
import { Share2 } from "lucide-react";
import { doesLegResolveYesAtPrice, type ContourStrip } from "../lib/contour-strips";
import { PYTH_DEVNET_FEEDS } from "../lib/constants";
import { fmtPct, fmtSignedPct, fmtSignedUsd } from "../lib/number-format";
import {
  STRATEGY_PRESETS,
  computePayoffHeatmapGrid,
  type ContourSolution,
  type LegAllocationInput,
  type StrategyPresetId,
} from "../lib/payoff-solver";

interface PayoffContourCanvasProps {
  strip: ContourStrip | null;
  solution: ContourSolution | null;
  preset: StrategyPresetId;
  onSelectPreset: (p: StrategyPresetId) => void;
  allocations: LegAllocationInput[];
  onChangeAllocation: (legIndex: number, patch: Partial<LegAllocationInput>) => void;
  showPerpComparison: boolean;
  onTogglePerpComparison: () => void;
  spotPrice: number;
  viewMode: "curve" | "heatmap";
  onChangeViewMode: (m: "curve" | "heatmap") => void;
  onShareStrategy: () => void;
}

const PRESET_ORDER: Array<{ id: StrategyPresetId; label: string; keycap: string }> = [
  { id: "straddle", label: "Straddle", keycap: "1" },
  { id: "condor", label: "Condor", keycap: "2" },
  { id: "bull_turbo", label: "Bull turbo", keycap: "3" },
  { id: "crash_shield", label: "Crash shield", keycap: "4" },
  { id: "custom", label: "Custom", keycap: "5" },
];

const WEIGHT_STEPS = [0, 25, 50, 100];

const PRICE_FORMATTERS: Record<number, Intl.NumberFormat> = {
  0: new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }),
  2: new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
};

function fmtDurationShort(secs: number): string {
  if (secs <= 0) return "Expiry";
  const d = Math.floor(secs / 86400);
  const h = Math.floor((secs % 86400) / 3600);
  if (d > 0) return `-${d}d ${h}h`;
  const m = Math.floor((secs % 3600) / 60);
  return h > 0 ? `-${h}h ${m}m` : `-${m}m`;
}

function heatCellRgb(pnl: number, maxPos: number, maxNeg: number): [number, number, number] {
  const baseR = 15;
  const baseG = 18;
  const baseB = 24;
  if (Math.abs(pnl) < 0.05) return [baseR, baseG, baseB];
  if (pnl > 0) {
    const t = Math.pow(Math.min(1, pnl / Math.max(maxPos, 1)), 0.72);
    return [
      Math.round(baseR + (43 - baseR) * t * 0.85),
      Math.round(baseG + (212 - baseG) * t * 0.85),
      Math.round(baseB + (125 - baseB) * t * 0.85),
    ];
  }
  const t = Math.pow(Math.min(1, Math.abs(pnl) / Math.max(Math.abs(maxNeg), 1)), 0.82);
  return [
    Math.round(baseR + (240 - baseR) * t * 0.78),
    Math.round(baseG + (68 - baseG) * t * 0.78),
    Math.round(baseB + (90 - baseB) * t * 0.78),
  ];
}

export function PayoffContourCanvas({
  strip,
  solution,
  preset,
  onSelectPreset,
  allocations,
  onChangeAllocation,
  showPerpComparison,
  onTogglePerpComparison,
  spotPrice,
  viewMode,
  onChangeViewMode,
  onShareStrategy,
}: PayoffContourCanvasProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const heatmapCanvasRef = useRef<HTMLCanvasElement>(null);
  const crosshairGroupRef = useRef<SVGGElement>(null);
  const crosshairLineRef = useRef<SVGLineElement>(null);
  const crosshairDotRef = useRef<SVGCircleElement>(null);
  const crosshairMtmDotRef = useRef<SVGCircleElement>(null);
  const readoutRef = useRef<HTMLDivElement>(null);
  const taglineRef = useRef<HTMLSpanElement>(null);
  const rectCacheRef = useRef<DOMRect | null>(null);
  const rafIdRef = useRef<number>(0);

  const [pinnedIdx, setPinnedIdx] = useState<number | null>(null);
  const [heatmapHover, setHeatmapHover] = useState<{
    price: number;
    remSecs: number;
    earlyPnl: number;
    expiryPnl: number;
    xPct: number;
    yPct: number;
  } | null>(null);

  const curve = solution?.curve ?? [];
  const dec = strip ? PYTH_DEVNET_FEEDS[strip.asset].decimals : 2;
  const fmtPriceVal = (p: number) => (PRICE_FORMATTERS[dec] ?? PRICE_FORMATTERS[2]).format(p);

  const W = 760;
  const H = 178;
  const padL = 46;
  const padR = 14;
  const padT = 14;
  const padB = 22;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const { minP, maxP, minY, maxY, zeroY, contourPath, mtmNowPath, mtmHalfPath, perpPath, profitAreaPath, lossAreaPath, liqPoint } =
    useMemo(() => {
      if (curve.length === 0) {
        return {
          minP: 50,
          maxP: 70,
          minY: -25,
          maxY: 40,
          zeroY: padT + plotH * 0.6,
          contourPath: "",
          mtmNowPath: "",
          mtmHalfPath: "",
          perpPath: "",
          profitAreaPath: "",
          lossAreaPath: "",
          liqPoint: undefined,
        };
      }
      const loP = curve[0].price;
      const hiP = curve[curve.length - 1].price;
      const vals = curve.flatMap((c) => [c.contourPnlUsdc, c.mtmNowPnlUsdc, c.mtmHalfwayPnlUsdc]);
      const rawMin = Math.min(...vals, -(solution?.totalSpendUsdc ?? 25), -10);
      const rawMax = Math.max(...vals, (solution?.totalSpendUsdc ?? 25) * 0.9, 15);
      const loY = rawMin * 1.1;
      const hiY = rawMax * 1.12;

      const xAt = (price: number) => padL + ((price - loP) / Math.max(hiP - loP, 1e-6)) * plotW;
      const yAt = (pnl: number) => padT + plotH * (1 - (pnl - loY) / Math.max(hiY - loY, 1));
      const zY = yAt(0);

      const cPath = curve
        .map((pt, i) => `${i === 0 ? "M" : "L"} ${xAt(pt.price).toFixed(1)} ${yAt(pt.contourPnlUsdc).toFixed(1)}`)
        .join(" ");
      const nowPath = curve
        .map((pt, i) => `${i === 0 ? "M" : "L"} ${xAt(pt.price).toFixed(1)} ${yAt(pt.mtmNowPnlUsdc).toFixed(1)}`)
        .join(" ");
      const halfPath = curve
        .map((pt, i) => `${i === 0 ? "M" : "L"} ${xAt(pt.price).toFixed(1)} ${yAt(pt.mtmHalfwayPnlUsdc).toFixed(1)}`)
        .join(" ");
      const pPath = curve
        .map((pt, i) => `${i === 0 ? "M" : "L"} ${xAt(pt.price).toFixed(1)} ${yAt(pt.perp10xPnlUsdc).toFixed(1)}`)
        .join(" ");

      const x0 = xAt(curve[0].price).toFixed(1);
      const xN = xAt(curve[curve.length - 1].price).toFixed(1);
      const zYStr = zY.toFixed(1);
      const winArea =
        `M ${x0} ${zYStr} ` +
        curve.map((pt) => `L ${xAt(pt.price).toFixed(1)} ${yAt(Math.max(pt.contourPnlUsdc, 0)).toFixed(1)}`).join(" ") +
        ` L ${xN} ${zYStr} Z`;
      const loseArea =
        `M ${x0} ${zYStr} ` +
        curve.map((pt) => `L ${xAt(pt.price).toFixed(1)} ${yAt(Math.min(pt.contourPnlUsdc, 0)).toFixed(1)}`).join(" ") +
        ` L ${xN} ${zYStr} Z`;

      return {
        minP: loP,
        maxP: hiP,
        minY: loY,
        maxY: hiY,
        zeroY: zY,
        contourPath: cPath,
        mtmNowPath: nowPath,
        mtmHalfPath: halfPath,
        perpPath: pPath,
        profitAreaPath: winArea,
        lossAreaPath: loseArea,
        liqPoint: curve.find((pt) => pt.perpLiquidated),
      };
    }, [curve, solution?.totalSpendUsdc, plotW, plotH]);

  const xOf = (price: number) => padL + ((price - minP) / Math.max(maxP - minP, 1e-6)) * plotW;
  const yOf = (pnl: number) => padT + plotH * (1 - (pnl - minY) / Math.max(maxY - minY, 1));

  // O(1) continuous evaluator for 60/120fps pointer scrubbing (0 React re-renders!)
  const evalAtCursorPrice = useMemo(() => {
    const orders = solution?.orders ?? [];
    const spend = solution?.totalSpendUsdc ?? 0;
    const perpDir = preset !== "custom" ? STRATEGY_PRESETS[preset].perpDirection : "long";
    return (price: number, norm: number) => {
      let payout = 0;
      if (strip) {
        for (let i = 0; i < orders.length; i++) {
          const ord = orders[i];
          const yesWins = doesLegResolveYesAtPrice(ord.leg, price, strip);
          if ((ord.side === "yes") === yesWins) payout += ord.expectedTokens;
        }
      }
      const contourPnl = payout - spend;
      const idx = Math.min(curve.length - 1, Math.max(0, Math.round(norm * (curve.length - 1))));
      const mtmNowPnl = curve[idx]?.mtmNowPnlUsdc ?? contourPnl;
      const pctFromSpot = spotPrice > 0 ? ((price - spotPrice) / spotPrice) * 100 : 0;
      const signedMove =
        perpDir === "long" ? (price - spotPrice) / spotPrice : (spotPrice - price) / spotPrice;
      const perpLiquidated = signedMove <= -0.092;
      const perp10xPnl = perpLiquidated ? -spend : spend * 10 * signedMove;
      return { price, pctFromSpot, contourPnl, mtmNowPnl, perp10xPnl, perpLiquidated, spend };
    };
  }, [solution?.orders, solution?.totalSpendUsdc, strip, spotPrice, preset, curve]);

  const applyCrosshairAtNorm = (norm: number) => {
    if (curve.length === 0) return;
    const clamped = Math.max(0, Math.min(1, norm));
    const cursorPrice = minP + clamped * (maxP - minP);
    const pt = evalAtCursorPrice(cursorPrice, clamped);
    const cx = (padL + clamped * plotW).toFixed(1);
    const cy = yOf(pt.contourPnl).toFixed(1);
    const cyMtm = yOf(pt.mtmNowPnl).toFixed(1);

    if (crosshairGroupRef.current) crosshairGroupRef.current.style.display = "";
    crosshairLineRef.current?.setAttribute("x1", cx);
    crosshairLineRef.current?.setAttribute("x2", cx);
    crosshairDotRef.current?.setAttribute("cx", cx);
    crosshairDotRef.current?.setAttribute("cy", cy);
    crosshairDotRef.current?.setAttribute("fill", pt.contourPnl >= 0 ? "#2BD47D" : "#F0445A");
    crosshairMtmDotRef.current?.setAttribute("cx", cx);
    crosshairMtmDotRef.current?.setAttribute("cy", cyMtm);

    if (taglineRef.current) taglineRef.current.style.display = "none";
    if (readoutRef.current) {
      readoutRef.current.style.display = "flex";
      readoutRef.current.textContent =
        `At $${fmtPriceVal(pt.price)} (${fmtSignedPct(pt.pctFromSpot)})   ` +
        `Early exit ${fmtSignedUsd(pt.mtmNowPnl)}   ` +
        `Expiry ${fmtSignedUsd(pt.contourPnl)}` +
        (showPerpComparison
          ? `   10x Perp ${pt.perpLiquidated ? `Liquidated (-$${pt.spend.toFixed(0)})` : fmtSignedUsd(pt.perp10xPnl)}`
          : "");
    }
  };

  const clearCrosshair = () => {
    if (crosshairGroupRef.current) crosshairGroupRef.current.style.display = "none";
    if (readoutRef.current) readoutRef.current.style.display = "none";
    if (taglineRef.current) taglineRef.current.style.display = "";
    setPinnedIdx(null);
  };

  // Sync pinned crosshair (from keyboard or clicking a Scenario Card)
  useEffect(() => {
    if (pinnedIdx == null || curve.length < 2) return;
    applyCrosshairAtNorm(pinnedIdx / (curve.length - 1));
  }, [pinnedIdx, curve]);

  // 2D Price x Time Heatmap Grid (only computed when Heatmap tab is active!)
  const heatmap = useMemo(() => {
    if (viewMode !== "heatmap" || !strip || !solution) return null;
    return computePayoffHeatmapGrid(strip, solution, spotPrice, 24, 18);
  }, [viewMode, strip, solution, spotPrice]);

  // Paint 2D Heatmap canvas at full DPR
  useEffect(() => {
    if (viewMode !== "heatmap" || !heatmap || !heatmapCanvasRef.current) return;
    const canvas = heatmapCanvasRef.current;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    const cw = Math.max(240, Math.floor(rect.width));
    const ch = Math.max(140, Math.floor(rect.height));
    canvas.width = Math.floor(cw * dpr);
    canvas.height = Math.floor(ch * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const cellW = cw / heatmap.cols;
    const cellH = ch / heatmap.rows;
    const maxPos = Math.max(heatmap.maxPnl, 1);
    const maxNeg = Math.min(heatmap.minPnl, -(solution?.totalSpendUsdc ?? 25));

    for (let r = 0; r < heatmap.rows; r++) {
      // Row 0 is minPrice (bottom), row rows-1 is maxPrice (top)
      const y = ch - (r + 1) * cellH;
      for (let c = 0; c < heatmap.cols; c++) {
        const pnl = heatmap.gridPnl[r][c];
        const [red, grn, blu] = heatCellRgb(pnl, maxPos, maxNeg);
        ctx.fillStyle = `rgb(${red},${grn},${blu})`;
        ctx.fillRect(Math.floor(c * cellW), Math.floor(y), Math.ceil(cellW) + 1, Math.ceil(cellH) + 1);
      }
    }

    // Draw subtle strike lines & $0 breakeven contour segments
    ctx.strokeStyle = "rgba(243, 245, 248, 0.45)";
    ctx.lineWidth = 1.25;
    for (let r = 0; r < heatmap.rows - 1; r++) {
      const yMid = ch - (r + 1) * cellH;
      for (let c = 0; c < heatmap.cols; c++) {
        const a = heatmap.gridPnl[r][c];
        const b = heatmap.gridPnl[r + 1][c];
        if ((a <= 0 && b > 0) || (a > 0 && b <= 0)) {
          ctx.beginPath();
          ctx.moveTo(c * cellW, yMid);
          ctx.lineTo((c + 1) * cellW, yMid);
          ctx.stroke();
        }
      }
    }

    // Current Pyth spot line
    if (spotPrice > 0) {
      const loP = heatmap.prices[0];
      const hiP = heatmap.prices[heatmap.prices.length - 1];
      const frac = (spotPrice - loP) / Math.max(hiP - loP, 1e-6);
      if (frac >= 0 && frac <= 1) {
        const ySpot = ch * (1 - frac);
        ctx.save();
        ctx.strokeStyle = "#4C8DFF";
        ctx.setLineDash([4, 3]);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, ySpot);
        ctx.lineTo(cw, ySpot);
        ctx.stroke();
        ctx.restore();
      }
    }
  }, [viewMode, heatmap, solution?.totalSpendUsdc, spotPrice]);

  const handleSvgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const clientX = e.clientX;
    if (rafIdRef.current) return;
    rafIdRef.current = requestAnimationFrame(() => {
      rafIdRef.current = 0;
      const rect = rectCacheRef.current ?? svgRef.current?.getBoundingClientRect();
      if (!rect || curve.length === 0) return;
      const relX = ((clientX - rect.left) / Math.max(rect.width, 1)) * W;
      const norm = (relX - padL) / plotW;
      applyCrosshairAtNorm(norm);
    });
  };

  const handleSvgKeyDown = (e: React.KeyboardEvent<SVGSVGElement>) => {
    if (curve.length < 2) return;
    const step = e.shiftKey ? 10 : 2;
    const cur = pinnedIdx ?? Math.floor(curve.length / 2);
    if (e.key === "ArrowRight") {
      e.preventDefault();
      setPinnedIdx(Math.min(curve.length - 1, cur + step));
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      setPinnedIdx(Math.max(0, cur - step));
    } else if (e.key === "Home") {
      e.preventDefault();
      setPinnedIdx(0);
    } else if (e.key === "End") {
      e.preventDefault();
      setPinnedIdx(curve.length - 1);
    } else if (e.key === "Escape") {
      clearCrosshair();
    }
  };

  const handleHeatmapMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!heatmap) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const xFrac = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(rect.width, 1)));
    const yFrac = Math.max(0, Math.min(1, 1 - (e.clientY - rect.top) / Math.max(rect.height, 1)));
    const c = Math.min(heatmap.cols - 1, Math.max(0, Math.round(xFrac * (heatmap.cols - 1))));
    const r = Math.min(heatmap.rows - 1, Math.max(0, Math.round(yFrac * (heatmap.rows - 1))));
    setHeatmapHover({
      price: heatmap.prices[r],
      remSecs: heatmap.remainingSecsCols[c],
      earlyPnl: heatmap.gridPnl[r][c],
      expiryPnl: heatmap.gridPnl[r][heatmap.cols - 1],
      xPct: xFrac * 100,
      yPct: (1 - yFrac) * 100,
    });
  };

  const presetDescription =
    preset === "custom"
      ? "Custom allocation across outcome bands; click any leg weight or ladder row to sculpt."
      : STRATEGY_PRESETS[preset].tagline;

  const totalWeight = allocations.reduce((sum, a) => sum + a.weight, 0);
  const analytics = solution?.analytics;

  return (
    <div className="flex flex-col border-b border-[#1D222D] bg-[#0B0D11]">
      {/* Payoff Header & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1D222D] px-4 py-2">
        <div className="flex flex-wrap items-center gap-2.5">
          <h2 className="text-[12.5px] font-semibold text-[#F3F5F8]">Payoff profile</h2>
          <div
            role="tablist"
            aria-label="Strategy presets"
            className="flex flex-wrap items-center rounded-[5px] border border-[#1D222D] bg-[#0F1218] p-0.5"
          >
            {PRESET_ORDER.map((item) => {
              const active = preset === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => onSelectPreset(item.id)}
                  className={`flex items-center gap-1 rounded-[4px] px-2 py-1 text-[11.5px] font-medium transition-colors ${
                    active
                      ? "bg-[#1C2230] text-[#F3F5F8]"
                      : "text-[#8E96A4] hover:text-[#D6DBE5]"
                  }`}
                >
                  <span>{item.label}</span>
                  <span
                    className={`hidden xl:inline font-num text-[10px] ${
                      active ? "text-[#A7B0C0]" : "text-[#8E96A4]"
                    }`}
                  >
                    {item.keycap}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Segmented View Toggle: Expiry/MTM Curve vs 2D Price x Time Heatmap */}
          <div
            role="tablist"
            aria-label="Payoff visualization"
            className="flex items-center rounded-[5px] border border-[#1D222D] bg-[#0F1218] p-0.5"
          >
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === "curve"}
              data-testid="toggle-curve"
              onClick={() => onChangeViewMode("curve")}
              className={`rounded-[4px] px-2 py-0.5 text-[11px] font-medium ${
                viewMode === "curve" ? "bg-[#1C2230] text-[#F3F5F8]" : "text-[#8E96A4] hover:text-[#D6DBE5]"
              }`}
            >
              Curve
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === "heatmap"}
              data-testid="toggle-heatmap"
              onClick={() => onChangeViewMode("heatmap")}
              className={`rounded-[4px] px-2 py-0.5 text-[11px] font-medium ${
                viewMode === "heatmap" ? "bg-[#1C2230] text-[#F3F5F8]" : "text-[#8E96A4] hover:text-[#D6DBE5]"
              }`}
            >
              Heatmap
            </button>
          </div>

          {viewMode === "curve" && (
            <label className="flex cursor-pointer items-center gap-1.5 text-[11.5px] text-[#8E96A4] select-none">
              <input
                type="checkbox"
                checked={showPerpComparison}
                onChange={onTogglePerpComparison}
                className="h-3.5 w-3.5 rounded border-[#2B3242] bg-[#0F1218] accent-[#F0445A]"
              />
              <span>Compare 10x perp</span>
            </label>
          )}

          <button
            type="button"
            onClick={onShareStrategy}
            aria-label="Copy shareable strategy link"
            className="inline-flex items-center gap-1 rounded-[5px] border border-[#1D222D] bg-[#0F1218] px-2 py-0.5 text-[11px] text-[#8E96A4] hover:border-[#2B3242] hover:text-[#F3F5F8]"
          >
            <Share2 className="h-3 w-3" aria-hidden="true" />
            <span className="hidden sm:inline">Share</span>
          </button>
        </div>
      </div>

      {/* Live Multi-Horizon Scrub Readout Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1D222D]/60 bg-[#0D1016] px-4 py-1.5 text-[11.5px] min-h-[30px]">
        {viewMode === "heatmap" ? (
          heatmapHover ? (
            <div className="flex flex-wrap items-center gap-3 font-num text-[11.5px]">
              <span className="text-[#8E96A4]">
                {fmtDurationShort(heatmapHover.remSecs)} at{" "}
                <span className="text-[#F3F5F8]">${fmtPriceVal(heatmapHover.price)}</span>
              </span>
              <span className={heatmapHover.earlyPnl >= 0 ? "text-[#2BD47D]" : "text-[#FF5C70]"}>
                Early exit {fmtSignedUsd(heatmapHover.earlyPnl)}
              </span>
              <span className={heatmapHover.expiryPnl >= 0 ? "text-[#2BD47D]" : "text-[#FF5C70]"}>
                At expiry {fmtSignedUsd(heatmapHover.expiryPnl)}
              </span>
            </div>
          ) : (
            <span className="text-[#8E96A4]">
              2D Price × Time mark-to-market surface modeling dynamic pm-AMM liquidity decay from Now to Expiry.
            </span>
          )
        ) : (
          <>
            <span ref={taglineRef} className="text-[#8E96A4]">
              {presetDescription}
            </span>
            <div
              ref={readoutRef}
              style={{ display: "none" }}
              className="flex flex-wrap items-center gap-3 font-num text-[11.5px] text-[#F3F5F8]"
            />
          </>
        )}

        <div className="flex items-center gap-3 text-[11px] font-num">
          {viewMode === "curve" && (
            <div className="hidden md:flex items-center gap-2.5 text-[10.5px] text-[#8E96A4]">
              <span className="inline-flex items-center gap-1">
                <span className="inline-block h-0.5 w-2.5 bg-[#2BD47D]" />
                Expiry
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="inline-block h-0.5 w-2.5 bg-[#4C8DFF]" />
                Early exit now
              </span>
            </div>
          )}
          <span className="text-[#2BD47D]">Wick liquidation $0</span>
        </div>
      </div>

      {/* Primary Visualization Canvas: Curve Mode OR 2D Price x Time Heatmap Mode */}
      {viewMode === "curve" ? (
        <div className="relative bg-[#0B0D11] px-2 pt-1.5">
          <svg
            ref={svgRef}
            viewBox={`0 0 ${W} ${H}`}
            className="h-[176px] w-full cursor-crosshair select-none touch-pan-y"
            role="img"
            tabIndex={0}
            aria-label="Interactive expiry and early-exit payoff profile; use left and right arrows to scrub prices"
            onPointerEnter={() => {
              rectCacheRef.current = svgRef.current?.getBoundingClientRect() ?? null;
            }}
            onPointerDown={handleSvgPointerMove}
            onPointerMove={handleSvgPointerMove}
            onPointerLeave={clearCrosshair}
            onKeyDown={handleSvgKeyDown}
          >
            {/* Zero Breakeven Rule */}
            <line x1={padL} x2={W - padR} y1={zeroY} y2={zeroY} stroke="#283040" strokeWidth={1} />
            <text
              x={padL - 6}
              y={zeroY + 3}
              textAnchor="end"
              fill="#8E96A4"
              fontSize={9.5}
              fontFamily="JetBrains Mono, monospace"
            >
              $0
            </text>
            <text
              x={padL - 6}
              y={padT + 8}
              textAnchor="end"
              fill="#2BD47D"
              fontSize={9.5}
              fontFamily="JetBrains Mono, monospace"
            >
              +${Math.max(Math.round(maxY), 1)}
            </text>
            <text
              x={padL - 6}
              y={H - padB}
              textAnchor="end"
              fill="#FF5C70"
              fontSize={9.5}
              fontFamily="JetBrains Mono, monospace"
            >
              -${Math.abs(Math.round(minY))}
            </text>

            {/* Threshold Guides */}
            {strip?.thresholds.map((th, idx) => {
              const x = xOf(th);
              if (x < padL + 8 || x > W - padR - 8) return null;
              return (
                <g key={idx}>
                  <line
                    x1={x}
                    x2={x}
                    y1={padT}
                    y2={H - padB}
                    stroke="#191F2C"
                    strokeDasharray="2 3"
                  />
                  <text
                    x={x}
                    y={H - 6}
                    textAnchor="middle"
                    fill="#7A8394"
                    fontSize={9.5}
                    fontFamily="JetBrains Mono, monospace"
                  >
                    ${strip.asset === "BTC" ? Math.round(th).toLocaleString("en-US") : th.toFixed(dec)}
                  </text>
                </g>
              );
            })}

            {/* Current Pyth Spot Vertical Marker */}
            {spotPrice > minP && spotPrice < maxP && (
              <line
                x1={xOf(spotPrice)}
                x2={xOf(spotPrice)}
                y1={padT}
                y2={H - padB}
                stroke="#4C8DFF"
                strokeOpacity={0.55}
                strokeWidth={1}
                strokeDasharray="3 3"
              />
            )}

            {/* Shaded Expiry Profit & Loss Areas */}
            {profitAreaPath && <path d={profitAreaPath} fill="#2BD47D" fillOpacity={0.12} />}
            {lossAreaPath && <path d={lossAreaPath} fill="#F0445A" fillOpacity={0.09} />}

            {/* 10x Linear Perp Comparison Line */}
            {showPerpComparison && perpPath && (
              <path
                d={perpPath}
                fill="none"
                stroke="#F0445A"
                strokeWidth={1.25}
                strokeDasharray="4 3"
                strokeOpacity={0.7}
              />
            )}

            {/* Mid-Life Halfway Dynamic pm-AMM Curve */}
            {mtmHalfPath && (
              <path
                d={mtmHalfPath}
                fill="none"
                stroke="#8E96A4"
                strokeWidth={1.1}
                strokeDasharray="2 3"
                strokeOpacity={0.65}
              />
            )}

            {/* Early-Exit Now (T+0) Dynamic pm-AMM Curve */}
            {mtmNowPath && (
              <path
                d={mtmNowPath}
                fill="none"
                stroke="#4C8DFF"
                strokeWidth={1.6}
                strokeOpacity={0.9}
              />
            )}

            {/* Primary Expiry Contour Curve */}
            {contourPath && (
              <path
                d={contourPath}
                fill="none"
                stroke="#2BD47D"
                strokeWidth={2}
                strokeLinejoin="round"
              />
            )}

            {/* 10x Perp Liquidation Callout */}
            {showPerpComparison && liqPoint && (
              <text
                x={Math.max(padL + 6, Math.min(W - padR - 110, xOf(liqPoint.price) + 4))}
                y={Math.min(H - padB - 6, yOf(liqPoint.perp10xPnlUsdc) - 5)}
                fill="#FF5C70"
                fontSize={9.5}
                fontFamily="Inter, sans-serif"
              >
                10x perp liquidated
              </text>
            )}

            {/* Zero-Re-Render rAF Interactive Crosshair */}
            <g ref={crosshairGroupRef} style={{ display: "none" }}>
              <line
                ref={crosshairLineRef}
                x1={padL}
                x2={padL}
                y1={padT}
                y2={H - padB}
                stroke="#8E96A4"
                strokeOpacity={0.55}
                strokeWidth={1}
              />
              <circle
                ref={crosshairMtmDotRef}
                cx={padL}
                cy={zeroY}
                r={3}
                fill="#4C8DFF"
                stroke="#0B0D11"
                strokeWidth={1.25}
              />
              <circle
                ref={crosshairDotRef}
                cx={padL}
                cy={zeroY}
                r={3.5}
                fill="#2BD47D"
                stroke="#0B0D11"
                strokeWidth={1.5}
              />
            </g>
          </svg>
        </div>
      ) : (
        <div
          data-testid="payoff-heatmap"
          aria-label="2D Price versus Time-to-Expiry early exit PnL heatmap"
          className="relative bg-[#0B0D11] px-4 py-2"
        >
          <div className="flex items-stretch gap-2">
            {/* Y-Axis Price Scale */}
            <div className="flex flex-col justify-between py-0.5 text-right font-num text-[10px] text-[#7A8394] w-14 shrink-0">
              <span>${heatmap ? fmtPriceVal(heatmap.prices[heatmap.prices.length - 1]) : "--"}</span>
              <span className="text-[#4C8DFF]">${fmtPriceVal(spotPrice)}</span>
              <span>${heatmap ? fmtPriceVal(heatmap.prices[0]) : "--"}</span>
            </div>

            {/* Interactive Heatmap Canvas */}
            <div
              className="relative flex-1 h-[156px] cursor-crosshair border border-[#1D222D] overflow-hidden"
              onPointerMove={handleHeatmapMove}
              onPointerLeave={() => setHeatmapHover(null)}
            >
              <canvas ref={heatmapCanvasRef} className="h-full w-full block" />
              {heatmapHover && (
                <>
                  <div
                    className="pointer-events-none absolute top-0 bottom-0 w-px bg-[#F3F5F8]/50"
                    style={{ left: `${heatmapHover.xPct}%` }}
                  />
                  <div
                    className="pointer-events-none absolute left-0 right-0 h-px bg-[#F3F5F8]/50"
                    style={{ top: `${heatmapHover.yPct}%` }}
                  />
                </>
              )}
            </div>
          </div>

          <div className="mt-1 flex items-center justify-between pl-16 font-num text-[10px] text-[#7A8394]">
            <span>Now (early exit)</span>
            <span>Mid-life (50% T)</span>
            <span>Expiry (0% exit fee)</span>
          </div>
        </div>
      )}

      {/* 3 Plain-English Live Scenario Cards (Click any card to pin curve crosshair) */}
      {analytics && analytics.scenarios.length === 3 ? (
        <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-[#1D222D] border-t border-[#1D222D] bg-[#0D1016] min-h-[53px]">
          {analytics.scenarios.map((sc) => (
            <button
              key={sc.id}
              type="button"
              onClick={() => {
                if (viewMode !== "curve") onChangeViewMode("curve");
                if (curve.length > 0) {
                  let best = 0;
                  let bestDist = Infinity;
                  curve.forEach((pt, idx) => {
                    const d = Math.abs(pt.price - sc.targetPrice);
                    if (d < bestDist) {
                      bestDist = d;
                      best = idx;
                    }
                  });
                  setPinnedIdx(best);
                }
              }}
              className="flex items-center justify-between gap-2 px-3.5 py-2 text-left transition-colors hover:bg-[#141822]"
            >
              <div className="min-w-0">
                <div className="text-[11px] font-medium text-[#D6DBE5]">
                  {sc.label}{" "}
                  <span className="font-num text-[#7A8394]">(${fmtPriceVal(sc.targetPrice)})</span>
                </div>
                {showPerpComparison && (
                  <div className="mt-0.5 font-num text-[10.5px] text-[#7A8394]">
                    10x perp:{" "}
                    <span className={sc.perpLiquidated || sc.perp10xPnlUsdc < 0 ? "text-[#FF5C70]" : "text-[#8E96A4]"}>
                      {sc.perpLiquidated ? "Liquidated" : fmtSignedUsd(sc.perp10xPnlUsdc, 0)}
                    </span>
                  </div>
                )}
              </div>
              <div className="text-right font-num shrink-0">
                <div
                  className={`text-[12px] font-semibold ${
                    sc.contourPnlUsdc >= 0 ? "text-[#2BD47D]" : "text-[#FF5C70]"
                  }`}
                >
                  {fmtSignedUsd(sc.contourPnlUsdc)}
                </div>
                <div className="text-[10px] text-[#7A8394]">
                  {fmtSignedPct(sc.contourRoiPct, 0)}
                </div>
              </div>
            </button>
          ))}
        </div>
      ) : (
        <div
          aria-hidden="true"
          className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-[#1D222D] border-t border-[#1D222D] bg-[#0D1016] min-h-[56px]"
        >
          <div className="px-3.5 py-2" />
          <div className="px-3.5 py-2" />
          <div className="px-3.5 py-2" />
        </div>
      )}

      {/* 6-Metric Institutional Greeks & Probability-of-Profit Strip */}
      {analytics ? (
        <div className="grid grid-cols-3 sm:grid-cols-6 divide-x divide-[#1D222D] border-t border-[#1D222D] bg-[#0B0D11] text-[11px] min-h-[45px]">
          <div className="px-3 py-1.5">
            <div className="text-[10.5px] text-[#7A8394]">Win prob.</div>
            <div className="font-num font-semibold text-[#F3F5F8]">
              {fmtPct(analytics.popExpiryPct, 1)}
            </div>
          </div>
          <div className="px-3 py-1.5">
            <div className="text-[10.5px] text-[#7A8394]">Pyth EV</div>
            <div
              className={`font-num font-semibold ${
                analytics.evUsdc >= 0 ? "text-[#2BD47D]" : "text-[#D6DBE5]"
              }`}
            >
              {fmtSignedUsd(analytics.evUsdc)}
            </div>
          </div>
          <div className="px-3 py-1.5">
            <div className="text-[10.5px] text-[#7A8394]">Delta (Δ/1%)</div>
            <div className="font-num font-semibold text-[#F3F5F8]">
              {fmtSignedUsd(analytics.netDeltaPerPct)}
            </div>
          </div>
          <div className="px-3 py-1.5">
            <div className="text-[10.5px] text-[#7A8394]">Gamma (Γ)</div>
            <div
              className={`font-num font-semibold ${
                analytics.netGamma >= 0 ? "text-[#2BD47D]" : "text-[#FF5C70]"
              }`}
            >
              {fmtSignedUsd(analytics.netGamma)}
            </div>
          </div>
          <div className="px-3 py-1.5">
            <div className="text-[10.5px] text-[#7A8394]">Theta (Θ/d)</div>
            <div
              className={`font-num font-semibold ${
                analytics.netThetaPerDay >= 0 ? "text-[#2BD47D]" : "text-[#FF5C70]"
              }`}
            >
              {fmtSignedUsd(analytics.netThetaPerDay)}
            </div>
          </div>
          <div className="px-3 py-1.5">
            <div className="text-[10.5px] text-[#7A8394]">10x wick liq</div>
            <div className="font-num font-semibold text-[#FF5C70]">
              {fmtPct(analytics.perpWickLiqProbPct, 0)}{" "}
              <span className="text-[#2BD47D]">vs 0%</span>
            </div>
          </div>
        </div>
      ) : (
        <div
          aria-hidden="true"
          className="grid grid-cols-3 sm:grid-cols-6 divide-x divide-[#1D222D] border-t border-[#1D222D] bg-[#0B0D11] min-h-[46px]"
        >
          <div className="px-3 py-1.5" />
          <div className="px-3 py-1.5" />
          <div className="px-3 py-1.5" />
          <div className="px-3 py-1.5" />
          <div className="px-3 py-1.5" />
          <div className="px-3 py-1.5" />
        </div>
      )}

      {/* Tactile Leg Allocation Bar (Normalized Dollar Share + WCAG AA Contrast) */}
      {strip ? (
        <div
          className={`grid divide-y sm:divide-y-0 sm:divide-x divide-[#1D222D] border-t border-[#1D222D] bg-[#0F1218] min-h-[89px] ${
            strip.legs.length === 3 ? "grid-cols-1 sm:grid-cols-3" : "grid-cols-2 lg:grid-cols-4"
          }`}
        >
          {strip.legs.map((leg) => {
            const alloc = allocations.find((a) => a.legIndex === leg.index) ?? {
              legIndex: leg.index,
              weight: 0,
              side: "yes" as const,
            };
            const outcome = solution?.bucketOutcomes[leg.index];
            const pnl = outcome?.netPnlUsdc ?? 0;
            const normPct = totalWeight > 0 && alloc.weight > 0 ? (alloc.weight / totalWeight) * 100 : 0;
            const legSpend =
              solution && normPct > 0 ? (solution.totalSpendUsdc * normPct) / 100 : 0;

            return (
              <div key={leg.index} className="flex flex-col justify-between p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate text-[12px] font-medium text-[#F3F5F8]">{leg.label}</div>
                    <div className="mt-0.5 flex items-center gap-2 font-num text-[11px]">
                      <span className="text-[#8E96A4]">{(leg.state.price * 100).toFixed(1)}%</span>
                      {legSpend > 0 && (
                        <span className="text-[#7A8394]">
                          ${legSpend.toFixed(1)} ({Math.round(normPct)}%)
                        </span>
                      )}
                      {solution && solution.orders.length > 0 && (
                        <span className={pnl >= 0 ? "text-[#2BD47D]" : "text-[#FF5C70]"}>
                          {pnl >= 0 ? `+$${pnl.toFixed(1)}` : `-$${Math.abs(pnl).toFixed(1)}`}
                        </span>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onChangeAllocation(leg.index, { side: alloc.side === "yes" ? "no" : "yes" })
                    }
                    className={`shrink-0 rounded-[4px] px-1.5 py-0.5 text-[10.5px] font-semibold transition-colors ${
                      alloc.side === "yes"
                        ? "bg-[#2BD47D]/15 text-[#2BD47D]"
                        : "bg-[#F0445A]/15 text-[#FF5C70]"
                    }`}
                  >
                    {alloc.side === "yes" ? "Yes" : "No"}
                  </button>
                </div>

                {/* Weight Selector Strip (WCAG AA 6.07:1 dark ink on Cobalt active fill) */}
                <div className="mt-2.5 grid grid-cols-4 gap-1">
                  {WEIGHT_STEPS.map((w) => {
                    const selected = alloc.weight === w;
                    return (
                      <button
                        key={w}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => onChangeAllocation(leg.index, { weight: w })}
                        className={`rounded-[4px] py-1 font-num text-[10.5px] transition-colors ${
                          selected
                            ? "bg-[#4C8DFF] font-semibold text-[#070D19]"
                            : "bg-[#161A23] text-[#8E96A4] hover:bg-[#1E2433] hover:text-[#F3F5F8]"
                        }`}
                      >
                        {w}%
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div
          aria-hidden="true"
          className="grid grid-cols-2 lg:grid-cols-4 divide-x divide-[#1D222D] border-t border-[#1D222D] bg-[#0F1218] min-h-[91px]"
        >
          <div className="p-3" />
          <div className="p-3" />
          <div className="p-3" />
          <div className="p-3" />
        </div>
      )}
    </div>
  );
}
