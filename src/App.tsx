import React, { useCallback, useEffect, useMemo, useState } from "react";
import { PublicKey } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { mapAnchorError, type MarketAccount } from "@pm-amm/sdk";
import {
  Briefcase,
  FlaskConical,
  Scale,
  Swords,
  ExternalLink,
  ArrowUpRight,
} from "lucide-react";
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
import { JudgeGuideModal } from "./components/JudgeGuideModal";

type LowerTab = "portfolio" | "scanner" | "duels" | "quant";

export function App() {
  const wallet = useUnifiedWallet();

  // On-chain live state
  const [strips, setStrips] = useState<ContourStrip[]>([]);
  const seededGroupPdasInit = ((seededManifest as { strips?: Array<{ groupPda: string }> }).strips || []).map(
    (s) => s.groupPda,
  );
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

  // Chart candles
  const [interval, setIntervalTf] = useState<"1m" | "5m" | "15m">("5m");
  const [candles, setCandles] = useState<OhlcCandle[]>([]);
  const [candleSource, setCandleSource] = useState("loading");

  // Strategy & Execution state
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

  // Positions & Ledger
  const [onChainPositions, setOnChainPositions] = useState<HeldLegPosition[]>([]);
  const [simPositions, setSimPositions] = useState<HeldLegPosition[]>([]);
  const [sessionTrades, setSessionTrades] = useState<SessionTradeRecord[]>([]);

  // Workspace Tabs & Modals
  const [lowerTab, setLowerTab] = useState<LowerTab>(() => {
    if (typeof window !== "undefined" && window.location.search.includes("vault=")) {
      return "duels";
    }
    return "portfolio";
  });
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);

  const activeStrip = useMemo(
    () => strips.find((s) => s.id === activeStripId) ?? strips[0] ?? null,
    [strips, activeStripId],
  );

  // Sync active strip's collateralMint into WalletContext so wallet balance & client match the active strip
  useEffect(() => {
    const legMint = activeStrip?.legs[0]?.market.collateralMint;
    if (!legMint) return;
    const isCusdc = wallet.cusdcMint ? legMint.equals(wallet.cusdcMint) : false;
    wallet.setActiveCollateral(legMint, isCusdc ? "cUSDC" : "mUSDC");
  }, [activeStrip?.id, activeStrip?.legs, wallet.cusdcMint, wallet.setActiveCollateral]);

  // Sync preset allocations whenever active strip changes or preset changes
  useEffect(() => {
    if (!activeStrip || preset === "custom") return;
    setAllocations(getPresetAllocations(activeStrip, preset));
  }, [activeStrip?.id, preset]);

  // Batched loader for all curated + custom Devnet strips & on-chain Pyth prices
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

      // 1. Custom / Seeded GroupMarkets first (if any)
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
          // ignore malformed custom group
        }
      }

      // 2. Curated live deep-liquidity Solana Devnet strips
      for (const spec of CURATED_DEVNET_STRIPS) {
        const built = buildContourStripFromCurated(spec, mktMap);
        if (built) loadedStrips.push(built);
      }

      setStrips(loadedStrips);

      // 3. Verified settled markets proof panel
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

  // Initial load + 20s visibility-aware polling
  useEffect(() => {
    void loadOnChainData();
    const timer = window.setInterval(() => {
      if (!document.hidden) void loadOnChainData();
    }, 20_000);
    return () => window.clearInterval(timer);
  }, [loadOnChainData]);

  // Fetch OHLC candles when active strip asset or timeframe changes
  const activeAsset: SupportedAsset = activeStrip?.asset ?? "SOL";
  const activePyth = pythPrices[activeAsset];
  const liveSpot = activePyth?.price ?? activeStrip?.anchorPrice ?? 61.5;

  useEffect(() => {
    let cancelled = false;
    fetchAssetCandles(activeAsset, interval, activePyth?.price).then(({ candles: c, source }) => {
      if (!cancelled) {
        setCandles(c);
        setCandleSource(source);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [activeAsset, interval, activePyth?.price]);

  // Batched on-chain SPL position scan for active wallet across all loaded strip legs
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
        // SPL Token Account layout: amount is u64 LE at byte offset 64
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

  // Keyboard shortcuts (1-5 presets, Esc closes modals)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === "1") setPreset("straddle");
      if (e.key === "2") setPreset("condor");
      if (e.key === "3") setPreset("bull_turbo");
      if (e.key === "4") setPreset("crash_shield");
      if (e.key === "5") setPreset("custom");
      if (e.key === "Escape") {
        setCreateModalOpen(false);
        setGuideOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // Solve active strategy payoff & coherence arb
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

  // All-strips coherence scanner for the lower Scanner tab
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
        // Track preflight-verified paper legs against live Devnet reserves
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
        await Promise.all([loadOnChainData(), wallet.refreshBalances(), scanUserPositions()]);
      }
    } catch (err) {
      const mapped = mapAnchorError(err);
      setLastError(
        mapped
          ? `Anchor Error ${mapped.code} (${mapped.name}): ${mapped.msg ?? ""}`
          : err instanceof Error
            ? err.message
            : String(err),
      );
    } finally {
      setExecuting(false);
    }
  };

  const handleExecuteStrategy = async (preflightOnly: boolean) => {
    if (!solution || solution.orders.length === 0) return;
    const presetLabel =
      preset === "custom" ? "Custom Sculpt" : STRATEGY_PRESETS[preset].name;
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
      coherence.isRiskFreeDutchBook ? "Dutch-Book Coherence Arb" : "Pyth EV Rebalance",
      specs,
      preflightOnly,
    );
  };

  const handleSellPosition = async (pos: HeldLegPosition) => {
    if (pos.simulated) {
      setSimPositions((prev) => prev.filter((p) => p.id !== pos.id));
      return;
    }
    if (!wallet.client) return;
    const dir = pos.side === "yes" ? "yesToUsdc" : "noToUsdc";
    const q = quoteSwap(pos.leg.market, dir, pos.tokensRaw);
    await wallet.client.send.swap(pos.leg.marketPda, dir, pos.tokensRaw, minOutput(q, slippageBps));
    await Promise.all([loadOnChainData(), wallet.refreshBalances(), scanUserPositions()]);
  };

  const handleClaimPosition = async (pos: HeldLegPosition) => {
    if (!wallet.client || pos.simulated) return;
    await wallet.client.send.claimWinnings(pos.leg.marketPda);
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

  return (
    <div className="min-h-screen bg-[#08090C] text-[#E6EAF2] flex flex-col">
      <TopTelemetryBar
        strips={strips}
        activeStrip={activeStrip}
        onSelectStrip={(id) => {
          setActiveStripId(id);
          setLastError(null);
        }}
        pythPrices={pythPrices}
        sumProb={activeStrip?.kind === "exhaustive_group" ? coherence?.sumProb ?? null : null}
        rpcLatencyMs={rpcLatencyMs}
        onJumpToArb={() => setTicketMode("coherence")}
        onOpenCreateStrip={() => setCreateModalOpen(true)}
        onOpenJudgeGuide={() => setGuideOpen(true)}
        onManualRefresh={() => void loadOnChainData()}
        refreshing={refreshing}
      />

      <main className="mx-auto flex w-full max-w-[1520px] flex-1 flex-col gap-3 p-3">
        {/* ABOVE-THE-FOLD 12-COLUMN INSTITUTIONAL TRADING DESK */}
        <section className="grid grid-cols-1 gap-3 lg:grid-cols-12">
          {/* Left 8 Columns: Price Strip Chart + Non-Linear Payoff Contour */}
          <div className="lg:col-span-8 flex flex-col gap-3">
            <LivePriceStripChart
              strip={activeStrip}
              pythPrice={activePyth}
              candles={candles}
              candleSource={candleSource}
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

          {/* Right 4 Columns: 1-Tap Atomic Execution & Coherence Arbitrage Ticket */}
          <div className="lg:col-span-4">
            <AtomicExecutionTicket
              ticketMode={ticketMode}
              onChangeTicketMode={setTicketMode}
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
        </section>

        {/* LOWER WORKSPACE TABS */}
        <section className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1C212B]">
            <div className="flex items-center gap-1 overflow-x-auto">
              {(
                [
                  {
                    id: "portfolio",
                    label: `Positions & Pyth Proofs (${allPositions.length})`,
                    icon: Briefcase,
                  },
                  {
                    id: "scanner",
                    label: `Coherence Arb Scanner (${allStripArbs.filter((x) => x.arb.isRiskFreeDutchBook).length} Live)`,
                    icon: Scale,
                  },
                  { id: "duels", label: "1v1 Duel Bet Vaults (v2)", icon: Swords },
                  { id: "quant", label: "pm-AMM Quant Lab & LP", icon: FlaskConical },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                const active = lowerTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    onClick={() => setLowerTab(tab.id)}
                    className={`flex items-center gap-1.5 border-b-2 px-3 py-2 text-[11px] font-bold tracking-wider transition-colors whitespace-nowrap ${
                      active
                        ? "border-[#00E599] text-[#E6EAF2]"
                        : "border-transparent text-[#8A94A6] hover:text-[#E6EAF2]"
                    }`}
                  >
                    <Icon className={`h-3.5 w-3.5 ${active ? "text-[#00E599]" : ""}`} />
                    {tab.label}
                  </button>
                );
              })}
            </div>
            <div className="hidden md:flex items-center gap-2 pb-1 font-mono-num text-[10px] text-[#5A6475]">
              <span>PM-AMM: GV1FMG…wN16y</span>
              <span>·</span>
              <span>SOLANA DEVNET LIVE</span>
            </div>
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
            <div className="rounded-[4px] border border-[#1C212B] bg-[#0E1116] overflow-x-auto">
              <table className="w-full text-left text-[11px]">
                <thead className="border-b border-[#1C212B] bg-[#08090C] font-mono-num text-[9.5px] uppercase text-[#5A6475]">
                  <tr>
                    <th className="px-3 py-2">Live Devnet Strip</th>
                    <th className="px-2 py-2">Type</th>
                    <th className="px-2 py-2 text-right">Σ Prob</th>
                    <th className="px-2 py-2 text-right">Arb Status</th>
                    <th className="px-2 py-2 text-right">Est. Net (${stakeUsdc})</th>
                    <th className="px-3 py-2 text-right">Load Ticket</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1C212B]/60 font-mono-num">
                  {allStripArbs.map(({ strip, arb }) => (
                    <tr key={strip.id} className="hover:bg-[#141820]/60">
                      <td className="px-3 py-2.5">
                        <div className="font-sans font-bold text-[#E6EAF2]">{strip.title}</div>
                        <a
                          href={solscanAccount(strip.groupPda)}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-[9.5px] text-[#8A94A6] hover:text-[#38BDF8]"
                        >
                          {strip.groupPda.toBase58().slice(0, 12)}…
                          <ExternalLink className="h-2.5 w-2.5" />
                        </a>
                      </td>
                      <td className="px-2 py-2.5 text-[#8A94A6]">
                        {strip.kind === "exhaustive_group"
                          ? `${strip.legs.length}-Leg Group`
                          : `${strip.legs.length}-Strike Ladder`}
                      </td>
                      <td className="px-2 py-2.5 text-right font-bold text-[#E6EAF2]">
                        {strip.kind === "exhaustive_group"
                          ? `${(arb.sumProb * 100).toFixed(1)}%`
                          : "Ladder"}
                      </td>
                      <td className="px-2 py-2.5 text-right">
                        {arb.isRiskFreeDutchBook ? (
                          <span className="rounded-[2px] border border-[#F5A623]/60 bg-[#F5A623]/15 px-1.5 py-0.5 text-[10px] font-bold text-[#F5A623]">
                            LOCKED DUTCH-BOOK
                          </span>
                        ) : (
                          <span className="text-[10px] text-[#8A94A6]">Pyth Fair-Val Edge</span>
                        )}
                      </td>
                      <td
                        className={`px-2 py-2.5 text-right font-bold ${
                          arb.netProfitUsdc > 0 ? "text-[#00E599]" : "text-[#8A94A6]"
                        }`}
                      >
                        {arb.netProfitUsdc >= 0 ? "+" : ""}${arb.netProfitUsdc.toFixed(2)} (
                        {arb.netRoiPct.toFixed(1)}%)
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <button
                          onClick={() => {
                            setActiveStripId(strip.id);
                            setTicketMode("coherence");
                            window.scrollTo({ top: 0, behavior: "smooth" });
                          }}
                          className="inline-flex items-center gap-1 rounded-[2px] border border-[#F5A623]/50 bg-[#F5A623]/12 px-2 py-1 text-[10px] font-bold text-[#F5A623] hover:bg-[#F5A623]/20"
                        >
                          Trade Arb <ArrowUpRight className="h-3 w-3" />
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

      <JudgeGuideModal open={guideOpen} onClose={() => setGuideOpen(false)} />
    </div>
  );
}
export default App;
