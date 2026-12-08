import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";
import {
  determineWinningLeg,
  doesLegResolveYesAtPrice,
  type ContourStrip,
  type StripLegDescriptor,
} from "../lib/contour-strips";
import { clampNegZero, fmtPrice, fmtUsd } from "../lib/number-format";
import type { ContourSolution, LegAllocationInput } from "../lib/payoff-solver";
import type { OhlcCandle } from "../lib/pyth-onchain";
import { useTheme } from "../context/ThemeContext";

export interface LiveWinMapMotionProps {
  strip: ContourStrip | null;
  spotPrice: number;
  candles: OhlcCandle[];
  allocations: LegAllocationInput[];
  stakeUsdc: number;
  solution: ContourSolution | null;
}

interface TrajectorySpec {
  id: string;
  targetPrice: number;
  yTarget: number;
  yCtrl1: number;
  yCtrl2: number;
  d: string;
  isWinning: boolean;
  payoutUsdc: number;
  phaseOffset: number;
}

interface SegmentModel {
  index: number;
  leg: StripLegDescriptor;
  lowPrice: number;
  highPrice: number;
  rangeText: string;
  payoutUsdc: number;
  isWinning: boolean;
}

const SVG_W = 760;
const SVG_H = 132;
const X_HIST_START = 18;
const X_NOW = 286;
const X_END = 740;
const Y_TOP = 16;
const Y_BOT = 116;

function shortBandRange(leg: StripLegDescriptor, strip: ContourStrip): string {
  const asset = strip.asset;
  const fmt = (n: number) => {
    const safe = Number.isFinite(n) ? clampNegZero(n, 1e-6) : 0;
    if (asset === "BTC") {
      if (safe >= 1000 && safe % 100 === 0) {
        const k = safe / 1000;
        return `$${Number.isInteger(k) ? k.toFixed(0) : k.toFixed(1)}k`;
      }
      return `$${Math.round(safe).toLocaleString("en-US")}`;
    }
    return fmtPrice(safe, asset);
  };

  if (leg.rule.op === "categorical") {
    return leg.shortLabel || leg.label;
  }
  if (leg.rule.op === "lt" && leg.rule.high != null) {
    return `< ${fmt(leg.rule.high)}`;
  }
  if (leg.rule.op === "gt" && leg.rule.low != null) {
    return `> ${fmt(leg.rule.low)}`;
  }
  if (leg.rule.op === "range" && leg.rule.low != null && leg.rule.high != null) {
    return `${fmt(leg.rule.low)}–${fmt(leg.rule.high)}`;
  }
  return leg.shortLabel || leg.label;
}

function buildSmoothHistoryPath(points: ReadonlyArray<{ x: number; y: number }>): string {
  if (points.length === 0) return "";
  if (points.length === 1) return `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(points.length - 1, i + 2)];
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = Math.max(Y_TOP - 4, Math.min(Y_BOT + 4, p1.y + (p2.y - p0.y) / 6));
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = Math.max(Y_TOP - 4, Math.min(Y_BOT + 4, p2.y - (p3.y - p1.y) / 6));
    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d;
}

function evalCubicBezier(
  t: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  x3: number,
  y3: number,
): { x: number; y: number } {
  const u = 1 - t;
  const tt = t * t;
  const uu = u * u;
  const uuu = uu * u;
  const ttt = tt * t;
  return {
    x: uuu * x0 + 3 * uu * t * x1 + 3 * u * tt * x2 + ttt * x3,
    y: uuu * y0 + 3 * uu * t * y1 + 3 * u * tt * y2 + ttt * y3,
  };
}

export function LiveWinMapMotion({
  strip,
  spotPrice,
  candles,
  allocations,
  stakeUsdc,
  solution,
}: LiveWinMapMotionProps) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const histFillId = `winmap-hist-${uid}`;
  const winGlowId = `winmap-glow-${uid}`;
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === "dark";

  const [prefersReducedMotion, setPrefersReducedMotion] = useState<boolean>(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  });
  const [userPaused, setUserPaused] = useState<boolean>(false);
  const [scrubNorm, setScrubNorm] = useState<number | null>(null);

  const particleRefs = useRef<Array<SVGCircleElement | null>>([]);
  const pulsePathRefs = useRef<Array<SVGPathElement | null>>([]);
  const stripBarRef = useRef<HTMLDivElement | null>(null);
  const svgStageRef = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = (e: MediaQueryListEvent) => {
      setPrefersReducedMotion(e.matches);
    };
    setPrefersReducedMotion(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  const isPaused = userPaused || prefersReducedMotion;
  const safeStake = Number.isFinite(stakeUsdc) && stakeUsdc > 0 ? clampNegZero(stakeUsdc, 0.005) : 25;
  const asset = strip?.asset ?? "SOL";
  const effSpot = useMemo(() => {
    const raw =
      Number.isFinite(spotPrice) && spotPrice > 0
        ? spotPrice
        : strip && Number.isFinite(strip.anchorPrice) && strip.anchorPrice > 0
          ? strip.anchorPrice
          : 60;
    return clampNegZero(raw, 1e-6);
  }, [spotPrice, strip]);

  // Price domain [minP, maxP] anchored symmetrically around strip thresholds & live spot
  const { minP, maxP, boundaryPrices } = useMemo(() => {
    if (!strip || strip.legs.length === 0) {
      const lo = effSpot * 0.92;
      const hi = effSpot * 1.08;
      return {
        minP: lo,
        maxP: hi,
        boundaryPrices: [lo, effSpot * 0.97, effSpot, effSpot * 1.03, hi],
      };
    }

    if (solution && solution.curve.length >= 2) {
      const lo = solution.curve[0].price;
      const hi = solution.curve[solution.curve.length - 1].price;
      const n = strip.legs.length;
      if (strip.kind === "exhaustive_group" && strip.thresholds.length === n - 1) {
        const clampedThs = strip.thresholds.map((t) =>
          Math.max(lo + (hi - lo) * 0.05, Math.min(hi - (hi - lo) * 0.05, t)),
        );
        return {
          minP: lo,
          maxP: hi,
          boundaryPrices: [lo, ...clampedThs, hi],
        };
      }
      const step = (hi - lo) / n;
      const bounds = Array.from({ length: n + 1 }, (_, i) => lo + step * i);
      return { minP: lo, maxP: hi, boundaryPrices: bounds };
    }

    const ths = strip.thresholds.filter((t) => Number.isFinite(t) && t > 0);
    const minTh = ths.length > 0 ? Math.min(...ths) : effSpot * 0.95;
    const maxTh = ths.length > 0 ? Math.max(...ths) : effSpot * 1.05;
    const pad = Math.max((maxTh - minTh) * 0.48, effSpot * 0.04);
    const lo = Math.max(0.01, Math.min(minTh - pad, effSpot * 0.94));
    const hi = Math.max(maxTh + pad, effSpot * 1.06);
    const n = strip.legs.length;
    if (strip.kind === "exhaustive_group" && strip.thresholds.length === n - 1) {
      return { minP: lo, maxP: hi, boundaryPrices: [lo, ...strip.thresholds, hi] };
    }
    const step = (hi - lo) / n;
    return {
      minP: lo,
      maxP: hi,
      boundaryPrices: Array.from({ length: n + 1 }, (_, i) => lo + step * i),
    };
  }, [strip, solution, effSpot]);

  const evalPayoutAtPrice = useCallback(
    (price: number): number => {
      if (!strip) return 0;
      if (solution && solution.orders.length > 0) {
        let gross = 0;
        for (let i = 0; i < solution.orders.length; i++) {
          const ord = solution.orders[i];
          const yesWins = doesLegResolveYesAtPrice(ord.leg, price, strip);
          if ((ord.side === "yes") === yesWins) {
            gross += ord.expectedTokens;
          }
        }
        return clampNegZero(Math.max(0, gross), 0.005);
      }

      // Fallback estimate before solution hydrates
      const activeAllocs = allocations.filter((a) => a.weight > 0);
      const totalW = activeAllocs.reduce((acc, a) => acc + a.weight, 0);
      if (totalW <= 0) return 0;
      let gross = 0;
      for (const a of activeAllocs) {
        const leg = strip.legs[a.legIndex];
        if (!leg) continue;
        const spend = (safeStake * a.weight) / totalW;
        const px = Math.max(0.04, Math.min(0.96, a.side === "yes" ? leg.state.price : 1 - leg.state.price));
        const yesWins = doesLegResolveYesAtPrice(leg, price, strip);
        if ((a.side === "yes") === yesWins) {
          gross += (spend * 0.98) / px;
        }
      }
      return clampNegZero(Math.max(0, gross), 0.005);
    },
    [strip, solution, allocations, safeStake],
  );

  const yOfPrice = useCallback(
    (price: number): number => {
      const span = Math.max(maxP - minP, 1e-6);
      const norm = Math.max(0, Math.min(1, (price - minP) / span));
      return Y_BOT - norm * (Y_BOT - Y_TOP);
    },
    [minP, maxP],
  );

  // Piecewise-linear mapping between equal-width Win Strip columns and actual price bounds
  const priceFromStripNorm = useCallback(
    (norm: number): number => {
      const clamped = Math.max(0, Math.min(1, norm));
      const segCount = Math.max(1, boundaryPrices.length - 1);
      const scaled = clamped * segCount;
      const idx = Math.min(segCount - 1, Math.floor(scaled));
      const localFrac = scaled - idx;
      const p0 = boundaryPrices[idx] ?? minP;
      const p1 = boundaryPrices[idx + 1] ?? maxP;
      return p0 + localFrac * (p1 - p0);
    },
    [boundaryPrices, minP, maxP],
  );

  const stripNormFromPrice = useCallback(
    (price: number): number => {
      const segCount = Math.max(1, boundaryPrices.length - 1);
      if (price <= boundaryPrices[0]) return 0;
      if (price >= boundaryPrices[segCount]) return 1;
      for (let i = 0; i < segCount; i++) {
        const p0 = boundaryPrices[i];
        const p1 = boundaryPrices[i + 1];
        if (price >= p0 && price <= p1) {
          const local = (price - p0) / Math.max(p1 - p0, 1e-6);
          return (i + local) / segCount;
        }
      }
      return 0.5;
    },
    [boundaryPrices],
  );

  const segments = useMemo<SegmentModel[]>(() => {
    if (!strip) return [];
    return strip.legs.map((leg, i) => {
      const lo = boundaryPrices[i] ?? minP;
      const hi = boundaryPrices[i + 1] ?? maxP;
      const samplePrice =
        strip.kind === "exhaustive_group"
          ? 0.5 * (lo + hi)
          : leg.rule.op === "lt" && leg.rule.high != null
            ? Math.max(minP, leg.rule.high - (maxP - minP) * 0.06)
            : leg.rule.op === "gt" && leg.rule.low != null
              ? Math.min(maxP, leg.rule.low + (maxP - minP) * 0.06)
              : 0.5 * (lo + hi);

      const outcomeFromSolution =
        strip.kind === "exhaustive_group" ? solution?.bucketOutcomes[i]?.grossPayoutUsdc : undefined;
      const rawPayout =
        outcomeFromSolution != null && Number.isFinite(outcomeFromSolution)
          ? clampNegZero(Math.max(0, outcomeFromSolution), 0.005)
          : evalPayoutAtPrice(samplePrice);

      // A segment is marked winning when it returns a positive payout (> $0.50)
      const alloc = allocations.find((a) => a.legIndex === leg.index);
      const isPickedYes = Boolean(alloc && alloc.weight > 0 && alloc.side === "yes");
      const isWinning =
        strip.kind === "exhaustive_group"
          ? rawPayout > 0.5 && (isPickedYes || rawPayout > safeStake * 0.5)
          : rawPayout > 0.5;

      return {
        index: i,
        leg,
        lowPrice: lo,
        highPrice: hi,
        rangeText: shortBandRange(leg, strip),
        payoutUsdc: rawPayout,
        isWinning,
      };
    });
  }, [strip, boundaryPrices, minP, maxP, solution, evalPayoutAtPrice, allocations, safeStake]);

  const ySpot = yOfPrice(effSpot);

  // Left ~38% ("Recent path -> Now"): smooth spline of recent candles flowing into live beacon
  const { historyLinePath, historyAreaPath } = useMemo(() => {
    const sampleCount = 24;
    const recentCloses: number[] = [];
    if (candles.length >= 3) {
      const slice = candles.slice(-sampleCount);
      for (const c of slice) {
        if (Number.isFinite(c.close) && c.close > 0) recentCloses.push(c.close);
      }
    }
    if (recentCloses.length < 3) {
      const amp = Math.max((maxP - minP) * 0.11, effSpot * 0.008);
      for (let i = 0; i < sampleCount - 1; i++) {
        const phase = (i / (sampleCount - 1)) * Math.PI * 2.2;
        const wave = Math.sin(phase) * 0.55 + Math.cos(phase * 0.65) * 0.35;
        recentCloses.push(effSpot + wave * amp * (1 - (i / sampleCount) * 0.45));
      }
    }
    recentCloses.push(effSpot);

    const pts = recentCloses.map((px, idx) => {
      const frac = idx / Math.max(recentCloses.length - 1, 1);
      const x = X_HIST_START + frac * (X_NOW - X_HIST_START);
      const y = Math.max(Y_TOP + 2, Math.min(Y_BOT - 2, yOfPrice(px)));
      return { x, y };
    });

    const line = buildSmoothHistoryPath(pts);
    const area =
      pts.length >= 2
        ? `${line} L ${X_NOW.toFixed(1)} ${(SVG_H - 8).toFixed(1)} L ${X_HIST_START.toFixed(1)} ${(SVG_H - 8).toFixed(1)} Z`
        : "";
    return { historyLinePath: line, historyAreaPath: area };
  }, [candles, effSpot, minP, maxP, yOfPrice]);

  // Right ~62% ("Possible paths -> Your zones"): 6–7 graceful Bezier trajectories
  const trajectories = useMemo<TrajectorySpec[]>(() => {
    const targets: number[] = [];
    if (segments.length > 0) {
      for (const seg of segments) {
        const span = seg.highPrice - seg.lowPrice;
        targets.push(seg.lowPrice + span * 0.32);
        if (segments.length <= 3) {
          targets.push(seg.lowPrice + span * 0.72);
        }
      }
      if (segments.length >= 4) {
        // Add 2 extra outer/inner fan rays for 6 graceful trajectories across 4 zones
        const first = segments[0];
        const last = segments[segments.length - 1];
        targets.push(first.lowPrice + (first.highPrice - first.lowPrice) * 0.72);
        targets.push(last.lowPrice + (last.highPrice - last.lowPrice) * 0.68);
      }
    } else {
      for (let k = 0; k < 6; k++) {
        targets.push(minP + ((k + 0.5) / 6) * (maxP - minP));
      }
    }

    targets.sort((a, b) => b - a); // Top (highest price) to bottom (lowest price)
    const xCtrl1 = X_NOW + (X_END - X_NOW) * 0.34;
    const xCtrl2 = X_NOW + (X_END - X_NOW) * 0.68;

    return targets.map((targetPrice, idx) => {
      const yTarget = Math.max(Y_TOP + 2, Math.min(Y_BOT - 2, yOfPrice(targetPrice)));
      const dy = yTarget - ySpot;
      const yCtrl1 = ySpot + dy * 0.18;
      const yCtrl2 = ySpot + dy * 0.86;
      const d = `M ${X_NOW.toFixed(1)} ${ySpot.toFixed(1)} C ${xCtrl1.toFixed(1)} ${yCtrl1.toFixed(1)}, ${xCtrl2.toFixed(1)} ${yCtrl2.toFixed(1)}, ${X_END.toFixed(1)} ${yTarget.toFixed(1)}`;
      const payoutUsdc = evalPayoutAtPrice(targetPrice);
      const isWinning = payoutUsdc > 0.5;

      return {
        id: `traj-${idx}`,
        targetPrice,
        yTarget,
        yCtrl1,
        yCtrl2,
        d,
        isWinning,
        payoutUsdc,
        phaseOffset: (idx * 0.19) % 1,
      };
    });
  }, [segments, minP, maxP, yOfPrice, ySpot, evalPayoutAtPrice]);

  // Zero-re-render 60fps rAF loop driving glowing particles & flowing pulses on winning trajectories
  useEffect(() => {
    const xCtrl1 = X_NOW + (X_END - X_NOW) * 0.34;
    const xCtrl2 = X_NOW + (X_END - X_NOW) * 0.68;

    const placeAtProgress = (globalPhase: number) => {
      for (let i = 0; i < trajectories.length; i++) {
        const tr = trajectories[i];
        const circle = particleRefs.current[i];
        const pulsePath = pulsePathRefs.current[i];
        if (!tr.isWinning) {
          if (circle) circle.style.display = "none";
          if (pulsePath) pulsePath.style.display = "none";
          continue;
        }
        const t = (globalPhase + tr.phaseOffset) % 1;
        const pos = evalCubicBezier(t, X_NOW, ySpot, xCtrl1, tr.yCtrl1, xCtrl2, tr.yCtrl2, X_END, tr.yTarget);
        const fade = t < 0.12 ? t / 0.12 : t > 0.88 ? (1 - t) / 0.12 : 1;
        if (circle) {
          circle.style.display = isPaused ? "none" : "";
          circle.setAttribute("cx", pos.x.toFixed(1));
          circle.setAttribute("cy", pos.y.toFixed(1));
          circle.setAttribute("opacity", (0.92 * fade).toFixed(2));
        }
        if (pulsePath) {
          pulsePath.style.display = isPaused ? "none" : "";
          pulsePath.setAttribute("stroke-dashoffset", (-globalPhase * 190 - i * 28).toFixed(1));
        }
      }
    };

    if (isPaused) {
      placeAtProgress(0.55);
      return;
    }

    let rafId = 0;
    const periodMs = 3400;
    const tick = (nowMs: number) => {
      const phase = (nowMs % periodMs) / periodMs;
      placeAtProgress(phase);
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [trajectories, ySpot, isPaused]);

  const scrubPrice = scrubNorm !== null ? clampNegZero(priceFromStripNorm(scrubNorm), 1e-6) : null;
  const scrubPayout = scrubPrice !== null ? evalPayoutAtPrice(scrubPrice) : 0;
  const spotStripNorm = stripNormFromPrice(effSpot);

  const readoutInfo = useMemo(() => {
    if (scrubPrice === null || !strip) {
      return {
        text: `Spot ${fmtPrice(effSpot, asset)}`,
        winning: false,
        active: false,
      };
    }
    const isCategorical = strip.legs.some((l) => l.rule.op === "categorical");
    if (isCategorical) {
      const winIdx = determineWinningLeg(scrubPrice, strip.thresholds);
      const legLabel = strip.legs[winIdx]?.shortLabel ?? asset;
      return scrubPayout > 0.5
        ? {
            text: `If ${legLabel} → Win ${fmtUsd(scrubPayout, 2)}`,
            winning: true,
            active: true,
          }
        : {
            text: `If ${legLabel} → Max risk ${fmtUsd(safeStake, 0)}`,
            winning: false,
            active: true,
          };
    }
    return scrubPayout > 0.5
      ? {
          text: `If ${asset} = ${fmtPrice(scrubPrice, asset)} → Win ${fmtUsd(scrubPayout, 2)}`,
          winning: true,
          active: true,
        }
      : {
          text: `If ${asset} = ${fmtPrice(scrubPrice, asset)} → Max risk ${fmtUsd(safeStake, 0)}`,
          winning: false,
          active: true,
        };
  }, [scrubPrice, strip, effSpot, asset, scrubPayout, safeStake]);

  const handleStripPointer = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = stripBarRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const norm = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    setScrubNorm(norm);
  };

  const handleSvgPointer = (e: React.PointerEvent<SVGSVGElement>) => {
    const rect = svgStageRef.current?.getBoundingClientRect();
    if (!rect || rect.height <= 0) return;
    const relY = ((e.clientY - rect.top) / rect.height) * SVG_H;
    const priceFrac = Math.max(0, Math.min(1, (Y_BOT - relY) / Math.max(Y_BOT - Y_TOP, 1)));
    const hoveredPrice = minP + priceFrac * (maxP - minP);
    setScrubNorm(stripNormFromPrice(hoveredPrice));
  };

  const handleStripKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const base = scrubNorm ?? spotStripNorm;
    const step = e.shiftKey ? 0.12 : 0.04;
    if (e.key === "ArrowRight" || e.key === "ArrowUp") {
      e.preventDefault();
      setScrubNorm(Math.min(1, base + step));
    } else if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
      e.preventDefault();
      setScrubNorm(Math.max(0, base - step));
    } else if (e.key === "Home") {
      e.preventDefault();
      setScrubNorm(0.05);
    } else if (e.key === "End") {
      e.preventDefault();
      setScrubNorm(0.95);
    } else if (e.key === "Escape") {
      setScrubNorm(null);
    }
  };

  // Interactive scrub preview curve inside SVG when user scrubs either stage or win bar
  const scrubPreviewPath = useMemo(() => {
    if (scrubPrice === null) return null;
    const yEnd = Math.max(Y_TOP + 2, Math.min(Y_BOT - 2, yOfPrice(scrubPrice)));
    const dy = yEnd - ySpot;
    const xCtrl1 = X_NOW + (X_END - X_NOW) * 0.34;
    const xCtrl2 = X_NOW + (X_END - X_NOW) * 0.68;
    return {
      yEnd,
      d: `M ${X_NOW.toFixed(1)} ${ySpot.toFixed(1)} C ${xCtrl1.toFixed(1)} ${(ySpot + dy * 0.18).toFixed(1)}, ${xCtrl2.toFixed(1)} ${(ySpot + dy * 0.86).toFixed(1)}, ${X_END.toFixed(1)} ${yEnd.toFixed(1)}`,
    };
  }, [scrubPrice, yOfPrice, ySpot]);

  const spotPillText = fmtPrice(effSpot, asset);
  const spotPillWidth = Math.max(58, spotPillText.length * 7.2 + 16);
  const spotPillY = ySpot > 38 ? ySpot - 26 : ySpot + 10;

  return (
    <section
      data-testid="live-win-map"
      aria-label="Interactive win map"
      className="wise-card p-4 sm:p-5"
    >
      {/* Header Row: Title + Live Hover/Scrub Readout Pill + WCAG 2.2.2 Pause/Play */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <h3 className="font-display text-[16px] font-bold tracking-[-0.015em] text-[#163300]">
            Win map
          </h3>
          <span
            aria-live="polite"
            className={`inline-flex min-h-[28px] items-center rounded-full px-3 py-1 font-num text-[14px] font-semibold transition-colors duration-150 ${
              readoutInfo.active && readoutInfo.winning
                ? "bg-[#E2F6D5] text-[#163300]"
                : readoutInfo.active
                  ? "bg-[#F3F5F1] text-[#454745]"
                  : "bg-[#F3F5F1] text-[#163300]"
            }`}
          >
            {readoutInfo.text}
          </span>
        </div>

        <button
          type="button"
          onClick={() => setUserPaused((prev) => !prev)}
          aria-label={isPaused ? "Play price animation" : "Pause price animation"}
          title={isPaused ? "Play price animation" : "Pause price animation"}
          className="inline-flex h-[32px] w-[32px] min-h-[32px] min-w-[32px] shrink-0 items-center justify-center rounded-full border border-[#D5D8D2] bg-[#F3F5F1] text-[#163300] transition-colors duration-150 hover:border-[#B9BDB5] hover:bg-[#E4E8E1]"
        >
          {isPaused ? (
            <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
          ) : (
            <Pause className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
          )}
        </button>
      </div>

      {/* 60fps Interactive SVG Trajectory Stage (height ~ 132px) */}
      <div
        className={`mt-3 overflow-hidden rounded-[18px] border ${
          isDark ? "border-[#2A372C] bg-[#131A14]" : "border-[#D5D8D2] bg-[#F3F5F1]"
        }`}
      >
        <svg
          ref={svgStageRef}
          viewBox={`0 0 ${SVG_W} ${SVG_H}`}
          role="img"
          aria-label={`Price trajectory fan from current ${asset} price ${spotPillText} into Friday outcome zones`}
          onPointerMove={handleSvgPointer}
          onPointerDown={handleSvgPointer}
          onPointerLeave={() => setScrubNorm(null)}
          className="block h-[128px] w-full cursor-crosshair select-none touch-pan-y"
        >
          <defs>
            <linearGradient id={histFillId} x1="0" y1="0" x2="0" y2="1">
              <stop
                offset="0%"
                stopColor={isDark ? "#9FE870" : "#163300"}
                stopOpacity={isDark ? 0.22 : 0.14}
              />
              <stop offset="100%" stopColor={isDark ? "#9FE870" : "#163300"} stopOpacity={0.0} />
            </linearGradient>
            <linearGradient id={winGlowId} x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#9FE870" stopOpacity={0.0} />
              <stop offset="100%" stopColor="#9FE870" stopOpacity={isDark ? 0.24 : 0.34} />
            </linearGradient>
          </defs>

          {/* Subtle Shaded Right-Edge Winning Zone Bands */}
          {segments.map((seg) => {
            if (!seg.isWinning) return null;
            const yTop = Math.max(4, yOfPrice(seg.highPrice));
            const yBot = Math.min(SVG_H - 4, yOfPrice(seg.lowPrice));
            const bandH = Math.max(6, yBot - yTop);
            return (
              <rect
                key={`winband-${seg.index}`}
                x={X_NOW}
                y={yTop}
                width={SVG_W - X_NOW}
                height={bandH}
                fill={`url(#${winGlowId})`}
              />
            );
          })}

          {/* Threshold Horizontal Guides on Future Side */}
          {(strip?.thresholds ?? []).map((th, idx) => {
            const yTh = yOfPrice(th);
            if (yTh < Y_TOP - 4 || yTh > Y_BOT + 4) return null;
            return (
              <line
                key={`th-guide-${idx}`}
                x1={X_NOW}
                x2={X_END + 6}
                y1={yTh}
                y2={yTh}
                stroke={isDark ? "#2A372C" : "#C5C9C1"}
                strokeWidth={1}
                strokeDasharray="3 4"
              />
            );
          })}

          {/* Vertical "Now" Axis Divider */}
          <line
            x1={X_NOW}
            x2={X_NOW}
            y1={10}
            y2={SVG_H - 10}
            stroke={isDark ? "#3C4D3F" : "#B9BDB5"}
            strokeWidth={1}
            strokeDasharray="2 3"
          />

          {/* Left ~38%: Recent Candle Spline -> Live Beacon */}
          {historyAreaPath && <path d={historyAreaPath} fill={`url(#${histFillId})`} />}
          {historyLinePath && (
            <path
              d={historyLinePath}
              fill="none"
              stroke={isDark ? "#9FE870" : "#163300"}
              strokeWidth={2.25}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}

          {/* Right ~62%: Possible Friday Trajectories */}
          {trajectories.map((tr, idx) => (
            <g key={tr.id}>
              <path
                d={tr.d}
                fill="none"
                stroke={
                  tr.isWinning
                    ? isDark
                      ? "#9FE870"
                      : "#1F7A34"
                    : isDark
                      ? "#4A5C4D"
                      : "#B9BDB5"
                }
                strokeWidth={tr.isWinning ? 2.1 : 1.35}
                strokeOpacity={tr.isWinning ? (isDark ? 0.54 : 0.45) : 0.78}
                strokeDasharray={tr.isWinning ? undefined : "3 4"}
                strokeLinecap="round"
              />
              {tr.isWinning && (
                <path
                  ref={(el) => {
                    pulsePathRefs.current[idx] = el;
                  }}
                  d={tr.d}
                  fill="none"
                  stroke={isDark ? "#EAF4E4" : "#163300"}
                  strokeWidth={2.3}
                  strokeOpacity={isDark ? 0.9 : 0.78}
                  strokeDasharray="24 166"
                  strokeLinecap="round"
                  style={{ display: isPaused ? "none" : undefined }}
                />
              )}
              <circle
                cx={X_END}
                cy={tr.yTarget}
                r={tr.isWinning ? 4.2 : 2.8}
                fill={tr.isWinning ? "#9FE870" : isDark ? "#1E2720" : "#FFFFFF"}
                stroke={
                  tr.isWinning
                    ? isDark
                      ? "#0F1410"
                      : "#163300"
                    : isDark
                      ? "#58705B"
                      : "#8D9389"
                }
                strokeWidth={tr.isWinning ? 1.75 : 1.25}
              />
              {tr.isWinning && (
                <circle
                  ref={(el) => {
                    particleRefs.current[idx] = el;
                  }}
                  cx={X_NOW}
                  cy={ySpot}
                  r={3.6}
                  fill="#9FE870"
                  stroke={isDark ? "#0F1410" : "#163300"}
                  strokeWidth={1.6}
                  style={{ display: isPaused ? "none" : undefined }}
                />
              )}
            </g>
          ))}

          {/* Interactive Hover / Scrub Trajectory Highlight */}
          {scrubPreviewPath && (
            <g pointerEvents="none">
              <path
                d={scrubPreviewPath.d}
                fill="none"
                stroke={isDark ? "#EAF4E4" : "#163300"}
                strokeWidth={2.6}
                strokeLinecap="round"
              />
              <circle
                cx={X_END}
                cy={scrubPreviewPath.yEnd}
                r={5.2}
                fill={scrubPayout > 0.5 ? "#9FE870" : isDark ? "#1E2720" : "#FFFFFF"}
                stroke={isDark ? "#EAF4E4" : "#163300"}
                strokeWidth={2}
              />
            </g>
          )}

          {/* Concentric Live Spot Beacon */}
          <g pointerEvents="none">
            {!isPaused && (
              <circle
                cx={X_NOW}
                cy={ySpot}
                r={11}
                fill="#9FE870"
                className="wise-beacon-ping"
                style={{ transformOrigin: `${X_NOW}px ${ySpot}px` }}
              />
            )}
            <circle cx={X_NOW} cy={ySpot} r={8.5} fill="#9FE870" fillOpacity={0.48} />
            <circle
              cx={X_NOW}
              cy={ySpot}
              r={4.75}
              fill={isDark ? "#9FE870" : "#163300"}
              stroke={isDark ? "#131A14" : "#FFFFFF"}
              strokeWidth={1.75}
            />
            <rect
              x={X_NOW - spotPillWidth / 2}
              y={spotPillY}
              width={spotPillWidth}
              height={18}
              rx={9}
              fill={isDark ? "#9FE870" : "#163300"}
            />
            <text
              x={X_NOW}
              y={spotPillY + 12.5}
              textAnchor="middle"
              fill={isDark ? "#163300" : "#FFFFFF"}
              fontSize={11}
              fontWeight={700}
              fontFamily="Inter, -apple-system, sans-serif"
            >
              {spotPillText}
            </text>
          </g>
        </svg>
      </div>

      {/* Bottom Interactive Win Strip (>= 48px tall) Aligned Across All Price Zones */}
      {segments.length > 0 && (
        <div
          ref={stripBarRef}
          tabIndex={0}
          role="slider"
          aria-label={`${asset} outcome price scrubber`}
          aria-valuemin={Math.round(minP * 100) / 100}
          aria-valuemax={Math.round(maxP * 100) / 100}
          aria-valuenow={Math.round((scrubPrice ?? effSpot) * 100) / 100}
          aria-valuetext={readoutInfo.text}
          onPointerMove={handleStripPointer}
          onPointerDown={handleStripPointer}
          onPointerLeave={() => setScrubNorm(null)}
          onKeyDown={handleStripKeyDown}
          className="relative mt-3 flex min-h-[54px] w-full cursor-ew-resize select-none overflow-hidden rounded-[16px] border border-[#D5D8D2] bg-[#F3F5F1] touch-pan-y"
        >
          {segments.map((seg, idx) => (
            <div
              key={seg.leg.index}
              className={`flex min-h-[54px] min-w-0 flex-1 flex-col justify-center px-2 py-1.5 sm:px-3 transition-colors duration-150 ${
                idx > 0 ? "border-l border-[#D5D8D2]" : ""
              } ${
                seg.isWinning
                  ? "bg-[#9FE870] text-[#163300]"
                  : "bg-[#F3F5F1] text-[#454745]"
              }`}
            >
              <span
                className={`relative z-10 truncate font-display text-[14px] sm:text-[15px] leading-[1.2] ${
                  seg.isWinning ? "font-extrabold text-[#163300]" : "font-semibold text-[#454745]"
                }`}
              >
                {seg.isWinning ? (
                  <>
                    <span className="sm:hidden">{`Win ${fmtUsd(seg.payoutUsdc, 0)}`}</span>
                    <span className="hidden sm:inline">{`Win ${fmtUsd(seg.payoutUsdc, 2)}`}</span>
                  </>
                ) : (
                  <>
                    <span className="sm:hidden">{`Risk ${fmtUsd(safeStake, 0)}`}</span>
                    <span className="hidden sm:inline">{`Max risk ${fmtUsd(safeStake, 0)}`}</span>
                  </>
                )}
              </span>
              <span
                className={`relative z-10 mt-0.5 truncate font-num text-[14px] leading-[1.2] ${
                  seg.isWinning ? "font-semibold text-[#163300]" : "font-medium text-[#555953]"
                }`}
              >
                {seg.rangeText}
              </span>
            </div>
          ))}

          {/* Live Vertical Spot Pin (subtle behind text so digits never strike through) */}
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute inset-y-0 z-0 w-[2px] -translate-x-1/2 ${
              isDark ? "bg-[#EAF4E4]/28" : "bg-[#163300]/20"
            }`}
            style={{ left: `${(spotStripNorm * 100).toFixed(2)}%` }}
          >
            <span
              className={`absolute -top-0.5 left-1/2 h-2.5 w-2.5 -translate-x-1/2 rounded-full border-2 ${
                isDark ? "border-[#131A14] bg-[#EAF4E4]" : "border-[#FFFFFF] bg-[#163300]"
              }`}
            />
            <span
              className={`absolute -bottom-0.5 left-1/2 h-2 w-2 -translate-x-1/2 rounded-full ${
                isDark ? "bg-[#EAF4E4]" : "bg-[#163300]"
              }`}
            />
          </div>

          {/* Magnetic Hover / Touch Scrubber Line */}
          {scrubNorm !== null && (
            <div
              aria-hidden="true"
              className={`pointer-events-none absolute inset-y-0 z-20 w-[2px] -translate-x-1/2 ${
                isDark ? "bg-[#EAF4E4]/85" : "bg-[#163300]/80"
              }`}
              style={{ left: `${(scrubNorm * 100).toFixed(2)}%` }}
            >
              <span
                className={`absolute bottom-1 left-1/2 h-3 w-3 -translate-x-1/2 rounded-full border-2 ${
                  isDark ? "border-[#131A14] bg-[#9FE870]" : "border-[#163300] bg-[#FFFFFF]"
                }`}
              />
            </div>
          )}
        </div>
      )}
    </section>
  );
}

export default LiveWinMapMotion;
