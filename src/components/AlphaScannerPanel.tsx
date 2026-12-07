import React, { useMemo } from "react";
import type { PublicKey } from "@solana/web3.js";
import { ExternalLink } from "lucide-react";
import { solscanAccount, type SupportedAsset } from "../lib/constants";
import type { ContourStrip } from "../lib/contour-strips";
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

  const rows = useMemo<AlphaScannerRowModel[]>(() => {
    const nowTs = Math.floor(Date.now() / 1000);

    return strips.map((strip) => {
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
      const rawEdgePct = (fairSideProb - mktSideProb) * 100;

      return {
        strip,
        collateralSymbol: isCusdc ? "cUSDC" : "mUSDC",
        spotPrice: spot,
        impliedVol: alpha.impliedVol,
        isCategorical,
        arb,
        bestLegIndex: bestIdx,
        bestLegLabel: bestLeg?.shortLabel || bestLeg?.label || "Leg 1",
        bestSide,
        bestMarketProbPct: clampNegZero(mktSideProb * 100, 0.05),
        bestFairProbPct: clampNegZero(fairSideProb * 100, 0.05),
        bestRawEdgePct: clampNegZero(rawEdgePct, 0.05),
        bestNetFeeEdgePct: clampNegZero(alpha.bestEdgePct, 0.05),
        kellyEvUsdc: clampNegZero(alpha.kellyEvUsdc, 0.005),
        kellyAllocations: alpha.kellyAllocations,
      };
    });
  }, [arbByStripId, cusdcMint, pythPrices, safeStake, slippageBps, strips]);

  // Cross-asset implied volatility & alpha dispersion summary
  const summary = useMemo(() => {
    const ivByAsset: Record<SupportedAsset, number | null> = {
      SOL: null,
      BTC: null,
      ETH: null,
    };

    for (const asset of ["SOL", "BTC", "ETH"] as SupportedAsset[]) {
      const matching = rows.filter((r) => r.strip.asset === asset && !r.isCategorical);
      if (matching.length > 0) {
        const primary =
          matching.find((r) => r.strip.isNativeGroup && r.collateralSymbol === "cUSDC") ??
          matching[0];
        ivByAsset[asset] = primary.impliedVol * 100;
      }
    }

    const dutchBookRows = rows.filter((r) => r.arb.isRiskFreeDutchBook);
    const bestDutch =
      dutchBookRows.sort((a, b) => b.arb.netProfitUsdc - a.arb.netProfitUsdc)[0] ?? null;

    const nonCatRows = rows.filter((r) => !r.isCategorical);
    const bestAlpha =
      (nonCatRows.length > 0 ? nonCatRows : rows)
        .slice()
        .sort((a, b) => b.bestRawEdgePct - a.bestRawEdgePct)[0] ?? null;

    return {
      ivByAsset,
      dutchBookCount: dutchBookRows.length,
      bestDutch,
      bestAlpha,
    };
  }, [rows]);

  return (
    <div
      data-testid="alpha-scanner-panel"
      className="@container w-full min-w-0 divide-y divide-[#1D222D] bg-[#0B0D11]"
    >
      {/* Top Summary Ribbon: Cross-Asset Implied Volatility & Oracle Dispersion */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-[#0D1016] px-4 py-2 text-[11.5px]">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-[12px] font-semibold text-[#F3F5F8]">
            Cross-asset IV and Pyth dispersion
          </h2>

          {(["SOL", "BTC", "ETH"] as SupportedAsset[]).map((asset) => {
            const ivPct = summary.ivByAsset[asset];
            const spot = pythPrices[asset]?.price;
            return (
              <span
                key={asset}
                className="inline-flex items-center gap-1.5 rounded-[4px] border border-[#1D222D] bg-[#0B0D11] px-2 py-0.5 font-num text-[11px]"
              >
                <span className="font-semibold text-[#D6DBE5]">{asset} IV</span>
                <span className="text-[#4C8DFF]">
                  {ivPct != null ? fmtPct(ivPct, 0) : "--"}
                </span>
                {spot != null && (
                  <span className="text-[#7A8394]">{fmtPrice(spot, asset)}</span>
                )}
              </span>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2 font-num text-[11px]">
          <span
            className={`rounded-[4px] px-2 py-0.5 font-medium ${
              summary.dutchBookCount > 0
                ? "bg-[#EAB308]/15 text-[#EAB308]"
                : "bg-[#161A23] text-[#8E96A4]"
            }`}
          >
            Dutch-books: {summary.dutchBookCount}
            {summary.bestDutch
              ? ` (best ${fmtSignedPct(summary.bestDutch.arb.netRoiPct, 1)})`
              : ""}
          </span>

          {summary.bestAlpha && (
            <span className="rounded-[4px] bg-[#2BD47D]/14 px-2 py-0.5 font-medium text-[#2BD47D]">
              Best Pyth edge: {summary.bestAlpha.strip.shortTitle} (
              {fmtSignedPct(summary.bestAlpha.bestRawEdgePct, 1)})
            </span>
          )}
        </div>
      </div>

      {/* High-Density Cross-Strip Arbitrage & Pyth Fair-Value Scanner Table */}
      <div className="overflow-x-auto">
        {rows.length === 0 ? (
          <div className="px-4 py-6 text-center text-[12px] text-[#8E96A4]">
            Scanning Solana Devnet pm-AMM outcome strips and Pyth PriceUpdateV2 feeds…
          </div>
        ) : (
          <table className="w-full text-left text-[12px]">
            <caption className="sr-only">
              Cross-asset coherence arbitrage and Pyth fair-value edge across Devnet market strips
            </caption>
            <thead className="border-b border-[#1D222D] text-[11px] font-medium text-[#7A8394]">
              <tr>
                <th scope="col" className="px-4 py-2 font-medium">
                  Market strip
                </th>
                <th scope="col" className="px-2.5 py-2 text-right font-medium">
                  Implied IV
                </th>
                <th scope="col" className="px-2.5 py-2 text-right font-medium">
                  Prob. sum
                </th>
                <th scope="col" className="px-2.5 py-2 font-medium">
                  Dutch-book coherence
                </th>
                <th scope="col" className="px-2.5 py-2 font-medium">
                  Best Pyth fair-value leg
                </th>
                <th scope="col" className="px-4 py-2 text-right font-medium">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1D222D]/60">
              {rows.map((row) => {
                const { strip, arb } = row;
                const isActive = strip.id === activeStripId;
                const pdaStr = strip.groupPda.toBase58();
                const hasCoherenceAction = arb.legs.length > 0;

                return (
                  <tr
                    key={strip.id}
                    className={
                      isActive ? "bg-[#121722] hover:bg-[#151B28]" : "hover:bg-[#141821]"
                    }
                  >
                    {/* Market Strip & Collateral Badge */}
                    <td className="px-4 py-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-medium text-[#F3F5F8]">{strip.title}</span>
                        <span
                          className={`rounded-[3px] px-1.5 py-0.5 font-num text-[10px] font-medium ${
                            row.collateralSymbol === "cUSDC"
                              ? "bg-[#4C8DFF]/15 text-[#9BC0FF]"
                              : "border border-[#252C3A] bg-[#161A23] text-[#D6DBE5]"
                          }`}
                        >
                          {row.collateralSymbol}
                        </span>
                      </div>
                      <div className="mt-0.5 flex items-center gap-2 text-[10.5px] text-[#7A8394]">
                        <span>
                          {strip.kind === "exhaustive_group"
                            ? `${strip.legs.length}-leg group`
                            : `${strip.legs.length}-strike ladder`}
                        </span>
                        <a
                          href={solscanAccount(strip.groupPda)}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex min-h-[24px] items-center gap-1 font-num text-[#7A8394] hover:text-[#4C8DFF]"
                        >
                          <span>{pdaStr.slice(0, 8)}…</span>
                          <ExternalLink className="h-2.5 w-2.5" aria-hidden="true" />
                        </a>
                      </div>
                    </td>

                    {/* Implied IV */}
                    <td className="px-2.5 py-2 text-right font-num text-[#4C8DFF]">
                      {row.isCategorical ? (
                        <span className="text-[#8E96A4]">Basket</span>
                      ) : (
                        fmtPct(row.impliedVol * 100, 0)
                      )}
                    </td>

                    {/* Prob. Sum (ΣP) */}
                    <td className="px-2.5 py-2 text-right font-num">
                      {strip.kind === "exhaustive_group" ? (
                        <span
                          className={
                            arb.isRiskFreeDutchBook
                              ? "font-semibold text-[#EAB308]"
                              : "text-[#F3F5F8]"
                          }
                        >
                          {fmtPct(arb.sumProb * 100, 1)}
                        </span>
                      ) : (
                        <span className="text-[#8E96A4]">Ladder</span>
                      )}
                    </td>

                    {/* Dutch-Book Coherence */}
                    <td className="px-2.5 py-2">
                      {arb.isRiskFreeDutchBook ? (
                        <span className="inline-flex items-center rounded-[4px] bg-[#EAB308]/15 px-2 py-0.5 font-num text-[11px] font-semibold text-[#EAB308]">
                          Locked {fmtSignedUsd(arb.netProfitUsdc)} ({fmtSignedPct(arb.netRoiPct, 1)})
                        </span>
                      ) : (
                        <span className="text-[11.5px] text-[#8E96A4]">Coherent</span>
                      )}
                    </td>

                    {/* Best Pyth Fair-Value Leg */}
                    <td className="px-2.5 py-2">
                      {row.isCategorical ? (
                        <span className="text-[11.5px] text-[#8E96A4]">
                          Market-implied basket odds
                        </span>
                      ) : (
                        <div className="flex flex-wrap items-center gap-1.5 text-[11.5px]">
                          <span className="font-medium text-[#D6DBE5]">
                            {row.bestSide === "yes" ? "Yes" : "No"} {row.bestLegLabel}:
                          </span>
                          <span className="font-num text-[#8E96A4]">
                            {fmtPct(row.bestMarketProbPct, 1)} vs {fmtPct(row.bestFairProbPct, 1)} Pyth
                          </span>
                          <span
                            className={`rounded-[3px] px-1.5 py-0.5 font-num text-[10.5px] font-medium ${
                              row.bestRawEdgePct >= 2
                                ? "bg-[#2BD47D]/15 text-[#2BD47D]"
                                : "bg-[#161A23] text-[#D6DBE5]"
                            }`}
                          >
                            {fmtSignedPct(row.bestRawEdgePct, 1)} edge
                          </span>
                        </div>
                      )}
                    </td>

                    {/* Actions */}
                    <td className="px-4 py-2 text-right">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        {hasCoherenceAction && (
                          <button
                            type="button"
                            aria-label={`Load arb for ${strip.shortTitle}`}
                            onClick={() => onLoadArb(strip.id)}
                            className={`inline-flex min-h-[26px] items-center justify-center rounded-[4px] px-2.5 text-[11px] font-medium whitespace-nowrap transition-colors ${
                              arb.isRiskFreeDutchBook
                                ? "bg-[#EAB308] font-semibold text-[#141004] hover:bg-[#f2bf1c]"
                                : "border border-[#252C3A] bg-[#161A23] text-[#D6DBE5] hover:border-[#EAB308]/55 hover:text-[#EAB308]"
                            }`}
                          >
                            Load arb
                          </button>
                        )}

                        <button
                          type="button"
                          aria-label={`Load Pyth edge for ${strip.shortTitle}`}
                          onClick={() => onLoadPythEdge(strip.id, row.kellyAllocations)}
                          className="inline-flex min-h-[26px] items-center justify-center rounded-[4px] border border-[#4C8DFF]/45 bg-[#4C8DFF]/14 px-2.5 text-[11px] font-medium whitespace-nowrap text-[#9BC0FF] transition-colors hover:bg-[#4C8DFF]/24 hover:text-[#F3F5F8]"
                        >
                          Load Pyth edge
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

export default AlphaScannerPanel;
