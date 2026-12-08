import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineStyle,
  createChart,
  type HistogramData,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type UTCTimestamp,
} from "lightweight-charts";
import { ExternalLink } from "lucide-react";
import { useTheme } from "../context/ThemeContext";
import { PYTH_DEVNET_FEEDS, solscanAccount } from "../lib/constants";
import type { ContourStrip, StripLegDescriptor } from "../lib/contour-strips";
import { clampNegZero, fmtPrice } from "../lib/number-format";
import {
  computeGaussianFairProbabilities,
  type ContourSolution,
  type LegAllocationInput,
} from "../lib/payoff-solver";
import { quoteVirtualLadderRungs } from "../lib/pm-amm-helpers";
import {
  intervalToSeconds,
  type CandleInterval,
  type OhlcCandle,
  type PythOnChainPrice,
} from "../lib/pyth-onchain";
import {
  PayoffPriceBandsPrimitive,
  VolatilityConePrimitive,
  type PriceBandSpec,
} from "./chart-primitives";
import { CryptoLogo } from "./CryptoLogo";

export interface LivePriceStripChartProps {
  strip: ContourStrip | null;
  pythPrice: PythOnChainPrice | null;
  candles: OhlcCandle[];
  interval: CandleInterval;
  onChangeInterval: (i: CandleInterval) => void;
  highlightedBuckets: number[];
  allocations: LegAllocationInput[];
  solution: ContourSolution | null;
  onClickBand: (legIndex: number, flipPolarity: boolean) => void;
  onSelectDepthSize?: (usdcSize: number) => void;
}

const TIMEFRAMES: readonly CandleInterval[] = ["1m", "5m", "15m", "1h"];

function buildChartThemeOptions(dark: boolean) {
  return {
    layout: {
      background: { type: ColorType.Solid, color: dark ? "#161D17" : "#FFFFFF" },
      textColor: dark ? "#B8C5BA" : "#454745",
      fontFamily: "Inter, -apple-system, BlinkMacSystemFont, sans-serif",
      fontSize: 11,
      attributionLogo: false,
    },
    grid: {
      vertLines: { color: dark ? "#1F2921" : "#EEF0EC" },
      horzLines: { color: dark ? "#1F2921" : "#EEF0EC" },
    },
    crosshair: {
      mode: CrosshairMode.Normal,
      vertLine: {
        color: dark ? "#58705B" : "#8D9389",
        width: 1 as const,
        style: LineStyle.Dashed,
        labelBackgroundColor: dark ? "#244A12" : "#163300",
      },
      horzLine: {
        color: dark ? "#58705B" : "#8D9389",
        width: 1 as const,
        style: LineStyle.Dashed,
        labelBackgroundColor: dark ? "#244A12" : "#163300",
      },
    },
    rightPriceScale: {
      borderColor: dark ? "#2A372C" : "#D5D8D2",
      scaleMargins: { top: 0.08, bottom: 0.2 },
    },
    timeScale: {
      borderColor: dark ? "#2A372C" : "#D5D8D2",
    },
  };
}

function buildCandleSeriesColors(dark: boolean) {
  return {
    upColor: dark ? "#7CE8A8" : "#1F7A34",
    downColor: dark ? "#FF8E96" : "#A72027",
    wickUpColor: dark ? "#7CE8A8" : "#1F7A34",
    wickDownColor: dark ? "#FF8E96" : "#A72027",
  };
}

function formatCountdownCompact(endTs: number, nowTs: number): string {
  const diff = Math.max(endTs - nowTs, 0);
  if (diff === 0) return "Closed";
  const d = Math.floor(diff / 86400);
  const h = Math.floor((diff % 86400) / 3600);
  const m = Math.floor((diff % 3600) / 60);
  if (d > 0) return `${d}d left`;
  if (h > 0) return `${h}h left`;
  return `${Math.max(1, m)}m left`;
}

function formatLadderZoneRange(leg: StripLegDescriptor, strip: ContourStrip): string {
  const fmt = (n: number) => fmtPrice(clampNegZero(n, 1e-6), strip.asset);
  if (leg.rule.op === "categorical") {
    return leg.shortLabel || leg.label;
  }
  if (leg.rule.op === "gt" && leg.rule.low != null) {
    return `Over ${fmt(leg.rule.low)}`;
  }
  if (leg.rule.op === "lt" && leg.rule.high != null) {
    return `Under ${fmt(leg.rule.high)}`;
  }
  if (leg.rule.op === "range" && leg.rule.low != null && leg.rule.high != null) {
    return `${fmt(leg.rule.low)}–${fmt(leg.rule.high)}`;
  }
  return leg.shortLabel || leg.label;
}

/**
 * Isolated countdown leaf so 1-second expiry ticks never re-render
 * the TradingView canvas, Gaussian fair-value math, or virtual ladder.
 */
function ExpiryCountdown({ endTs }: { endTs: number }) {
  const [nowTs, setNowTs] = useState(() => Math.floor(Date.now() / 1000));
  const isUrgent = endTs - nowTs < 7200;

  useEffect(() => {
    const intervalMs = isUrgent ? 1000 : 30_000;
    const id = window.setInterval(() => {
      setNowTs(Math.floor(Date.now() / 1000));
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [endTs, isUrgent]);

  return (
    <span className="inline-flex items-center whitespace-nowrap rounded-full border border-[#D5D8D2] bg-[#F3F5F1] px-2.5 py-0.5 font-num text-[14px] font-semibold text-[#454745]">
      {formatCountdownCompact(endTs, nowTs)}
    </span>
  );
}

export function LivePriceStripChart({
  strip,
  pythPrice,
  candles,
  interval,
  onChangeInterval,
  highlightedBuckets,
  allocations,
  solution,
  onClickBand,
  onSelectDepthSize,
}: LivePriceStripChartProps) {
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === "dark";
  const isDarkRef = useRef(isDark);
  isDarkRef.current = isDark;

  const containerRef = useRef<HTMLDivElement>(null);
  const tfGroupRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candleSeriesRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const volumeSeriesRef = useRef<ISeriesApi<"Histogram"> | null>(null);
  const bandsPrimitiveRef = useRef<PayoffPriceBandsPrimitive | null>(null);
  const conePrimitiveRef = useRef<VolatilityConePrimitive | null>(null);
  const priceLinesRef = useRef<IPriceLine[]>([]);
  const lastHoveredTimeRef = useRef<unknown>(null);
  const candlesCountRef = useRef<number>(0);
  const chartWidthRef = useRef<number>(640);
  const isCompactWidthRef = useRef<boolean>(false);
  const framedKeyRef = useRef<string>("");

  const [showCone, setShowCone] = useState(true);
  const [isCompactChart, setIsCompactChart] = useState(false);
  const [focusedLegIdx, setFocusedLegIdx] = useState<number | null>(0);
  const [hoverOhlc, setHoverOhlc] = useState<{
    open: number;
    high: number;
    low: number;
    close: number;
  } | null>(null);

  const asset = strip?.asset ?? "SOL";
  const dec = PYTH_DEVNET_FEEDS[asset].decimals;
  const spot = pythPrice?.price ?? strip?.anchorPrice ?? 61.0;
  const impliedVol = solution?.impliedVol ?? 0.72;

  const fairProbs = useMemo(() => {
    if (!strip) return [];
    return computeGaussianFairProbabilities(strip, spot, impliedVol);
  }, [strip, spot, impliedVol]);

  const effectiveFocusIdx =
    strip && focusedLegIdx != null && focusedLegIdx < strip.legs.length
      ? focusedLegIdx
      : (highlightedBuckets[0] ?? 0);

  const virtualRungs = useMemo(() => {
    if (!strip) return [];
    const leg = strip.legs[effectiveFocusIdx];
    if (!leg) return [];
    const alloc = allocations.find((a) => a.legIndex === effectiveFocusIdx);
    return quoteVirtualLadderRungs(leg.market, alloc?.side ?? "yes").slice(0, 4);
  }, [strip, effectiveFocusIdx, allocations]);

  // Initialize TradingView lightweight-charts v5 canvas + primitives
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const initialWidth = Math.max(200, Math.floor(el.clientWidth || 640));
    const rawInitialHeight = Math.floor(el.clientHeight || 312);
    const initialHeight = Math.max(240, rawInitialHeight);
    const initialCompact = initialWidth < 520;
    chartWidthRef.current = initialWidth;
    isCompactWidthRef.current = initialCompact;
    framedKeyRef.current = "";
    setIsCompactChart(initialCompact);

    const themeOpts = buildChartThemeOptions(isDarkRef.current);
    const chart = createChart(el, {
      width: initialWidth,
      height: initialHeight,
      ...themeOpts,
      timeScale: {
        ...themeOpts.timeScale,
        timeVisible: true,
        secondsVisible: false,
        fixLeftEdge: true,
        uniformDistribution: true,
        rightOffset: initialCompact ? 5 : 10,
        barSpacing: 7,
      },
    });

    const candleSeries = chart.addSeries(CandlestickSeries, {
      ...buildCandleSeriesColors(isDarkRef.current),
      borderVisible: false,
      priceFormat: {
        type: "price",
        precision: dec,
        minMove: dec === 0 ? 1 : 0.01,
      },
    });

    const volumeSeries = chart.addSeries(HistogramSeries, {
      priceFormat: { type: "volume" },
      priceScaleId: "",
      priceLineVisible: false,
      lastValueVisible: false,
    });
    volumeSeries.priceScale().applyOptions({
      scaleMargins: { top: 0.84, bottom: 0 },
    });

    const bandsPrim = new PayoffPriceBandsPrimitive([]);
    const conePrim = new VolatilityConePrimitive(null);
    candleSeries.attachPrimitive(bandsPrim);
    candleSeries.attachPrimitive(conePrim);

    chart.subscribeCrosshairMove((param) => {
      if (!param.time || !param.seriesData) {
        if (lastHoveredTimeRef.current !== null) {
          lastHoveredTimeRef.current = null;
          setHoverOhlc(null);
        }
        return;
      }
      if (param.time === lastHoveredTimeRef.current) return;
      lastHoveredTimeRef.current = param.time;
      const d = param.seriesData.get(candleSeries) as
        | { open: number; high: number; low: number; close: number }
        | undefined;
      if (d && typeof d.close === "number") {
        setHoverOhlc(d);
      } else {
        setHoverOhlc(null);
      }
    });

    chartRef.current = chart;
    candleSeriesRef.current = candleSeries;
    volumeSeriesRef.current = volumeSeries;
    bandsPrimitiveRef.current = bandsPrim;
    conePrimitiveRef.current = conePrim;

    const ro = new ResizeObserver(() => {
      const width = Math.floor(el.clientWidth);
      const rawH = Math.floor(el.clientHeight || 312);
      const height = Math.max(240, rawH);
      if (width > 0) {
        chartWidthRef.current = width;
        const compact = width < 520;
        chart.applyOptions({ width, height });
        chart.timeScale().applyOptions({ rightOffset: compact ? 5 : 10 });
        if (compact !== isCompactWidthRef.current) {
          isCompactWidthRef.current = compact;
          setIsCompactChart(compact);
          if (candlesCountRef.current > 0) {
            chart.timeScale().setVisibleLogicalRange({
              from: Math.max(0, candlesCountRef.current - (compact ? 42 : 76)),
              to: candlesCountRef.current + (compact ? 5 : 11),
            });
          }
        }
      }
    });
    ro.observe(el);

    return () => {
      ro.disconnect();
      priceLinesRef.current = [];
      chart.remove();
      chartRef.current = null;
      candleSeriesRef.current = null;
      volumeSeriesRef.current = null;
      bandsPrimitiveRef.current = null;
      conePrimitiveRef.current = null;
    };
  }, [dec]);

  // 0ms live Light <-> Dark theme update on TradingView lightweight-charts v5 canvas
  useEffect(() => {
    chartRef.current?.applyOptions(buildChartThemeOptions(isDark));
    candleSeriesRef.current?.applyOptions(buildCandleSeriesColors(isDark));
  }, [isDark]);

  // Feed candles & volume into TradingView v5 canvas
  useEffect(() => {
    const cSeries = candleSeriesRef.current;
    const vSeries = volumeSeriesRef.current;
    const chart = chartRef.current;
    if (!cSeries || !vSeries || !chart || candles.length === 0) return;

    const byTime = new Map<number, OhlcCandle>();
    for (const c of candles) byTime.set(c.time, c);
    const sorted = Array.from(byTime.values()).sort((a, b) => a.time - b.time);
    candlesCountRef.current = sorted.length;

    cSeries.setData(
      sorted.map((c) => ({
        time: c.time as UTCTimestamp,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
      })),
    );
    const volBars: HistogramData<UTCTimestamp>[] = sorted.map((c) => ({
      time: c.time as UTCTimestamp,
      value: c.volume,
      color:
        c.close >= c.open
          ? isDark
            ? "rgba(124, 232, 168, 0.22)"
            : "rgba(31, 122, 52, 0.20)"
          : isDark
            ? "rgba(255, 142, 150, 0.20)"
            : "rgba(167, 32, 39, 0.18)",
    }));
    vSeries.setData(volBars);

    const width = Math.max(
      200,
      Math.floor(containerRef.current?.clientWidth || chartWidthRef.current || 640),
    );
    const compact = width < 520;
    const frameKey = `${strip?.id ?? "default"}:${interval}:${compact ? "m" : "d"}:${sorted.length}`;
    if (framedKeyRef.current !== frameKey) {
      framedKeyRef.current = frameKey;
      chart.timeScale().applyOptions({ rightOffset: compact ? 5 : 10 });
      chart.timeScale().setVisibleLogicalRange({
        from: Math.max(0, sorted.length - (compact ? 42 : 76)),
        to: sorted.length + (compact ? 5 : 11),
      });
    }
  }, [candles, strip?.id, interval, isDark]);

  // Live Pyth Spot line + Strike Threshold lines + Custom Canvas Profit/Loss Bands & Volatility Cone
  useEffect(() => {
    const series = candleSeriesRef.current;
    const bandsPrim = bandsPrimitiveRef.current;
    const conePrim = conePrimitiveRef.current;
    if (!series) return;

    for (const pl of priceLinesRef.current) {
      series.removePriceLine(pl);
    }
    priceLinesRef.current = [];

    if (Number.isFinite(spot) && spot > 0) {
      priceLinesRef.current.push(
        series.createPriceLine({
          price: spot,
          color: isDark ? "#8AB4FF" : "#1D4ED8",
          lineWidth: 1,
          lineStyle: LineStyle.Solid,
          axisLabelVisible: true,
          title: "Pyth",
        }),
      );
    }

    const thresholds = strip?.thresholds ?? [];
    thresholds.forEach((th) => {
      priceLinesRef.current.push(
        series.createPriceLine({
          price: th,
          color: isDark ? "#58705B" : "#8D9389",
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: true,
          title: "",
        }),
      );
    });

    if (bandsPrim && solution && solution.curve.length > 1) {
      const specs: PriceBandSpec[] = [];
      const curve = solution.curve;
      let runStart = 0;
      let runProfit = curve[0].contourPnlUsdc > 0.01;
      for (let i = 1; i <= curve.length; i++) {
        const isEnd = i === curve.length;
        const nextProfit = !isEnd && curve[i].contourPnlUsdc > 0.01;
        if (isEnd || nextProfit !== runProfit) {
          const minP = curve[runStart].price;
          const maxP = curve[i - 1].price;
          if (maxP > minP) {
            specs.push({
              id: `band-${runStart}`,
              minPrice: minP,
              maxPrice: maxP,
              fillColor: runProfit
                ? isDark
                  ? "rgba(159, 232, 112, 0.12)"
                  : "rgba(159, 232, 112, 0.22)"
                : isDark
                  ? "rgba(255, 142, 150, 0.085)"
                  : "rgba(252, 232, 233, 0.42)",
            });
          }
          runStart = i;
          runProfit = nextProfit;
        }
      }
      solution.analytics.breakevenPrices.slice(0, 2).forEach((be, idx) => {
        specs.push({
          id: `be-${idx}`,
          minPrice: be,
          maxPrice: be,
          fillColor: "transparent",
          borderPrice: be,
          borderColor: isDark ? "#238636" : "#1F7A34",
          borderStyle: LineStyle.Dotted,
          axisLabel: "BE",
        });
      });
      bandsPrim.setBands(specs);
    } else if (bandsPrim) {
      bandsPrim.setBands([]);
    }

    if (conePrim && candlesCountRef.current > 0) {
      conePrim.setParams({
        spotPrice: spot,
        annualizedVol: impliedVol,
        anchorLogicalIndex: candlesCountRef.current - 1,
        horizonBars: isCompactChart ? 5 : 12,
        barIntervalSec: intervalToSeconds(interval),
        enabled: showCone,
      });
    }
  }, [
    spot,
    strip?.id,
    strip?.thresholds,
    solution,
    impliedVol,
    interval,
    showCone,
    isCompactChart,
    candles.length,
    isDark,
  ]);

  const handleTimeframeKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, currentIdx: number) => {
    let nextIdx: number | null = null;
    if (e.key === "ArrowRight") nextIdx = (currentIdx + 1) % TIMEFRAMES.length;
    else if (e.key === "ArrowLeft")
      nextIdx = (currentIdx - 1 + TIMEFRAMES.length) % TIMEFRAMES.length;
    else if (e.key === "Home") nextIdx = 0;
    else if (e.key === "End") nextIdx = TIMEFRAMES.length - 1;
    if (nextIdx === null) return;

    e.preventDefault();
    const nextTf = TIMEFRAMES[nextIdx];
    onChangeInterval(nextTf);
    const buttons = tfGroupRef.current?.querySelectorAll<HTMLButtonElement>("button");
    buttons?.[nextIdx]?.focus({ preventScroll: true });
  };

  const displayOhlc = hoverOhlc ?? (candles.length > 0 ? candles[candles.length - 1] : null);
  const safeIvPct = Math.max(0, Math.round(clampNegZero(impliedVol * 100)));

  const shortMarketTitle = strip
    ? strip.id === "crypto-basket-dec25"
      ? "Majors"
      : `${strip.asset}/USD`
    : "Loading…";

  return (
    <div className="pane-container flex w-full flex-col bg-[#FFFFFF] text-[#0E0F0C]">
      {/* Compact Chart Header Bar with Semantic H2 */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[#D5D8D2] bg-[#FFFFFF] px-4 py-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {strip && <CryptoLogo asset={strip.asset} size={20} />}
          <h2 className="whitespace-nowrap font-display text-[15px] font-extrabold tracking-[-0.015em] text-[#163300]">
            {shortMarketTitle}
          </h2>
          {strip && <ExpiryCountdown endTs={strip.endTs} />}
          <span
            className="hidden sm:inline-flex items-center whitespace-nowrap rounded-full border border-[#D5D8D2] bg-[#F3F5F1] px-2.5 py-0.5 font-num text-[14px] font-semibold text-[#454745]"
            title="Implied volatility derived from on-chain pm-AMM Gaussian reserves"
          >
            IV {safeIvPct}%
          </span>
          {displayOhlc && (
            <div className="chart-ohlc-readout items-center gap-2 font-num text-[14px] text-[#454745]">
              <span>O {clampNegZero(displayOhlc.open).toFixed(dec)}</span>
              <span>H {clampNegZero(displayOhlc.high).toFixed(dec)}</span>
              <span>L {clampNegZero(displayOhlc.low).toFixed(dec)}</span>
              <span
                className={`font-semibold ${
                  displayOhlc.close >= displayOhlc.open ? "text-[#054D28]" : "text-[#A72027]"
                }`}
              >
                C {clampNegZero(displayOhlc.close).toFixed(dec)}
              </span>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowCone((v) => !v)}
            aria-pressed={showCone}
            className={`hidden sm:inline-flex min-h-[30px] items-center rounded-full border px-3 text-[14px] font-semibold transition-colors ${
              showCone
                ? "border-[#1D4ED8]/40 bg-[#E8F0FE] text-[#1D4ED8]"
                : "border-[#D5D8D2] bg-[#F3F5F1] text-[#454745] hover:text-[#163300]"
            }`}
            title="Toggle +-1sigma / +-2sigma volatility probability cone"
          >
            Vol cone
          </button>

          {strip && (
            <a
              href={solscanAccount(strip.groupPda)}
              target="_blank"
              rel="noopener noreferrer"
              className="hidden sm:inline-flex min-h-[30px] items-center gap-1 rounded-full px-2.5 text-[14px] font-semibold text-[#454745] transition-colors hover:bg-[#F3F5F1] hover:text-[#163300]"
            >
              <span>Contract</span>
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          )}

          <div
            ref={tfGroupRef}
            role="group"
            aria-label="Chart timeframe"
            className="flex items-center rounded-full border border-[#D5D8D2] bg-[#F3F5F1] p-0.5"
          >
            {TIMEFRAMES.map((tf, idx) => (
              <button
                key={tf}
                type="button"
                aria-pressed={interval === tf}
                onClick={() => onChangeInterval(tf)}
                onKeyDown={(e) => handleTimeframeKeyDown(e, idx)}
                className={`inline-flex min-h-[28px] min-w-[34px] items-center justify-center rounded-full px-2.5 font-num text-[14px] font-semibold transition-colors ${
                  interval === tf
                    ? "bg-[#163300] text-[#FFFFFF]"
                    : "text-[#163300] hover:bg-[#E4E8E1]"
                }`}
              >
                {tf}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Size-Aware @container TradingView v5 Canvas + Unclipped 4-Zone Probability & Depth Sidebar */}
      <div className="chart-stage-grid">
        <div className="chart-canvas-cell min-h-[280px] h-full bg-[#FFFFFF]">
          <div ref={containerRef} className="absolute inset-y-0 right-0 left-2.5 overflow-hidden" />
        </div>

        {/* Clickable Outcome Band Ladder (All 4 rows 100% visible, zero vertical clipping, zero ... truncation) */}
        <div className="chart-ladder-cell flex flex-col justify-between bg-[#F3F5F1]">
          <div className="flex flex-col">
            <div className="flex items-center justify-between border-b border-[#D5D8D2] px-3 py-1.5 text-[14px] font-semibold leading-[1.3] text-[#454745]">
              <span>Price zone</span>
              <span>Odds</span>
            </div>
            <div className="chart-bands-grid divide-y divide-[#D5D8D2]">
              {strip
                ? strip.legs
                    .slice()
                    .reverse()
                    .map((leg) => {
                      const active = highlightedBuckets.includes(leg.index);
                      const alloc = allocations.find((a) => a.legIndex === leg.index);
                      const pct = Math.max(0, clampNegZero(leg.state.price * 100));
                      const fair = Math.max(
                        0,
                        clampNegZero((fairProbs[leg.index] ?? leg.state.price) * 100),
                      );
                      const edge = clampNegZero(fair - pct, 0.5);
                      const isFocused = effectiveFocusIdx === leg.index;
                      const zoneRange = formatLadderZoneRange(leg, strip);
                      const activeBorderClass = active
                        ? alloc?.side === "no"
                          ? isDark
                            ? "border-l-[3px] border-l-[#FF8E96]"
                            : "border-l-[3px] border-l-[#A72027]"
                          : isDark
                            ? "border-l-[3px] border-l-[#9FE870]"
                            : "border-l-[3px] border-l-[#1F7A34]"
                        : "border-l-[3px] border-l-transparent";

                      return (
                        <button
                          key={leg.index}
                          type="button"
                          onClick={(e) => onClickBand(leg.index, e.shiftKey)}
                          onMouseEnter={() => setFocusedLegIdx(leg.index)}
                          onFocus={() => setFocusedLegIdx(leg.index)}
                          className={`relative flex w-full flex-col justify-center gap-0.5 px-3 py-2 text-left transition-colors ${activeBorderClass} ${
                            active ? "bg-[#E2F6D5]" : "bg-[#F3F5F1] hover:bg-[#E4E8E1]"
                          } ${
                            isFocused
                              ? isDark
                                ? "ring-1 ring-inset ring-[#9FE870]/45"
                                : "ring-1 ring-inset ring-[#163300]/35"
                              : ""
                          }`}
                          title="Click to cycle allocation weight; Shift+Click to flip Yes/No"
                        >
                          <div
                            className={`pointer-events-none absolute inset-y-0 right-0 ${
                              isDark ? "bg-[#9FE870]/[0.08]" : "bg-[#163300]/[0.05]"
                            }`}
                            style={{ width: `${Math.min(pct, 100)}%` }}
                          />
                          {/* Line 1: Unclipped Zone Range + Right-Aligned Odds % */}
                          <div className="relative flex w-full items-center justify-between gap-2 leading-[1.25]">
                            <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-[14px] font-semibold text-[#0E0F0C]">
                              {active && (
                                <span
                                  className={`h-2 w-2 shrink-0 rounded-full ${
                                    alloc?.side === "no"
                                      ? isDark
                                        ? "bg-[#FF8E96]"
                                        : "bg-[#A72027]"
                                      : "bg-[#163300]"
                                  }`}
                                />
                              )}
                              <span>{zoneRange}</span>
                            </span>
                            <span className="shrink-0 whitespace-nowrap font-num text-[14px] font-bold text-[#163300]">
                              {pct.toFixed(1)}%
                            </span>
                          </div>

                          {/* Line 2: Depth + Compact Edge Pill */}
                          <div className="relative flex w-full items-center justify-between gap-2 font-num text-[14px] leading-[1.2]">
                            <span className="whitespace-nowrap text-[#454745]">
                              ${Math.max(0, Math.round(leg.state.lEff / 1_000_000))} depth
                            </span>
                            {Math.abs(edge) >= 2 && (
                              <span
                                className={`whitespace-nowrap font-semibold ${
                                  edge > 0 ? "text-[#054D28]" : "text-[#A72027]"
                                }`}
                              >
                                {edge > 0 ? `+${Math.round(edge)}% edge` : `${Math.round(edge)}%`}
                              </span>
                            )}
                          </div>
                        </button>
                      );
                    })
                : [0, 1, 2, 3].map((idx) => (
                    <div key={idx} aria-hidden="true" className="h-[52px] px-3 py-2" />
                  ))}
            </div>
          </div>

          {/* Compact Virtual pm-AMM Depth Rung Strip (4 equal cells, rounded integer impact, 0px overflow) */}
          {virtualRungs.length > 0 ? (
            <div className="chart-depth-footer border-t border-[#D5D8D2] bg-[#FFFFFF] px-2.5 py-2">
              <div className="mb-1.5 flex items-center justify-between text-[14px] font-semibold leading-[1.2] text-[#454745]">
                <span>Depth</span>
                <span className="font-num">Impact</span>
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {virtualRungs.map((r, idx) => {
                  const safeImpact = Math.max(0, clampNegZero(r.impactBps / 100));
                  const roundedUsdc = Math.max(1, Math.round(r.cumUsdc));
                  const roundedImpact = Math.max(1, Math.round(safeImpact));
                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={() =>
                        onSelectDepthSize?.(Math.min(250, Math.max(5, Math.round(r.cumUsdc))))
                      }
                      className="min-h-[44px] min-w-0 rounded-[8px] border border-[#D5D8D2] bg-[#F3F5F1] px-1 py-1.5 text-center font-num text-[14px] leading-[1.15] transition-colors hover:border-[#163300] hover:bg-[#E2F6D5]"
                      title={`Push odds to ${(r.targetProb * 100).toFixed(1)}%: $${r.cumUsdc.toFixed(0)} for ${r.cumShares.toFixed(1)} sh`}
                    >
                      <div className="whitespace-nowrap font-bold text-[#0E0F0C]">
                        ${roundedUsdc}
                      </div>
                      <div className="mt-0.5 whitespace-nowrap font-medium text-[#454745]">
                        +{roundedImpact}%
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div
              aria-hidden="true"
              className="chart-depth-footer h-[74px] border-t border-[#D5D8D2] bg-[#FFFFFF] px-2.5 py-2"
            />
          )}
        </div>
      </div>
    </div>
  );
}
