import React, { useEffect, useMemo, useState } from "react";
import NumberFlow, { NumberFlowGroup } from "@number-flow/react";
import { Loader2 } from "lucide-react";
import { USDC_MICRO, type SupportedAsset } from "../lib/constants";
import {
  doesLegResolveYesAtPrice,
  type ContourStrip,
} from "../lib/contour-strips";
import {
  clampNegZero,
  fmtPct,
  fmtPrice,
  fmtSignedPct,
  fmtSignedUsd,
  fmtUsd,
} from "../lib/number-format";
import type { PythOnChainPrice } from "../lib/pyth-onchain";
import {
  analyzeCoherenceArb,
  getPresetAllocations,
  solveContourStrategy,
  STRATEGY_PRESETS,
  type CoherenceArbAnalysis,
  type ContourSolution,
  type LegAllocationInput,
  type StrategyPresetId,
} from "../lib/payoff-solver";
import type { AtomicSwapLegSpec } from "../lib/atomic-bundler";
import type { TicketMode } from "./AtomicExecutionTicket";

export type ExpressThesisId =
  | "volatility_breakout"
  | "range_chop_yield"
  | "convex_bull_surge"
  | "dutch_book_arb";

export interface ExpressMiniPoint {
  price: number;
  terminalPnl: number;
  mtmPnl: number;
}

export interface ExpressThesisCardModel {
  id: ExpressThesisId;
  title: string;
  label: string;
  badgeText: string;
  badgeTone: "cobalt" | "jade" | "gold";
  headlineTrigger: string;
  targetStrip: ContourStrip;
  spotUsed: number;
  preset: Exclude<StrategyPresetId, "custom"> | null;
  ticketMode: TicketMode;
  allocations: LegAllocationInput[];
  specs: AtomicSwapLegSpec[];
  solution: ContourSolution | null;
  coherence: CoherenceArbAnalysis | null;
  primaryCaption: string;
  maxPayoutUsdc: number;
  peakMultiple: number;
  maxNetPnlUsdc: number;
  winProbPct: number;
  breakevenText: string;
  wickContrastText: string;
  txBundleLabel: string;
  curvePoints: ExpressMiniPoint[];
  canExecute: boolean;
  disabledReason?: string;
}

export interface ExpressThesisPanelProps {
  activeStrip: ContourStrip | null;
  allStrips: ContourStrip[];
  spotPrice: number;
  pythPrices?: Record<SupportedAsset, PythOnChainPrice | null>;
  allStripArbs?: Array<{ strip: ContourStrip; arb: CoherenceArbAnalysis }>;
  stakeUsdc: number;
  onChangeStake: (nextStake: number) => void;
  slippageBps: number;
  walletReady?: boolean;
  usdcBalance?: number;
  collateralSymbol?: string;
  getBalanceForStrip?: (strip: ContourStrip) => { balanceUsdc: number; symbol: string };
  executing?: boolean;
  onExecuteThesis: (card: ExpressThesisCardModel, preflightOnly: boolean) => Promise<void> | void;
  onOpenInProDesk: (card: ExpressThesisCardModel) => void;
}

const QUICK_STAKES = [10, 25, 50, 100] as const;

function buildExactStepCurve(
  strip: ContourStrip,
  sol: ContourSolution,
  spot: number,
): ExpressMiniPoint[] {
  if (sol.curve.length === 0) return [];
  const minP = sol.curve[0].price;
  const maxP = sol.curve[sol.curve.length - 1].price;
  const span = Math.max(maxP - minP, 1e-4);
  const eps = span * 1e-4;

  const evalTerminal = (p: number): number => {
    let gross = 0;
    for (const ord of sol.orders) {
      const yesWins = doesLegResolveYesAtPrice(ord.leg, p, strip);
      if ((ord.side === "yes" && yesWins) || (ord.side === "no" && !yesWins)) {
        gross += ord.expectedTokens;
      }
    }
    return gross - sol.totalSpendUsdc;
  };

  const interpMtm = (p: number): number => {
    if (p <= minP) return sol.curve[0].mtmNowPnlUsdc;
    if (p >= maxP) return sol.curve[sol.curve.length - 1].mtmNowPnlUsdc;
    const idxFloat = ((p - minP) / span) * (sol.curve.length - 1);
    const i0 = Math.max(0, Math.min(sol.curve.length - 2, Math.floor(idxFloat)));
    const f = idxFloat - i0;
    return sol.curve[i0].mtmNowPnlUsdc * (1 - f) + sol.curve[i0 + 1].mtmNowPnlUsdc * f;
  };

  const xs: number[] = [];
  for (const pt of sol.curve) xs.push(pt.price);
  for (const th of strip.thresholds) {
    if (th > minP + eps && th < maxP - eps) {
      xs.push(th - eps, th + eps);
    }
  }
  if (spot > minP && spot < maxP) xs.push(spot);
  xs.sort((a, b) => a - b);

  const out: ExpressMiniPoint[] = [];
  for (let i = 0; i < xs.length; i++) {
    const p = xs[i];
    if (i > 0 && Math.abs(p - xs[i - 1]) < eps * 0.25) continue;
    out.push({
      price: p,
      terminalPnl: clampNegZero(evalTerminal(p), 1e-4),
      mtmPnl: clampNegZero(interpMtm(p), 1e-4),
    });
  }
  return out;
}

function buildArbMiniCurve(
  strip: ContourStrip,
  arb: CoherenceArbAnalysis,
  spot: number,
): ExpressMiniPoint[] {
  const ref = spot > 0 ? spot : strip.anchorPrice;
  const minTh = strip.thresholds.length ? Math.min(...strip.thresholds) : ref * 0.9;
  const maxTh = strip.thresholds.length ? Math.max(...strip.thresholds) : ref * 1.1;
  const minP = Math.min(minTh * 0.92, ref * 0.88);
  const maxP = Math.max(maxTh * 1.08, ref * 1.12);
  const span = Math.max(maxP - minP, 1e-4);
  const eps = span * 1e-4;

  const xs: number[] = [];
  for (let i = 0; i <= 48; i++) {
    xs.push(minP + (span * i) / 48);
  }
  for (const th of strip.thresholds) {
    if (th > minP + eps && th < maxP - eps) {
      xs.push(th - eps, th + eps);
    }
  }
  xs.sort((a, b) => a - b);

  return xs.map((p) => {
    let payout = 0;
    for (const lp of arb.legs) {
      const yesWins = doesLegResolveYesAtPrice(lp.leg, p, strip);
      if (
        (lp.direction === "usdcToYes" && yesWins) ||
        (lp.direction === "usdcToNo" && !yesWins)
      ) {
        payout += lp.expectedTokens;
      }
    }
    const net = clampNegZero(payout - arb.totalCostUsdc, 1e-4);
    return {
      price: p,
      terminalPnl: net,
      mtmPnl: arb.isRiskFreeDutchBook ? net : net * 0.72,
    };
  });
}

function PayoffMiniSvg({
  points,
  spotPrice,
  tone,
}: {
  points: ExpressMiniPoint[];
  spotPrice: number;
  tone: "jade" | "gold" | "cobalt";
}) {
  const W = 228;
  const H = 56;
  const padX = 4;
  const padY = 6;
  const plotW = W - padX * 2;
  const plotH = H - padY * 2;

  if (points.length < 2) {
    return (
      <svg
        viewBox={`0 0 ${W} ${H}`}
        aria-hidden="true"
        className="h-[56px] w-full select-none rounded-[4px] bg-[#0F1218]"
      />
    );
  }

  const minP = points[0].price;
  const maxP = points[points.length - 1].price;
  const spanP = Math.max(maxP - minP, 1e-6);

  let minY = -1;
  let maxY = 1;
  for (const pt of points) {
    if (pt.terminalPnl < minY) minY = pt.terminalPnl;
    if (pt.terminalPnl > maxY) maxY = pt.terminalPnl;
    if (pt.mtmPnl < minY) minY = pt.mtmPnl;
    if (pt.mtmPnl > maxY) maxY = pt.mtmPnl;
  }
  const yPad = Math.max((maxY - minY) * 0.12, 0.5);
  const loY = Math.min(minY - yPad, -0.5);
  const hiY = Math.max(maxY + yPad, 0.5);
  const spanY = Math.max(hiY - loY, 1e-6);

  const xOf = (p: number) => padX + Math.max(0, Math.min(1, (p - minP) / spanP)) * plotW;
  const yOf = (v: number) => padY + (1 - (v - loY) / spanY) * plotH;
  const zeroY = yOf(0);
  const spotX = xOf(spotPrice);

  const termPath = points
    .map((pt, i) => `${i === 0 ? "M" : "L"} ${xOf(pt.price).toFixed(1)} ${yOf(pt.terminalPnl).toFixed(1)}`)
    .join(" ");

  const mtmPath = points
    .map((pt, i) => `${i === 0 ? "M" : "L"} ${xOf(pt.price).toFixed(1)} ${yOf(pt.mtmPnl).toFixed(1)}`)
    .join(" ");

  const profitFillPath = [
    `M ${xOf(points[0].price).toFixed(1)} ${zeroY.toFixed(1)}`,
    ...points.map(
      (pt) => `L ${xOf(pt.price).toFixed(1)} ${yOf(Math.max(0, pt.terminalPnl)).toFixed(1)}`,
    ),
    `L ${xOf(points[points.length - 1].price).toFixed(1)} ${zeroY.toFixed(1)}`,
    "Z",
  ].join(" ");

  const lossFillPath = [
    `M ${xOf(points[0].price).toFixed(1)} ${zeroY.toFixed(1)}`,
    ...points.map(
      (pt) => `L ${xOf(pt.price).toFixed(1)} ${yOf(Math.min(0, pt.terminalPnl)).toFixed(1)}`,
    ),
    `L ${xOf(points[points.length - 1].price).toFixed(1)} ${zeroY.toFixed(1)}`,
    "Z",
  ].join(" ");

  const strokeColor = tone === "gold" ? "#EAB308" : "#2BD47D";
  const fillColor =
    tone === "gold" ? "rgba(234, 179, 8, 0.18)" : "rgba(43, 212, 125, 0.18)";

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      aria-hidden="true"
      className="h-[56px] w-full select-none rounded-[4px] border border-[#1D222D] bg-[#0F1218]"
    >
      <line
        x1={padX}
        x2={W - padX}
        y1={zeroY}
        y2={zeroY}
        stroke="#2B3242"
        strokeWidth={1}
        strokeDasharray="3 2"
      />
      <line
        x1={spotX}
        x2={spotX}
        y1={padY}
        y2={H - padY}
        stroke="#4C8DFF"
        strokeOpacity={0.65}
        strokeWidth={1}
        strokeDasharray="2 2"
      />
      <path d={lossFillPath} fill="rgba(240, 68, 90, 0.11)" />
      <path d={profitFillPath} fill={fillColor} />
      <path
        d={mtmPath}
        fill="none"
        stroke="#4C8DFF"
        strokeOpacity={0.85}
        strokeWidth={1.25}
        strokeLinejoin="round"
      />
      <path
        d={termPath}
        fill="none"
        stroke={strokeColor}
        strokeWidth={2}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function ExpressThesisPanel({
  activeStrip,
  allStrips,
  spotPrice,
  pythPrices,
  allStripArbs,
  stakeUsdc,
  onChangeStake,
  slippageBps,
  walletReady = true,
  usdcBalance = 0,
  collateralSymbol = "cUSDC",
  getBalanceForStrip,
  executing = false,
  onExecuteThesis,
  onOpenInProDesk,
}: ExpressThesisPanelProps) {
  const safeStake = Number.isFinite(stakeUsdc) && stakeUsdc >= 1 ? stakeUsdc : 25;
  const [draftStake, setDraftStake] = useState<string>(String(safeStake));
  const [busyCardId, setBusyCardId] = useState<ExpressThesisId | null>(null);

  useEffect(() => {
    setDraftStake((prev) => (Number(prev) === safeStake ? prev : String(safeStake)));
  }, [safeStake]);

  const cards = useMemo<ExpressThesisCardModel[]>(() => {
    const primaryStrip = activeStrip ?? allStrips[0] ?? null;
    if (!primaryStrip) return [];

    const refSpot =
      Number.isFinite(spotPrice) && spotPrice > 0
        ? spotPrice
        : pythPrices?.[primaryStrip.asset]?.price ?? primaryStrip.anchorPrice;

    const stripInactive =
      primaryStrip.resolved ||
      primaryStrip.legs.every((l) => l.state.resolved || l.state.expired);

    const makePresetCard = (
      id: Exclude<ExpressThesisId, "dutch_book_arb">,
      presetId: "straddle" | "condor" | "bull_turbo",
      title: string,
      badgeTone: "cobalt" | "jade",
    ): ExpressThesisCardModel => {
      const allocs = getPresetAllocations(primaryStrip, presetId);
      const perpDir = STRATEGY_PRESETS[presetId].perpDirection;
      const sol = solveContourStrategy(
        primaryStrip,
        allocs,
        safeStake,
        slippageBps,
        refSpot,
        perpDir,
      );

      const specs: AtomicSwapLegSpec[] = sol.orders.map((o) => ({
        leg: o.leg,
        direction: o.direction,
        amountInRaw: o.spendRaw,
        minOutRaw: o.minOutRaw,
        expectedOutRaw: o.expectedTokensRaw,
        probBefore: o.quote.priceBefore,
        probAfter: o.quote.priceAfter,
      }));

      const bes = sol.analytics.breakevenPrices;
      const ths = primaryStrip.thresholds;
      let headlineTrigger = STRATEGY_PRESETS[presetId].tagline;

      if (presetId === "straddle") {
        const dnCandidates = bes.filter((p) => p < refSpot);
        const upCandidates = bes.filter((p) => p > refSpot);
        const pDn = dnCandidates.length
          ? Math.max(...dnCandidates)
          : ths[0] ?? refSpot * 0.97;
        const pUp = upCandidates.length
          ? Math.min(...upCandidates)
          : ths[ths.length - 1] ?? refSpot * 1.03;
        const pctDn = (Math.max(0, refSpot - pDn) / Math.max(refSpot, 1e-6)) * 100;
        const pctUp = (Math.max(0, pUp - refSpot) / Math.max(refSpot, 1e-6)) * 100;
        headlineTrigger =
          Math.abs(pctUp - pctDn) <= 0.7
            ? `Profit if ${primaryStrip.asset} moves more than ${fmtPct((pctDn + pctUp) / 2, 1)} either way`
            : `Profit below ${fmtPrice(pDn, primaryStrip.asset)} (-${fmtPct(pctDn, 1)}) or above ${fmtPrice(pUp, primaryStrip.asset)} (+${fmtPct(pctUp, 1)})`;
      } else if (presetId === "condor") {
        const lo = bes[0] ?? ths[0] ?? refSpot * 0.97;
        const hi = bes[bes.length - 1] ?? ths[ths.length - 1] ?? refSpot * 1.03;
        const loClean = Math.min(lo, hi);
        const hiClean = Math.max(lo, hi);
        headlineTrigger = `Earn range payout while ${primaryStrip.asset} holds inside ${fmtPrice(loClean, primaryStrip.asset)} to ${fmtPrice(hiClean, primaryStrip.asset)}`;
      } else if (presetId === "bull_turbo") {
        const upBe =
          bes.find((p) => p >= refSpot * 0.98) ??
          bes[0] ??
          ths[Math.max(0, ths.length - 2)] ??
          refSpot * 1.01;
        const movePct = ((upBe - refSpot) / Math.max(refSpot, 1e-6)) * 100;
        headlineTrigger = `Convex upside above ${fmtPrice(upBe, primaryStrip.asset)} (${fmtSignedPct(movePct, 1)}) with zero margin calls`;
      }

      const canExec = !stripInactive && specs.length > 0 && sol.maxNetPnlUsdc > 0;
      const disabledReason = stripInactive
        ? "Strip expired"
        : specs.length === 0
          ? "Increase stake"
          : sol.maxNetPnlUsdc <= 0
            ? "Inspect skew in Pro Desk"
            : undefined;

      return {
        id,
        title,
        label: STRATEGY_PRESETS[presetId].name,
        badgeText: STRATEGY_PRESETS[presetId].shortName,
        badgeTone,
        headlineTrigger,
        targetStrip: primaryStrip,
        spotUsed: refSpot,
        preset: presetId,
        ticketMode: "strategy",
        allocations: allocs,
        specs,
        solution: sol,
        coherence: null,
        primaryCaption: "Max payout",
        maxPayoutUsdc: clampNegZero(sol.maxPayoutUsdc, 0.005),
        peakMultiple: clampNegZero(sol.peakMultiple, 0.005),
        maxNetPnlUsdc: clampNegZero(sol.maxNetPnlUsdc, 0.005),
        winProbPct: clampNegZero(sol.analytics.popExpiryPct, 0.05),
        breakevenText: sol.breakevenSummary,
        wickContrastText: `$0.00 (10x risk ${fmtPct(sol.analytics.perpWickLiqProbPct, 0)})`,
        txBundleLabel: sol.canFitSingleAtomicTx
          ? `1 atomic tx (${specs.length} legs)`
          : `2-tx bundle (${specs.length} legs)`,
        curvePoints: buildExactStepCurve(primaryStrip, sol, refSpot),
        canExecute: canExec,
        disabledReason,
      };
    };

    const card1 = makePresetCard("volatility_breakout", "straddle", "Volatility breakout", "cobalt");
    const card2 = makePresetCard("range_chop_yield", "condor", "Range chop yield", "jade");
    const card3 = makePresetCard("convex_bull_surge", "bull_turbo", "Convex bull surge", "jade");

    // Card 4: Cross-strip Dutch-Book Arbitrage
    const stripsToScan = allStrips.length > 0 ? allStrips : [primaryStrip];
    const computedArbs =
      allStripArbs && allStripArbs.length > 0
        ? allStripArbs
        : stripsToScan.map((s) => {
            const sSpot =
              pythPrices?.[s.asset]?.price ??
              (s.asset === primaryStrip.asset ? refSpot : s.anchorPrice);
            return {
              strip: s,
              arb: analyzeCoherenceArb(s, safeStake, sSpot, slippageBps),
            };
          });

    const sortedArbs = [...computedArbs].sort((a, b) => {
      if (a.arb.isRiskFreeDutchBook !== b.arb.isRiskFreeDutchBook) {
        return a.arb.isRiskFreeDutchBook ? -1 : 1;
      }
      if (Math.abs(b.arb.netProfitUsdc - a.arb.netProfitUsdc) > 1e-4) {
        return b.arb.netProfitUsdc - a.arb.netProfitUsdc;
      }
      return b.arb.netRoiPct - a.arb.netRoiPct;
    });

    const bestArbEntry = sortedArbs[0] ?? {
      strip: primaryStrip,
      arb: analyzeCoherenceArb(primaryStrip, safeStake, refSpot, slippageBps),
    };
    const arbStrip = bestArbEntry.strip;
    const arb = bestArbEntry.arb;
    const arbSpot =
      pythPrices?.[arbStrip.asset]?.price ??
      (arbStrip.asset === primaryStrip.asset ? refSpot : arbStrip.anchorPrice);

    const arbSpecs: AtomicSwapLegSpec[] = arb.legs.map((lp) => ({
      leg: lp.leg,
      direction: lp.direction,
      amountInRaw: lp.spendRaw,
      minOutRaw: lp.minOutRaw,
      expectedOutRaw: Math.floor(lp.expectedTokens * USDC_MICRO),
      probBefore: lp.marketPrice,
      probAfter: lp.marketPrice,
    }));

    const arbCost = Math.max(arb.totalCostUsdc, 0);
    const arbPayout = Math.max(arb.guaranteedOrExpectedPayoutUsdc, 0);
    const arbMultiple = arbCost > 0 ? arbPayout / arbCost : 0;
    const arbWinProb = arb.isRiskFreeDutchBook
      ? 100
      : arb.legs.length > 0
        ? Math.min(
            99,
            Math.max(
              1,
              (arb.legs.reduce(
                (acc, lp) =>
                  acc + (lp.direction === "usdcToYes" ? lp.fairPrice : 1 - lp.fairPrice),
                0,
              ) /
                arb.legs.length) *
                100,
            ),
          )
        : 0;

    const arbInactive =
      arbStrip.resolved || arbSpecs.length === 0 || (!arb.isRiskFreeDutchBook && arb.netProfitUsdc <= -arbCost);

    const card4: ExpressThesisCardModel = {
      id: "dutch_book_arb",
      title: "Dutch-book arbitrage",
      label: arb.isRiskFreeDutchBook ? "Dutch-Book arbitrage" : "Fair-value rebalance",
      badgeText: arb.isRiskFreeDutchBook ? "Guaranteed arb" : "Pyth fair-value edge",
      badgeTone: arb.isRiskFreeDutchBook ? "gold" : "cobalt",
      headlineTrigger: arb.isRiskFreeDutchBook
        ? `Lock ${fmtSignedUsd(arb.netProfitUsdc)} (${fmtSignedPct(arb.netRoiPct, 1)}) guaranteed across ${arbSpecs.length} legs on ${arbStrip.shortTitle}`
        : `Capture ${fmtSignedUsd(arb.netProfitUsdc)} (${fmtSignedPct(arb.netRoiPct, 1)}) Pyth mispricing across ${arbStrip.shortTitle}`,
      targetStrip: arbStrip,
      spotUsed: arbSpot,
      preset: null,
      ticketMode: "coherence",
      allocations: [],
      specs: arbSpecs,
      solution: null,
      coherence: arb,
      primaryCaption: arb.isRiskFreeDutchBook ? "Guaranteed payout" : "Expected payout",
      maxPayoutUsdc: clampNegZero(arbPayout, 0.005),
      peakMultiple: clampNegZero(arbMultiple, 0.005),
      maxNetPnlUsdc: clampNegZero(arb.netProfitUsdc, 0.005),
      winProbPct: clampNegZero(arbWinProb, 0.05),
      breakevenText: arb.isRiskFreeDutchBook
        ? `All prices (sum ${fmtPct(arb.sumProb * 100, 1)})`
        : `${arbStrip.shortTitle} (sum ${fmtPct(arb.sumProb * 100, 1)})`,
      wickContrastText: arb.isRiskFreeDutchBook ? "$0.00 (delta-neutral)" : "$0.00 wick liq",
      txBundleLabel:
        arbSpecs.length <= 2
          ? `1 atomic tx (${arbSpecs.length} legs)`
          : `2-tx bundle (${arbSpecs.length} legs)`,
      curvePoints: buildArbMiniCurve(arbStrip, arb, arbSpot),
      canExecute: !arbInactive && arbSpecs.length > 0,
      disabledReason: arbInactive ? "No active arb legs" : undefined,
    };

    return [card1, card2, card3, card4];
  }, [
    activeStrip,
    allStrips,
    allStripArbs,
    pythPrices,
    safeStake,
    slippageBps,
    spotPrice,
  ]);

  const primaryStrip = activeStrip ?? allStrips[0] ?? null;
  const activeAsset: SupportedAsset = primaryStrip?.asset ?? "SOL";
  const displaySpot =
    Number.isFinite(spotPrice) && spotPrice > 0
      ? spotPrice
      : pythPrices?.[activeAsset]?.price ?? primaryStrip?.anchorPrice ?? 0;

  const headerBalance = useMemo(() => {
    if (primaryStrip && getBalanceForStrip) {
      return getBalanceForStrip(primaryStrip);
    }
    return {
      balanceUsdc: Number.isFinite(usdcBalance) ? usdcBalance : 0,
      symbol: collateralSymbol,
    };
  }, [collateralSymbol, getBalanceForStrip, primaryStrip, usdcBalance]);

  const handleRunCard = async (card: ExpressThesisCardModel, preflightOnly: boolean) => {
    setBusyCardId(card.id);
    try {
      await onExecuteThesis(card, preflightOnly);
    } finally {
      setBusyCardId(null);
    }
  };

  return (
    <div
      data-testid="express-mode-panel"
      className="@container flex h-full w-full min-w-0 flex-col bg-[#0B0D11] overscroll-contain"
    >
      {/* Top Express Control Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1D222D] bg-[#0F1218] px-4 py-2">
        <div className="flex flex-wrap items-center gap-2.5 text-[12px]">
          <h2 className="text-[13px] font-semibold text-[#F3F5F8]">Express theses</h2>
          {primaryStrip && (
            <span className="rounded-[4px] border border-[#1D222D] bg-[#0B0D11] px-2 py-0.5 font-num text-[11px] text-[#D6DBE5]">
              {primaryStrip.shortTitle} {fmtPrice(displaySpot, primaryStrip.asset)}
            </span>
          )}
          <span className="hidden sm:inline text-[11.5px] text-[#8E96A4]">
            Capped downside, $0.00 wick liquidation on every position
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1" role="group" aria-label="Quick stake">
            {QUICK_STAKES.map((amt) => {
              const active = safeStake === amt;
              return (
                <button
                  key={amt}
                  type="button"
                  onClick={() => onChangeStake(amt)}
                  className={`min-h-[28px] min-w-[38px] rounded-[5px] px-2 font-num text-[11.5px] transition-colors ${
                    active
                      ? "bg-[#1E2534] font-semibold text-[#F3F5F8]"
                      : "bg-[#141821] text-[#8E96A4] hover:bg-[#1A202D] hover:text-[#D6DBE5]"
                  }`}
                >
                  ${amt}
                </button>
              );
            })}
          </div>

          <div className="flex min-h-[28px] items-center rounded-[5px] border border-[#252C3A] bg-[#0B0D11] px-2 focus-within:border-[#4C8DFF]">
            <label htmlFor="express-stake-input" className="sr-only">
              Order stake in {headerBalance.symbol}
            </label>
            <span className="font-num text-[11.5px] text-[#8E96A4]">$</span>
            <input
              id="express-stake-input"
              type="text"
              inputMode="decimal"
              autoComplete="off"
              value={draftStake}
              onChange={(e) => {
                const raw = e.target.value.replace(/[^0-9.]/g, "");
                setDraftStake(raw);
                const parsed = Number(raw);
                if (raw !== "" && Number.isFinite(parsed) && parsed >= 1) {
                  onChangeStake(Math.min(10_000, parsed));
                }
              }}
              onBlur={() => {
                const parsed = Number(draftStake);
                const clean =
                  Number.isFinite(parsed) && parsed >= 1 ? Math.min(10_000, parsed) : 25;
                onChangeStake(clean);
                setDraftStake(String(clean));
              }}
              className="min-h-[26px] w-14 bg-transparent pl-1 font-num text-[12px] font-semibold text-[#F3F5F8] focus:outline-none"
            />
          </div>

          <span className="font-num text-[11px] text-[#8E96A4]">
            Avail.{" "}
            <span className="text-[#D6DBE5]">
              {headerBalance.balanceUsdc.toLocaleString("en-US", {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              })}{" "}
              {headerBalance.symbol}
            </span>
          </span>
        </div>
      </div>

      {/* 2x2 Structural Hairline Grid */}
      {cards.length === 0 ? (
        <div className="flex flex-1 items-center justify-center px-4 py-12 text-[12.5px] text-[#8E96A4]">
          Loading live Solana Devnet pm-AMM outcome strips…
        </div>
      ) : (
        <NumberFlowGroup>
          <div className="grid flex-1 grid-cols-1 gap-px bg-[#1D222D] @[680px]:grid-cols-2">
            {cards.map((card) => {
              const cardBal = getBalanceForStrip
                ? getBalanceForStrip(card.targetStrip)
                : headerBalance;
              const preflightMode = safeStake > cardBal.balanceUsdc + 0.001 || !walletReady;
              const isBusy = executing && busyCardId === card.id;
              const badgeCls =
                card.badgeTone === "gold"
                  ? "bg-[#EAB308]/15 text-[#EAB308]"
                  : card.badgeTone === "jade"
                    ? "bg-[#2BD47D]/15 text-[#2BD47D]"
                    : "bg-[#4C8DFF]/15 text-[#9BC0FF]";

              return (
                <article
                  key={card.id}
                  data-testid={`express-card-${card.id}`}
                  className="flex flex-col justify-between bg-[#0B0D11] p-3.5 transition-colors hover:bg-[#0D1017]"
                >
                  <div>
                    {/* Header Row */}
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <h3 className="truncate text-[14px] font-semibold text-[#F3F5F8]">
                          {card.title}
                        </h3>
                        <span
                          className={`shrink-0 rounded-[4px] px-1.5 py-0.5 text-[10.5px] font-medium ${badgeCls}`}
                        >
                          {card.badgeText}
                        </span>
                      </div>
                      <span className="shrink-0 font-num text-[10.5px] text-[#7A8394]">
                        {card.txBundleLabel}
                      </span>
                    </div>

                    {/* Plain-English Live Trigger */}
                    <p className="mt-1 text-[12px] leading-snug text-[#D6DBE5]">
                      {card.headlineTrigger}
                    </p>

                    {/* Mini Payoff Silhouette + Hero Tabular Payout & Peak Multiple */}
                    <div className="mt-2.5 grid grid-cols-12 items-center gap-3">
                      <div className="col-span-7">
                        <PayoffMiniSvg
                          points={card.curvePoints}
                          spotPrice={card.spotUsed}
                          tone={card.badgeTone}
                        />
                      </div>
                      <div className="col-span-5 text-right">
                        <div className="text-[11px] text-[#7A8394]">{card.primaryCaption}</div>
                        <div className="mt-0.5 flex items-baseline justify-end gap-1.5 font-num">
                          <span className="text-[17px] font-semibold text-[#2BD47D]">
                            <NumberFlow
                              animated={false}
                              value={Number.isFinite(card.maxPayoutUsdc) ? card.maxPayoutUsdc : 0}
                              locales="en-US"
                              format={{ minimumFractionDigits: 2, maximumFractionDigits: 2 }}
                              prefix="$"
                            />
                          </span>
                          <span className="rounded-[3px] bg-[#161A23] px-1.5 py-0.5 text-[11px] font-semibold text-[#F3F5F8]">
                            <NumberFlow
                              animated={false}
                              value={Number.isFinite(card.peakMultiple) ? card.peakMultiple : 0}
                              locales="en-US"
                              format={{ minimumFractionDigits: 2, maximumFractionDigits: 2 }}
                              suffix="x"
                            />
                          </span>
                        </div>
                        <div
                          className={`mt-0.5 font-num text-[11px] ${
                            card.maxNetPnlUsdc >= 0 ? "text-[#8E96A4]" : "text-[#EAB308]"
                          }`}
                        >
                          Net {fmtSignedUsd(card.maxNetPnlUsdc)} on {fmtUsd(safeStake, 0)}
                        </div>
                      </div>
                    </div>

                    {/* 3-Cell Telemetry Strip */}
                    <div className="mt-2.5 grid grid-cols-3 gap-2 border-y border-[#1D222D] py-1.5 text-[11px]">
                      <div>
                        <div className="text-[#7A8394]">Win prob.</div>
                        <div className="mt-0.5 font-num font-medium text-[#F3F5F8]">
                          {fmtPct(card.winProbPct, 1)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[#7A8394]">Breakeven</div>
                        <div
                          className="mt-0.5 truncate font-num text-[#D6DBE5]"
                          title={card.breakevenText}
                        >
                          {card.breakevenText}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-[#7A8394]">Wick liq.</div>
                        <div className="mt-0.5 truncate font-num font-medium text-[#2BD47D]">
                          {card.wickContrastText}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Quick Stake Chips + Primary Trade/Simulate CTA + Open in Pro Desk */}
                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                    <div
                      className="flex items-center gap-1"
                      role="group"
                      aria-label={`${card.title} stake size`}
                    >
                      {QUICK_STAKES.map((amt) => (
                        <button
                          key={amt}
                          type="button"
                          onClick={() => onChangeStake(amt)}
                          aria-label={`Set ${card.title} stake to $${amt}`}
                          className={`min-h-[28px] min-w-[34px] rounded-[4px] px-1.5 font-num text-[11px] transition-colors ${
                            safeStake === amt
                              ? "bg-[#1E2534] font-semibold text-[#F3F5F8]"
                              : "bg-[#141821] text-[#8E96A4] hover:bg-[#1A202D] hover:text-[#D6DBE5]"
                          }`}
                        >
                          ${amt}
                        </button>
                      ))}
                    </div>

                    <div className="flex min-w-[210px] flex-1 items-center justify-end gap-1.5">
                      <button
                        type="button"
                        disabled={executing || !card.canExecute}
                        onClick={() => void handleRunCard(card, preflightMode)}
                        className={`inline-flex min-h-[30px] flex-1 items-center justify-center gap-1.5 rounded-[5px] px-3 text-[12px] font-semibold transition-colors disabled:cursor-not-allowed disabled:bg-[#1A1F2B] disabled:text-[#5C6472] ${
                          !card.canExecute
                            ? ""
                            : preflightMode
                              ? "border border-[#4C8DFF]/60 bg-[#4C8DFF]/15 text-[#9BC0FF] hover:bg-[#4C8DFF]/24"
                              : card.badgeTone === "gold"
                                ? "bg-[#EAB308] text-[#141004] hover:bg-[#f2bf1c]"
                                : "bg-[#2BD47D] text-[#08120C] hover:bg-[#35de87]"
                        }`}
                      >
                        {isBusy ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                            <span>{preflightMode ? "Simulating…" : "Confirming…"}</span>
                          </>
                        ) : !card.canExecute ? (
                          <span>{card.disabledReason ?? "Unavailable"}</span>
                        ) : preflightMode ? (
                          <span>Simulate ${safeStake}</span>
                        ) : (
                          <span>
                            {card.ticketMode === "coherence" ? "Execute" : "Trade"} ${safeStake}
                          </span>
                        )}
                      </button>

                      <button
                        type="button"
                        aria-label={`Open in Pro Desk (${card.title})`}
                        onClick={() => onOpenInProDesk(card)}
                        className="inline-flex min-h-[30px] shrink-0 items-center justify-center rounded-[5px] border border-[#252C3A] bg-[#161A23] px-2.5 text-[11.5px] font-medium text-[#D6DBE5] transition-colors hover:border-[#353F54] hover:text-[#F3F5F8]"
                      >
                        Open in Pro Desk
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </NumberFlowGroup>
      )}
    </div>
  );
}

export const ExpressThesisDeck = ExpressThesisPanel;
export default ExpressThesisPanel;
