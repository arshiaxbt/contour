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
import { PYTH_DEVNET_FEEDS, solscanAccount } from "../lib/constants";
import type { ContourStrip } from "../lib/contour-strips";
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

interface LivePriceStripChartProps {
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

function formatCountdown(endTs: number, nowTs: number): string {
  const diff = Math.max(endTs - nowTs, 0);
  if (diff === 0) return "Expired";
  const d = Math.floor(diff / 86400);
  const h = Math.floor((diff % 86400) / 3600);
  const m = Math.floor((diff % 3600) / 60);
  const s = diff % 60;
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m ${s}s`;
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
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candleSeriesRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const volumeSeriesRef = useRef<ISeriesApi<"Histogram"> | null>(null);
  const bandsPrimitiveRef = useRef<PayoffPriceBandsPrimitive | null>(null);
  const conePrimitiveRef = useRef<VolatilityConePrimitive | null>(null);
  const priceLinesRef = useRef<IPriceLine[]>([]);
  const lastHoveredTimeRef = useRef<unknown>(null);
  const candlesCountRef = useRef<number>(0);

  const [showCone, setShowCone] = useState(true);
  const [focusedLegIdx, setFocusedLegIdx] = useState<number | null>(0);
  const [nowTick, setNowTick] = useState(() => Math.floor(Date.now() / 1000));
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

  // Live 1s countdown ticker when < 2h remaining, else 30s
  useEffect(() => {
    const ms = strip && strip.endTs - nowTick < 7200 ? 1000 : 30_000;
    const id = setInterval(() => setNowTick(Math.floor(Date.now() / 1000)), ms);
    return () => clearInterval(id);
  }, [strip?.endTs, nowTick]);

  // Compute Pyth Gaussian fair probabilities for ladder edge readouts
  const fairProbs = useMemo(() => {
    if (!strip) return [];
    return computeGaussianFairProbabilities(strip, spot, impliedVol);
  }, [strip, spot, impliedVol]);

  const effectiveFocusIdx =
    strip && focusedLegIdx != null && focusedLegIdx < strip.legs.length
      ? focusedLegIdx
      : (highlightedBuckets[0] ?? 0);

  // Virtual CLOB depth ladder rungs for focused leg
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

    const chart = createChart(el, {
      width: el.clientWidth,
      height: 288,
      layout: {
        background: { type: ColorType.Solid, color: "#0B0D11" },
        textColor: "#8E96A4",
        fontFamily: "JetBrains Mono, ui-monospace, monospace",
        fontSize: 11,
        attributionLogo: false,
      },
      grid: {
        vertLines: { color: "#141821" },
        horzLines: { color: "#141821" },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: {
          color: "#343D4F",
          width: 1,
          style: LineStyle.Dashed,
          labelBackgroundColor: "#1D222D",
        },
        horzLine: {
          color: "#343D4F",
          width: 1,
          style: LineStyle.Dashed,
          labelBackgroundColor: "#1D222D",
        },
      },
      rightPriceScale: {
        borderColor: "#1D222D",
        scaleMargins: { top: 0.08, bottom: 0.2 },
      },
      timeScale: {
        borderColor: "#1D222D",
        timeVisible: true,
        secondsVisible: false,
        rightOffset: 16,
        barSpacing: 7,
      },
    });

    const candleSeries = chart.addSeries(CandlestickSeries, {
      upColor: "#2BD47D",
      downColor: "#F0445A",
      wickUpColor: "#2BD47D",
      wickDownColor: "#F0445A",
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

    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.contentRect.width > 0) {
          chart.applyOptions({ width: Math.floor(entry.contentRect.width) });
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
      color: c.close >= c.open ? "rgba(43, 212, 125, 0.18)" : "rgba(240, 68, 90, 0.18)",
    }));
    vSeries.setData(volBars);
    chart.timeScale().scrollToRealTime();
  }, [candles]);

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
          color: "#4C8DFF",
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
          color: "#343D4F",
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: true,
          title: "",
        }),
      );
    });

    // Build shaded profit/loss price corridors + BE pills from active solution curve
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
                ? "rgba(43, 212, 125, 0.075)"
                : "rgba(240, 68, 90, 0.04)",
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
          borderColor: "#2BD47D",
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
        horizonBars: 14,
        barIntervalSec: intervalToSeconds(interval),
        enabled: showCone,
      });
    }
  }, [spot, strip?.id, strip?.thresholds, solution, impliedVol, interval, showCone, candles.length]);

  const displayOhlc = hoverOhlc ?? (candles.length > 0 ? candles[candles.length - 1] : null);

  return (
    <div className="flex flex-col border-b border-[#1D222D] bg-[#0B0D11]">
      {/* Compact Chart Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1D222D] px-4 py-2">
        <div className="flex flex-wrap items-center gap-3 min-w-0">
          <h1 className="text-[13px] font-semibold tracking-[-0.01em] text-[#F3F5F8] truncate">
            {strip ? strip.title : "Loading market…"}
          </h1>
          {strip && (
            <span className="font-num text-[11px] text-[#8E96A4]">
              Expires in {formatCountdown(strip.endTs, nowTick)}
            </span>
          )}
          <span
            className="hidden sm:inline-flex items-center rounded-[4px] border border-[#1D222D] bg-[#0F1218] px-1.5 py-0.5 font-num text-[10.5px] text-[#8E96A4]"
            title="Closed-form implied volatility derived from on-chain pm-AMM Gaussian reserves"
          >
            IV {(impliedVol * 100).toFixed(0)}%
          </span>
          {displayOhlc && (
            <div className="hidden xl:flex items-center gap-2 font-num text-[11px] text-[#8E96A4]">
              <span>O {displayOhlc.open.toFixed(dec)}</span>
              <span>H {displayOhlc.high.toFixed(dec)}</span>
              <span>L {displayOhlc.low.toFixed(dec)}</span>
              <span
                className={
                  displayOhlc.close >= displayOhlc.open ? "text-[#2BD47D]" : "text-[#FF5C70]"
                }
              >
                C {displayOhlc.close.toFixed(dec)}
              </span>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowCone((v) => !v)}
            aria-pressed={showCone}
            className={`hidden sm:inline-flex items-center rounded-[5px] border px-2 py-0.5 text-[11px] transition-colors ${
              showCone
                ? "border-[#4C8DFF]/40 bg-[#4C8DFF]/15 text-[#9BC0FF]"
                : "border-[#1D222D] bg-[#0F1218] text-[#7A8394] hover:text-[#D6DBE5]"
            }`}
            title="Toggle +-1sigma / +-2sigma volatility probability cone"
          >
            Vol cone
          </button>

          {strip && (
            <a
              href={solscanAccount(strip.groupPda)}
              target="_blank"
              rel="noreferrer"
              className="hidden sm:inline-flex items-center gap-1 text-[11px] text-[#8E96A4] hover:text-[#F3F5F8]"
            >
              Contract
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </a>
          )}

          <div
            role="group"
            aria-label="Chart timeframe"
            className="flex items-center rounded-[5px] border border-[#1D222D] bg-[#0F1218] p-0.5"
          >
            {(["1m", "5m", "15m", "1h"] as const).map((tf) => (
              <button
                key={tf}
                type="button"
                aria-pressed={interval === tf}
                onClick={() => onChangeInterval(tf)}
                className={`rounded-[4px] px-2 py-0.5 font-num text-[11px] transition-colors ${
                  interval === tf
                    ? "bg-[#1C2230] font-medium text-[#F3F5F8]"
                    : "text-[#8E96A4] hover:text-[#D6DBE5]"
                }`}
              >
                {tf}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* TradingView Lightweight-Charts v5 Canvas + Interactive Probability & Virtual Depth Ladder */}
      <div className="grid grid-cols-1 xl:grid-cols-12">
        <div className="xl:col-span-9 relative h-[288px]">
          <div ref={containerRef} className="w-full h-[288px]" />
        </div>

        {/* Clickable Outcome Band Ladder (Click to sculpt weight, Shift+Click to flip Yes/No) */}
        <div className="xl:col-span-3 xl:h-[288px] overflow-hidden flex flex-col justify-between border-t xl:border-t-0 xl:border-l border-[#1D222D] bg-[#0D1016]">
          <div>
            <div className="flex items-center justify-between border-b border-[#1D222D] px-3 py-1.5 text-[11px] text-[#7A8394]">
              <span>Outcome band (click to sculpt)</span>
              <span>Implied</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-2 xl:grid-cols-1 divide-y divide-[#1D222D]">
              {strip
                ? strip.legs
                    .slice()
                    .reverse()
                    .map((leg) => {
                      const active = highlightedBuckets.includes(leg.index);
                      const alloc = allocations.find((a) => a.legIndex === leg.index);
                      const pct = leg.state.price * 100;
                      const fair = (fairProbs[leg.index] ?? leg.state.price) * 100;
                      const edge = fair - pct;
                      const isFocused = effectiveFocusIdx === leg.index;

                      return (
                        <button
                          key={leg.index}
                          type="button"
                          onClick={(e) => onClickBand(leg.index, e.shiftKey)}
                          onMouseEnter={() => setFocusedLegIdx(leg.index)}
                          onFocus={() => setFocusedLegIdx(leg.index)}
                          className={`relative flex w-full items-center justify-between px-3 py-1.5 text-left transition-colors ${
                            active ? "bg-[#161B26]" : "hover:bg-[#131722]"
                          } ${isFocused ? "ring-1 ring-inset ring-[#4C8DFF]/40" : ""}`}
                          title="Click to cycle allocation weight; Shift+Click to flip Yes/No"
                        >
                          <div
                            className="pointer-events-none absolute inset-y-0 right-0 bg-[#4C8DFF]/[0.07]"
                            style={{ width: `${Math.min(pct, 100)}%` }}
                          />
                          <div className="relative min-w-0 pr-2">
                            <div className="flex items-center gap-1.5">
                              {active && (
                                <span
                                  className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                                    alloc?.side === "no" ? "bg-[#F0445A]" : "bg-[#2BD47D]"
                                  }`}
                                />
                              )}
                              <span className="truncate text-[11.5px] font-medium text-[#F3F5F8]">
                                {leg.label}
                              </span>
                            </div>
                            <div className="mt-0.5 flex items-center gap-2 font-num text-[10.5px] text-[#7A8394]">
                              <span>Depth ${(leg.state.lEff / 1_000_000).toFixed(0)}</span>
                              {Math.abs(edge) >= 2 && (
                                <span className={edge > 0 ? "text-[#2BD47D]" : "text-[#FF5C70]"}>
                                  {edge > 0 ? `+${edge.toFixed(0)}%` : `${edge.toFixed(0)}%`} fair
                                </span>
                              )}
                            </div>
                          </div>
                          <span className="relative font-num text-[12px] font-semibold text-[#F3F5F8] shrink-0">
                            {pct.toFixed(1)}%
                          </span>
                        </button>
                      );
                    })
                : [0, 1, 2, 3].map((idx) => (
                    <div key={idx} aria-hidden="true" className="h-[44px] px-3 py-1.5" />
                  ))}
            </div>
          </div>

          {/* Compact Virtual pm-AMM Depth Rung Strip for Focused Band */}
          {virtualRungs.length > 0 ? (
            <div className="hidden xl:block border-t border-[#1D222D] bg-[#0B0D11] px-3 py-1.5">
              <div className="flex items-center justify-between text-[10px] text-[#7A8394] mb-1">
                <span className="truncate pr-1">
                  Depth ({strip?.legs[effectiveFocusIdx]?.label ?? "leg"})
                </span>
                <span className="font-num shrink-0">Impact</span>
              </div>
              <div className="grid grid-cols-4 gap-1">
                {virtualRungs.map((r, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => onSelectDepthSize?.(Math.min(250, Math.max(5, Math.round(r.cumUsdc))))}
                    className="rounded-[3px] border border-[#1D222D] bg-[#0F1218] px-1 py-0.5 text-center font-num text-[10px] text-[#D6DBE5] hover:border-[#4C8DFF]/60"
                    title={`Push odds to ${(r.targetProb * 100).toFixed(1)}%: $${r.cumUsdc.toFixed(0)} for ${r.cumShares.toFixed(1)} sh`}
                  >
                    <div>${r.cumUsdc >= 100 ? Math.round(r.cumUsdc) : r.cumUsdc.toFixed(0)}</div>
                    <div className="text-[9.5px] text-[#7A8394]">
                      +{(r.impactBps / 100).toFixed(1)}%
                    </div>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div
              aria-hidden="true"
              className="hidden xl:block h-[56px] border-t border-[#1D222D] bg-[#0B0D11] px-3 py-1.5"
            />
          )}
        </div>
      </div>
    </div>
  );
}
