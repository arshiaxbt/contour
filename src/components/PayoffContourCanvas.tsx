import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Share2 } from "lucide-react";
import NumberFlow, { NumberFlowGroup, type Format } from "@number-flow/react";
import { capitalPhi, phi } from "@pm-amm/sdk/math";
import { useTheme } from "../context/ThemeContext";
import { doesLegResolveYesAtPrice, type ContourStrip, type StripLegDescriptor } from "../lib/contour-strips";
import { PYTH_DEVNET_FEEDS } from "../lib/constants";
import { clampNegZero, fmtSignedPct, fmtSignedUsd } from "../lib/number-format";
import {
  STRATEGY_PRESETS,
  computePayoffHeatmapGrid,
  solveEqualPayoutWeights,
  solveKellyEdgeWeights,
  type ContourSolution,
  type LegAllocationInput,
  type StrategyPresetId,
} from "../lib/payoff-solver";

export interface PayoffContourCanvasProps {
  strip: ContourStrip | null;
  solution: ContourSolution | null;
  preset: StrategyPresetId;
  onSelectPreset: (p: StrategyPresetId) => void;
  allocations: LegAllocationInput[];
  onChangeAllocation: (legIndex: number, patch: Partial<LegAllocationInput>) => void;
  onApplyAllocations?: (next: LegAllocationInput[]) => void;
  onOptimizeEqualize?: () => void;
  onOptimizeKelly?: () => void;
  stakeUsdc?: number;
  showPerpComparison: boolean;
  onTogglePerpComparison: () => void;
  spotPrice: number;
  viewMode: "curve" | "heatmap";
  onChangeViewMode: (m: "curve" | "heatmap") => void;
  onShareStrategy: () => void;
  onOpenShareCard?: () => void;
}

const PRESET_ORDER: Array<{ id: StrategyPresetId; label: string; keycap: string }> = [
  { id: "straddle", label: "Straddle", keycap: "1" },
  { id: "condor", label: "Condor", keycap: "2" },
  { id: "bull_turbo", label: "Bull", keycap: "3" },
  { id: "crash_shield", label: "Shield", keycap: "4" },
  { id: "custom", label: "Custom", keycap: "5" },
];

const VIEW_MODE_ORDER: ReadonlyArray<"curve" | "heatmap"> = ["curve", "heatmap"];

const W = 760;
const H = 166;
const padL = 52;
const padR = 16;
const padT = 14;
const padB = 22;
const plotW = W - padL - padR; // 692
const plotH = H - padT - padB; // 130
const baseY = H - padB; // 144
const BELL_MAX_H = plotH * 0.62;
const PILLAR_MAX_H = 40;
const SNAP_POINTS = [0, 25, 50, 75, 100];
const SECONDS_PER_YEAR = 365.25 * 86400;

const PRICE_FORMATTERS: Record<number, Intl.NumberFormat> = {
  0: new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }),
  2: new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
};

const INT_FORMAT: Format = {
  maximumFractionDigits: 0,
};

const DEC1_FORMAT: Format = {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
};

const LEG_PNL_FORMAT: Format = {
  style: "currency",
  currency: "USD",
  signDisplay: "exceptZero",
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
};

const SIGNED_USD_FORMAT: Format = {
  style: "currency",
  currency: "USD",
  signDisplay: "exceptZero",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
};

const FLOW_TRANSFORM_TIMING: EffectTiming = {
  duration: 140,
  easing: "cubic-bezier(0.23, 1, 0.32, 1)",
};

const FLOW_OPACITY_TIMING: EffectTiming = {
  duration: 95,
  easing: "ease-out",
};

function safeFlowNum(value: number | null | undefined, eps = 0.005): number {
  if (value == null || !Number.isFinite(value)) return 0;
  const cleaned = clampNegZero(value, eps);
  return Number.isFinite(cleaned) ? cleaned : 0;
}

function snapWeight(raw: number, disableSnap: boolean, snapRadius = 3): number {
  const clamped = Math.max(0, Math.min(100, Math.round(raw)));
  if (disableSnap) return clamped;
  for (let i = 0; i < SNAP_POINTS.length; i++) {
    if (Math.abs(clamped - SNAP_POINTS[i]) <= snapRadius) return SNAP_POINTS[i];
  }
  return clamped;
}

function fmtDurationShort(secs: number): string {
  if (secs <= 0) return "Expiry";
  const d = Math.floor(secs / 86400);
  const h = Math.floor((secs % 86400) / 3600);
  if (d > 0) return `-${d}d ${h}h`;
  const m = Math.floor((secs % 3600) / 60);
  return h > 0 ? `-${h}h ${m}m` : `-${m}m`;
}

function formatCompactSliderZone(leg: StripLegDescriptor, strip: ContourStrip): string {
  if (leg.rule.op === "categorical") {
    return leg.shortLabel || leg.label;
  }

  const asset = strip.asset;
  const fmtSingle = (raw: number): string => {
    const n = clampNegZero(raw, 1e-6);
    if (asset === "BTC") {
      const k = Math.round((n / 1000) * 10) / 10;
      return `$${Number.isInteger(k) ? k.toFixed(0) : k.toFixed(1)}k`;
    }
    if (asset === "ETH" || n >= 100) {
      return `$${Math.round(n).toLocaleString("en-US")}`;
    }
    return Number.isInteger(n) ? `$${n.toFixed(0)}` : `$${n.toFixed(2)}`;
  };

  if (leg.rule.op === "lt" && leg.rule.high != null) {
    return `<${fmtSingle(leg.rule.high)}`;
  }
  if (leg.rule.op === "gt" && leg.rule.low != null) {
    return `>${fmtSingle(leg.rule.low)}`;
  }
  if (leg.rule.op === "range" && leg.rule.low != null && leg.rule.high != null) {
    const lo = clampNegZero(leg.rule.low, 1e-6);
    const hi = clampNegZero(leg.rule.high, 1e-6);
    if (asset === "BTC") {
      const kLo = Math.round(lo / 1000);
      const kHi = Math.round(hi / 1000);
      if (kLo !== kHi) return `$${kLo}k–$${kHi}k`;
      return `${fmtSingle(lo)}–${fmtSingle(hi)}`;
    }
    if (asset === "ETH" || hi >= 100) {
      return `$${Math.round(lo).toLocaleString("en-US")}–${Math.round(hi).toLocaleString("en-US")}`;
    }
    const rLo = Math.round(lo);
    const rHi = Math.round(hi);
    if (rLo !== rHi && hi - lo >= 1.2) {
      return `$${rLo}–$${rHi}`;
    }
    return `$${lo.toFixed(1)}–$${hi.toFixed(1)}`;
  }

  return leg.shortLabel || leg.label;
}

function heatCellRgb(
  pnl: number,
  maxPos: number,
  maxNeg: number,
  isDark = false,
): [number, number, number] {
  if (isDark) {
    const baseR = 22;
    const baseG = 29;
    const baseB = 23;
    if (Math.abs(pnl) < 0.05) return [baseR, baseG, baseB];
    if (pnl > 0) {
      const t = Math.pow(Math.min(1, pnl / Math.max(maxPos, 1)), 0.72);
      // Interpolate Forest-Obsidian (#161D17) -> Deep Emerald (#226630) -> Wise Lime (#9FE870)
      if (t <= 0.55) {
        const k = t / 0.55;
        return [
          Math.round(baseR + (34 - baseR) * k),
          Math.round(baseG + (102 - baseG) * k),
          Math.round(baseB + (48 - baseB) * k),
        ];
      }
      const k = (t - 0.55) / 0.45;
      return [
        Math.round(34 + (159 - 34) * k * 0.9),
        Math.round(102 + (232 - 102) * k * 0.9),
        Math.round(48 + (112 - 48) * k * 0.9),
      ];
    }
    const t = Math.pow(Math.min(1, Math.abs(pnl) / Math.max(Math.abs(maxNeg), 1)), 0.8);
    return [
      Math.round(baseR + (188 - baseR) * t * 0.85),
      Math.round(baseG + (54 - baseG) * t * 0.85),
      Math.round(baseB + (66 - baseB) * t * 0.85),
    ];
  }

  const baseR = 243;
  const baseG = 245;
  const baseB = 241;
  if (Math.abs(pnl) < 0.05) return [baseR, baseG, baseB];
  if (pnl > 0) {
    const t = Math.pow(Math.min(1, pnl / Math.max(maxPos, 1)), 0.72);
    // Interpolate Whisper Sage (#F3F5F1) -> Wise Lime (#9FE870) -> Deep Emerald (#1F7A34)
    if (t <= 0.55) {
      const k = t / 0.55;
      return [
        Math.round(baseR + (159 - baseR) * k),
        Math.round(baseG + (232 - baseG) * k),
        Math.round(baseB + (112 - baseB) * k),
      ];
    }
    const k = (t - 0.55) / 0.45;
    return [
      Math.round(159 + (31 - 159) * k * 0.82),
      Math.round(232 + (122 - 232) * k * 0.82),
      Math.round(112 + (52 - 112) * k * 0.82),
    ];
  }
  const t = Math.pow(Math.min(1, Math.abs(pnl) / Math.max(Math.abs(maxNeg), 1)), 0.8);
  return [
    Math.round(baseR + (217 - baseR) * t * 0.78),
    Math.round(baseG + (56 - baseG) * t * 0.78),
    Math.round(baseB + (67 - baseB) * t * 0.78),
  ];
}

function repulse1D(rawPositions: number[], minPos: number, maxPos: number, minGap: number): number[] {
  const n = rawPositions.length;
  if (n === 0) return [];
  const indexed = rawPositions.map((pos, idx) => ({
    pos: Math.max(minPos, Math.min(maxPos, pos)),
    idx,
  }));
  indexed.sort((a, b) => a.pos - b.pos);

  const effectiveGap = Math.min(minGap, (maxPos - minPos) / Math.max(n - 1, 1));
  for (let i = 1; i < n; i++) {
    indexed[i].pos = Math.max(indexed[i].pos, indexed[i - 1].pos + effectiveGap);
  }
  if (indexed[n - 1].pos > maxPos) {
    indexed[n - 1].pos = maxPos;
    for (let i = n - 2; i >= 0; i--) {
      indexed[i].pos = Math.min(indexed[i].pos, indexed[i + 1].pos - effectiveGap);
    }
  }
  if (indexed[0].pos < minPos) {
    indexed[0].pos = minPos;
    for (let i = 1; i < n; i++) {
      indexed[i].pos = Math.max(indexed[i].pos, indexed[i - 1].pos + effectiveGap);
    }
  }

  const result = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    result[indexed[i].idx] = indexed[i].pos;
  }
  return result;
}

interface BandPillarGeometry {
  leg: StripLegDescriptor;
  xLeft: number;
  width: number;
  center: number;
  anchorX: number | null;
  repPrice: number;
}

interface PillarDragState {
  pointerId: number;
  legIndex: number;
  startY: number;
  startWeight: number;
  repPrice: number;
  moved: boolean;
  lastWeight: number;
}

interface SliderDragState {
  pointerId: number;
  legIndex: number;
  startX: number;
  rectLeft: number;
  rectWidth: number;
  moved: boolean;
  lastWeight: number;
}

export function PayoffContourCanvas({
  strip,
  solution,
  preset,
  onSelectPreset,
  allocations,
  onChangeAllocation,
  onApplyAllocations,
  onOptimizeEqualize,
  onOptimizeKelly,
  stakeUsdc,
  showPerpComparison,
  onTogglePerpComparison,
  spotPrice,
  viewMode,
  onChangeViewMode,
  onShareStrategy,
  onOpenShareCard,
}: PayoffContourCanvasProps) {
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === "dark";
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const pdfCobaltGradId = `pdf-cobalt-${uid}`;
  const pdfJadeGradId = `pdf-jade-${uid}`;
  const profitClipId = `profit-clip-${uid}`;
  const pillarJadeGradId = `pillar-jade-${uid}`;
  const pillarCrimsonGradId = `pillar-crimson-${uid}`;
  const presetPanelId = `preset-panel-${uid}`;
  const curveTabId = `view-tab-curve-${uid}`;
  const heatmapTabId = `view-tab-heatmap-${uid}`;
  const curvePanelId = `view-panel-curve-${uid}`;
  const heatmapPanelId = `view-panel-heatmap-${uid}`;

  const rootRef = useRef<HTMLDivElement>(null);
  const presetTabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const viewTabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const svgRef = useRef<SVGSVGElement>(null);
  const heatmapCanvasRef = useRef<HTMLCanvasElement>(null);
  const crosshairGroupRef = useRef<SVGGElement>(null);
  const crosshairLineRef = useRef<SVGLineElement>(null);
  const crosshairBellDotRef = useRef<SVGCircleElement>(null);
  const crosshairMtmDotRef = useRef<SVGCircleElement>(null);
  const crosshairDotRef = useRef<SVGCircleElement>(null);

  const restingBarRef = useRef<HTMLDivElement>(null);
  const readoutRef = useRef<HTMLDivElement>(null);
  const readoutPriceRef = useRef<HTMLSpanElement>(null);
  const readoutProbRef = useRef<HTMLSpanElement>(null);
  const readoutEarlyRef = useRef<HTMLSpanElement>(null);
  const readoutExpiryRef = useRef<HTMLSpanElement>(null);
  const readoutPerpRef = useRef<HTMLSpanElement>(null);

  const rectCacheRef = useRef<DOMRect | null>(null);
  const rafIdRef = useRef<number>(0);
  const dragRafRef = useRef<number>(0);
  const rollTimerRef = useRef<number>(0);
  const pillarDragRef = useRef<PillarDragState | null>(null);
  const sliderDragRef = useRef<SliderDragState | null>(null);

  const [pinnedNorm, setPinnedNorm] = useState<number | null>(null);
  const [pinnedScenarioId, setPinnedScenarioId] = useState<"down" | "flat" | "up" | null>(null);
  const [sliderDraggingIdx, setSliderDraggingIdx] = useState<number | null>(null);
  const [animateNumbers, setAnimateNumbers] = useState(false);
  const [heatmapHover, setHeatmapHover] = useState<{
    price: number;
    remSecs: number;
    earlyPnl: number;
    expiryPnl: number;
    xPct: number;
    yPct: number;
  } | null>(null);

  const cancelDiscreteRoll = useCallback(() => {
    if (rollTimerRef.current) {
      window.clearTimeout(rollTimerRef.current);
      rollTimerRef.current = 0;
    }
    setAnimateNumbers(false);
  }, []);

  const triggerDiscreteRoll = useCallback(() => {
    if (pillarDragRef.current || sliderDragRef.current) return;
    if (rollTimerRef.current) {
      window.clearTimeout(rollTimerRef.current);
    }
    setAnimateNumbers(true);
    rollTimerRef.current = window.setTimeout(() => {
      rollTimerRef.current = 0;
      setAnimateNumbers(false);
    }, 320);
  }, []);

  // Ensure keyboard shortcuts (1-5, etc.) always run with 0ms number transitions
  useEffect(() => {
    const onGlobalKeyDown = () => {
      if (rollTimerRef.current) {
        window.clearTimeout(rollTimerRef.current);
        rollTimerRef.current = 0;
        setAnimateNumbers(false);
      }
    };
    window.addEventListener("keydown", onGlobalKeyDown, { capture: true });
    return () => window.removeEventListener("keydown", onGlobalKeyDown, { capture: true });
  }, []);

  const curve = solution?.curve ?? [];
  const dec = strip ? PYTH_DEVNET_FEEDS[strip.asset].decimals : 2;
  const fmtPriceVal = useCallback(
    (p: number) => (PRICE_FORMATTERS[dec] ?? PRICE_FORMATTERS[2]).format(clampNegZero(p, 1e-6)),
    [dec],
  );

  // Exact-step terminal payoff geometry, breakeven crossings, and profitable clip intervals
  const {
    minP,
    maxP,
    minY,
    maxY,
    zeroY,
    inDomainThresholds,
    thresholdGuides,
    contourPath,
    mtmNowPath,
    mtmHalfPath,
    perpPath,
    profitAreaPath,
    lossAreaPath,
    profitClipRects,
    breakevenXs,
    liqPoint,
  } = useMemo(() => {
    if (curve.length === 0) {
      return {
        minP: 50,
        maxP: 70,
        minY: -25,
        maxY: 40,
        zeroY: padT + plotH * 0.6,
        inDomainThresholds: [] as number[],
        thresholdGuides: [] as Array<{ th: number; x: number; labelX: number }>,
        contourPath: "",
        mtmNowPath: "",
        mtmHalfPath: "",
        perpPath: "",
        profitAreaPath: "",
        lossAreaPath: "",
        profitClipRects: [] as Array<{ x: number; width: number }>,
        breakevenXs: [] as number[],
        liqPoint: undefined,
      };
    }

    const loP = curve[0].price;
    const hiP = curve[curve.length - 1].price;
    const spanP = Math.max(hiP - loP, 1e-6);

    const evalTerminalAt = (price: number): number => {
      if (!strip || !solution) return 0;
      let payout = 0;
      for (let i = 0; i < solution.orders.length; i++) {
        const ord = solution.orders[i];
        const yesWins = doesLegResolveYesAtPrice(ord.leg, price, strip);
        if ((ord.side === "yes") === yesWins) payout += ord.expectedTokens;
      }
      return payout - solution.totalSpendUsdc;
    };

    // Collect and deduplicate all strip & leg strike discontinuities inside (loP, hiP)
    const rawCuts: number[] = [];
    if (strip) {
      for (const th of strip.thresholds) {
        if (Number.isFinite(th) && th > loP + spanP * 1e-5 && th < hiP - spanP * 1e-5) {
          rawCuts.push(th);
        }
      }
      for (const leg of strip.legs) {
        if (
          leg.rule.low != null &&
          Number.isFinite(leg.rule.low) &&
          leg.rule.low > loP + spanP * 1e-5 &&
          leg.rule.low < hiP - spanP * 1e-5
        ) {
          rawCuts.push(leg.rule.low);
        }
        if (
          leg.rule.high != null &&
          Number.isFinite(leg.rule.high) &&
          leg.rule.high > loP + spanP * 1e-5 &&
          leg.rule.high < hiP - spanP * 1e-5
        ) {
          rawCuts.push(leg.rule.high);
        }
      }
    }
    rawCuts.sort((a, b) => a - b);
    const cuts: number[] = [];
    for (const c of rawCuts) {
      if (cuts.length === 0 || Math.abs(c - cuts[cuts.length - 1]) > spanP * 1e-5) {
        cuts.push(c);
      }
    }

    // Build exact left/right threshold limit points (K_j +- eps) for razor-sharp digital steps
    const partition = [loP, ...cuts, hiP];
    let minGap = spanP;
    for (let i = 1; i < partition.length; i++) {
      minGap = Math.min(minGap, partition[i] - partition[i - 1]);
    }
    const eps = Math.min(spanP * 1e-4, minGap * 0.25);

    const stepPts: Array<{ price: number; pnl: number }> = [{ price: loP, pnl: evalTerminalAt(loP) }];
    for (const k of cuts) {
      stepPts.push({ price: k - eps, pnl: evalTerminalAt(k - eps) });
      stepPts.push({ price: k + eps, pnl: evalTerminalAt(k + eps) });
    }
    stepPts.push({ price: hiP, pnl: evalTerminalAt(hiP) });

    const vals = [
      ...curve.flatMap((c) => [c.contourPnlUsdc, c.mtmNowPnlUsdc, c.mtmHalfwayPnlUsdc]),
      ...stepPts.map((s) => s.pnl),
    ];
    const rawMin = Math.min(...vals, -(solution?.totalSpendUsdc ?? 25), -10);
    const rawMax = Math.max(...vals, (solution?.totalSpendUsdc ?? 25) * 0.9, 15);
    const loY = rawMin * 1.1;
    const hiY = rawMax * 1.12;

    const xAt = (price: number) => padL + ((price - loP) / spanP) * plotW;
    const yAt = (pnl: number) => padT + plotH * (1 - (pnl - loY) / Math.max(hiY - loY, 1));
    const zY = yAt(0);

    const cPath = stepPts
      .map((pt, i) => `${i === 0 ? "M" : "L"} ${xAt(pt.price).toFixed(1)} ${yAt(pt.pnl).toFixed(1)}`)
      .join(" ");
    const nowPath = curve
      .map((pt, i) => `${i === 0 ? "M" : "L"} ${xAt(pt.price).toFixed(1)} ${yAt(pt.mtmNowPnlUsdc).toFixed(1)}`)
      .join(" ");
    const halfPath = curve
      .map(
        (pt, i) => `${i === 0 ? "M" : "L"} ${xAt(pt.price).toFixed(1)} ${yAt(pt.mtmHalfwayPnlUsdc).toFixed(1)}`,
      )
      .join(" ");
    const pPath = curve
      .map((pt, i) => `${i === 0 ? "M" : "L"} ${xAt(pt.price).toFixed(1)} ${yAt(pt.perp10xPnlUsdc).toFixed(1)}`)
      .join(" ");

    const x0 = xAt(loP).toFixed(1);
    const xN = xAt(hiP).toFixed(1);
    const zYStr = zY.toFixed(1);
    const winArea =
      `M ${x0} ${zYStr} ` +
      stepPts.map((pt) => `L ${xAt(pt.price).toFixed(1)} ${yAt(Math.max(pt.pnl, 0)).toFixed(1)}`).join(" ") +
      ` L ${xN} ${zYStr} Z`;
    const loseArea =
      `M ${x0} ${zYStr} ` +
      stepPts.map((pt) => `L ${xAt(pt.price).toFixed(1)} ${yAt(Math.min(pt.pnl, 0)).toFixed(1)}`).join(" ") +
      ` L ${xN} ${zYStr} Z`;

    // Contiguous profitable terminal intervals (PnL > 0.005) & exact breakeven X crossings
    const clipRects: Array<{ x: number; width: number }> = [];
    const beXs: number[] = [];
    const hasActiveOrders = Boolean(solution && solution.orders.length > 0 && solution.totalSpendUsdc > 0);

    if (hasActiveOrders) {
      let openStart: number | null = null;
      const segPnls: number[] = [];
      for (let i = 0; i < partition.length - 1; i++) {
        const segLo = partition[i];
        const segHi = partition[i + 1];
        const midPnl = evalTerminalAt(0.5 * (segLo + segHi));
        segPnls.push(midPnl);
        if (midPnl > 0.005) {
          if (openStart == null) openStart = segLo;
        } else if (openStart != null) {
          const rx0 = xAt(openStart);
          const rx1 = xAt(segLo);
          if (rx1 - rx0 > 0.5) clipRects.push({ x: rx0, width: rx1 - rx0 });
          openStart = null;
        }
      }
      if (openStart != null) {
        const rx0 = xAt(openStart);
        const rx1 = xAt(hiP);
        if (rx1 - rx0 > 0.5) clipRects.push({ x: rx0, width: rx1 - rx0 });
      }

      for (let i = 0; i < cuts.length; i++) {
        const leftPnl = segPnls[i];
        const rightPnl = segPnls[i + 1];
        if ((leftPnl <= 0.005 && rightPnl > 0.005) || (leftPnl > 0.005 && rightPnl <= 0.005)) {
          beXs.push(xAt(cuts[i]));
        }
      }
      if (beXs.length === 0 && solution?.analytics.breakevenPrices.length) {
        for (const be of solution.analytics.breakevenPrices.slice(0, 3)) {
          if (be > loP && be < hiP) beXs.push(xAt(be));
        }
      }
    }

    // Threshold guidelines with 1D non-overlapping X-axis label positions
    const visibleThs = (strip?.thresholds ?? []).filter((th) => {
      const tx = xAt(th);
      return tx >= padL + 10 && tx <= W - padR - 10;
    });
    const rawThXs = visibleThs.map((th) => xAt(th));
    const repulsedThXs = repulse1D(rawThXs, padL + 26, W - padR - 26, 48);
    const guides = visibleThs.map((th, idx) => ({
      th,
      x: rawThXs[idx],
      labelX: repulsedThXs[idx],
    }));

    return {
      minP: loP,
      maxP: hiP,
      minY: loY,
      maxY: hiY,
      zeroY: zY,
      inDomainThresholds: cuts,
      thresholdGuides: guides,
      contourPath: cPath,
      mtmNowPath: nowPath,
      mtmHalfPath: halfPath,
      perpPath: pPath,
      profitAreaPath: winArea,
      lossAreaPath: loseArea,
      profitClipRects: clipRects,
      breakevenXs: beXs.slice(0, 4),
      liqPoint: curve.find((pt) => pt.perpLiquidated),
    };
  }, [curve, strip, solution]);

  const xOf = useCallback(
    (price: number) => padL + ((price - minP) / Math.max(maxP - minP, 1e-6)) * plotW,
    [minP, maxP],
  );
  const yOf = useCallback(
    (pnl: number) => padT + plotH * (1 - (pnl - minY) / Math.max(maxY - minY, 1)),
    [minY, maxY],
  );

  // Dual-layer Pyth Log-Normal Terminal PDF Bell + Discrete pm-AMM Implied Band Histogram
  const pdfBackdrop = useMemo(() => {
    if (!strip || curve.length === 0 || maxP <= minP) return null;
    const spot0 = Math.max(1e-6, spotPrice > 0 ? spotPrice : strip.anchorPrice);
    const sigma = Math.max(0.05, solution?.impliedVol ?? 0.72);
    const nowSecs = Math.floor(Date.now() / 1000);
    const tau = Math.max(strip.endTs - nowSecs, 300) / SECONDS_PER_YEAR;
    const sTau = Math.max(sigma * Math.sqrt(tau), 0.015);
    const drift = 0.5 * sigma * sigma * tau;

    const zAt = (s: number) => (Math.log(Math.max(s, 1e-6) / spot0) + drift) / sTau;
    const pdfAt = (s: number) => {
      const safeS = Math.max(s, 1e-6);
      return phi(zAt(safeS)) / (safeS * sTau);
    };

    const sMode = Math.max(minP, Math.min(maxP, spot0 * Math.exp(-drift - sTau * sTau)));
    let maxSamplePdf = pdfAt(sMode);
    const samples: Array<{ s: number; f: number }> = [];
    const N_BELL = 100;
    for (let k = 0; k <= N_BELL; k++) {
      const s = minP + ((maxP - minP) * k) / N_BELL;
      const f = pdfAt(s);
      if (f > maxSamplePdf) maxSamplePdf = f;
      samples.push({ s, f });
    }
    const fMax = Math.max(maxSamplePdf, 1e-12);

    const bellYAt = (s: number) => baseY - BELL_MAX_H * Math.min(1.04, pdfAt(s) / fMax);

    const lineCoords = samples.map((pt, idx) => {
      const bx = (padL + (idx / N_BELL) * plotW).toFixed(1);
      const by = (baseY - BELL_MAX_H * Math.min(1.04, pt.f / fMax)).toFixed(1);
      return `${idx === 0 ? "M" : "L"} ${bx} ${by}`;
    });
    const bellLinePath = lineCoords.join(" ");
    const bellAreaPath =
      `M ${padL.toFixed(1)} ${baseY.toFixed(1)} ` +
      samples
        .map((pt, idx) => {
          const bx = (padL + (idx / N_BELL) * plotW).toFixed(1);
          const by = (baseY - BELL_MAX_H * Math.min(1.04, pt.f / fMax)).toFixed(1);
          return `L ${bx} ${by}`;
        })
        .join(" ") +
      ` L ${(padL + plotW).toFixed(1)} ${baseY.toFixed(1)} Z`;

    // +-1 sigma expected-move bounds
    const sMinus1 = spot0 * Math.exp(-drift - sTau);
    const sPlus1 = spot0 * Math.exp(-drift + sTau);
    const sigmaTicks: Array<{ x: number; yTop: number }> = [];
    for (const sSig of [sMinus1, sPlus1]) {
      if (sSig > minP && sSig < maxP) {
        const sx = padL + ((sSig - minP) / (maxP - minP)) * plotW;
        if (sx >= padL + 10 && sx <= W - padR - 10) {
          sigmaTicks.push({ x: sx, yTop: bellYAt(sSig) });
        }
      }
    }

    // Discrete pm-AMM implied band density columns on the exact same fMax scale
    const bounds = [minP, ...inDomainThresholds, maxP];
    const m = inDomainThresholds.length;
    const bandProbs: number[] = [];

    if (strip.kind === "exhaustive_group") {
      const sumPrices = Math.max(
        strip.legs.reduce((acc, l) => acc + Math.max(0, l.state.price), 0),
        1e-6,
      );
      for (let b = 0; b < bounds.length - 1; b++) {
        const mid = 0.5 * (bounds[b] + bounds[b + 1]);
        const winLeg = strip.legs.find((l) => doesLegResolveYesAtPrice(l, mid, strip)) ?? strip.legs[b];
        bandProbs.push(winLeg ? Math.max(0, winLeg.state.price) / sumPrices : 1 / Math.max(bounds.length - 1, 1));
      }
    } else {
      // Implied monotone CDF F_amm(K_b) across strike_ladder pools
      const rawCdfAtCut = inDomainThresholds.map((k) => {
        const matching = strip.legs.filter(
          (l) =>
            (l.rule.op === "lt" && l.rule.high != null && Math.abs(l.rule.high - k) <= 1e-4 * (maxP - minP)) ||
            (l.rule.op === "gt" && l.rule.low != null && Math.abs(l.rule.low - k) <= 1e-4 * (maxP - minP)),
        );
        if (matching.length === 0) return capitalPhi(zAt(k));
        const vals = matching.map((l) => (l.rule.op === "lt" ? l.state.price : 1 - l.state.price));
        return vals.reduce((a, b) => a + b, 0) / vals.length;
      });

      const cdfNodes = new Array<number>(m + 2);
      cdfNodes[0] = 0;
      cdfNodes[m + 1] = 1;
      for (let j = 1; j <= m; j++) {
        const prev = cdfNodes[j - 1];
        const maxAllowed = 1 - (m - j + 1) * 0.01;
        cdfNodes[j] = Math.max(prev + 0.01, Math.min(maxAllowed, rawCdfAtCut[j - 1]));
      }
      for (let b = 0; b <= m; b++) {
        bandProbs.push(Math.max(0.01, cdfNodes[b + 1] - cdfNodes[b]));
      }
    }

    const histColumns: Array<{ x: number; width: number; yTop: number; height: number }> = [];
    for (let b = 0; b < bounds.length - 1; b++) {
      const pLo = bounds[b];
      const pHi = bounds[b + 1];
      const dp = Math.max(pHi - pLo, 1e-6);
      const density = (bandProbs[b] ?? 0) / dp;
      const colH = Math.min(0.66 * plotH, BELL_MAX_H * (density / fMax));
      const x0 = padL + ((pLo - minP) / (maxP - minP)) * plotW;
      const x1 = padL + ((pHi - minP) / (maxP - minP)) * plotW;
      const wCol = Math.max(2, x1 - x0 - 2);
      histColumns.push({
        x: x0 + 1,
        width: wCol,
        yTop: baseY - colH,
        height: Math.max(0, colH),
      });
    }

    return {
      spot0,
      zAt,
      bellYAt,
      bellLinePath,
      bellAreaPath,
      sigmaTicks,
      histColumns,
    };
  }, [strip, curve.length, minP, maxP, spotPrice, solution?.impliedVol, inDomainThresholds]);

  // Universal non-overlapping on-canvas Band Pillar & Grip Handle geometry
  const bandPillars = useMemo<BandPillarGeometry[]>(() => {
    if (!strip || curve.length === 0 || maxP <= minP) return [];
    const n = strip.legs.length;
    const spanP = Math.max(maxP - minP, 1e-6);
    const xAt = (p: number) => padL + ((p - minP) / spanP) * plotW;

    if (strip.kind === "exhaustive_group" && strip.thresholds.length === n - 1) {
      const rawBounds = [minP, ...strip.thresholds.map((t) => Math.max(minP, Math.min(maxP, t))), maxP];
      const rawCenters = strip.legs.map((_, i) => 0.5 * (xAt(rawBounds[i]) + xAt(rawBounds[i + 1])));
      const safeCenters = repulse1D(rawCenters, padL + 22, W - padR - 22, 40);

      return strip.legs.map((leg, i) => {
        const xLo = xAt(rawBounds[i]) + 2;
        const xHi = xAt(rawBounds[i + 1]) - 2;
        const width = Math.max(18, xHi - xLo);
        const center = safeCenters[i];
        const xLeft = xHi - xLo >= 18 ? xLo : center - width / 2;
        return {
          leg,
          xLeft,
          width,
          center,
          anchorX: null,
          repPrice: 0.5 * (rawBounds[i] + rawBounds[i + 1]),
        };
      });
    }

    // strike_ladder (or general independent leg rules) with 1D repulsion minSpacing = 40
    const strikes = strip.legs.map(
      (leg, i) =>
        leg.rule.high ??
        leg.rule.low ??
        strip.thresholds[i] ??
        minP + ((i + 0.5) / Math.max(n, 1)) * spanP,
    );
    const rawCenters = strip.legs.map((leg, i) => {
      const kx = xAt(strikes[i]);
      const offset = leg.rule.op === "lt" ? -16 : leg.rule.op === "gt" ? 16 : 0;
      return Math.max(padL + 22, Math.min(W - padR - 22, kx + offset));
    });
    const centers = repulse1D(rawCenters, padL + 22, W - padR - 22, 40);

    return strip.legs.map((leg, i) => {
      const k = strikes[i];
      const kx = Math.max(padL + 4, Math.min(W - padR - 4, xAt(k)));
      const repPrice =
        leg.rule.op === "lt"
          ? 0.5 * (minP + Math.min(maxP, k))
          : leg.rule.op === "gt"
            ? 0.5 * (Math.max(minP, k) + maxP)
            : leg.rule.low != null && leg.rule.high != null
              ? 0.5 * (leg.rule.low + leg.rule.high)
              : k;
      return {
        leg,
        xLeft: centers[i] - 17,
        width: 34,
        center: centers[i],
        anchorX: kx,
        repPrice,
      };
    });
  }, [strip, curve.length, minP, maxP]);

  // O(1) continuous evaluator for 120fps pointer scrubbing (0 React re-renders)
  const evalAtCursorPrice = useMemo(() => {
    const orders = solution?.orders ?? [];
    const spend = solution?.totalSpendUsdc ?? 0;
    const perpDir = preset !== "custom" ? STRATEGY_PRESETS[preset].perpDirection : "long";
    const refSpot = spotPrice > 0 ? spotPrice : (strip?.anchorPrice ?? 100);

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
      const exactIdx = Math.max(0, Math.min(curve.length - 1, norm * Math.max(curve.length - 1, 0)));
      const i0 = Math.floor(exactIdx);
      const i1 = Math.min(curve.length - 1, i0 + 1);
      const frac = exactIdx - i0;
      const mtmNowPnl =
        curve.length > 0
          ? curve[i0].mtmNowPnlUsdc * (1 - frac) + curve[i1].mtmNowPnlUsdc * frac
          : contourPnl;

      const pctFromSpot = refSpot > 0 ? ((price - refSpot) / refSpot) * 100 : 0;
      const signedMove =
        refSpot > 0
          ? perpDir === "long"
            ? (price - refSpot) / refSpot
            : (refSpot - price) / refSpot
          : 0;
      const perpLiquidated = signedMove <= -0.092;
      const perp10xPnl = perpLiquidated ? -spend : spend * 10 * signedMove;

      const aboveSpot = price >= refSpot;
      const tailProbPct = pdfBackdrop
        ? (aboveSpot ? 1 - capitalPhi(pdfBackdrop.zAt(price)) : capitalPhi(pdfBackdrop.zAt(price))) * 100
        : 50;
      const bellY = pdfBackdrop ? pdfBackdrop.bellYAt(price) : baseY;

      return {
        price,
        pctFromSpot,
        contourPnl,
        mtmNowPnl,
        perp10xPnl,
        perpLiquidated,
        spend,
        aboveSpot,
        tailProbPct,
        bellY,
      };
    };
  }, [solution?.orders, solution?.totalSpendUsdc, strip, spotPrice, preset, curve, pdfBackdrop]);

  const applyCrosshairAtNorm = useCallback(
    (norm: number, showLiveReadout = true) => {
      if (curve.length === 0) return;
      const clamped = Math.max(0, Math.min(1, norm));
      const cursorPrice = minP + clamped * (maxP - minP);
      const pt = evalAtCursorPrice(cursorPrice, clamped);
      const cx = (padL + clamped * plotW).toFixed(1);
      const cy = yOf(pt.contourPnl).toFixed(1);
      const cyMtm = yOf(pt.mtmNowPnl).toFixed(1);
      const cyBell = pt.bellY.toFixed(1);

      if (crosshairGroupRef.current) crosshairGroupRef.current.style.display = "";
      crosshairLineRef.current?.setAttribute("x1", cx);
      crosshairLineRef.current?.setAttribute("x2", cx);
      crosshairBellDotRef.current?.setAttribute("cx", cx);
      crosshairBellDotRef.current?.setAttribute("cy", cyBell);
      crosshairBellDotRef.current?.setAttribute(
        "fill",
        pt.contourPnl > 0.005
          ? isDark
            ? "#9FE870"
            : "#1F7A34"
          : isDark
            ? "#8AB4FF"
            : "#1D4ED8",
      );
      crosshairMtmDotRef.current?.setAttribute("cx", cx);
      crosshairMtmDotRef.current?.setAttribute("cy", cyMtm);
      crosshairDotRef.current?.setAttribute("cx", cx);
      crosshairDotRef.current?.setAttribute("cy", cy);
      crosshairDotRef.current?.setAttribute(
        "fill",
        pt.contourPnl >= 0 ? (isDark ? "#9FE870" : "#1F7A34") : isDark ? "#FF8E96" : "#A72027",
      );

      if (showLiveReadout) {
        if (restingBarRef.current) restingBarRef.current.style.display = "none";
        if (readoutRef.current) readoutRef.current.style.display = "flex";
        if (readoutPriceRef.current) {
          readoutPriceRef.current.textContent = `At $${fmtPriceVal(pt.price)} (${fmtSignedPct(pt.pctFromSpot)})`;
        }
        if (readoutProbRef.current) {
          const cleanProb = Math.max(0.1, Math.min(99.9, clampNegZero(pt.tailProbPct, 0.05)));
          readoutProbRef.current.textContent = `Prob(${pt.aboveSpot ? ">S" : "<S"}) ${cleanProb.toFixed(1)}%`;
        }
        if (readoutEarlyRef.current) {
          readoutEarlyRef.current.textContent = `Early exit ${fmtSignedUsd(pt.mtmNowPnl)}`;
          readoutEarlyRef.current.style.color =
            pt.mtmNowPnl >= 0 ? (isDark ? "#7CE8A8" : "#054D28") : isDark ? "#FF8E96" : "#A72027";
        }
        if (readoutExpiryRef.current) {
          readoutExpiryRef.current.textContent = `Expiry ${fmtSignedUsd(pt.contourPnl)}`;
          readoutExpiryRef.current.style.color =
            pt.contourPnl >= 0 ? (isDark ? "#7CE8A8" : "#054D28") : isDark ? "#FF8E96" : "#A72027";
        }
        if (readoutPerpRef.current) {
          if (showPerpComparison) {
            readoutPerpRef.current.style.display = "";
            readoutPerpRef.current.textContent = pt.perpLiquidated
                              ? `10x perp liquidated (-$${pt.spend.toFixed(0)})`
              : `10x perp ${fmtSignedUsd(pt.perp10xPnl)}`;
            readoutPerpRef.current.style.color =
              pt.perpLiquidated || pt.perp10xPnl < 0
                ? isDark
                  ? "#FF8E96"
                  : "#A72027"
                : isDark
                  ? "#B8C5BA"
                  : "#454745";
          } else {
            readoutPerpRef.current.style.display = "none";
          }
        }
      } else {
        if (readoutRef.current) readoutRef.current.style.display = "none";
        if (restingBarRef.current) restingBarRef.current.style.display = "flex";
      }
    },
    [curve.length, minP, maxP, evalAtCursorPrice, yOf, fmtPriceVal, showPerpComparison, isDark],
  );

  const hideOrRestoreCrosshair = useCallback(() => {
    if (pinnedNorm != null && curve.length >= 2) {
      // Keep scenario-pinned SVG crosshair visible while restoring resting Scenario Pin Pills
      applyCrosshairAtNorm(pinnedNorm, pinnedScenarioId === null);
      return;
    }
    if (crosshairGroupRef.current) crosshairGroupRef.current.style.display = "none";
    if (readoutRef.current) readoutRef.current.style.display = "none";
    if (restingBarRef.current) restingBarRef.current.style.display = "flex";
  }, [pinnedNorm, pinnedScenarioId, curve.length, applyCrosshairAtNorm]);

  const clearCrosshairCompletely = useCallback(() => {
    if (crosshairGroupRef.current) crosshairGroupRef.current.style.display = "none";
    if (readoutRef.current) readoutRef.current.style.display = "none";
    if (restingBarRef.current) restingBarRef.current.style.display = "flex";
    setPinnedNorm(null);
    setPinnedScenarioId(null);
  }, []);

  // Re-sync pinned crosshair whenever curve/solution updates
  useEffect(() => {
    if (pinnedNorm == null || curve.length < 2 || viewMode !== "curve") return;
    applyCrosshairAtNorm(pinnedNorm, pinnedScenarioId === null);
  }, [pinnedNorm, pinnedScenarioId, curve.length, viewMode, applyCrosshairAtNorm]);

  // Cancel rAF handles & invalidate cached bounding rect on viewMode switch and unmount
  useEffect(() => {
    if (rafIdRef.current) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = 0;
    }
    rectCacheRef.current = null;
  }, [viewMode]);

  useEffect(() => {
    const invalidateRect = () => {
      rectCacheRef.current = null;
    };
    window.addEventListener("resize", invalidateRect, { passive: true });
    window.addEventListener("scroll", invalidateRect, { capture: true, passive: true });

    const ro =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => {
            rectCacheRef.current = null;
          })
        : null;
    if (ro && rootRef.current) ro.observe(rootRef.current);

    return () => {
      window.removeEventListener("resize", invalidateRect);
      window.removeEventListener("scroll", invalidateRect, { capture: true });
      ro?.disconnect();
      if (rafIdRef.current) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = 0;
      }
      if (dragRafRef.current) {
        cancelAnimationFrame(dragRafRef.current);
        dragRafRef.current = 0;
      }
      if (rollTimerRef.current) {
        window.clearTimeout(rollTimerRef.current);
        rollTimerRef.current = 0;
      }
    };
  }, []);

  // 2D Price x Time Heatmap Grid (only computed when Heatmap tab is active)
  const heatmap = useMemo(() => {
    if (viewMode !== "heatmap" || !strip || !solution) return null;
    return computePayoffHeatmapGrid(strip, solution, spotPrice, 24, 18);
  }, [viewMode, strip, solution, spotPrice]);

  const paintHeatmapCanvas = useCallback(() => {
    if (viewMode !== "heatmap" || !heatmap || !heatmapCanvasRef.current) return;
    const canvas = heatmapCanvasRef.current;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    const cw = Math.max(200, Math.floor(rect.width));
    const ch = Math.max(120, Math.floor(rect.height));
    canvas.width = Math.floor(cw * dpr);
    canvas.height = Math.floor(ch * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const cellW = cw / heatmap.cols;
    const cellH = ch / heatmap.rows;
    const maxPos = Math.max(heatmap.maxPnl, 1);
    const maxNeg = Math.min(heatmap.minPnl, -(solution?.totalSpendUsdc ?? 25));

    for (let r = 0; r < heatmap.rows; r++) {
      const y = ch - (r + 1) * cellH;
      for (let c = 0; c < heatmap.cols; c++) {
        const pnl = heatmap.gridPnl[r][c];
        const [red, grn, blu] = heatCellRgb(pnl, maxPos, maxNeg, isDark);
        ctx.fillStyle = `rgb(${red},${grn},${blu})`;
        ctx.fillRect(Math.floor(c * cellW), Math.floor(y), Math.ceil(cellW) + 1, Math.ceil(cellH) + 1);
      }
    }

    // $0 breakeven contour segments
    ctx.strokeStyle = isDark ? "rgba(234, 244, 228, 0.62)" : "rgba(22, 51, 0, 0.55)";
    ctx.lineWidth = 1.35;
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
        ctx.strokeStyle = isDark ? "#8AB4FF" : "#1D4ED8";
        ctx.setLineDash([4, 3]);
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(0, ySpot);
        ctx.lineTo(cw, ySpot);
        ctx.stroke();
        ctx.restore();
      }
    }
  }, [viewMode, heatmap, solution?.totalSpendUsdc, spotPrice, isDark]);

  // Paint 2D Heatmap on data change AND on ResizeObserver panel splitter drags
  useEffect(() => {
    if (viewMode !== "heatmap" || !heatmap || !heatmapCanvasRef.current) return;
    paintHeatmapCanvas();
    const target = heatmapCanvasRef.current.parentElement ?? heatmapCanvasRef.current;
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      paintHeatmapCanvas();
    });
    ro.observe(target);
    return () => ro.disconnect();
  }, [viewMode, heatmap, paintHeatmapCanvas]);

  const handleSvgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (pillarDragRef.current) return;
    const clientX = e.clientX;
    if (rafIdRef.current) return;
    rafIdRef.current = requestAnimationFrame(() => {
      rafIdRef.current = 0;
      const rect = rectCacheRef.current ?? svgRef.current?.getBoundingClientRect();
      if (!rect || curve.length === 0) return;
      rectCacheRef.current = rect;
      const relX = ((clientX - rect.left) / Math.max(rect.width, 1)) * W;
      const norm = (relX - padL) / plotW;
      applyCrosshairAtNorm(norm, true);
    });
  };

  const handleSvgKeyDown = (e: React.KeyboardEvent<SVGSVGElement>) => {
    if (curve.length < 2) return;
    const step = e.shiftKey ? 0.1 : 0.02;
    const cur = pinnedNorm ?? 0.5;
    if (e.key === "ArrowRight") {
      e.preventDefault();
      setPinnedScenarioId(null);
      setPinnedNorm(Math.min(1, cur + step));
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      setPinnedScenarioId(null);
      setPinnedNorm(Math.max(0, cur - step));
    } else if (e.key === "Home") {
      e.preventDefault();
      setPinnedScenarioId(null);
      setPinnedNorm(0);
    } else if (e.key === "End") {
      e.preventDefault();
      setPinnedScenarioId(null);
      setPinnedNorm(1);
    } else if (e.key === "Escape") {
      clearCrosshairCompletely();
    }
  };

  // Direct on-canvas ns-resize pillar drag + click/Shift+click handlers
  const handlePillarPointerDown = (
    e: React.PointerEvent<SVGGElement>,
    bp: BandPillarGeometry,
    alloc: LegAllocationInput,
  ) => {
    if (pillarDragRef.current !== null || (e.pointerType === "mouse" && e.button !== 0)) return;
    e.stopPropagation();
    cancelDiscreteRoll();
    e.currentTarget.setPointerCapture(e.pointerId);
    pillarDragRef.current = {
      pointerId: e.pointerId,
      legIndex: bp.leg.index,
      startY: e.clientY,
      startWeight: alloc.weight,
      repPrice: bp.repPrice,
      moved: false,
      lastWeight: alloc.weight,
    };
    const repNorm = (bp.repPrice - minP) / Math.max(maxP - minP, 1e-6);
    applyCrosshairAtNorm(repNorm, true);
  };

  const handlePillarPointerMove = (e: React.PointerEvent<SVGGElement>) => {
    const drag = pillarDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    if (e.pointerType === "mouse" && e.buttons === 0) {
      pillarDragRef.current = null;
      return;
    }
    e.stopPropagation();
    const dy = drag.startY - e.clientY;
    if (Math.abs(dy) >= 3) drag.moved = true;
    if (!drag.moved) return;

    const raw = drag.startWeight + (dy / 72) * 100;
    const nextWeight = snapWeight(raw, e.altKey, 3);
    const repNorm = (drag.repPrice - minP) / Math.max(maxP - minP, 1e-6);

    if (dragRafRef.current) cancelAnimationFrame(dragRafRef.current);
    dragRafRef.current = requestAnimationFrame(() => {
      dragRafRef.current = 0;
      if (nextWeight !== drag.lastWeight) {
        drag.lastWeight = nextWeight;
        onChangeAllocation(drag.legIndex, { weight: nextWeight });
      }
      applyCrosshairAtNorm(repNorm, true);
    });
  };

  const finishPillarGesture = (e: React.PointerEvent<SVGGElement>, alloc: LegAllocationInput) => {
    const drag = pillarDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    e.stopPropagation();
    if (dragRafRef.current) {
      cancelAnimationFrame(dragRafRef.current);
      dragRafRef.current = 0;
    }
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    const wasMoved = drag.moved;
    const legIdx = drag.legIndex;
    pillarDragRef.current = null;

    if (!wasMoved && e.type !== "pointercancel") {
      triggerDiscreteRoll();
      if (e.shiftKey) {
        const nextSide = alloc.side === "yes" ? "no" : "yes";
        onChangeAllocation(legIdx, { side: nextSide, weight: alloc.weight > 0 ? alloc.weight : 50 });
      } else {
        const nextWeight = alloc.weight === 0 ? 50 : alloc.weight <= 50 ? 100 : 0;
        onChangeAllocation(legIdx, { weight: nextWeight });
      }
    }
  };

  // Custom role="slider" pointer-capture & keyboard handlers
  const computeSliderWeight = (clientX: number, rectLeft: number, rectWidth: number, altKey: boolean) => {
    const ratio = (clientX - rectLeft) / Math.max(rectWidth, 1);
    return snapWeight(ratio * 100, altKey, 2);
  };

  const handleSliderPointerDown = (
    e: React.PointerEvent<HTMLDivElement>,
    legIndex: number,
    currentWeight: number,
  ) => {
    if (sliderDragRef.current !== null || (e.pointerType === "mouse" && e.button !== 0)) return;
    cancelDiscreteRoll();
    const rect = e.currentTarget.getBoundingClientRect();
    e.currentTarget.setPointerCapture(e.pointerId);
    sliderDragRef.current = {
      pointerId: e.pointerId,
      legIndex,
      startX: e.clientX,
      rectLeft: rect.left,
      rectWidth: rect.width,
      moved: false,
      lastWeight: currentWeight,
    };
    setSliderDraggingIdx(legIndex);
  };

  const handleSliderPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = sliderDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    if (Math.abs(e.clientX - drag.startX) >= 2) drag.moved = true;
    if (!drag.moved) return;

    const nextWeight = computeSliderWeight(e.clientX, drag.rectLeft, drag.rectWidth, e.altKey);
    if (dragRafRef.current) cancelAnimationFrame(dragRafRef.current);
    dragRafRef.current = requestAnimationFrame(() => {
      dragRafRef.current = 0;
      if (nextWeight !== drag.lastWeight) {
        drag.lastWeight = nextWeight;
        onChangeAllocation(drag.legIndex, { weight: nextWeight });
      }
    });
  };

  const finishSliderGesture = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = sliderDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    if (dragRafRef.current) {
      cancelAnimationFrame(dragRafRef.current);
      dragRafRef.current = 0;
    }
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    const { moved, legIndex, rectLeft, rectWidth, lastWeight } = drag;
    sliderDragRef.current = null;
    setSliderDraggingIdx(null);

    if (!moved && e.type !== "pointercancel") {
      const clickedWeight = computeSliderWeight(e.clientX, rectLeft, rectWidth, e.altKey);
      if (clickedWeight !== lastWeight) {
        triggerDiscreteRoll();
        onChangeAllocation(legIndex, { weight: clickedWeight });
      }
    }
  };

  const handleSliderKeyDown = (
    e: React.KeyboardEvent<HTMLDivElement>,
    legIndex: number,
    alloc: LegAllocationInput,
  ) => {
    e.stopPropagation();
    cancelDiscreteRoll();
    const step = e.shiftKey ? 25 : 5;
    if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
      e.preventDefault();
      onChangeAllocation(legIndex, { weight: Math.max(0, alloc.weight - step) });
    } else if (e.key === "ArrowRight" || e.key === "ArrowUp") {
      e.preventDefault();
      onChangeAllocation(legIndex, { weight: Math.min(100, alloc.weight + step) });
    } else if (e.key === "Home" || e.key === "0" || e.key === "Backspace" || e.key === "Delete") {
      e.preventDefault();
      onChangeAllocation(legIndex, { weight: 0 });
    } else if (e.key === "End") {
      e.preventDefault();
      onChangeAllocation(legIndex, { weight: 100 });
    } else if (e.key === "y" || e.key === "Y") {
      e.preventDefault();
      onChangeAllocation(legIndex, { side: "yes" });
    } else if (e.key === "n" || e.key === "N") {
      e.preventDefault();
      onChangeAllocation(legIndex, { side: "no" });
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

  const applySolvedAllocations = useCallback(
    (next: LegAllocationInput[]) => {
      if (onApplyAllocations) {
        onApplyAllocations(next);
        return;
      }
      for (let i = 0; i < next.length; i++) {
        onChangeAllocation(next[i].legIndex, { weight: next[i].weight, side: next[i].side });
      }
    },
    [onApplyAllocations, onChangeAllocation],
  );

  const handleEqualizeClick = useCallback(
    (e: React.MouseEvent<HTMLButtonElement>) => {
      if (e.detail > 0) triggerDiscreteRoll();
      else cancelDiscreteRoll();
      if (onOptimizeEqualize) {
        onOptimizeEqualize();
        return;
      }
      if (!strip) return;
      const effStake =
        stakeUsdc != null && Number.isFinite(stakeUsdc) && stakeUsdc > 0
          ? stakeUsdc
          : solution && solution.totalSpendUsdc > 0
            ? solution.totalSpendUsdc
            : 25;
      const solved = solveEqualPayoutWeights(strip, allocations, effStake);
      applySolvedAllocations(solved);
    },
    [
      triggerDiscreteRoll,
      cancelDiscreteRoll,
      onOptimizeEqualize,
      strip,
      stakeUsdc,
      solution,
      allocations,
      applySolvedAllocations,
    ],
  );

  const handleKellyClick = useCallback(
    (e: React.MouseEvent<HTMLButtonElement>) => {
      if (e.detail > 0) triggerDiscreteRoll();
      else cancelDiscreteRoll();
      if (onOptimizeKelly) {
        onOptimizeKelly();
        return;
      }
      if (!strip) return;
      const effStake =
        stakeUsdc != null && Number.isFinite(stakeUsdc) && stakeUsdc > 0
          ? stakeUsdc
          : solution && solution.totalSpendUsdc > 0
            ? solution.totalSpendUsdc
            : 25;
      const solved = solveKellyEdgeWeights(strip, effStake, spotPrice);
      applySolvedAllocations(solved);
    },
    [
      triggerDiscreteRoll,
      cancelDiscreteRoll,
      onOptimizeKelly,
      strip,
      stakeUsdc,
      solution,
      spotPrice,
      applySolvedAllocations,
    ],
  );

  const handlePresetTabKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLButtonElement>, idx: number) => {
      const count = PRESET_ORDER.length;
      let nextIdx: number | null = null;
      if (e.key === "ArrowRight") nextIdx = (idx + 1) % count;
      else if (e.key === "ArrowLeft") nextIdx = (idx - 1 + count) % count;
      else if (e.key === "Home") nextIdx = 0;
      else if (e.key === "End") nextIdx = count - 1;
      if (nextIdx === null) return;

      e.preventDefault();
      e.stopPropagation();
      cancelDiscreteRoll();
      const target = PRESET_ORDER[nextIdx];
      onSelectPreset(target.id);
      const btn = presetTabRefs.current[nextIdx];
      btn?.focus();
      btn?.scrollIntoView({ block: "nearest", inline: "nearest" });
    },
    [cancelDiscreteRoll, onSelectPreset],
  );

  const handleViewTabKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLButtonElement>, idx: number) => {
      const count = VIEW_MODE_ORDER.length;
      let nextIdx: number | null = null;
      if (e.key === "ArrowRight") nextIdx = (idx + 1) % count;
      else if (e.key === "ArrowLeft") nextIdx = (idx - 1 + count) % count;
      else if (e.key === "Home") nextIdx = 0;
      else if (e.key === "End") nextIdx = count - 1;
      if (nextIdx === null) return;

      e.preventDefault();
      e.stopPropagation();
      onChangeViewMode(VIEW_MODE_ORDER[nextIdx]);
      viewTabRefs.current[nextIdx]?.focus();
    },
    [onChangeViewMode],
  );

  const analytics = solution?.analytics;
  const presetTagline =
    preset === "custom" ? "Drag pillars or sliders" : STRATEGY_PRESETS[preset].shortName;

  return (
    <div
      ref={rootRef}
      style={{ containerType: "inline-size" }}
      className="@container flex w-full min-w-0 flex-col bg-[#FFFFFF] text-[#0E0F0C]"
    >
      {/* Row 1: Payoff Header, Roving Preset Tabs 1-5, Quant Optimizers, [Curve|Heatmap], 10x perp, Share */}
      <div className="flex min-h-[42px] flex-wrap items-center justify-between gap-1.5 border-b border-[#D5D8D2] bg-[#FFFFFF] px-3 py-1.5 @[960px]:flex-nowrap">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5 @[960px]:flex-nowrap">
          <h2 className="sr-only">
            Payoff
          </h2>
          <div
            role="tablist"
            aria-label="Strategy presets"
            className="flex max-w-full items-center overflow-x-auto no-scrollbar rounded-full border border-[#D5D8D2] bg-[#F3F5F1] p-[2px]"
          >
            {PRESET_ORDER.map((item, idx) => {
              const active = preset === item.id;
              return (
                <button
                  key={item.id}
                  ref={(el) => {
                    presetTabRefs.current[idx] = el;
                  }}
                  id={`preset-tab-${item.id}-${uid}`}
                  data-testid={item.id === "straddle" ? "starter-straddle" : undefined}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  aria-controls={active ? presetPanelId : undefined}
                  aria-keyshortcuts={item.keycap}
                  tabIndex={active ? 0 : -1}
                  onKeyDown={(e) => handlePresetTabKeyDown(e, idx)}
                  onClick={(e) => {
                    if (e.detail > 0) triggerDiscreteRoll();
                    else cancelDiscreteRoll();
                    onSelectPreset(item.id);
                  }}
                  className={`relative flex h-[30px] min-h-[30px] min-w-[30px] shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2.5 text-[14px] font-semibold transition-colors duration-[120ms] ${
                    active
                      ? "bg-[#163300] text-[#FFFFFF]"
                      : "text-[#163300] hover:bg-[#E4E8E1]"
                  }`}
                >
                  <span>{item.label}</span>
                  <span
                    aria-hidden="true"
                    className={`hidden @[1120px]:inline font-num text-[14px] ${
                      active ? "text-[#9FE870]" : "text-[#454745]"
                    }`}
                  >
                    {item.keycap}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              data-testid="optimize-equalize"
              title="Balance leg weights for equal dollar payout across target zones"
              disabled={!strip}
              onClick={handleEqualizeClick}
              className="inline-flex h-[30px] min-h-[30px] min-w-[30px] items-center justify-center whitespace-nowrap rounded-full border border-[#B9BDB5] bg-[#FFFFFF] px-2.5 text-[14px] font-semibold text-[#163300] transition-colors duration-[120ms] hover:border-[#163300] hover:bg-[#F3F5F1] disabled:cursor-not-allowed disabled:opacity-45"
            >
              <span data-testid="equalize-btn">Equalize</span>
            </button>
            <button
              type="button"
              data-testid="optimize-kelly"
              title="Allocate weights to mispriced bands vs live Pyth oracle fair value"
              disabled={!strip}
              onClick={handleKellyClick}
              className={`inline-flex h-[30px] min-h-[30px] min-w-[30px] items-center justify-center whitespace-nowrap rounded-full border border-[#163300] bg-[#E2F6D5] px-2.5 text-[14px] font-bold text-[#163300] transition-colors duration-[120ms] disabled:cursor-not-allowed disabled:opacity-45 ${
                isDark ? "hover:bg-[#274621]" : "hover:bg-[#9FE870]"
              }`}
            >
              <span data-testid="kelly-btn">Best odds</span>
            </button>
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-1.5 @[960px]:flex-nowrap">
          <div
            role="tablist"
            aria-label="Payoff visualization"
            className="flex items-center rounded-full border border-[#D5D8D2] bg-[#F3F5F1] p-[2px]"
          >
            <button
              ref={(el) => {
                viewTabRefs.current[0] = el;
              }}
              id={curveTabId}
              type="button"
              role="tab"
              aria-selected={viewMode === "curve"}
              aria-controls={viewMode === "curve" ? curvePanelId : undefined}
              tabIndex={viewMode === "curve" ? 0 : -1}
              data-testid="toggle-curve"
              onKeyDown={(e) => handleViewTabKeyDown(e, 0)}
              onClick={() => onChangeViewMode("curve")}
              className={`relative h-[30px] min-h-[30px] min-w-[30px] whitespace-nowrap rounded-full px-2.5 text-[14px] font-semibold transition-colors duration-[120ms] ${
                viewMode === "curve"
                  ? "bg-[#163300] text-[#FFFFFF]"
                  : "text-[#163300] hover:bg-[#E4E8E1]"
              }`}
            >
              Curve
            </button>
            <button
              ref={(el) => {
                viewTabRefs.current[1] = el;
              }}
              id={heatmapTabId}
              type="button"
              role="tab"
              aria-selected={viewMode === "heatmap"}
              aria-controls={viewMode === "heatmap" ? heatmapPanelId : undefined}
              tabIndex={viewMode === "heatmap" ? 0 : -1}
              data-testid="toggle-heatmap"
              onKeyDown={(e) => handleViewTabKeyDown(e, 1)}
              onClick={() => onChangeViewMode("heatmap")}
              className={`relative h-[30px] min-h-[30px] min-w-[30px] whitespace-nowrap rounded-full px-2.5 text-[14px] font-semibold transition-colors duration-[120ms] ${
                viewMode === "heatmap"
                  ? "bg-[#163300] text-[#FFFFFF]"
                  : "text-[#163300] hover:bg-[#E4E8E1]"
              }`}
            >
              Heatmap
            </button>
          </div>

          {viewMode === "curve" && (
            <button
              type="button"
              aria-pressed={showPerpComparison}
              onClick={onTogglePerpComparison}
              className={`inline-flex h-[30px] min-h-[30px] min-w-[30px] items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 text-[14px] font-semibold transition-colors duration-[120ms] ${
                showPerpComparison
                  ? "border-[#A72027] bg-[#FCE8E9] text-[#A72027]"
                  : "border-[#D5D8D2] bg-[#F3F5F1] text-[#454745] hover:border-[#8D9389] hover:text-[#163300]"
              }`}
            >
              <span
                aria-hidden="true"
                className={`inline-block h-1.5 w-1.5 rounded-full ${
                  showPerpComparison
                    ? isDark
                      ? "bg-[#FF8E96]"
                      : "bg-[#A72027]"
                    : isDark
                      ? "bg-[#A3B2A5]"
                      : "bg-[#555953]"
                }`}
              />
              <span>10x perp</span>
            </button>
          )}

          <button
            type="button"
            data-testid="open-share-card"
            onClick={() => (onOpenShareCard ? onOpenShareCard() : onShareStrategy())}
            aria-label="Share strategy card"
            className="inline-flex h-[30px] min-h-[30px] min-w-[30px] items-center justify-center gap-1 whitespace-nowrap rounded-full border border-[#D5D8D2] bg-[#F3F5F1] px-2.5 text-[14px] font-semibold text-[#163300] transition-colors duration-[120ms] hover:border-[#163300] hover:bg-[#E2F6D5]"
          >
            <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden @[860px]:inline">Share</span>
          </button>
        </div>
      </div>

      {/* Strategy Preset Tabpanel Body (Always mounted -> aria-controls always resolves cleanly) */}
      <div
        id={presetPanelId}
        role="tabpanel"
        aria-labelledby={`preset-tab-${preset}-${uid}`}
        className="flex flex-col"
      >
      {/* Row 2: Unified Live Scrub Readout & 3 Clickable Scenario Pin Pills */}
      <div className="flex min-h-[34px] items-center justify-between gap-2 overflow-x-auto no-scrollbar border-b border-[#D5D8D2] bg-[#F3F5F1] px-3.5 py-1 text-[14px]">
        {viewMode === "heatmap" ? (
          heatmapHover ? (
            <div className="flex items-center gap-3 whitespace-nowrap font-num text-[14px]">
              <span className="text-[#454745]">
                {fmtDurationShort(heatmapHover.remSecs)} at{" "}
                <span className="font-semibold text-[#0E0F0C]">${fmtPriceVal(heatmapHover.price)}</span>
              </span>
              <span
                className={`font-semibold ${
                  heatmapHover.earlyPnl >= 0 ? "text-[#054D28]" : "text-[#A72027]"
                }`}
              >
                Early exit {fmtSignedUsd(heatmapHover.earlyPnl)}
              </span>
              <span
                className={`font-semibold ${
                  heatmapHover.expiryPnl >= 0 ? "text-[#054D28]" : "text-[#A72027]"
                }`}
              >
                At expiry {fmtSignedUsd(heatmapHover.expiryPnl)}
              </span>
            </div>
          ) : (
            <span className="whitespace-nowrap font-medium text-[#454745]">
              Price × Time heatmap
            </span>
          )
        ) : (
          <>
            <div ref={restingBarRef} className="flex min-w-0 items-center gap-1.5">
              {analytics && analytics.scenarios.length === 3 ? (
                <>
                  {analytics.scenarios.map((sc) => {
                    const isPinned = pinnedScenarioId === sc.id;
                    const shortMove =
                      sc.id === "flat" ? "Flat" : fmtSignedPct(sc.movePct, 1);
                    return (
                      <button
                        key={sc.id}
                        type="button"
                        aria-pressed={isPinned}
                        title={`${sc.label} ($${fmtPriceVal(sc.targetPrice)})`}
                        onClick={() => {
                          if (isPinned) {
                            clearCrosshairCompletely();
                            return;
                          }
                          const norm = Math.max(
                            0,
                            Math.min(1, (sc.targetPrice - minP) / Math.max(maxP - minP, 1e-6)),
                          );
                          setPinnedScenarioId(sc.id);
                          setPinnedNorm(norm);
                          applyCrosshairAtNorm(norm, false);
                        }}
                        className={`inline-flex h-[28px] min-h-[28px] min-w-[28px] shrink-0 items-center gap-1.5 rounded-full border px-2.5 font-num text-[14px] transition-colors duration-[120ms] ${
                          isPinned
                            ? "border-[#163300] bg-[#E2F6D5] text-[#163300]"
                            : "border-[#D5D8D2] bg-[#FFFFFF] text-[#0E0F0C] hover:border-[#8D9389] hover:bg-[#E4E8E1]"
                        }`}
                      >
                        <span className="sr-only">Pin scenario </span>
                        <span className="font-sans font-semibold">{shortMove}</span>
                        <span className="hidden @[560px]:inline text-[#454745]">
                          ${fmtPriceVal(sc.targetPrice)}
                        </span>
                        <span
                          className={`font-bold ${
                            sc.contourPnlUsdc >= 0 ? "text-[#054D28]" : "text-[#A72027]"
                          }`}
                        >
                          {fmtSignedUsd(sc.contourPnlUsdc)}
                        </span>
                      </button>
                    );
                  })}
                  <span className="hidden @[1140px]:inline truncate pl-1.5 text-[14px] text-[#454745]">
                    {presetTagline}
                  </span>
                </>
              ) : (
                <span className="truncate text-[#454745]">{presetTagline}</span>
              )}
            </div>

            <div
              ref={readoutRef}
              style={{ display: "none" }}
              className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-0.5 font-num text-[14px] text-[#0E0F0C]"
            >
              <span ref={readoutPriceRef} className="font-semibold text-[#0E0F0C]" />
              <span ref={readoutProbRef} className="font-semibold text-[#1D4ED8]" />
              <span ref={readoutEarlyRef} className="font-semibold" />
              <span ref={readoutExpiryRef} className="font-bold" />
              <span ref={readoutPerpRef} style={{ display: "none" }} className="font-semibold" />
            </div>
          </>
        )}

        <div className="hidden @[680px]:flex shrink-0 items-center gap-2.5 font-num text-[14px] text-[#454745]">
          {viewMode === "curve" && (
            <>
              <span className="hidden @[960px]:inline-flex items-center gap-1">
                <span
                  className={`inline-block h-0.5 w-2.5 ${isDark ? "bg-[#9FE870]" : "bg-[#1F7A34]"}`}
                />
                Expiry
              </span>
              <span className="hidden @[960px]:inline-flex items-center gap-1">
                <span
                  className={`inline-block h-0.5 w-2.5 ${isDark ? "bg-[#8AB4FF]" : "bg-[#1D4ED8]"}`}
                />
                Early exit now
              </span>
              <span className="hidden @[1080px]:inline-flex items-center gap-1">
                <span
                  className={`inline-block h-2 w-2.5 rounded-[2px] border-t ${
                    isDark ? "border-[#9FE870] bg-[#1C3118]" : "border-[#1F7A34] bg-[#E2F6D5]"
                  }`}
                />
                Pyth PDF
              </span>
            </>
          )}
          <span className="font-bold text-[#054D28]">Wick liq $0</span>
        </div>
      </div>

      {/* Row 3 (Locked 170px Stage in BOTH Curve & Heatmap -> 0.0000 CLS) */}
      {viewMode === "curve" ? (
        <div
          id={curvePanelId}
          role="tabpanel"
          aria-labelledby={curveTabId}
          className="relative h-[170px] bg-[#FFFFFF] px-2 pt-1"
        >
          <svg
            ref={svgRef}
            data-testid="payoff-svg"
            viewBox={`0 0 ${W} ${H}`}
            className="block h-[166px] w-full cursor-crosshair select-none touch-pan-y"
            role="img"
            tabIndex={0}
            aria-label="Interactive expiry and early-exit payoff sculptor with Pyth probability density; drag band pillars to sculpt weights or use left and right arrows to scrub prices"
            onPointerEnter={() => {
              rectCacheRef.current = svgRef.current?.getBoundingClientRect() ?? null;
            }}
            onPointerDown={handleSvgPointerMove}
            onPointerMove={handleSvgPointerMove}
            onPointerLeave={hideOrRestoreCrosshair}
            onKeyDown={handleSvgKeyDown}
          >
            <defs>
              <linearGradient id={pdfCobaltGradId} x1="0" y1="0" x2="0" y2="1">
                <stop
                  offset="0%"
                  stopColor={isDark ? "#8AB4FF" : "#1D4ED8"}
                  stopOpacity={isDark ? 0.16 : 0.14}
                />
                <stop
                  offset="100%"
                  stopColor={isDark ? "#8AB4FF" : "#1D4ED8"}
                  stopOpacity={isDark ? 0.02 : 0.015}
                />
              </linearGradient>
              <linearGradient id={pdfJadeGradId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#9FE870" stopOpacity={isDark ? 0.34 : 0.55} />
                <stop offset="100%" stopColor="#9FE870" stopOpacity={isDark ? 0.04 : 0.08} />
              </linearGradient>
              <linearGradient id={pillarJadeGradId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#9FE870" stopOpacity={isDark ? 0.4 : 0.62} />
                <stop offset="100%" stopColor="#9FE870" stopOpacity={isDark ? 0.09 : 0.14} />
              </linearGradient>
              <linearGradient id={pillarCrimsonGradId} x1="0" y1="0" x2="0" y2="1">
                <stop
                  offset="0%"
                  stopColor={isDark ? "#FF8E96" : "#A72027"}
                  stopOpacity={isDark ? 0.3 : 0.24}
                />
                <stop
                  offset="100%"
                  stopColor={isDark ? "#FF8E96" : "#A72027"}
                  stopOpacity={isDark ? 0.07 : 0.05}
                />
              </linearGradient>
              <clipPath id={profitClipId}>
                {profitClipRects.map((r, idx) => (
                  <rect key={idx} x={r.x} y={padT} width={r.width} height={plotH} />
                ))}
              </clipPath>
            </defs>

            {/* Layer 1: Discrete On-Chain pm-AMM Implied Band Density Columns */}
            {pdfBackdrop?.histColumns.map((col, idx) => (
              <g key={`hist-${idx}`}>
                {col.height > 0.5 && (
                  <rect
                    x={col.x}
                    y={col.yTop}
                    width={col.width}
                    height={col.height}
                    fill={isDark ? "rgba(234, 244, 228, 0.05)" : "rgba(22, 51, 0, 0.045)"}
                  />
                )}
                <line
                  x1={col.x}
                  x2={col.x + col.width}
                  y1={col.yTop}
                  y2={col.yTop}
                  stroke={isDark ? "#7F9382" : "#555953"}
                  strokeOpacity={isDark ? 0.55 : 0.45}
                  strokeWidth={1}
                  strokeDasharray="2 2"
                />
              </g>
            ))}

            {/* Layer 2: Implied Log-Normal Terminal PDF Bell (Cobalt Base + Wise Lime Profit-Zone Split) */}
            {pdfBackdrop && (
              <g pointerEvents="none">
                <path d={pdfBackdrop.bellAreaPath} fill={`url(#${pdfCobaltGradId})`} />
                <path
                  d={pdfBackdrop.bellLinePath}
                  fill="none"
                  stroke={isDark ? "#8AB4FF" : "#1D4ED8"}
                  strokeOpacity={isDark ? 0.42 : 0.32}
                  strokeWidth={1}
                />
                {profitClipRects.length > 0 && (
                  <g clipPath={`url(#${profitClipId})`}>
                    <path d={pdfBackdrop.bellAreaPath} fill={`url(#${pdfJadeGradId})`} />
                    <path
                      d={pdfBackdrop.bellLinePath}
                      fill="none"
                      stroke={isDark ? "#9FE870" : "#1F7A34"}
                      strokeOpacity={isDark ? 0.78 : 0.72}
                      strokeWidth={1.35}
                    />
                  </g>
                )}
                {pdfBackdrop.sigmaTicks.map((tk, idx) => (
                  <line
                    key={`sig-${idx}`}
                    x1={tk.x}
                    x2={tk.x}
                    y1={tk.yTop}
                    y2={baseY}
                    stroke={isDark ? "#8AB4FF" : "#1D4ED8"}
                    strokeOpacity={isDark ? 0.34 : 0.26}
                    strokeWidth={1}
                    strokeDasharray="1 2"
                  />
                ))}
              </g>
            )}

            {/* Zero Breakeven Rule & Y-Axis Scale */}
            <line
              x1={padL}
              x2={W - padR}
              y1={zeroY}
              y2={zeroY}
              stroke={isDark ? "#3C4D3F" : "#B9BDB5"}
              strokeWidth={1}
            />
            {zeroY > padT + 16 && zeroY < baseY - 14 && (
              <text
                x={padL - 6}
                y={zeroY + 3}
                textAnchor="end"
                fill={isDark ? "#B8C5BA" : "#454745"}
                fontSize={10}
                fontWeight={600}
                fontFamily="Inter, -apple-system, sans-serif"
              >
                $0
              </text>
            )}
            <text
              x={padL - 6}
              y={padT + 8}
              textAnchor="end"
              fill={isDark ? "#7CE8A8" : "#054D28"}
              fontSize={10}
              fontWeight={700}
              fontFamily="Inter, -apple-system, sans-serif"
            >
              +${Math.max(Math.round(maxY), 1)}
            </text>
            <text
              x={padL - 6}
              y={baseY - 2}
              textAnchor="end"
              fill={isDark ? "#FF8E96" : "#A72027"}
              fontSize={10}
              fontWeight={700}
              fontFamily="Inter, -apple-system, sans-serif"
            >
              -${Math.abs(Math.round(minY))}
            </text>

            {/* Threshold Guides */}
            {thresholdGuides.map((g, idx) => (
              <g key={`th-${idx}`}>
                <line
                  x1={g.x}
                  x2={g.x}
                  y1={padT}
                  y2={baseY}
                  stroke={isDark ? "#2A372C" : "#D5D8D2"}
                  strokeDasharray="2 3"
                />
                <text
                  x={g.labelX}
                  y={H - 6}
                  textAnchor="middle"
                  fill={isDark ? "#B8C5BA" : "#454745"}
                  fontSize={10}
                  fontWeight={600}
                  fontFamily="Inter, -apple-system, sans-serif"
                >
                  ${strip?.asset === "BTC" ? Math.round(g.th).toLocaleString("en-US") : g.th.toFixed(dec)}
                </text>
              </g>
            ))}

            {/* Current Pyth Spot Vertical Marker */}
            {spotPrice > minP && spotPrice < maxP && (
              <line
                x1={xOf(spotPrice)}
                x2={xOf(spotPrice)}
                y1={padT}
                y2={baseY}
                stroke={isDark ? "#8AB4FF" : "#1D4ED8"}
                strokeOpacity={isDark ? 0.72 : 0.6}
                strokeWidth={1.1}
                strokeDasharray="3 3"
              />
            )}

            {/* Shaded Exact-Step Expiry Profit & Loss Corridors */}
            {profitAreaPath && (
              <path
                d={profitAreaPath}
                fill="#9FE870"
                fillOpacity={isDark ? 0.16 : 0.28}
                pointerEvents="none"
              />
            )}
            {lossAreaPath && (
              <path
                d={lossAreaPath}
                fill={isDark ? "#FF8E96" : "#FCE8E9"}
                fillOpacity={isDark ? 0.13 : 0.72}
                pointerEvents="none"
              />
            )}

            {/* 10x Linear Perp Comparison Curve */}
            {showPerpComparison && perpPath && (
              <path
                d={perpPath}
                fill="none"
                stroke={isDark ? "#FF8E96" : "#A72027"}
                strokeWidth={1.35}
                strokeDasharray="4 3"
                strokeOpacity={0.86}
                pointerEvents="none"
              />
            )}

            {/* Mid-Life Halfway Dynamic pm-AMM Curve */}
            {mtmHalfPath && (
              <path
                d={mtmHalfPath}
                fill="none"
                stroke={isDark ? "#A3B2A5" : "#555953"}
                strokeWidth={1.15}
                strokeDasharray="2 3"
                strokeOpacity={0.75}
                pointerEvents="none"
              />
            )}

            {/* Early-Exit Now (T+0) Dynamic pm-AMM Curve */}
            {mtmNowPath && (
              <path
                d={mtmNowPath}
                fill="none"
                stroke={isDark ? "#8AB4FF" : "#1D4ED8"}
                strokeWidth={1.85}
                strokeOpacity={0.94}
                pointerEvents="none"
              />
            )}

            {/* Exact-Step Primary Expiry Settlement Curve */}
            {contourPath && (
              <path
                d={contourPath}
                fill="none"
                stroke={isDark ? "#9FE870" : "#1F7A34"}
                strokeWidth={2.2}
                strokeLinejoin="miter"
                pointerEvents="none"
              />
            )}

            {/* Crisp Hollow $0 Breakeven (BE) Nodes */}
            {breakevenXs.map((bx, idx) => (
              <circle
                key={`be-${idx}`}
                cx={bx}
                cy={zeroY}
                r={3}
                fill={isDark ? "#161D17" : "#FFFFFF"}
                stroke={isDark ? "#EAF4E4" : "#163300"}
                strokeWidth={1.6}
                pointerEvents="none"
              />
            ))}

            {/* 10x Perp Liquidation Callout (auto-lifted clear of nearby band pillars & grip pills) */}
            {showPerpComparison &&
              liqPoint &&
              (() => {
                const liqX = xOf(liqPoint.price);
                const liqY = yOf(liqPoint.perp10xPnlUsdc);
                const labelX = Math.max(padL + 8, Math.min(W - padR - 116, liqX + 4));
                const textLeft = labelX - 4;
                const textRight = labelX + 96;
                let labelY = Math.min(baseY - 22, liqY - 6);

                for (let i = 0; i < bandPillars.length; i++) {
                  const bp = bandPillars[i];
                  const alloc = allocations.find((a) => a.legIndex === bp.leg.index);
                  const w = Math.max(0, Math.min(100, alloc?.weight ?? 0));
                  const hP = (w / 100) * PILLAR_MAX_H;
                  const yPillarTop = baseY - hP;
                  const pillTop = Math.min(baseY - 7, yPillarTop) - 5.5;

                  if (bp.center + 20 >= textLeft && bp.center - 20 <= textRight) {
                    labelY = Math.min(labelY, pillTop - 5);
                  }
                  if (w > 0 && bp.xLeft + bp.width >= textLeft && bp.xLeft <= textRight) {
                    labelY = Math.min(labelY, yPillarTop - 6);
                  }
                }
                labelY = Math.max(padT + 11, labelY);

                return (
                  <g pointerEvents="none">
                    <circle cx={liqX} cy={liqY} r={2.4} fill={isDark ? "#FF8E96" : "#A72027"} />
                    <text
                      x={labelX}
                      y={labelY}
                      fill={isDark ? "#FF8E96" : "#A72027"}
                      fontSize={10}
                      fontWeight={700}
                      fontFamily="Inter, -apple-system, sans-serif"
                    >
                      10x perp liquidated
                    </text>
                  </g>
                );
              })()}

            {/* Interactive On-Canvas ns-resize Draggable Band Pillars & Grip Handle Pills */}
            {bandPillars.map((bp) => {
              const alloc = allocations.find((a) => a.legIndex === bp.leg.index) ?? {
                legIndex: bp.leg.index,
                weight: 0,
                side: "yes" as const,
              };
              const isYes = alloc.side === "yes";
              const hPillar = (Math.max(0, Math.min(100, alloc.weight)) / 100) * PILLAR_MAX_H;
              const yTop = baseY - hPillar;
              const pillCy = Math.min(baseY - 7, yTop);
              const hitHalfW = Math.max(19, bp.width / 2);

              return (
                <g
                  key={`pillar-${bp.leg.index}`}
                  data-band-index={bp.leg.index}
                  className="cursor-ns-resize"
                  onPointerDown={(e) => handlePillarPointerDown(e, bp, alloc)}
                  onPointerMove={handlePillarPointerMove}
                  onPointerUp={(e) => finishPillarGesture(e, alloc)}
                  onPointerCancel={(e) => finishPillarGesture(e, alloc)}
                >
                  {bp.anchorX != null && Math.abs(bp.center - bp.anchorX) > 4 && (
                    <line
                      x1={bp.center}
                      y1={baseY - 1}
                      x2={bp.anchorX}
                      y2={baseY - 1}
                      stroke={isDark ? "#3C4D3F" : "#B9BDB5"}
                      strokeWidth={1}
                    />
                  )}
                  {alloc.weight > 0 ? (
                    <rect
                      x={bp.xLeft}
                      y={yTop}
                      width={bp.width}
                      height={Math.max(2, hPillar)}
                      rx={2}
                      fill={`url(#${isYes ? pillarJadeGradId : pillarCrimsonGradId})`}
                      stroke={isYes ? (isDark ? "#9FE870" : "#1F7A34") : isDark ? "#FF8E96" : "#A72027"}
                      strokeOpacity={isDark ? 0.6 : 0.5}
                      strokeWidth={0.85}
                    />
                  ) : (
                    <rect
                      x={bp.xLeft}
                      y={baseY - 2}
                      width={bp.width}
                      height={2}
                      rx={1}
                      fill={isDark ? "#2A372C" : "#D5D8D2"}
                    />
                  )}

                  {/* Grip Handle Pill */}
                  <rect
                    x={bp.center - 17}
                    y={pillCy - 5.5}
                    width={34}
                    height={11}
                    rx={4}
                    fill={
                      alloc.weight === 0
                        ? isDark
                          ? "#1E2720"
                          : "#F3F5F1"
                        : isYes
                          ? isDark
                            ? "#1C3118"
                            : "#E2F6D5"
                          : isDark
                            ? "#361619"
                            : "#FCE8E9"
                    }
                    stroke={
                      alloc.weight === 0
                        ? isDark
                          ? "#58705B"
                          : "#8D9389"
                        : isYes
                          ? isDark
                            ? "#9FE870"
                            : "#1F7A34"
                          : isDark
                            ? "#FF8E96"
                            : "#A72027"
                    }
                    strokeWidth={1}
                  />
                  <text
                    x={bp.center}
                    y={pillCy + 3}
                    textAnchor="middle"
                    fill={
                      alloc.weight === 0
                        ? isDark
                          ? "#B8C5BA"
                          : "#454745"
                        : isYes
                          ? isDark
                            ? "#9FE870"
                            : "#163300"
                          : isDark
                            ? "#FF8E96"
                            : "#A72027"
                    }
                    fontSize={8.5}
                    fontWeight={700}
                    fontFamily="Inter, -apple-system, sans-serif"
                    pointerEvents="none"
                  >
                    {alloc.weight > 0 ? `${alloc.weight}%` : isYes ? "Y" : "N"}
                  </text>

                  {/* Full-body on-canvas ns-resize vertical drag hit zone (padT + 20 .. baseY + 4) */}
                  <rect
                    x={bp.center - hitHalfW}
                    y={padT + 20}
                    width={hitHalfW * 2}
                    height={baseY + 4 - (padT + 20)}
                    fill="transparent"
                  />
                </g>
              );
            })}

            {/* Zero-Re-Render rAF Interactive Crosshair (Expiry + Early Exit + PDF Bell Dots) */}
            <g ref={crosshairGroupRef} style={{ display: "none" }} pointerEvents="none">
              <line
                ref={crosshairLineRef}
                x1={padL}
                x2={padL}
                y1={padT}
                y2={baseY}
                stroke={isDark ? "#A3B2A5" : "#555953"}
                strokeOpacity={0.65}
                strokeWidth={1}
              />
              <circle
                ref={crosshairBellDotRef}
                cx={padL}
                cy={baseY}
                r={2.75}
                fill={isDark ? "#8AB4FF" : "#1D4ED8"}
                stroke={isDark ? "#161D17" : "#FFFFFF"}
                strokeWidth={1.2}
              />
              <circle
                ref={crosshairMtmDotRef}
                cx={padL}
                cy={zeroY}
                r={3.2}
                fill={isDark ? "#8AB4FF" : "#1D4ED8"}
                stroke={isDark ? "#161D17" : "#FFFFFF"}
                strokeWidth={1.4}
              />
              <circle
                ref={crosshairDotRef}
                cx={padL}
                cy={zeroY}
                r={3.75}
                fill={isDark ? "#9FE870" : "#1F7A34"}
                stroke={isDark ? "#161D17" : "#FFFFFF"}
                strokeWidth={1.6}
              />
            </g>
          </svg>
        </div>
      ) : (
        <div
          id={heatmapPanelId}
          role="tabpanel"
          aria-labelledby={heatmapTabId}
          data-testid="payoff-heatmap"
          className="relative flex h-[170px] flex-col justify-between bg-[#FFFFFF] px-4 py-1.5"
        >
          <div className="flex h-[136px] items-stretch gap-2">
            <div className="flex w-16 shrink-0 flex-col justify-between py-0.5 text-right font-num text-[14px] font-medium text-[#454745]">
              <span>${heatmap ? fmtPriceVal(heatmap.prices[heatmap.prices.length - 1]) : "--"}</span>
              <span className="font-bold text-[#1D4ED8]">${fmtPriceVal(spotPrice)}</span>
              <span>${heatmap ? fmtPriceVal(heatmap.prices[0]) : "--"}</span>
            </div>

            <div
              className="relative h-[136px] flex-1 cursor-crosshair overflow-hidden rounded-[8px] border border-[#D5D8D2]"
              onPointerMove={handleHeatmapMove}
              onPointerLeave={() => setHeatmapHover(null)}
            >
              <canvas ref={heatmapCanvasRef} className="block h-full w-full" />
              {heatmapHover && (
                <>
                  <div
                    className={`pointer-events-none absolute top-0 bottom-0 w-px ${
                      isDark ? "bg-[#EAF4E4]/60" : "bg-[#163300]/55"
                    }`}
                    style={{ left: `${heatmapHover.xPct}%` }}
                  />
                  <div
                    className={`pointer-events-none absolute left-0 right-0 h-px ${
                      isDark ? "bg-[#EAF4E4]/60" : "bg-[#163300]/55"
                    }`}
                    style={{ top: `${heatmapHover.yPct}%` }}
                  />
                </>
              )}
            </div>
          </div>

          <div className="flex h-[20px] items-center justify-between pl-18 font-num text-[14px] font-medium text-[#454745]">
            <span>Now</span>
            <span>Mid-life</span>
            <span>Expiry</span>
          </div>
        </div>
      )}

      <NumberFlowGroup>
        {/* Row 4: Compact 2-Row Fluid Allocation Strip (Zero truncation at 1280px+) */}
        {strip ? (
          <div
            className={`grid min-h-[60px] border-t border-[#D5D8D2] bg-[#F3F5F1] ${
              strip.legs.length === 3
                ? "grid-cols-1 divide-y divide-[#D5D8D2] @[520px]:grid-cols-3 @[520px]:divide-y-0 @[520px]:divide-x"
                : "grid-cols-2 @[720px]:grid-cols-4"
            }`}
          >
            {strip.legs.map((leg, cellIdx) => {
              const alloc = allocations.find((a) => a.legIndex === leg.index) ?? {
                legIndex: leg.index,
                weight: 0,
                side: "yes" as const,
              };
              const outcome = solution?.bucketOutcomes[leg.index];
              const safeLegPnl = safeFlowNum(Math.round(outcome?.netPnlUsdc ?? 0), 0.5);
              const hasOrders = Boolean(solution && solution.orders.length > 0);
              const clampedWeight = Math.max(0, Math.min(100, Math.round(alloc.weight)));
              const isYes = alloc.side === "yes";
              const compactZoneLabel = formatCompactSliderZone(leg, strip);
              const fourColBorder =
                strip.legs.length !== 3
                  ? `${cellIdx >= 2 ? "border-t border-[#D5D8D2] @[720px]:border-t-0" : ""} ${
                      cellIdx % 2 === 1
                        ? "border-l border-[#D5D8D2]"
                        : cellIdx > 0
                          ? "@[720px]:border-l @[720px]:border-[#D5D8D2]"
                          : ""
                    }`
                  : "";

              return (
                <div
                  key={leg.index}
                  className={`flex flex-col justify-between gap-1 px-2.5 py-1.5 ${fourColBorder}`}
                >
                  {/* Row 1: Unclipped Short Zone Label + Compact PnL & Yes/No Pill */}
                  <div className="flex min-h-[26px] items-center justify-between gap-1.5">
                    <span
                      className="whitespace-nowrap font-num text-[14px] font-semibold text-[#0E0F0C]"
                      title={leg.label}
                    >
                      {compactZoneLabel}
                    </span>

                    <div className="flex shrink-0 items-center gap-1.5">
                      {hasOrders &&
                        (animateNumbers ? (
                          <NumberFlow
                            value={safeLegPnl}
                            locales="en-US"
                            format={LEG_PNL_FORMAT}
                            animated={animateNumbers}
                            respectMotionPreference
                            trend={0}
                            transformTiming={FLOW_TRANSFORM_TIMING}
                            spinTiming={FLOW_TRANSFORM_TIMING}
                            opacityTiming={FLOW_OPACITY_TIMING}
                            className={`whitespace-nowrap font-num text-[14px] font-bold ${
                              safeLegPnl >= 0 ? "text-[#054D28]" : "text-[#A72027]"
                            }`}
                          />
                        ) : (
                          <span
                            className={`whitespace-nowrap font-num text-[14px] font-bold ${
                              safeLegPnl >= 0 ? "text-[#054D28]" : "text-[#A72027]"
                            }`}
                          >
                            {fmtSignedUsd(safeLegPnl, 0)}
                          </span>
                        ))}
                      <button
                        type="button"
                        aria-label={`${isYes ? "Yes" : "No"} side for ${compactZoneLabel}`}
                        onClick={(e) => {
                          if (e.detail > 0) triggerDiscreteRoll();
                          else cancelDiscreteRoll();
                          onChangeAllocation(leg.index, { side: isYes ? "no" : "yes" });
                        }}
                        className={`inline-flex h-[26px] min-h-[26px] min-w-[38px] items-center justify-center whitespace-nowrap rounded-full px-2 text-[14px] font-bold transition-colors duration-[120ms] ${
                          isYes
                            ? `bg-[#DCF5E4] text-[#054D28] ${isDark ? "hover:bg-[#1B4730]" : "hover:bg-[#C6EED3]"}`
                            : `bg-[#FCE8E9] text-[#A72027] ${isDark ? "hover:bg-[#4A1F24]" : "hover:bg-[#F9D2D5]"}`
                        }`}
                      >
                        {isYes ? "Yes" : "No"}
                      </button>
                    </div>
                  </div>

                  {/* Micro-row 2 (24px): Custom GPU scaleX role="slider" + NumberFlow weight % */}
                  <div className="flex h-[24px] items-center gap-2">
                    <div
                      role="slider"
                      tabIndex={0}
                      aria-label={`${leg.label} allocation weight`}
                      aria-orientation="horizontal"
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={clampedWeight}
                      aria-valuetext={`${clampedWeight}% ${alloc.side}`}
                      onPointerDown={(e) => handleSliderPointerDown(e, leg.index, clampedWeight)}
                      onPointerMove={handleSliderPointerMove}
                      onPointerUp={finishSliderGesture}
                      onPointerCancel={finishSliderGesture}
                      onKeyDown={(e) => handleSliderKeyDown(e, leg.index, alloc)}
                      className="relative flex h-[24px] min-h-[24px] min-w-[48px] flex-1 cursor-ew-resize items-center rounded-[4px] select-none touch-none"
                    >
                      <div className="relative h-[7px] w-full overflow-hidden rounded-full border border-[#B9BDB5] bg-[#FFFFFF]">
                        <span
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-y-0 left-1/4 w-px bg-[#D5D8D2]"
                        />
                        <span
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-y-0 left-1/2 w-px bg-[#D5D8D2]"
                        />
                        <span
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-y-0 left-3/4 w-px bg-[#D5D8D2]"
                        />
                        <div
                          aria-hidden="true"
                          className={`h-full w-full origin-left ${
                            sliderDraggingIdx === leg.index ? "" : "transition-transform duration-75 ease-out"
                          } ${isYes ? (isDark ? "bg-[#9FE870]" : "bg-[#1F7A34]") : isDark ? "bg-[#FF8E96]" : "bg-[#A72027]"}`}
                          style={{ transform: `scaleX(${clampedWeight / 100})` }}
                        />
                      </div>

                      {/* GPU translateX thumb positioned across [0, width - 10px] */}
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-y-0 left-0 right-[10px] flex items-center"
                      >
                        <div
                          className={`w-full ${
                            sliderDraggingIdx === leg.index ? "" : "transition-transform duration-75 ease-out"
                          }`}
                          style={{ transform: `translateX(${clampedWeight}%)` }}
                        >
                          <div
                            className={`h-[13px] w-[10px] rounded-[3px] border bg-[#9FE870] ${
                              isDark ? "border-[#161D17]" : "border-[#163300]"
                            }`}
                          />
                        </div>
                      </div>
                    </div>

                    <div className="w-[42px] shrink-0 text-right">
                      <NumberFlow
                        value={safeFlowNum(clampedWeight, 0.5)}
                        locales="en-US"
                        format={INT_FORMAT}
                        suffix="%"
                        animated={animateNumbers}
                        respectMotionPreference
                        trend={0}
                        transformTiming={FLOW_TRANSFORM_TIMING}
                        spinTiming={FLOW_TRANSFORM_TIMING}
                        opacityTiming={FLOW_OPACITY_TIMING}
                        className={`font-num text-[14px] ${
                          clampedWeight > 0 ? "font-bold text-[#163300]" : "font-medium text-[#555953]"
                        }`}
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div
            aria-hidden="true"
            className="grid min-h-[56px] grid-cols-2 divide-x divide-[#D5D8D2] border-t border-[#D5D8D2] bg-[#F3F5F1] @[720px]:grid-cols-4"
          >
            <div className="px-2.5 py-1.5" />
            <div className="px-2.5 py-1.5" />
            <div className="px-2.5 py-1.5" />
            <div className="px-2.5 py-1.5" />
          </div>
        )}

        {/* Row 5: 6-Metric Institutional <NumberFlow> Greeks & Tail-Risk Ribbon (@container responsive) */}
        {analytics ? (
          <div className="grid min-h-[48px] grid-cols-3 border-t border-[#D5D8D2] bg-[#FFFFFF] text-[14px] @[540px]:grid-cols-6">
            <div className="flex flex-col justify-center px-3 py-1.5">
              <div className="text-[14px] font-medium leading-[1.2] text-[#555953]">Win prob.</div>
              <NumberFlow
                value={safeFlowNum(analytics.popExpiryPct, 0.05)}
                locales="en-US"
                format={DEC1_FORMAT}
                suffix="%"
                animated={animateNumbers}
                respectMotionPreference
                trend={0}
                transformTiming={FLOW_TRANSFORM_TIMING}
                spinTiming={FLOW_TRANSFORM_TIMING}
                opacityTiming={FLOW_OPACITY_TIMING}
                className="font-num text-[14px] leading-[1.3] font-bold text-[#0E0F0C]"
              />
            </div>

            <div className="flex flex-col justify-center border-l border-[#D5D8D2] px-3 py-1.5">
              <div className="text-[14px] font-medium leading-[1.2] text-[#555953]">Pyth EV</div>
              <NumberFlow
                value={safeFlowNum(analytics.evUsdc, 0.005)}
                locales="en-US"
                format={SIGNED_USD_FORMAT}
                animated={animateNumbers}
                respectMotionPreference
                trend={0}
                transformTiming={FLOW_TRANSFORM_TIMING}
                spinTiming={FLOW_TRANSFORM_TIMING}
                opacityTiming={FLOW_OPACITY_TIMING}
                className={`font-num text-[14px] leading-[1.3] font-bold ${
                  safeFlowNum(analytics.evUsdc, 0.005) >= 0 ? "text-[#054D28]" : "text-[#454745]"
                }`}
              />
            </div>

            <div className="flex flex-col justify-center border-l border-[#D5D8D2] px-3 py-1.5">
              <div className="text-[14px] font-medium leading-[1.2] text-[#555953]">Delta (Δ/1%)</div>
              <NumberFlow
                value={safeFlowNum(analytics.netDeltaPerPct, 0.005)}
                locales="en-US"
                format={SIGNED_USD_FORMAT}
                animated={animateNumbers}
                respectMotionPreference
                trend={0}
                transformTiming={FLOW_TRANSFORM_TIMING}
                spinTiming={FLOW_TRANSFORM_TIMING}
                opacityTiming={FLOW_OPACITY_TIMING}
                className="font-num text-[14px] leading-[1.3] font-bold text-[#0E0F0C]"
              />
            </div>

            <div className="flex flex-col justify-center border-t border-[#D5D8D2] px-3 py-1.5 @[540px]:border-t-0 @[540px]:border-l">
              <div className="text-[14px] font-medium leading-[1.2] text-[#555953]">Gamma (Γ)</div>
              <NumberFlow
                value={safeFlowNum(analytics.netGamma, 0.005)}
                locales="en-US"
                format={SIGNED_USD_FORMAT}
                animated={animateNumbers}
                respectMotionPreference
                trend={0}
                transformTiming={FLOW_TRANSFORM_TIMING}
                spinTiming={FLOW_TRANSFORM_TIMING}
                opacityTiming={FLOW_OPACITY_TIMING}
                className={`font-num text-[14px] leading-[1.3] font-bold ${
                  safeFlowNum(analytics.netGamma, 0.005) >= 0 ? "text-[#054D28]" : "text-[#A72027]"
                }`}
              />
            </div>

            <div className="flex flex-col justify-center border-t border-l border-[#D5D8D2] px-3 py-1.5 @[540px]:border-t-0">
              <div className="text-[14px] font-medium leading-[1.2] text-[#555953]">Theta (Θ/d)</div>
              {animateNumbers ? (
                <NumberFlow
                  value={safeFlowNum(analytics.netThetaPerDay, 0.005)}
                  locales="en-US"
                  format={SIGNED_USD_FORMAT}
                  animated={animateNumbers}
                  respectMotionPreference
                  trend={0}
                  transformTiming={FLOW_TRANSFORM_TIMING}
                  spinTiming={FLOW_TRANSFORM_TIMING}
                  opacityTiming={FLOW_OPACITY_TIMING}
                  className={`font-num text-[14px] leading-[1.3] font-bold ${
                    safeFlowNum(analytics.netThetaPerDay, 0.005) >= 0 ? "text-[#054D28]" : "text-[#A72027]"
                  }`}
                />
              ) : (
                <div
                  className={`font-num text-[14px] leading-[1.3] font-bold ${
                    safeFlowNum(analytics.netThetaPerDay, 0.005) >= 0 ? "text-[#054D28]" : "text-[#A72027]"
                  }`}
                >
                  {fmtSignedUsd(safeFlowNum(analytics.netThetaPerDay, 0.005))}
                </div>
              )}
            </div>

            <div className="flex flex-col justify-center border-t border-l border-[#D5D8D2] px-3 py-1.5 @[540px]:border-t-0">
              <div className="text-[14px] font-medium leading-[1.2] text-[#555953]">10x wick liq</div>
              <div className="font-num text-[14px] leading-[1.3] font-bold text-[#A72027]">
                <NumberFlow
                  value={safeFlowNum(analytics.perpWickLiqProbPct, 0.5)}
                  locales="en-US"
                  format={INT_FORMAT}
                  suffix="%"
                  animated={animateNumbers}
                  respectMotionPreference
                  trend={0}
                  transformTiming={FLOW_TRANSFORM_TIMING}
                  spinTiming={FLOW_TRANSFORM_TIMING}
                  opacityTiming={FLOW_OPACITY_TIMING}
                />{" "}
                <span className="text-[#054D28]">vs 0%</span>
              </div>
            </div>
          </div>
        ) : (
          <div
            aria-hidden="true"
            className="grid min-h-[44px] grid-cols-3 divide-x divide-[#D5D8D2] border-t border-[#D5D8D2] bg-[#FFFFFF] @[540px]:grid-cols-6"
          >
            <div className="px-3 py-1.5" />
            <div className="px-3 py-1.5" />
            <div className="px-3 py-1.5" />
            <div className="px-3 py-1.5" />
            <div className="px-3 py-1.5" />
            <div className="px-3 py-1.5" />
          </div>
        )}
      </NumberFlowGroup>
      </div>
    </div>
  );
}
