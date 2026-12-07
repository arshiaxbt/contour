import React, { useEffect, useRef, useState } from "react";
import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  LineStyle,
  createChart,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type UTCTimestamp,
} from "lightweight-charts";
import { ExternalLink } from "lucide-react";
import { PYTH_DEVNET_FEEDS, solscanAccount } from "../lib/constants";
import type { ContourStrip } from "../lib/contour-strips";
import type { OhlcCandle, PythOnChainPrice } from "../lib/pyth-onchain";

interface LivePriceStripChartProps {
  strip: ContourStrip | null;
  pythPrice: PythOnChainPrice | null;
  candles: OhlcCandle[];
  interval: "1m" | "5m" | "15m";
  onChangeInterval: (i: "1m" | "5m" | "15m") => void;
  highlightedBuckets: number[];
}

function formatCountdown(endTs: number): string {
  const diff = Math.max(endTs - Math.floor(Date.now() / 1000), 0);
  if (diff === 0) return "Expired";
  const d = Math.floor(diff / 86400);
  const h = Math.floor((diff % 86400) / 3600);
  const m = Math.floor((diff % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m ${diff % 60}s`;
}

export function LivePriceStripChart({
  strip,
  pythPrice,
  candles,
  interval,
  onChangeInterval,
  highlightedBuckets,
}: LivePriceStripChartProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const priceLinesRef = useRef<IPriceLine[]>([]);
  const [hoverOhlc, setHoverOhlc] = useState<{
    open: number;
    high: number;
    low: number;
    close: number;
  } | null>(null);

  const asset = strip?.asset ?? "SOL";
  const dec = PYTH_DEVNET_FEEDS[asset].decimals;
  const spot = pythPrice?.price ?? strip?.anchorPrice ?? 61.0;

  // Initialize TradingView lightweight-charts canvas once
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const chart = createChart(el, {
      width: el.clientWidth,
      height: 248,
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
        vertLine: { color: "#343D4F", width: 1, style: LineStyle.Dashed, labelBackgroundColor: "#1D222D" },
        horzLine: { color: "#343D4F", width: 1, style: LineStyle.Dashed, labelBackgroundColor: "#1D222D" },
      },
      rightPriceScale: {
        borderColor: "#1D222D",
        scaleMargins: { top: 0.12, bottom: 0.12 },
      },
      timeScale: {
        borderColor: "#1D222D",
        timeVisible: true,
        secondsVisible: false,
        rightOffset: 6,
        barSpacing: 8,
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

    chart.subscribeCrosshairMove((param) => {
      if (!param.time || !param.seriesData) {
        setHoverOhlc(null);
        return;
      }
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
    seriesRef.current = candleSeries;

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
      seriesRef.current = null;
    };
  }, [dec]);

  // Feed candles into TradingView canvas
  useEffect(() => {
    const series = seriesRef.current;
    const chart = chartRef.current;
    if (!series || !chart || candles.length === 0) return;

    // Deduplicate and sort strictly ascending timestamps as required by lightweight-charts
    const byTime = new Map<number, OhlcCandle>();
    for (const c of candles) {
      byTime.set(c.time, c);
    }
    const sorted = Array.from(byTime.values())
      .sort((a, b) => a.time - b.time)
      .map((c) => ({
        time: c.time as UTCTimestamp,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
      }));

    series.setData(sorted);
    chart.timeScale().scrollToRealTime();
  }, [candles]);

  // Overlay live Pyth Spot line + Strike Threshold lines directly on the TradingView price scale
  useEffect(() => {
    const series = seriesRef.current;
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
          color: "#384152",
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: true,
          title: "",
        }),
      );
    });
  }, [spot, strip?.id, strip?.thresholds]);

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
              Expires in {formatCountdown(strip.endTs)}
            </span>
          )}
          {displayOhlc && (
            <div className="hidden lg:flex items-center gap-2 font-num text-[11px] text-[#8E96A4]">
              <span>O {displayOhlc.open.toFixed(dec)}</span>
              <span>H {displayOhlc.high.toFixed(dec)}</span>
              <span>L {displayOhlc.low.toFixed(dec)}</span>
              <span
                className={
                  displayOhlc.close >= displayOhlc.open ? "text-[#2BD47D]" : "text-[#F0445A]"
                }
              >
                C {displayOhlc.close.toFixed(dec)}
              </span>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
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
          <div className="flex items-center rounded-[5px] border border-[#1D222D] bg-[#0F1218] p-0.5">
            {(["1m", "5m", "15m"] as const).map((tf) => (
              <button
                key={tf}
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

      {/* TradingView Lightweight-Charts Canvas + Right Probability Ladder */}
      <div className="grid grid-cols-1 xl:grid-cols-12">
        <div className="xl:col-span-9 relative min-h-[248px]">
          <div ref={containerRef} className="w-full h-[248px]" />
        </div>

        {/* Clean Integrated Strip Probability Ladder */}
        <div className="xl:col-span-3 flex flex-col justify-center border-t xl:border-t-0 xl:border-l border-[#1D222D] bg-[#0D1016] divide-y divide-[#1D222D]">
          <div className="flex items-center justify-between px-3 py-1.5 text-[11px] text-[#5C6472]">
            <span>Outcome band</span>
            <span>Implied odds</span>
          </div>
          {strip?.legs
            .slice()
            .reverse()
            .map((leg) => {
              const active = highlightedBuckets.includes(leg.index);
              const pct = leg.state.price * 100;
              return (
                <div
                  key={leg.index}
                  className={`relative flex items-center justify-between px-3 py-2.5 transition-colors ${
                    active ? "bg-[#161B26]" : ""
                  }`}
                >
                  {/* Subtle probability depth fill bar */}
                  <div
                    className="pointer-events-none absolute inset-y-0 right-0 bg-[#4C8DFF]/[0.07]"
                    style={{ width: `${Math.min(pct, 100)}%` }}
                  />
                  <div className="relative min-w-0 pr-2">
                    <div className="flex items-center gap-1.5">
                      {active && <span className="h-1.5 w-1.5 rounded-full bg-[#2BD47D]" />}
                      <span className="truncate text-[12px] font-medium text-[#F3F5F8]">
                        {leg.label}
                      </span>
                    </div>
                    <div className="mt-0.5 font-num text-[10.5px] text-[#5C6472]">
                      Depth ${(leg.state.lEff / 1_000_000).toFixed(0)}
                    </div>
                  </div>
                  <span className="relative font-num text-[12px] font-semibold text-[#F3F5F8] shrink-0">
                    {pct.toFixed(1)}%
                  </span>
                </div>
              );
            })}
        </div>
      </div>
    </div>
  );
}
