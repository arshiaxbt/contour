import React, { useMemo } from "react";
import { Clock, ExternalLink, Radio } from "lucide-react";
import { PYTH_DEVNET_FEEDS, solscanAccount } from "../lib/constants";
import type { ContourStrip } from "../lib/contour-strips";
import type { OhlcCandle, PythOnChainPrice } from "../lib/pyth-onchain";

interface LivePriceStripChartProps {
  strip: ContourStrip | null;
  pythPrice: PythOnChainPrice | null;
  candles: OhlcCandle[];
  candleSource: string;
  interval: "1m" | "5m" | "15m";
  onChangeInterval: (i: "1m" | "5m" | "15m") => void;
  highlightedBuckets: number[];
}

function formatCountdown(endTs: number): string {
  const diff = Math.max(endTs - Math.floor(Date.now() / 1000), 0);
  if (diff === 0) return "EXPIRED";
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
  candleSource,
  interval,
  onChangeInterval,
  highlightedBuckets,
}: LivePriceStripChartProps) {
  const asset = strip?.asset ?? "SOL";
  const dec = PYTH_DEVNET_FEEDS[asset].decimals;
  const spot = pythPrice?.price ?? strip?.anchorPrice ?? 61.5;

  const chartData = useMemo(() => {
    const thresholds =
      strip?.thresholds && strip.thresholds.length > 0
        ? strip.thresholds
        : [spot * 0.96, spot, spot * 1.04];
    const candleHighs = candles.map((c) => c.high);
    const candleLows = candles.map((c) => c.low);
    const minTh = Math.min(...thresholds);
    const maxTh = Math.max(...thresholds);
    const rawMin = Math.min(minTh * 0.96, spot * 0.96, ...candleLows);
    const rawMax = Math.max(maxTh * 1.04, spot * 1.04, ...candleHighs);
    const pad = (rawMax - rawMin) * 0.06 || spot * 0.02;
    return {
      minY: rawMin - pad,
      maxY: rawMax + pad,
      thresholds,
    };
  }, [strip, candles, spot]);

  const W = 760;
  const H = 220;
  const padL = 8;
  const padR = 152;
  const padT = 10;
  const padB = 14;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const yOf = (price: number) => {
    const ratio = (price - chartData.minY) / Math.max(chartData.maxY - chartData.minY, 1e-6);
    return padT + plotH * (1 - Math.max(0, Math.min(1, ratio)));
  };

  // Build horizontal visual bands dynamically for 3-leg or 4-leg strips
  const bandPalette = ["#FF4D6A", "#F5A623", "#38BDF8", "#00E599"];
  const legs = strip?.legs ?? [];
  const bandDefs = useMemo(() => {
    if (legs.length === 0) return [];
    const ths = chartData.thresholds;
    if (strip?.kind === "exhaustive_group" && ths.length === legs.length - 1) {
      return legs.map((leg, i) => ({
        idx: leg.index,
        top: i === legs.length - 1 ? chartData.maxY : ths[i],
        bottom: i === 0 ? chartData.minY : ths[i - 1],
        color: bandPalette[i % bandPalette.length],
        leg,
      }));
    }
    // Equal-height visual rail for strike ladders & categorical groups
    const slice = (chartData.maxY - chartData.minY) / legs.length;
    return legs.map((leg, i) => ({
      idx: leg.index,
      bottom: chartData.minY + slice * i,
      top: chartData.minY + slice * (i + 1),
      color: bandPalette[i % bandPalette.length],
      leg,
    }));
  }, [legs, chartData, strip]);

  const spotY = yOf(spot);

  return (
    <div className="flex flex-col rounded-[4px] border border-[#1C212B] bg-[#0E1116]">
      {/* Panel Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1C212B] px-3 py-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[13px] font-bold tracking-tight text-[#E6EAF2]">
            {strip ? strip.title : "Loading Devnet Strip..."}
          </span>
          {strip && (
            <span className="flex items-center gap-1 rounded-[2px] border border-[#1C212B] bg-[#08090C] px-1.5 py-0.5 font-mono-num text-[10px] text-[#8A94A6]">
              <Clock className="h-3 w-3 text-[#F5A623]" />
              {formatCountdown(strip.endTs)}
            </span>
          )}
          {strip && (
            <a
              href={solscanAccount(strip.groupPda)}
              target="_blank"
              rel="noreferrer"
              className="hidden xl:inline-flex items-center gap-1 rounded-[2px] border border-[#1C212B] bg-[#08090C] px-1.5 py-0.5 font-mono-num text-[10px] text-[#8A94A6] hover:border-[#00E599]/50 hover:text-[#00E599]"
            >
              {strip.isNativeGroup ? "GROUP PDA" : "4-POOL LADDER"}
              <ExternalLink className="h-2.5 w-2.5" />
            </a>
          )}
          <a
            href={solscanAccount(PYTH_DEVNET_FEEDS[asset].account)}
            target="_blank"
            rel="noreferrer"
            className="hidden sm:flex items-center gap-1 rounded-[2px] border border-[#38BDF8]/30 bg-[#38BDF8]/8 px-1.5 py-0.5 font-mono-num text-[10px] text-[#38BDF8] hover:bg-[#38BDF8]/15"
          >
            <Radio className="h-2.5 w-2.5" />
            PYTH: ${spot.toLocaleString("en-US", { minimumFractionDigits: dec, maximumFractionDigits: dec })}
            <ExternalLink className="h-2.5 w-2.5" />
          </a>
        </div>

        <div className="flex items-center gap-1.5">
          <span className="hidden md:inline font-mono-num text-[10px] uppercase text-[#5A6475]">
            OHLC: {candleSource}
          </span>
          {(["1m", "5m", "15m"] as const).map((tf) => (
            <button
              key={tf}
              onClick={() => onChangeInterval(tf)}
              className={`rounded-[2px] border px-1.5 py-0.5 font-mono-num text-[10px] font-semibold ${
                interval === tf
                  ? "border-[#38BDF8]/60 bg-[#38BDF8]/15 text-[#38BDF8]"
                  : "border-[#1C212B] bg-[#08090C] text-[#8A94A6] hover:text-[#E6EAF2]"
              }`}
            >
              {tf}
            </button>
          ))}
        </div>
      </div>

      {/* SVG Price Chart + Live On-Chain pm-AMM Leg Probability Rail */}
      <div className="relative w-full overflow-hidden px-1 py-1">
        <svg viewBox={`0 0 ${W} ${H}`} className="h-[208px] w-full select-none">
          {bandDefs.map((b) => {
            const yTop = yOf(b.top);
            const yBot = yOf(b.bottom);
            const h = Math.max(yBot - yTop, 1);
            const isSelected = highlightedBuckets.includes(b.idx);
            return (
              <g key={b.idx}>
                <rect
                  x={padL}
                  y={yTop}
                  width={plotW + padR - 4}
                  height={h}
                  fill={b.color}
                  fillOpacity={isSelected ? 0.1 : 0.025}
                />
                {isSelected && (
                  <rect
                    x={padL}
                    y={yTop}
                    width={3}
                    height={h}
                    fill={b.color}
                    fillOpacity={0.95}
                  />
                )}
                <g transform={`translate(${padL + plotW + 8}, ${yTop + h / 2})`}>
                  <text
                    x={0}
                    y={-3}
                    fill={isSelected ? b.color : "#8A94A6"}
                    fontSize={9}
                    fontWeight={700}
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {b.leg.shortLabel}
                  </text>
                  <text
                    x={136}
                    y={-3}
                    textAnchor="end"
                    fill="#E6EAF2"
                    fontSize={10}
                    fontWeight={700}
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {(b.leg.state.price * 100).toFixed(1)}%
                  </text>
                  <text
                    x={0}
                    y={9}
                    fill="#5A6475"
                    fontSize={8.5}
                    fontFamily="JetBrains Mono, monospace"
                  >
                    L_eff={(b.leg.state.lEff / 1_000_000).toFixed(0)} mUSDC
                  </text>
                </g>
              </g>
            );
          })}

          {/* Strike Threshold Lines */}
          {chartData.thresholds.map((th, i) => {
            const y = yOf(th);
            return (
              <g key={i}>
                <line
                  x1={padL}
                  x2={padL + plotW}
                  y1={y}
                  y2={y}
                  stroke="#2C3545"
                  strokeWidth={1}
                  strokeDasharray="3 3"
                />
                <rect
                  x={padL + plotW - 62}
                  y={y - 7}
                  width={60}
                  height={14}
                  rx={2}
                  fill="#08090C"
                  stroke="#1C212B"
                />
                <text
                  x={padL + plotW - 32}
                  y={y + 3}
                  textAnchor="middle"
                  fill="#8A94A6"
                  fontSize={8.5}
                  fontFamily="JetBrains Mono, monospace"
                >
                  ${th.toLocaleString("en-US", { maximumFractionDigits: dec })}
                </text>
              </g>
            );
          })}

          {/* OHLC Candles */}
          {candles.length > 0 &&
            (() => {
              const stepX = plotW / Math.max(candles.length, 1);
              const barW = Math.max(Math.min(stepX * 0.62, 6), 2);
              return candles.map((c, i) => {
                const cx = padL + i * stepX + stepX / 2;
                const up = c.close >= c.open;
                const color = up ? "#00E599" : "#FF4D6A";
                const yOpen = yOf(c.open);
                const yClose = yOf(c.close);
                const yHigh = yOf(c.high);
                const yLow = yOf(c.low);
                return (
                  <g key={`${c.time}-${i}`}>
                    <line
                      x1={cx}
                      x2={cx}
                      y1={yHigh}
                      y2={yLow}
                      stroke={color}
                      strokeWidth={1}
                      strokeOpacity={0.75}
                    />
                    <rect
                      x={cx - barW / 2}
                      y={Math.min(yOpen, yClose)}
                      width={barW}
                      height={Math.max(Math.abs(yClose - yOpen), 1.5)}
                      fill={color}
                      fillOpacity={0.9}
                    />
                  </g>
                );
              });
            })()}

          {/* Live Pyth Spot Cursor */}
          <line
            x1={padL}
            x2={padL + plotW}
            y1={spotY}
            y2={spotY}
            stroke="#38BDF8"
            strokeWidth={1.25}
          />
          <rect
            x={padL + 4}
            y={Math.max(spotY - 8, padT)}
            width={106}
            height={16}
            rx={2}
            fill="#38BDF8"
          />
          <text
            x={padL + 57}
            y={Math.max(spotY + 3, padT + 11)}
            textAnchor="middle"
            fill="#08090C"
            fontSize={9}
            fontWeight={700}
            fontFamily="JetBrains Mono, monospace"
          >
            PYTH ${spot.toLocaleString("en-US", { minimumFractionDigits: dec, maximumFractionDigits: dec })}
          </text>
        </svg>
      </div>
    </div>
  );
}
