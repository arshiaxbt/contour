import React, { useMemo, useState } from "react";
import type { PublicKey } from "@solana/web3.js";
import { ChevronDown, ChevronUp, ExternalLink } from "lucide-react";
import { solscanAccount, type SupportedAsset } from "../lib/constants";
import type { ContourStrip, StripLegDescriptor } from "../lib/contour-strips";
import {
  clampNegZero,
  fmtPct,
  fmtPrice,
  fmtSignedPct,
  fmtSignedUsd,
} from "../lib/number-format";
import type { PythOnChainPrice } from "../lib/pyth-onchain";
import {
  analyzeCoherenceArb,
  analyzeStripPythAlpha,
  type CoherenceArbAnalysis,
  type LegAllocationInput,
} from "../lib/payoff-solver";

const CONTOUR_CUSDC_MINT_STR = "Dcxozy5tAVd1assBCfunBdQba9HaxYLVy1oxBasfpFp7";

export interface AlphaScannerRowModel {
  strip: ContourStrip;
  collateralSymbol: "cUSDC" | "mUSDC";
  spotPrice: number;
  impliedVol: number;
  isCategorical: boolean;
  arb: CoherenceArbAnalysis;
  bestLegIndex: number;
  bestLegLabel: string;
  friendlyZoneTitle: string;
  bestSide: "yes" | "no";
  bestMarketProbPct: number;
  bestFairProbPct: number;
  bestRawEdgePct: number;
  bestNetFeeEdgePct: number;
  kellyEvUsdc: number;
  kellyAllocations: LegAllocationInput[];
}

export interface AlphaScannerPanelProps {
  strips: ContourStrip[];
  activeStripId?: string | null;
  pythPrices: Record<SupportedAsset, PythOnChainPrice | null>;
  stakeUsdc: number;
  slippageBps?: number;
  cusdcMint?: PublicKey | null;
  allStripArbs?: Array<{ strip: ContourStrip; arb: CoherenceArbAnalysis }>;
  onLoadArb: (stripId: string) => void;
  onLoadPythEdge: (stripId: string, allocations: LegAllocationInput[]) => void;
}

interface DealCardItem {
  key: string;
  kind: "edge" | "bundle";
  asset: SupportedAsset;
  coinName: string;
  strip: ContourStrip;
  zoneTitle: string;
  badgeText: string;
  liveOddsPct: number;
  marketPricePct: number;
  allocations: LegAllocationInput[];
}

function friendlyCoinName(asset: SupportedAsset): string {
  if (asset === "SOL") return "Solana";
  if (asset === "BTC") return "Bitcoin";
  return "Ethereum";
}

function coinAccentDotClass(asset: SupportedAsset): string {
  if (asset === "SOL") return "bg-[#163300]";
  if (asset === "BTC") return "bg-[#B45309]";
  return "bg-[#1D4ED8]";
}

function formatFriendlyZoneTitle(
  leg: StripLegDescriptor | undefined,
  side: "yes" | "no",
  asset: SupportedAsset,
): string {
  if (!leg) return "Target zone";
  const rule = leg.rule;
  if (rule.op === "lt" && rule.high != null) {
    return side === "yes"
      ? `Under ${fmtPrice(rule.high, asset)}`
      : `Over ${fmtPrice(rule.high, asset)}`;
  }
  if (rule.op === "gt" && rule.low != null) {
    return side === "yes"
      ? `Over ${fmtPrice(rule.low, asset)}`
      : `Under ${fmtPrice(rule.low, asset)}`;
  }
  if (rule.op === "range" && rule.low != null && rule.high != null) {
    return side === "yes"
      ? `${fmtPrice(rule.low, asset)} to ${fmtPrice(rule.high, asset)}`
      : `Outside ${fmtPrice(rule.low, asset)} to ${fmtPrice(rule.high, asset)}`;
  }
  const cleaned = (leg.label || leg.shortLabel).replace(/\s*\([^)]*\)\s*/g, "").trim();
  return side === "no" ? `Not ${cleaned}` : cleaned;
}

export function AlphaScannerPanel({
  strips,
  activeStripId,
  pythPrices,
  stakeUsdc,
  slippageBps = 100,
  cusdcMint,
  allStripArbs,
  onLoadArb,
  onLoadPythEdge,
}: AlphaScannerPanelProps) {
  const [showAllMarkets, setShowAllMarkets] = useState(false);
  const safeStake = Number.isFinite(stakeUsdc) && stakeUsdc >= 1 ? stakeUsdc : 25;

  const arbByStripId = useMemo(() => {
    const map = new Map<string, CoherenceArbAnalysis>();
    if (allStripArbs) {
      for (const entry of allStripArbs) {
        map.set(entry.strip.id, entry.arb);
      }
    }
    return map;
  }, [allStripArbs]);

  const { rows, topDeals, totalMarketsCount } = useMemo(() => {
    const nowTs = Math.floor(Date.now() / 1000);
    let legCounter = 0;
    const candidateDeals: Array<DealCardItem & { score: number }> = [];

    const builtRows: AlphaScannerRowModel[] = strips.map((strip) => {
      legCounter += strip.legs.length;
      const spot = pythPrices[strip.asset]?.price ?? strip.anchorPrice;
      const isCategorical = strip.legs.every((l) => l.rule.op === "categorical");

      const arb =
        arbByStripId.get(strip.id) ??
        analyzeCoherenceArb(strip, safeStake, spot, slippageBps, nowTs);

      const alpha = analyzeStripPythAlpha(strip, safeStake, spot, nowTs);

      const firstMint = strip.legs[0]?.market.collateralMint;
      const isCusdc = firstMint
        ? cusdcMint
          ? firstMint.equals(cusdcMint)
          : firstMint.toBase58() === CONTOUR_CUSDC_MINT_STR
        : false;

      const bestIdx = alpha.bestLegIndex;
      const bestLeg = strip.legs[bestIdx] ?? strip.legs[0];
      const bestSide = alpha.bestSide;
      const mktYes = alpha.marketProbs[bestIdx] ?? bestLeg?.state.price ?? 0.25;
      const fairYes = alpha.fairProbs[bestIdx] ?? mktYes;
      const mktSideProb = bestSide === "yes" ? mktYes : 1 - mktYes;
      const fairSideProb = bestSide === "yes" ? fairYes : 1 - fairYes;
      const rawEdgePct = clampNegZero((fairSideProb - mktSideProb) * 100, 0.05);
      const friendlyZoneTitle = formatFriendlyZoneTitle(bestLeg, bestSide, strip.asset);

      // Full-set bundle discount deal
      if (arb.isRiskFreeDutchBook && arb.netProfitUsdc > 0.01) {
        const impliedCostPct = Math.max(10, Math.min(99, arb.sumProb * 100));
        candidateDeals.push({
          key: `bundle-${strip.id}`,
          kind: "bundle",
          asset: strip.asset,
          coinName: friendlyCoinName(strip.asset),
          strip,
          zoneTitle: `${strip.legs.length}-zone bundle deal`,
          badgeText: `${fmtSignedUsd(arb.netProfitUsdc)} locked`,
          liveOddsPct: 100,
          marketPricePct: clampNegZero(impliedCostPct, 0.1),
          allocations: [],
          score: 100 + arb.netRoiPct,
        });
      }

      // Add best single-zone value deals from each strip
      if (!isCategorical) {
        strip.legs.forEach((leg, idx) => {
          if (leg.state.resolved || leg.state.expired) return;
          const mYes = Math.max(0.01, Math.min(0.99, alpha.marketProbs[idx] ?? leg.state.price));
          const fYes = Math.max(0.01, Math.min(0.99, alpha.fairProbs[idx] ?? mYes));
          const yesDiff = (fYes - mYes) * 100;
          const noDiff = ((1 - fYes) - (1 - mYes)) * 100;
          const pickYes = yesDiff >= noDiff;
          const side: "yes" | "no" = pickYes ? "yes" : "no";
          const edge = clampNegZero(pickYes ? yesDiff : noDiff, 0.05);
          const livePct = clampNegZero((pickYes ? fYes : 1 - fYes) * 100, 0.1);
          const mktPct = clampNegZero((pickYes ? mYes : 1 - mYes) * 100, 0.1);

          const singleAlloc: LegAllocationInput[] = strip.legs.map((l) => ({
            legIndex: l.index,
            weight: l.index === idx ? 100 : 0,
            side: l.index === idx ? side : "yes",
          }));

          candidateDeals.push({
            key: `leg-${strip.id}-${idx}-${side}`,
            kind: "edge",
            asset: strip.asset,
            coinName: friendlyCoinName(strip.asset),
            strip,
            zoneTitle: formatFriendlyZoneTitle(leg, side, strip.asset),
            badgeText: `${edge >= 0 ? "+" : ""}${edge.toFixed(1)}% edge`,
            liveOddsPct: livePct,
            marketPricePct: mktPct,
            allocations: idx === bestIdx ? alpha.kellyAllocations : singleAlloc,
            score: edge + (isCusdc ? 0.5 : 0),
          });
        });
      }

      return {
        strip,
        collateralSymbol: isCusdc ? "cUSDC" : "mUSDC",
        spotPrice: spot,
        impliedVol: alpha.impliedVol,
        isCategorical,
        arb,
        bestLegIndex: bestIdx,
        bestLegLabel: bestLeg?.shortLabel || bestLeg?.label || "Zone 1",
        friendlyZoneTitle,
        bestSide,
        bestMarketProbPct: clampNegZero(mktSideProb * 100, 0.05),
        bestFairProbPct: clampNegZero(fairSideProb * 100, 0.05),
        bestRawEdgePct: rawEdgePct,
        bestNetFeeEdgePct: clampNegZero(alpha.bestEdgePct, 0.05),
        kellyEvUsdc: clampNegZero(alpha.kellyEvUsdc, 0.005),
        kellyAllocations: alpha.kellyAllocations,
      };
    });

    candidateDeals.sort((a, b) => b.score - a.score);

    // Pick top 6 diverse deals across assets & strips
    const chosen: DealCardItem[] = [];
    const perStripCount = new Map<string, number>();
    for (const item of candidateDeals) {
      if (chosen.length >= 6) break;
      const used = perStripCount.get(item.strip.id) ?? 0;
      if (used >= 2 && candidateDeals.length > 6) continue;
      perStripCount.set(item.strip.id, used + 1);
      chosen.push(item);
    }

    return {
      rows: builtRows,
      topDeals: chosen,
      totalMarketsCount: legCounter,
    };
  }, [arbByStripId, cusdcMint, pythPrices, safeStake, slippageBps, strips]);

  return (
    <div data-testid="alpha-scanner-panel" className="@container w-full min-w-0 space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-display text-[26px] font-extrabold tracking-[-0.025em] text-[#163300]">
            Best deals right now
          </h2>
          <p className="mt-1 text-[15px] font-medium text-[#454745]">
            Zones priced cheaper than live odds.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(["SOL", "BTC", "ETH"] as SupportedAsset[]).map((asset) => {
            const spot = pythPrices[asset]?.price;
            if (!spot) return null;
            return (
              <span
                key={asset}
                className="inline-flex min-h-[36px] items-center gap-2 rounded-full border border-[#D5D8D2] bg-[#FFFFFF] px-3.5 py-1.5 text-[14px] font-semibold text-[#163300]"
              >
                <span
                  className={`inline-block h-2.5 w-2.5 rounded-full ${coinAccentDotClass(asset)}`}
                  aria-hidden="true"
                />
                <span>{friendlyCoinName(asset)}</span>
                <span className="font-num text-[#454745]">{fmtPrice(spot, asset)}</span>
              </span>
            );
          })}
        </div>
      </div>

      {/* Visual Deal Cards Grid (Top 6 Opportunities) */}
      {topDeals.length === 0 ? (
        <div className="wise-card p-8 text-center text-[15px] font-medium text-[#454745]">
          Finding the best live price zones on Solana…
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 @[640px]:grid-cols-2 @[1020px]:grid-cols-3">
          {topDeals.map((deal, idx) => {
            const isBundle = deal.kind === "bundle";
            const liveBarW = Math.max(6, Math.min(100, Math.round(deal.liveOddsPct)));
            const mktBarW = Math.max(6, Math.min(100, Math.round(deal.marketPricePct)));

            return (
              <article
                key={deal.key}
                style={{ animationDelay: `${idx * 35}ms` }}
                className={`wise-card flex flex-col justify-between gap-4 p-5 ${
                  isBundle ? "ring-2 ring-inset ring-[#163300] bg-[#E2F6D5]/45" : ""
                }`}
              >
                <div className="space-y-3.5">
                  {/* Coin Pill + Edge Badge */}
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-2 rounded-full bg-[#F3F5F1] px-3 py-1 text-[14px] font-semibold text-[#163300]">
                      <span
                        className={`inline-block h-2 w-2 rounded-full ${coinAccentDotClass(
                          deal.asset,
                        )}`}
                        aria-hidden="true"
                      />
                      <span>{deal.coinName}</span>
                    </span>

                    <span
                      className={`rounded-full px-3 py-1 font-num text-[14px] font-bold ${
                        isBundle
                          ? "bg-[#FFF4CC] text-[#684D07]"
                          : "bg-[#DCF5E4] text-[#054D28]"
                      }`}
                    >
                      {deal.badgeText}
                    </span>
                  </div>

                  {/* Zone Title */}
                  <h3 className="font-display text-[22px] font-extrabold leading-tight tracking-[-0.02em] text-[#163300]">
                    {deal.zoneTitle}
                  </h3>

                  {/* Dual Visual Comparison Bars */}
                  <div className="space-y-2.5 rounded-[16px] bg-[#F3F5F1] p-3.5">
                    <div>
                      <div className="flex items-center justify-between text-[14px]">
                        <span className="font-medium text-[#454745]">
                          {isBundle ? "Guaranteed return" : "Live odds"}
                        </span>
                        <span className="font-num font-bold text-[#163300]">
                          {Math.round(deal.liveOddsPct)}%
                        </span>
                      </div>
                      <div className="mt-1.5 h-2.5 w-full overflow-hidden rounded-full bg-[#E8EBE6]">
                        <div
                          className="h-full rounded-full bg-[#163300]"
                          style={{ width: `${liveBarW}%` }}
                        />
                      </div>
                    </div>

                    <div>
                      <div className="flex items-center justify-between text-[14px]">
                        <span className="font-medium text-[#454745]">
                          {isBundle ? "Bundle cost" : "Market price"}
                        </span>
                        <span className="font-num font-semibold text-[#454745]">
                          {Math.round(deal.marketPricePct)}%
                        </span>
                      </div>
                      <div className="mt-1.5 h-2.5 w-full overflow-hidden rounded-full bg-[#E8EBE6]">
                        <div
                          className="h-full rounded-full bg-[#8D9389]"
                          style={{ width: `${mktBarW}%` }}
                        />
                      </div>
                    </div>
                  </div>
                </div>

                {/* Single Primary Wise Lime Action */}
                <button
                  type="button"
                  aria-label={`Pick deal (${deal.coinName} ${deal.zoneTitle})`}
                  onClick={() =>
                    isBundle
                      ? onLoadArb(deal.strip.id)
                      : onLoadPythEdge(deal.strip.id, deal.allocations)
                  }
                  className="wise-cta inline-flex min-h-[44px] w-full items-center justify-center px-5 text-[15px]"
                >
                  Pick deal
                </button>
              </article>
            );
          })}
        </div>
      )}

      {/* Collapsible All Markets (27) Disclosure */}
      <div className="space-y-3">
        <button
          type="button"
          aria-expanded={showAllMarkets}
          onClick={() => setShowAllMarkets((v) => !v)}
          className="surface-pill inline-flex min-h-[42px] items-center gap-2 rounded-full bg-[#FFFFFF] px-4 py-2 text-[14px] font-semibold text-[#163300]"
        >
          <span>All markets ({totalMarketsCount || rows.length * 4})</span>
          {showAllMarkets ? (
            <ChevronUp className="h-4 w-4" aria-hidden="true" />
          ) : (
            <ChevronDown className="h-4 w-4" aria-hidden="true" />
          )}
        </button>

        {showAllMarkets && rows.length > 0 && (
          <div className="wise-card overflow-x-auto p-2">
            <table className="w-full text-left text-[14px]">
              <caption className="sr-only">
                All Solana Devnet price markets and live odds comparison
              </caption>
              <thead className="border-b border-[#D5D8D2] text-[14px] font-semibold text-[#454745]">
                <tr>
                  <th scope="col" className="px-4 py-3">
                    Market
                  </th>
                  <th scope="col" className="px-3 py-3">
                    Best zone
                  </th>
                  <th scope="col" className="px-3 py-3 text-right">
                    Live vs price
                  </th>
                  <th scope="col" className="px-3 py-3">
                    Full-set bundle
                  </th>
                  <th scope="col" className="px-4 py-3 text-right">
                    Action
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E8EBE6]">
                {rows.map((row) => {
                  const { strip, arb } = row;
                  const isActive = strip.id === activeStripId;
                  const pdaStr = strip.groupPda.toBase58();

                  return (
                    <tr
                      key={strip.id}
                      className={isActive ? "bg-[#E2F6D5]/55" : "hover:bg-[#F3F5F1]"}
                    >
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-[#0E0F0C]">
                            {friendlyCoinName(strip.asset)} ({strip.expiryLabel})
                          </span>
                          <span className="rounded-full bg-[#F3F5F1] px-2.5 py-0.5 text-[14px] font-medium text-[#454745]">
                            {strip.legs.length} zones
                          </span>
                        </div>
                        <a
                          href={solscanAccount(strip.groupPda)}
                          target="_blank"
                          rel="noreferrer"
                          className="mt-0.5 inline-flex min-h-[28px] items-center gap-1 font-num text-[14px] text-[#555953] hover:text-[#1D4ED8]"
                        >
                          <span>{pdaStr.slice(0, 8)}…</span>
                          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                        </a>
                      </td>

                      <td className="px-3 py-3 font-semibold text-[#163300]">
                        {row.isCategorical ? "Multi-coin basket" : row.friendlyZoneTitle}
                      </td>

                      <td className="px-3 py-3 text-right font-num">
                        {row.isCategorical ? (
                          <span className="text-[#555953]">Live pool</span>
                        ) : (
                          <span className="font-semibold text-[#054D28]">
                            {fmtPct(row.bestFairProbPct, 0)} vs {fmtPct(row.bestMarketProbPct, 0)} (
                            {fmtSignedPct(row.bestRawEdgePct, 1)})
                          </span>
                        )}
                      </td>

                      <td className="px-3 py-3">
                        {arb.isRiskFreeDutchBook ? (
                          <span className="inline-flex items-center rounded-full bg-[#FFF4CC] px-3 py-1 font-num text-[14px] font-bold text-[#684D07]">
                            {fmtSignedUsd(arb.netProfitUsdc)} ({fmtSignedPct(arb.netRoiPct, 1)})
                          </span>
                        ) : (
                          <span className="text-[#555953]">Fairly priced</span>
                        )}
                      </td>

                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center justify-end gap-2">
                          {arb.isRiskFreeDutchBook && (
                            <button
                              type="button"
                              aria-label={`Bundle deal for ${strip.shortTitle}`}
                              onClick={() => onLoadArb(strip.id)}
                              className="inline-flex min-h-[36px] items-center justify-center rounded-full bg-[#FFF4CC] px-3.5 text-[14px] font-bold text-[#684D07] hover:bg-[#FCE99F]"
                            >
                              Bundle deal
                            </button>
                          )}
                          <button
                            type="button"
                            aria-label={`Pick deal for ${strip.shortTitle}`}
                            onClick={() => onLoadPythEdge(strip.id, row.kellyAllocations)}
                            className="wise-cta inline-flex min-h-[36px] items-center justify-center px-4 text-[14px]"
                          >
                            Pick deal
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

export default AlphaScannerPanel;
