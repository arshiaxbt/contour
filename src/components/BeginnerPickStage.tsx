import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import NumberFlow, { NumberFlowGroup, type Format } from "@number-flow/react";
import { motion } from "motion/react";
import { Check, Plus } from "lucide-react";
import type { SupportedAsset } from "../lib/constants";
import {
  doesLegResolveYesAtPrice,
  type ContourStrip,
  type StripLegDescriptor,
} from "../lib/contour-strips";
import { clampNegZero, fmtPrice } from "../lib/number-format";
import {
  STRATEGY_PRESETS,
  getPresetAllocations,
  solveContourStrategy,
  type ContourSolution,
  type LegAllocationInput,
  type StrategyPresetId,
} from "../lib/payoff-solver";
import type { CandleInterval, OhlcCandle, PythOnChainPrice } from "../lib/pyth-onchain";
import { CryptoLogo } from "./CryptoLogo";
import { LiveWinMapMotion } from "./LiveWinMapMotion";

const LivePriceStripChart = React.lazy(() =>
  import("./LivePriceStripChart").then((m) => ({ default: m.LivePriceStripChart })),
);
const PayoffContourCanvas = React.lazy(() =>
  import("./PayoffContourCanvas").then((m) => ({ default: m.PayoffContourCanvas })),
);

export interface BeginnerPickStageProps {
  strips: ContourStrip[];
  activeStrip: ContourStrip | null;
  onSelectStrip: (id: string) => void;
  pythPrices: Record<SupportedAsset, PythOnChainPrice | null>;
  spotPrice: number;
  candles: OhlcCandle[];
  preset: StrategyPresetId;
  onSelectPreset: (p: StrategyPresetId) => void;
  allocations: LegAllocationInput[];
  onChangeAllocation: (legIndex: number, patch: Partial<LegAllocationInput>) => void;
  onApplyAllocations: (next: LegAllocationInput[]) => void;
  onOptimizeEqualize: () => void;
  onOptimizeKelly: () => void;
  stakeUsdc: number;
  solution: ContourSolution | null;
  proMode: boolean;
  showPerpComparison: boolean;
  onTogglePerpComparison: () => void;
  viewMode: "curve" | "heatmap";
  onChangeViewMode: (m: "curve" | "heatmap") => void;
  interval: CandleInterval;
  onChangeInterval: (tf: CandleInterval) => void;
  highlightedBuckets: number[];
  onClickBand: (idx: number, flipPolarity?: boolean) => void;
  onSelectDepthSize: (sz: number) => void;
  onShareStrategy: () => void;
  onOpenShareCard: () => void;
  onOpenCreateStrip?: () => void;
}

const ASSET_NAMES: Record<SupportedAsset, string> = {
  SOL: "Solana",
  BTC: "Bitcoin",
  ETH: "Ethereum",
};

const STARTER_CHIPS: ReadonlyArray<{
  id: Exclude<StrategyPresetId, "custom">;
  label: string;
}> = [
  { id: "straddle", label: "Big move" },
  { id: "condor", label: "Stays calm" },
  { id: "bull_turbo", label: "Goes up" },
  { id: "crash_shield", label: "Drops" },
];

const CURATED_SECONDARY_IDS = new Set([
  "sol-band-dec19",
  "btc-ladder-dec",
  "eth-ladder-dec",
  "crypto-basket-dec25",
]);

const USD_PAYOUT_FORMAT: Format = {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
};

const FLOW_TIMING: EffectTiming = {
  duration: 160,
  easing: "cubic-bezier(0.23, 1, 0.32, 1)",
};

function safeNum(v: number | null | undefined, fallback = 0): number {
  if (v == null || !Number.isFinite(v)) return fallback;
  const c = clampNegZero(v, 0.005);
  return Number.isFinite(c) ? c : fallback;
}

function formatSettlementDate(strip: ContourStrip | null): string {
  if (!strip) return "Friday";
  if (Number.isFinite(strip.endTs) && strip.endTs > 1_700_000_000) {
    try {
      return new Date(strip.endTs * 1000).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        timeZone: "UTC",
      });
    } catch {
      // fall through to expiryLabel
    }
  }
  return strip.expiryLabel || "Friday";
}

function formatZoneRangeLabel(leg: StripLegDescriptor, strip: ContourStrip): string {
  const asset = strip.asset;
  const fmt = (n: number) => fmtPrice(clampNegZero(n, 1e-6), asset);

  if (leg.rule.op === "categorical") {
    return leg.shortLabel || leg.label;
  }
  if (leg.rule.op === "lt" && leg.rule.high != null) {
    return `Under ${fmt(leg.rule.high)}`;
  }
  if (leg.rule.op === "gt" && leg.rule.low != null) {
    return `Over ${fmt(leg.rule.low)}`;
  }
  if (leg.rule.op === "range" && leg.rule.low != null && leg.rule.high != null) {
    return `${fmt(leg.rule.low)} – ${fmt(leg.rule.high)}`;
  }
  return leg.shortLabel || leg.label;
}

export function BeginnerPickStage({
  strips,
  activeStrip,
  onSelectStrip,
  pythPrices,
  spotPrice,
  candles,
  preset,
  onSelectPreset,
  allocations,
  onChangeAllocation,
  onApplyAllocations,
  onOptimizeEqualize,
  onOptimizeKelly,
  stakeUsdc,
  solution,
  proMode,
  showPerpComparison,
  onTogglePerpComparison,
  viewMode,
  onChangeViewMode,
  interval,
  onChangeInterval,
  highlightedBuckets,
  onClickBand,
  onSelectDepthSize,
  onShareStrategy,
  onOpenShareCard,
  onOpenCreateStrip,
}: BeginnerPickStageProps) {
  const [animateNumbers, setAnimateNumbers] = useState(false);
  const rollTimerRef = useRef<number>(0);

  const triggerRoll = useCallback(() => {
    if (rollTimerRef.current) window.clearTimeout(rollTimerRef.current);
    setAnimateNumbers(true);
    rollTimerRef.current = window.setTimeout(() => {
      rollTimerRef.current = 0;
      setAnimateNumbers(false);
    }, 180);
  }, []);

  useEffect(() => {
    return () => {
      if (rollTimerRef.current) window.clearTimeout(rollTimerRef.current);
    };
  }, []);

  const safeStake = Number.isFinite(stakeUsdc) && stakeUsdc > 0 ? stakeUsdc : 25;
  const activeAsset: SupportedAsset = activeStrip?.asset ?? "SOL";
  const effSpot = useMemo(() => {
    if (Number.isFinite(spotPrice) && spotPrice > 0) return clampNegZero(spotPrice, 1e-6);
    const pyth = pythPrices[activeAsset]?.price;
    if (pyth != null && Number.isFinite(pyth) && pyth > 0) return clampNegZero(pyth, 1e-6);
    return clampNegZero(activeStrip?.anchorPrice ?? 60, 1e-6);
  }, [spotPrice, pythPrices, activeAsset, activeStrip]);

  // Build primary Coin Switcher Pills (Solana, Bitcoin, Ethereum + any custom/non-primary active strip)
  const coinPills = useMemo(() => {
    const assets: SupportedAsset[] = ["SOL", "BTC", "ETH"];
    const chosenIds = new Set<string>();
    const pills: Array<{
      key: string;
      stripId: string;
      asset: SupportedAsset;
      label: string;
      price: number;
      isActive: boolean;
    }> = [];

    for (const asset of assets) {
      const candidates = strips.filter((s) => s.asset === asset && s.id !== "crypto-basket-dec25");
      if (candidates.length === 0) continue;
      const activeMatch =
        activeStrip && activeStrip.asset === asset && activeStrip.id !== "crypto-basket-dec25"
          ? activeStrip
          : null;
      const flagship =
        candidates.find((s) => !CURATED_SECONDARY_IDS.has(s.id) && s.legs.length === 4) ??
        candidates.find((s) => !CURATED_SECONDARY_IDS.has(s.id)) ??
        candidates[0];
      const target = activeMatch ?? flagship;
      chosenIds.add(target.id);

      const livePx =
        pythPrices[asset]?.price ??
        (activeStrip?.asset === asset && effSpot > 0 ? effSpot : target.anchorPrice);

      pills.push({
        key: `asset-${asset}`,
        stripId: target.id,
        asset,
        label: ASSET_NAMES[asset],
        price: safeNum(livePx, target.anchorPrice),
        isActive: activeStrip?.id === target.id,
      });
    }

    // Include any custom user-created strip or currently active categorical strip
    for (const s of strips) {
      const isUserCustom =
        !CURATED_SECONDARY_IDS.has(s.id) && !chosenIds.has(s.id) && !/Dec 16/i.test(s.shortTitle);
      const isSelectedExtra = activeStrip?.id === s.id && !chosenIds.has(s.id);
      if (isUserCustom || isSelectedExtra) {
        chosenIds.add(s.id);
        const px = pythPrices[s.asset]?.price ?? s.anchorPrice;
        pills.push({
          key: `extra-${s.id}`,
          stripId: s.id,
          asset: s.asset,
          label: s.shortTitle,
          price: safeNum(px, s.anchorPrice),
          isActive: activeStrip?.id === s.id,
        });
      }
    }

    return pills;
  }, [strips, activeStrip, pythPrices, effSpot]);

  // Real on-chain pm-AMM payout multiples for the 4 Quick Starter Chips
  const starterMultiples = useMemo(() => {
    const out: Record<Exclude<StrategyPresetId, "custom">, number> = {
      straddle: 2.18,
      condor: 1.85,
      bull_turbo: 1.96,
      crash_shield: 2.12,
    };
    if (!activeStrip) return out;
    for (const chip of STARTER_CHIPS) {
      const allocs = getPresetAllocations(activeStrip, chip.id);
      const solved = solveContourStrategy(
        activeStrip,
        allocs,
        safeStake,
        100,
        effSpot,
        STRATEGY_PRESETS[chip.id].perpDirection,
      );
      if (Number.isFinite(solved.peakMultiple) && solved.peakMultiple > 0) {
        out[chip.id] = clampNegZero(solved.peakMultiple, 0.005);
      }
    }
    return out;
  }, [activeStrip, safeStake, effSpot]);

  // Determine which single leg holds the current live spot price badge ("Now $59.56")
  const currentSpotLegIndex = useMemo<number>(() => {
    if (!activeStrip || activeStrip.legs.length === 0) return -1;
    if (activeStrip.legs.some((l) => l.rule.op === "categorical")) return -1;
    if (activeStrip.kind === "exhaustive_group") {
      const found = activeStrip.legs.find((l) => doesLegResolveYesAtPrice(l, effSpot, activeStrip));
      return found ? found.index : -1;
    }
    // For strike_ladder, highlight the strike closest to effSpot
    let bestIdx = 0;
    let bestDist = Infinity;
    for (const leg of activeStrip.legs) {
      const ref = leg.rule.high ?? leg.rule.low ?? effSpot;
      const dist = Math.abs(ref - effSpot);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = leg.index;
      }
    }
    return bestIdx;
  }, [activeStrip, effSpot]);

  // Compute exact total payout per zone card when price finishes inside that zone
  const zoneWinPayouts = useMemo<number[]>(() => {
    if (!activeStrip) return [];
    if (!solution || solution.orders.length === 0) {
      return activeStrip.legs.map(() => 0);
    }
    if (
      activeStrip.kind === "exhaustive_group" &&
      solution.bucketOutcomes.length === activeStrip.legs.length
    ) {
      return activeStrip.legs.map((leg) =>
        safeNum(solution.bucketOutcomes[leg.index]?.grossPayoutUsdc, 0),
      );
    }
    // Strike ladder: evaluate active orders at a winning representative price for each leg
    const minCurveP = solution.curve[0]?.price ?? effSpot * 0.85;
    const maxCurveP = solution.curve[solution.curve.length - 1]?.price ?? effSpot * 1.15;
    return activeStrip.legs.map((leg) => {
      const sampleP =
        leg.rule.op === "lt" && leg.rule.high != null
          ? Math.min(leg.rule.high * 0.97, minCurveP + (leg.rule.high - minCurveP) * 0.5)
          : leg.rule.op === "gt" && leg.rule.low != null
            ? Math.max(leg.rule.low * 1.03, leg.rule.low + (maxCurveP - leg.rule.low) * 0.5)
            : leg.rule.low != null && leg.rule.high != null
              ? 0.5 * (leg.rule.low + leg.rule.high)
              : effSpot;
      let gross = 0;
      for (const ord of solution.orders) {
        const yesWins = doesLegResolveYesAtPrice(ord.leg, sampleP, activeStrip);
        if ((ord.side === "yes") === yesWins) {
          gross += ord.expectedTokens;
        }
      }
      return safeNum(gross, 0);
    });
  }, [activeStrip, solution, effSpot]);

  // Toggle a Price-Zone Card ON/OFF and redistribute equal integer YES weights across selected zones
  const handleToggleZoneCard = useCallback(
    (clickedLegIdx: number) => {
      if (!activeStrip || activeStrip.legs.length === 0) return;
      triggerRoll();

      const selectedSet = new Set<number>();
      for (const leg of activeStrip.legs) {
        const a = allocations.find((item) => item.legIndex === leg.index);
        if (a && a.weight > 0 && a.side === "yes") {
          selectedSet.add(leg.index);
        }
      }

      if (selectedSet.has(clickedLegIdx)) {
        if (selectedSet.size > 1) {
          selectedSet.delete(clickedLegIdx);
        } else {
          // Never leave 0 zones picked: rotate cleanly to the next zone
          selectedSet.clear();
          selectedSet.add((clickedLegIdx + 1) % activeStrip.legs.length);
        }
      } else {
        selectedSet.add(clickedLegIdx);
      }

      const activeIndices = Array.from(selectedSet).sort((a, b) => a - b);
      const count = Math.max(1, activeIndices.length);
      const baseWeight = Math.floor(100 / count);
      const remainder = 100 - baseWeight * count;
      const weightByLeg = new Map<number, number>();
      activeIndices.forEach((legIdx, pos) => {
        weightByLeg.set(legIdx, baseWeight + (pos < remainder ? 1 : 0));
      });

      const nextAllocations: LegAllocationInput[] = activeStrip.legs.map((leg) => ({
        legIndex: leg.index,
        weight: weightByLeg.get(leg.index) ?? 0,
        side: "yes",
      }));
      onApplyAllocations(nextAllocations);
    },
    [activeStrip, allocations, onApplyAllocations, triggerRoll],
  );

  const isCategorical = Boolean(activeStrip?.legs.some((l) => l.rule.op === "categorical"));
  const settlementDate = formatSettlementDate(activeStrip);
  const questionHeadline = isCategorical
    ? `Which major leads by ${settlementDate}?`
    : `Where will ${ASSET_NAMES[activeAsset]} land by ${settlementDate}?`;

  const handleProBandClick = useCallback(
    (legIdx: number, flipPolarity?: boolean) => {
      onClickBand(legIdx, flipPolarity);
    },
    [onClickBand],
  );

  return (
    <div className="flex w-full min-w-0 flex-col gap-4">
      {!proMode ? (
        <>
          {/* 1. Top Question Row: Plain-English Question + Sliding Coin Switcher Pills */}
          <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
            <h2 className="font-display text-[32px] sm:text-[38px] lg:text-[42px] font-extrabold leading-[1.04] tracking-[-0.03em] text-[#163300]">
              {questionHeadline}
            </h2>

            {coinPills.length > 0 && (
              <div
                role="group"
                aria-label="Choose coin"
                className={`flex items-center gap-1.5 xl:shrink-0 ${
                  coinPills.length <= 3 ? "flex-wrap sm:flex-nowrap" : "flex-wrap"
                }`}
              >
                {coinPills.map((pill) => {
                  const compactPrice =
                    pill.price >= 1000
                      ? `$${Math.round(pill.price).toLocaleString("en-US")}`
                      : fmtPrice(pill.price, pill.asset);
                  return (
                    <button
                      key={pill.key}
                      type="button"
                      aria-pressed={pill.isActive}
                      onClick={() => {
                        triggerRoll();
                        onSelectStrip(pill.stripId);
                      }}
                      className={`relative inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-full py-1.5 pr-3 pl-2 text-[14px] font-bold transition-colors duration-150 ${
                        pill.isActive
                          ? "bg-[#163300] text-[#FFFFFF] shadow-sm"
                          : "border border-[#D5D8D2] bg-[#FFFFFF] text-[#163300] hover:border-[#8D9389] hover:bg-[#F3F5F1]"
                      }`}
                    >
                      {pill.isActive && (
                        <motion.span
                          layoutId="wise-coin-pill"
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-0 rounded-full bg-[#163300]"
                          transition={{ type: "spring", stiffness: 500, damping: 38 }}
                        />
                      )}
                      <CryptoLogo asset={pill.asset} size={22} className="relative z-10" />
                      <span className="relative z-10">{pill.label}</span>
                      <span
                        className={`relative z-10 font-num text-[14px] font-semibold ${
                          pill.isActive ? "text-[#9FE870]" : "text-[#454745]"
                        }`}
                      >
                        {compactPrice}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* 2. 1-Line Quick Starter Chips (Strictly 2 Chunks: Name + Live Multiple Pill) */}
          <div
            role="group"
            aria-label="Quick starter picks"
            className="grid grid-cols-2 gap-2.5 sm:grid-cols-4"
          >
            {STARTER_CHIPS.map((chip) => {
              const isActive = preset === chip.id;
              const mult = starterMultiples[chip.id];
              return (
                <button
                  key={chip.id}
                  type="button"
                  data-testid={`starter-chip-${chip.id}`}
                  aria-pressed={isActive}
                  onClick={() => {
                    triggerRoll();
                    onSelectPreset(chip.id);
                  }}
                  className={`flex min-h-[48px] items-center justify-between gap-2 rounded-[18px] px-3.5 sm:px-4 py-2.5 text-left transition-colors duration-150 ${
                    isActive
                      ? "bg-[#E2F6D5] text-[#163300] shadow-[inset_0_0_0_2px_#163300]"
                      : "border border-[#D5D8D2] bg-[#FFFFFF] text-[#163300] hover:border-[#8D9389] hover:bg-[#F3F5F1]"
                  }`}
                >
                  <span className="whitespace-nowrap font-display text-[15px] font-extrabold tracking-[-0.01em] text-[#163300]">
                    {chip.label}
                  </span>
                  <span
                    className={`shrink-0 rounded-full px-2.5 py-0.5 font-num text-[14px] font-bold ${
                      isActive ? "bg-[#9FE870] text-[#163300]" : "bg-[#F3F5F1] text-[#163300]"
                    }`}
                  >
                    {mult.toFixed(2)}x
                  </span>
                </button>
              );
            })}
          </div>

          {/* 3. 2x2 Tappable Price-Zone Cards (Strict 3-Element Budget per Card) */}
          <NumberFlowGroup>
            {activeStrip ? (
              <div
                className={`grid grid-cols-1 gap-3 ${
                  activeStrip.legs.length === 3 ? "sm:grid-cols-3" : "sm:grid-cols-2"
                }`}
              >
                {activeStrip.legs.map((leg) => {
                  const alloc = allocations.find((a) => a.legIndex === leg.index);
                  const isSelected = Boolean(alloc && alloc.weight > 0 && alloc.side === "yes");
                  const oddsPct = Math.max(
                    1,
                    Math.min(99, Math.round(clampNegZero(leg.state.price * 100, 0.05))),
                  );
                  const winPayout = zoneWinPayouts[leg.index] ?? 0;
                  const rangeLabel = formatZoneRangeLabel(leg, activeStrip);
                  const hasSpotNow = currentSpotLegIndex === leg.index;

                  return (
                    <button
                      key={leg.index}
                      type="button"
                      data-testid={`zone-card-${leg.index}`}
                      aria-pressed={isSelected}
                      onClick={() => handleToggleZoneCard(leg.index)}
                      className={`group flex min-h-[124px] w-full items-center justify-between gap-3 rounded-[24px] p-5 text-left transition-colors duration-150 ${
                        isSelected
                          ? "bg-[#E2F6D5] text-[#163300] shadow-[inset_0_0_0_2px_#163300]"
                          : "wise-card border border-[#D5D8D2] bg-[#FFFFFF] text-[#163300] hover:border-[#163300]"
                      }`}
                    >
                      {/* Left: Element 1 (Short Zone Range + Optional Spot Pill) & Element 2 (Visual Odds Meter) */}
                      <div className="flex min-w-0 flex-1 flex-col justify-between gap-3.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-display text-[23px] sm:text-[26px] font-black leading-[1.08] tracking-[-0.025em] text-[#163300]">
                            {rangeLabel}
                          </span>
                          {hasSpotNow && (
                            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#163300] px-2.5 py-0.5 font-num text-[14px] font-bold text-[#FFFFFF]">
                              <span
                                aria-hidden="true"
                                className="h-2 w-2 rounded-full bg-[#9FE870]"
                              />
                              Now {fmtPrice(effSpot, activeStrip.asset)}
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-2.5">
                          <div
                            aria-hidden="true"
                            className={`h-[7px] w-16 sm:w-28 shrink-0 overflow-hidden rounded-full ${
                              isSelected ? "bg-[#C2E2AD]" : "bg-[#E8EBE6]"
                            }`}
                          >
                            <div
                              className="h-full w-full origin-left rounded-full bg-[#163300] transition-transform duration-200 ease-out"
                              style={{ transform: `scaleX(${Math.max(0.06, oddsPct / 100)})` }}
                            />
                          </div>
                          <span className="whitespace-nowrap font-num text-[14px] font-semibold text-[#454745]">
                            {oddsPct}% odds
                          </span>
                        </div>
                      </div>

                      {/* Right: Element 3 (Picked + Rolling Win Payout OR Clean + Pick Pill) */}
                      <div className="flex shrink-0 flex-col items-end justify-between gap-2 text-right">
                        {isSelected ? (
                          <>
                            <span className="inline-flex min-h-[28px] items-center gap-1 rounded-full bg-[#163300] px-3 py-1 text-[14px] font-bold text-[#FFFFFF]">
                              <Check className="h-3.5 w-3.5 stroke-[2.75]" aria-hidden="true" />
                              <span>Picked</span>
                            </span>
                            <span className="font-display text-[23px] sm:text-[26px] font-black leading-none tracking-[-0.025em] text-[#163300]">
                              Win{" "}
                              <NumberFlow
                                value={safeNum(winPayout, 0)}
                                locales="en-US"
                                format={USD_PAYOUT_FORMAT}
                                prefix="$"
                                animated={animateNumbers}
                                respectMotionPreference
                                trend={0}
                                transformTiming={FLOW_TIMING}
                                spinTiming={FLOW_TIMING}
                              />
                            </span>
                          </>
                        ) : (
                          <span className="inline-flex min-h-[38px] items-center rounded-full bg-[#FFFFFF] px-4 py-1.5 text-[14px] font-bold text-[#163300] shadow-[inset_0_0_0_2px_#163300] transition-colors duration-150 group-hover:bg-[#9FE870]">
                            + Pick
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {[0, 1, 2, 3].map((idx) => (
                  <div
                    key={idx}
                    aria-hidden="true"
                    className="wise-card h-[124px] animate-pulse bg-[#FFFFFF]"
                  />
                ))}
              </div>
            )}
          </NumberFlowGroup>

          {/* 4. Signature Interactive Win Map Motion Graphic */}
          <LiveWinMapMotion
            strip={activeStrip}
            spotPrice={effSpot}
            candles={candles}
            allocations={allocations}
            stakeUsdc={safeStake}
            solution={solution}
          />
        </>
      ) : (
        /* Pro Workbench (Directly at y = 0 above the fold — zero duplicate Simple stacking) */
        <motion.div
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.16, ease: [0.23, 1, 0.32, 1] }}
          className="flex flex-col gap-3.5"
        >
          {/* Compact Top Market Strip Bar + Custom Market Trigger */}
          <div className="wise-card flex flex-wrap items-center justify-between gap-2 border border-[#D5D8D2] px-4 py-2.5">
            <div
              role="group"
              aria-label="All live markets"
              className="flex flex-wrap items-center gap-1.5"
            >
              {strips.map((s) => {
                const selected = activeStrip?.id === s.id;
                return (
                  <button
                    key={s.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => onSelectStrip(s.id)}
                    className={`inline-flex min-h-[34px] items-center gap-1.5 whitespace-nowrap rounded-full py-1 pr-3 pl-2 text-[14px] font-semibold transition-colors duration-150 ${
                      selected
                        ? "bg-[#163300] text-[#FFFFFF]"
                        : "bg-[#F3F5F1] text-[#163300] hover:bg-[#E4E8E1]"
                    }`}
                  >
                    <CryptoLogo asset={s.asset} size={18} />
                    <span>{s.shortTitle}</span>
                  </button>
                );
              })}
            </div>

            {onOpenCreateStrip && (
              <button
                type="button"
                data-testid="create-strip-trigger"
                onClick={onOpenCreateStrip}
                className="inline-flex min-h-[34px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-[#163300] bg-[#FFFFFF] px-3.5 py-1 text-[14px] font-bold text-[#163300] transition-colors duration-150 hover:bg-[#E2F6D5]"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Custom market</span>
              </button>
            )}
          </div>

          <Suspense fallback={null}>
            <div className="wise-card overflow-hidden border border-[#D5D8D2]">
              <PayoffContourCanvas
                strip={activeStrip}
                solution={solution}
                preset={preset}
                onSelectPreset={onSelectPreset}
                allocations={allocations}
                onChangeAllocation={onChangeAllocation}
                onApplyAllocations={onApplyAllocations}
                onOptimizeEqualize={onOptimizeEqualize}
                onOptimizeKelly={onOptimizeKelly}
                stakeUsdc={safeStake}
                showPerpComparison={showPerpComparison}
                onTogglePerpComparison={onTogglePerpComparison}
                spotPrice={effSpot}
                viewMode={viewMode}
                onChangeViewMode={onChangeViewMode}
                onShareStrategy={onShareStrategy}
                onOpenShareCard={onOpenShareCard}
              />
            </div>

            <div className="wise-card overflow-hidden border border-[#D5D8D2]">
              <LivePriceStripChart
                strip={activeStrip}
                pythPrice={pythPrices[activeAsset] ?? null}
                candles={candles}
                interval={interval}
                onChangeInterval={onChangeInterval}
                highlightedBuckets={highlightedBuckets}
                allocations={allocations}
                solution={solution}
                onClickBand={handleProBandClick}
                onSelectDepthSize={onSelectDepthSize}
              />
            </div>
          </Suspense>
        </motion.div>
      )}
    </div>
  );
}

export default BeginnerPickStage;
