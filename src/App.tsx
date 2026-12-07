import React, { useCallback, useEffect, useMemo, useState } from "react";
import { PublicKey } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { mapAnchorError, type MarketAccount } from "@pm-amm/sdk";
import { ExternalLink } from "lucide-react";
import { Toaster, toast } from "sonner";
import { useUnifiedWallet } from "./context/WalletContext";
import {
  CURATED_DEVNET_STRIPS,
  VERIFIED_RESOLVED_DEVNET_MARKETS,
  collectAllCuratedMarketPdas,
} from "./config/curated-devnet-strips";
import seededManifest from "./config/seeded-markets.json";
import {
  USDC_MICRO,
  solscanAccount,
  solscanTx,
  type SupportedAsset,
} from "./lib/constants";
import {
  buildContourStripFromAccounts,
  buildContourStripFromCurated,
  type ContourStrip,
} from "./lib/contour-strips";
import { fetchMarkets, minOutput, quoteSwap } from "./lib/pm-amm-helpers";
import {
  fetchAssetCandles,
  fetchOnChainPythPrices,
  type OhlcCandle,
  type PythOnChainPrice,
} from "./lib/pyth-onchain";
import {
  analyzeCoherenceArb,
  getPresetAllocations,
  solveContourStrategy,
  STRATEGY_PRESETS,
  type LegAllocationInput,
  type StrategyPresetId,
} from "./lib/payoff-solver";
import {
  buildAndExecuteAtomicBundle,
  simulateAtomicBundlePreflight,
  type AtomicSwapLegSpec,
  type BundleExecutionResult,
} from "./lib/atomic-bundler";
import { TopTelemetryBar } from "./components/TopTelemetryBar";
import { LivePriceStripChart } from "./components/LivePriceStripChart";
import { PayoffContourCanvas } from "./components/PayoffContourCanvas";
import {
  AtomicExecutionTicket,
  type TicketMode,
} from "./components/AtomicExecutionTicket";
import {
  PortfolioPanel,
  type HeldLegPosition,
  type SessionTradeRecord,
} from "./components/PortfolioPanel";
import { DuelVaultsPanel } from "./components/DuelVaultsPanel";
import { QuantLabPanel } from "./components/QuantLabPanel";
import { CreateStripModal } from "./components/CreateStripModal";

type LowerTab = "portfolio" | "scanner" | "duels" | "quant";

export function App() {
  const wallet = useUnifiedWallet();

  const seededGroupPdasInit = (
    (seededManifest as { strips?: Array<{ groupPda: string }> }).strips || []
  ).map((s) => s.groupPda);

  const [strips, setStrips] = useState<ContourStrip[]>([]);
  const [activeStripId, setActiveStripId] = useState<string>(
    () => seededGroupPdasInit[0] ?? CURATED_DEVNET_STRIPS[0].id,
  );
  const [customGroupPdas, setCustomGroupPdas] = useState<string[]>(() => seededGroupPdasInit);
  const [pythPrices, setPythPrices] = useState<Record<SupportedAsset, PythOnChainPrice | null>>({
    SOL: null,
    BTC: null,
    ETH: null,
  });
  const [resolvedProofMarkets, setResolvedProofMarkets] = useState<
    Array<{ pda: string; asset: SupportedAsset; market: MarketAccount }>
  >([]);
  const [rpcLatencyMs, setRpcLatencyMs] = useState<number | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const [interval, setIntervalTf] = useState<"1m" | "5m" | "15m">("5m");
  const [candles, setCandles] = useState<OhlcCandle[]>([]);

  const [preset, setPreset] = useState<StrategyPresetId>("straddle");
  const [allocations, setAllocations] = useState<LegAllocationInput[]>([]);
  const [stakeUsdc, setStakeUsdc] = useState(25);
  const [slippageBps, setSlippageBps] = useState(100);
  const [ticketMode, setTicketMode] = useState<TicketMode>("strategy");
  const [showPerpComparison, setShowPerpComparison] = useState(true);
  const [executing, setExecuting] = useState(false);
  const [lastResult, setLastResult] = useState<{
    label: string;
    result: BundleExecutionResult;
    timestamp: number;
  } | null>(null);
  const [lastError, setLastError] = useState<string | null>(null);

  const [onChainPositions, setOnChainPositions] = useState<HeldLegPosition[]>([]);
  const [simPositions, setSimPositions] = useState<HeldLegPosition[]>([]);
  const [sessionTrades, setSessionTrades] = useState<SessionTradeRecord[]>([]);

  const [lowerTab, setLowerTab] = useState<LowerTab>(() => {
    if (typeof window !== "undefined" && window.location.search.includes("vault=")) {
      return "duels";
    }
    return "portfolio";
  });
  const [createModalOpen, setCreateModalOpen] = useState(false);

  const activeStrip = useMemo(
    () => strips.find((s) => s.id === activeStripId) ?? strips[0] ?? null,
    [strips, activeStripId],
  );

  // Match WalletContext collateral mint to active strip
  useEffect(() => {
    const legMint = activeStrip?.legs[0]?.market.collateralMint;
    if (!legMint) return;
    const isCusdc = wallet.cusdcMint ? legMint.equals(wallet.cusdcMint) : false;
    wallet.setActiveCollateral(legMint, isCusdc ? "cUSDC" : "mUSDC");
  }, [activeStrip?.id, activeStrip?.legs, wallet.cusdcMint, wallet.setActiveCollateral]);

  useEffect(() => {
    if (!activeStrip || preset === "custom") return;
    setAllocations(getPresetAllocations(activeStrip, preset));
  }, [activeStrip?.id, preset]);

  const loadOnChainData = useCallback(async () => {
    setRefreshing(true);
    const t0 = performance.now();
    try {
      const curatedPdas = collectAllCuratedMarketPdas();
      const [pythMap, curatedMarkets] = await Promise.all([
        fetchOnChainPythPrices(wallet.connection),
        fetchMarkets(wallet.readClient, curatedPdas),
      ]);

      setRpcLatencyMs(Math.round(performance.now() - t0));
      setPythPrices(pythMap);

      const mktMap = new Map<string, MarketAccount>();
      curatedPdas.forEach((pk, idx) => {
        const acct = curatedMarkets[idx];
        if (acct) mktMap.set(pk.toBase58(), acct);
      });

      const loadedStrips: ContourStrip[] = [];

      for (const gPdaStr of customGroupPdas) {
        try {
          const gPda = new PublicKey(gPdaStr);
          const group = await wallet.readClient.fetchGroup(gPda);
          if (group) {
            const legPdas = group.legs.slice(0, group.legCount);
            const legMkts = await fetchMarkets(wallet.readClient, legPdas);
            const built = buildContourStripFromAccounts(gPda, group, legPdas, legMkts);
            if (built) loadedStrips.push(built);
          }
        } catch {
          // skip unreadable custom group
        }
      }

      for (const spec of CURATED_DEVNET_STRIPS) {
        const built = buildContourStripFromCurated(spec, mktMap);
        if (built) loadedStrips.push(built);
      }

      setStrips(loadedStrips);

      const proofs: Array<{ pda: string; asset: SupportedAsset; market: MarketAccount }> = [];
      for (const rm of VERIFIED_RESOLVED_DEVNET_MARKETS) {
        const m = mktMap.get(rm.pda);
        if (m) proofs.push({ pda: rm.pda, asset: rm.asset, market: m });
      }
      setResolvedProofMarkets(proofs);
    } catch (err) {
      console.error("Failed loading Devnet state:", err);
    } finally {
      setRefreshing(false);
    }
  }, [wallet.connection, wallet.readClient, customGroupPdas]);

  useEffect(() => {
    void loadOnChainData();
    const timer = window.setInterval(() => {
      if (!document.hidden) void loadOnChainData();
    }, 20_000);
    return () => window.clearInterval(timer);
  }, [loadOnChainData]);

  const activeAsset: SupportedAsset = activeStrip?.asset ?? "SOL";
  const activePyth = pythPrices[activeAsset];
  const liveSpot = activePyth?.price ?? activeStrip?.anchorPrice ?? 61.0;

  useEffect(() => {
    let cancelled = false;
    fetchAssetCandles(activeAsset, interval, activePyth?.price).then(({ candles: c }) => {
      if (!cancelled) setCandles(c);
    });
    return () => {
      cancelled = true;
    };
  }, [activeAsset, interval, activePyth?.price]);

  const scanUserPositions = useCallback(async () => {
    if (!wallet.publicKey || strips.length === 0) {
      setOnChainPositions([]);
      return;
    }
    try {
      const checks: Array<{
        strip: ContourStrip;
        leg: ContourStrip["legs"][number];
        side: "yes" | "no";
        ata: PublicKey;
      }> = [];
      for (const s of strips) {
        for (const leg of s.legs) {
          checks.push({
            strip: s,
            leg,
            side: "yes",
            ata: getAssociatedTokenAddressSync(
              wallet.readClient.yesMint(leg.marketPda),
              wallet.publicKey,
            ),
          });
          checks.push({
            strip: s,
            leg,
            side: "no",
            ata: getAssociatedTokenAddressSync(
              wallet.readClient.noMint(leg.marketPda),
              wallet.publicKey,
            ),
          });
        }
      }

      const infos = await wallet.connection.getMultipleAccountsInfo(
        checks.map((c) => c.ata),
        "confirmed",
      );

      const found: HeldLegPosition[] = [];
      infos.forEach((info, idx) => {
        if (!info || info.data.length < 72) return;
        const view = new DataView(info.data.buffer, info.data.byteOffset, info.data.byteLength);
        const amountRaw = Number(view.getBigUint64(64, true));
        if (amountRaw > 1000) {
          const item = checks[idx];
          found.push({
            id: `${item.leg.marketPda.toBase58()}-${item.side}`,
            stripId: item.strip.id,
            stripTitle: item.strip.title,
            leg: item.leg,
            side: item.side,
            tokens: amountRaw / USDC_MICRO,
            tokensRaw: amountRaw,
            simulated: false,
          });
        }
      });
      setOnChainPositions(found);
    } catch {
      // swallow transient RPC 429
    }
  }, [wallet.publicKey, wallet.connection, wallet.readClient, strips]);

  useEffect(() => {
    void scanUserPositions();
  }, [scanUserPositions]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === "1") setPreset("straddle");
      if (e.key === "2") setPreset("condor");
      if (e.key === "3") setPreset("bull_turbo");
      if (e.key === "4") setPreset("crash_shield");
      if (e.key === "5") setPreset("custom");
      if (e.key === "Escape") setCreateModalOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const perpDirection = preset !== "custom" ? STRATEGY_PRESETS[preset].perpDirection : "long";

  const solution = useMemo(() => {
    if (!activeStrip) return null;
    return solveContourStrategy(
      activeStrip,
      allocations,
      stakeUsdc,
      slippageBps,
      liveSpot,
      perpDirection,
    );
  }, [activeStrip, allocations, stakeUsdc, slippageBps, liveSpot, perpDirection]);

  const coherence = useMemo(() => {
    if (!activeStrip) return null;
    return analyzeCoherenceArb(activeStrip, stakeUsdc, liveSpot, slippageBps);
  }, [activeStrip, stakeUsdc, liveSpot, slippageBps]);

  const allStripArbs = useMemo(
    () =>
      strips.map((s) => ({
        strip: s,
        arb: analyzeCoherenceArb(
          s,
          stakeUsdc,
          pythPrices[s.asset]?.price ?? s.anchorPrice,
          slippageBps,
        ),
      })),
    [strips, stakeUsdc, pythPrices, slippageBps],
  );

  const handleChangeAllocation = (legIndex: number, patch: Partial<LegAllocationInput>) => {
    setPreset("custom");
    setAllocations((prev) => {
      const exists = prev.some((a) => a.legIndex === legIndex);
      if (!exists) {
        return [...prev, { legIndex, weight: patch.weight ?? 0, side: patch.side ?? "yes" }];
      }
      return prev.map((a) => (a.legIndex === legIndex ? { ...a, ...patch } : a));
    });
  };

  const runBundle = async (
    label: string,
    specs: AtomicSwapLegSpec[],
    preflightOnly: boolean,
  ) => {
    if (!wallet.client || !wallet.publicKey || !activeStrip) return;
    setExecuting(true);
    setLastError(null);
    try {
      const result: BundleExecutionResult = preflightOnly
        ? await simulateAtomicBundlePreflight({
            client: wallet.client,
            connection: wallet.connection,
            signerPubkey: wallet.publicKey,
            legs: specs,
          })
        : await buildAndExecuteAtomicBundle({
            client: wallet.client,
            connection: wallet.connection,
            signerPubkey: wallet.publicKey,
            signAllTransactions: wallet.signAllTransactions,
            legs: specs,
          });

      setLastResult({ label, result, timestamp: Date.now() });
      setSessionTrades((prev) => [
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          label,
          asset: activeStrip.asset,
          stakeUsdc,
          legsCount: specs.length,
          signatures: result.signatures,
          simulated: Boolean(result.simulated),
          serializedBytes: result.serializedBytes,
          timestamp: Date.now(),
        },
        ...prev,
      ]);

      if (result.simulated) {
        toast.info(`Simulated ${label} (${result.serializedBytes.join("+")}B verified)`);
        const newSims: HeldLegPosition[] = specs.map((sp) => ({
          id: `sim-${sp.leg.marketPda.toBase58()}-${sp.direction}-${Date.now()}`,
          stripId: activeStrip.id,
          stripTitle: activeStrip.title,
          leg: sp.leg,
          side: sp.direction === "usdcToYes" ? "yes" : "no",
          tokens: (sp.expectedOutRaw ?? sp.minOutRaw) / USDC_MICRO,
          tokensRaw: sp.expectedOutRaw ?? sp.minOutRaw,
          simulated: true,
          entrySpendUsdc: sp.amountInRaw / USDC_MICRO,
        }));
        setSimPositions((prev) => [...newSims, ...prev]);
      } else {
        const firstSig = result.signatures[0];
        toast.success(`Executed ${label} on Solana Devnet`, {
          action: firstSig
            ? {
                label: "Solscan",
                onClick: () => window.open(solscanTx(firstSig), "_blank", "noopener,noreferrer"),
              }
            : undefined,
        });
        await Promise.all([loadOnChainData(), wallet.refreshBalances(), scanUserPositions()]);
      }
    } catch (err) {
      const mapped = mapAnchorError(err);
      const msg = mapped
        ? `Program error ${mapped.code} (${mapped.name}): ${mapped.msg ?? ""}`
        : err instanceof Error
          ? err.message
          : String(err);
      setLastError(msg);
      toast.error(msg);
    } finally {
      setExecuting(false);
    }
  };

  const handleExecuteStrategy = async (preflightOnly: boolean) => {
    if (!solution || solution.orders.length === 0) return;
    const presetLabel =
      preset === "custom" ? "Custom contour" : STRATEGY_PRESETS[preset].name;
    const specs: AtomicSwapLegSpec[] = solution.orders.map((o) => ({
      leg: o.leg,
      direction: o.direction,
      amountInRaw: o.spendRaw,
      minOutRaw: o.minOutRaw,
      expectedOutRaw: o.expectedTokensRaw,
    }));
    await runBundle(presetLabel, specs, preflightOnly);
  };

  const handleExecuteCoherence = async (preflightOnly: boolean) => {
    if (!coherence || coherence.legs.length === 0) return;
    const specs: AtomicSwapLegSpec[] = coherence.legs.map((lp) => ({
      leg: lp.leg,
      direction: lp.direction,
      amountInRaw: lp.spendRaw,
      minOutRaw: lp.minOutRaw,
      expectedOutRaw: Math.floor(lp.expectedTokens * USDC_MICRO),
    }));
    await runBundle(
      coherence.isRiskFreeDutchBook ? "Dutch-Book arbitrage" : "Fair-value rebalance",
      specs,
      preflightOnly,
    );
  };

  const handleSellPosition = async (pos: HeldLegPosition) => {
    if (pos.simulated) {
      setSimPositions((prev) => prev.filter((p) => p.id !== pos.id));
      return;
    }
    const mintClient = wallet.clientForMint(pos.leg.market.collateralMint);
    if (!mintClient) return;
    const dir = pos.side === "yes" ? "yesToUsdc" : "noToUsdc";
    const q = quoteSwap(pos.leg.market, dir, pos.tokensRaw);
    const sig = await mintClient.send.swap(
      pos.leg.marketPda,
      dir,
      pos.tokensRaw,
      minOutput(q, slippageBps),
    );
    toast.success(`Closed ${pos.leg.label}`, {
      action: {
        label: "Solscan",
        onClick: () => window.open(solscanTx(sig), "_blank", "noopener,noreferrer"),
      },
    });
    await Promise.all([loadOnChainData(), wallet.refreshBalances(), scanUserPositions()]);
  };

  const handleClaimPosition = async (pos: HeldLegPosition) => {
    if (pos.simulated) return;
    const mintClient = wallet.clientForMint(pos.leg.market.collateralMint);
    if (!mintClient) return;
    const sig = await mintClient.send.claimWinnings(pos.leg.marketPda);
    toast.success("Winnings claimed", {
      action: {
        label: "Solscan",
        onClick: () => window.open(solscanTx(sig), "_blank", "noopener,noreferrer"),
      },
    });
    await Promise.all([wallet.refreshBalances(), scanUserPositions()]);
  };

  const allPositions = useMemo(
    () => [...onChainPositions, ...simPositions],
    [onChainPositions, simPositions],
  );

  const highlightedBuckets = useMemo(
    () => allocations.filter((a) => a.weight > 0).map((a) => a.legIndex),
    [allocations],
  );

  const liveArbCount = allStripArbs.filter((x) => x.arb.isRiskFreeDutchBook).length;
  const strategyDisplayName =
    preset === "custom" ? "Custom" : STRATEGY_PRESETS[preset].name;

  return (
    <div className="min-h-screen bg-[#0B0D11] text-[#F3F5F8] flex flex-col">
      <Toaster
        theme="dark"
        position="bottom-right"
        toastOptions={{
          style: {
            background: "#0F1218",
            border: "1px solid #252C3A",
            color: "#F3F5F8",
            fontFamily: "Inter, sans-serif",
            fontSize: "12px",
          },
        }}
      />

      <TopTelemetryBar
        strips={strips}
        activeStrip={activeStrip}
        onSelectStrip={(id) => {
          setActiveStripId(id);
          setLastError(null);
        }}
        pythPrices={pythPrices}
        arbBadgePct={coherence?.isRiskFreeDutchBook ? coherence.netRoiPct : null}
        rpcLatencyMs={rpcLatencyMs}
        onJumpToArb={() => setTicketMode("coherence")}
        onOpenCreateStrip={() => setCreateModalOpen(true)}
        onManualRefresh={() => void loadOnChainData()}
        refreshing={refreshing}
      />

      {/* FULL-BLEED SPLIT-PANE WORKBENCH */}
      <main className="flex flex-1 flex-col">
        <div className="grid grid-cols-1 lg:grid-cols-[1fr_360px] border-b border-[#1D222D]">
          {/* Left Primary Pane: TradingView Chart + Interactive Payoff Sculptor */}
          <div className="flex flex-col min-w-0">
            <LivePriceStripChart
              strip={activeStrip}
              pythPrice={activePyth}
              candles={candles}
              interval={interval}
              onChangeInterval={setIntervalTf}
              highlightedBuckets={highlightedBuckets}
            />
            <PayoffContourCanvas
              strip={activeStrip}
              spotPrice={liveSpot}
              preset={preset}
              onSelectPreset={setPreset}
              allocations={allocations}
              onChangeAllocation={handleChangeAllocation}
              solution={solution}
              showPerpComparison={showPerpComparison}
              onTogglePerpComparison={() => setShowPerpComparison((v) => !v)}
            />
          </div>

          {/* Right Execution Dock */}
          <div className="border-t lg:border-t-0 lg:border-l border-[#1D222D]">
            <AtomicExecutionTicket
              ticketMode={ticketMode}
              onChangeTicketMode={setTicketMode}
              strategyName={strategyDisplayName}
              stakeUsdc={stakeUsdc}
              onChangeStake={setStakeUsdc}
              slippageBps={slippageBps}
              onChangeSlippageBps={setSlippageBps}
              solution={solution}
              coherence={coherence}
              walletReady={wallet.burnerStatus === "ready" || wallet.adapterConnected}
              usdcBalance={wallet.balances?.usdc ?? 0}
              collateralSymbol={wallet.activeCollateralSymbol}
              faucetError={wallet.burnerError}
              executing={executing}
              lastResult={lastResult}
              lastError={lastError}
              onExecuteStrategy={handleExecuteStrategy}
              onExecuteCoherence={handleExecuteCoherence}
            />
          </div>
        </div>

        {/* BOTTOM DOCKED BLOTTER */}
        <section className="flex-1 bg-[#0B0D11]">
          <div className="flex items-center justify-between border-b border-[#1D222D] px-4">
            <div className="flex items-center gap-1 overflow-x-auto">
              {(
                [
                  { id: "portfolio", label: `Positions (${allPositions.length})` },
                  {
                    id: "scanner",
                    label:
                      liveArbCount > 0 ? `Arbitrage (${liveArbCount})` : "Arbitrage",
                  },
                  { id: "duels", label: "Duels" },
                  { id: "quant", label: "Liquidity & LVR" },
                ] as const
              ).map((tab) => {
                const active = lowerTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    onClick={() => setLowerTab(tab.id)}
                    className={`border-b-2 px-3 py-2.5 text-[12px] font-medium whitespace-nowrap transition-colors ${
                      active
                        ? "border-[#F3F5F8] text-[#F3F5F8]"
                        : "border-transparent text-[#8E96A4] hover:text-[#D6DBE5]"
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
            <span className="hidden md:inline font-num text-[11px] text-[#5C6472]">
              Solana Devnet
            </span>
          </div>

          {lowerTab === "portfolio" && (
            <PortfolioPanel
              positions={allPositions}
              sessionTrades={sessionTrades}
              pythPrices={pythPrices}
              resolvedProofMarkets={resolvedProofMarkets}
              onSellPosition={handleSellPosition}
              onClaimPosition={handleClaimPosition}
            />
          )}

          {lowerTab === "scanner" && (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[12px]">
                <thead className="border-b border-[#1D222D] text-[11px] font-medium text-[#5C6472]">
                  <tr>
                    <th className="px-4 py-2 font-medium">Market strip</th>
                    <th className="px-3 py-2 font-medium">Structure</th>
                    <th className="px-3 py-2 text-right font-medium">Prob. sum</th>
                    <th className="px-3 py-2 text-right font-medium">Signal</th>
                    <th className="px-3 py-2 text-right font-medium">Est. net (${stakeUsdc})</th>
                    <th className="px-4 py-2 text-right font-medium">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1D222D]/60">
                  {allStripArbs.map(({ strip, arb }) => (
                    <tr key={strip.id} className="hover:bg-[#141821]">
                      <td className="px-4 py-2.5">
                        <div className="font-medium text-[#F3F5F8]">{strip.title}</div>
                        <a
                          href={solscanAccount(strip.groupPda)}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 font-num text-[10.5px] text-[#5C6472] hover:text-[#4C8DFF]"
                        >
                          {strip.groupPda.toBase58().slice(0, 12)}…
                          <ExternalLink className="h-2.5 w-2.5" aria-hidden="true" />
                        </a>
                      </td>
                      <td className="px-3 py-2.5 text-[#8E96A4]">
                        {strip.kind === "exhaustive_group"
                          ? `${strip.legs.length}-leg group`
                          : `${strip.legs.length}-strike ladder`}
                      </td>
                      <td className="px-3 py-2.5 text-right font-num text-[#F3F5F8]">
                        {strip.kind === "exhaustive_group"
                          ? `${(arb.sumProb * 100).toFixed(1)}%`
                          : "—"}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        {arb.isRiskFreeDutchBook ? (
                          <span className="rounded-[4px] bg-[#EAB308]/15 px-2 py-0.5 text-[11px] font-medium text-[#EAB308]">
                            Dutch-Book
                          </span>
                        ) : (
                          <span className="text-[11px] text-[#8E96A4]">Fair-value edge</span>
                        )}
                      </td>
                      <td
                        className={`px-3 py-2.5 text-right font-num font-medium ${
                          arb.netProfitUsdc > 0 ? "text-[#2BD47D]" : "text-[#8E96A4]"
                        }`}
                      >
                        {arb.netProfitUsdc >= 0 ? "+" : ""}${arb.netProfitUsdc.toFixed(2)} (
                        {arb.netRoiPct.toFixed(1)}%)
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <button
                          onClick={() => {
                            setActiveStripId(strip.id);
                            setTicketMode("coherence");
                            window.scrollTo({ top: 0, behavior: "smooth" });
                          }}
                          className="rounded-[4px] border border-[#252C3A] bg-[#161A23] px-2.5 py-1 text-[11px] font-medium text-[#F3F5F8] hover:border-[#EAB308]/60 hover:text-[#EAB308]"
                        >
                          Load
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {lowerTab === "duels" && <DuelVaultsPanel />}

          {lowerTab === "quant" && (
            <QuantLabPanel strip={activeStrip} onAfterLpChange={loadOnChainData} />
          )}
        </section>
      </main>

      <CreateStripModal
        open={createModalOpen}
        onClose={() => setCreateModalOpen(false)}
        pythPrices={pythPrices}
        onCreatedGroup={async (groupPda) => {
          setCustomGroupPdas((prev) => [groupPda, ...prev]);
          setActiveStripId(groupPda);
          await loadOnChainData();
        }}
      />
    </div>
  );
}
export default App;
