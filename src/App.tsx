import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PublicKey } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { mapAnchorError, type GroupMarketAccount, type MarketAccount } from "@pm-amm/sdk";
import { ExternalLink, X } from "lucide-react";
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
  subscribeOnChainPythPrices,
  type CandleInterval,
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
  executeRedeemPairs,
  simulateAtomicBundlePreflight,
  simulateAtomicBundleXRay,
  type AtomicSwapLegSpec,
  type BundleExecutionResult,
  type RedeemPairSpec,
  type XRayDiagnostics,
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
import { CommandPaletteModal } from "./components/CommandPaletteModal";

const DuelVaultsPanel = React.lazy(() =>
  import("./components/DuelVaultsPanel").then((m) => ({ default: m.DuelVaultsPanel })),
);
const QuantLabPanel = React.lazy(() =>
  import("./components/QuantLabPanel").then((m) => ({ default: m.QuantLabPanel })),
);
const CreateStripModal = React.lazy(() =>
  import("./components/CreateStripModal").then((m) => ({ default: m.CreateStripModal })),
);

type LowerTab = "portfolio" | "scanner" | "duels" | "quant";
const CUSTOM_GROUPS_STORAGE_KEY = "contour.customGroups.v1";

function encodeWeightsParam(allocations: LegAllocationInput[]): string {
  return allocations.map((a) => `${a.weight}${a.side === "no" ? "n" : "y"}`).join(",");
}

function parseWeightsParam(raw: string | null): LegAllocationInput[] | null {
  if (!raw) return null;
  const parts = raw.split(",").filter(Boolean);
  if (parts.length < 2 || parts.length > 8) return null;
  const out: LegAllocationInput[] = [];
  for (let i = 0; i < parts.length; i++) {
    const m = parts[i].match(/^(\d{1,3})([yn])$/i);
    if (!m) return null;
    const w = Math.max(0, Math.min(100, Number(m[1])));
    out.push({ legIndex: i, weight: w, side: m[2].toLowerCase() === "n" ? "no" : "yes" });
  }
  return out;
}

function parseInitialUrlState() {
  if (typeof window === "undefined") {
    return {
      strip: null as string | null,
      preset: "straddle" as StrategyPresetId,
      stake: 25,
      slip: 100,
      weights: null as LegAllocationInput[] | null,
      view: "curve" as "curve" | "heatmap",
      mode: "strategy" as TicketMode,
      tab: "portfolio" as LowerTab,
    };
  }
  const sp = new URLSearchParams(window.location.search);
  const presetRaw = sp.get("preset");
  const validPresets: StrategyPresetId[] = [
    "straddle",
    "condor",
    "bull_turbo",
    "crash_shield",
    "custom",
  ];
  const preset: StrategyPresetId =
    presetRaw && validPresets.includes(presetRaw as StrategyPresetId)
      ? (presetRaw as StrategyPresetId)
      : "straddle";
  const stakeRaw = Number(sp.get("stake"));
  const stake = Number.isFinite(stakeRaw) && stakeRaw >= 1 && stakeRaw <= 10_000 ? stakeRaw : 25;
  const slipRaw = Number(sp.get("slip"));
  const slip = Number.isFinite(slipRaw) && slipRaw >= 10 && slipRaw <= 1000 ? slipRaw : 100;
  const view = sp.get("view") === "heatmap" ? "heatmap" : "curve";
  const mode: TicketMode = sp.get("mode") === "coherence" ? "coherence" : "strategy";
  const tabParam = sp.get("tab");
  const tab: LowerTab = sp.has("vault")
    ? "duels"
    : tabParam === "scanner" || tabParam === "duels" || tabParam === "quant"
      ? tabParam
      : "portfolio";

  return {
    strip: sp.get("strip"),
    preset,
    stake,
    slip,
    weights: parseWeightsParam(sp.get("w")),
    view: view as "curve" | "heatmap",
    mode,
    tab,
  };
}

export function App() {
  const wallet = useUnifiedWallet();
  const initialUrl = useMemo(() => parseInitialUrlState(), []);
  const pendingUrlWeightsRef = useRef<LegAllocationInput[] | null>(initialUrl.weights);

  const seededStripEntries =
    (seededManifest as { strips?: Array<{ groupPda: string; legPdas?: string[] }> }).strips || [];
  const seededGroupPdasInit = seededStripEntries.map((s) => s.groupPda);

  const [strips, setStrips] = useState<ContourStrip[]>([]);
  const [activeStripId, setActiveStripId] = useState<string>(
    () => initialUrl.strip ?? seededGroupPdasInit[0] ?? CURATED_DEVNET_STRIPS[0].id,
  );
  const [customGroupPdas, setCustomGroupPdas] = useState<string[]>(() => {
    const set = new Set<string>(seededGroupPdasInit);
    if (typeof window !== "undefined") {
      try {
        const stored = JSON.parse(localStorage.getItem(CUSTOM_GROUPS_STORAGE_KEY) || "[]");
        if (Array.isArray(stored)) {
          stored.forEach((p) => typeof p === "string" && set.add(p));
        }
      } catch {
        // ignore invalid storage
      }
    }
    // If URL specifies an unseeded base58 group PDA, include it automatically
    if (initialUrl.strip && !CURATED_DEVNET_STRIPS.some((c) => c.id === initialUrl.strip)) {
      try {
        set.add(new PublicKey(initialUrl.strip).toBase58());
      } catch {
        // not a base58 pubkey
      }
    }
    return Array.from(set);
  });

  const [pythPrices, setPythPrices] = useState<Record<SupportedAsset, PythOnChainPrice | null>>({
    SOL: null,
    BTC: null,
    ETH: null,
  });
  const [wsConnected, setWsConnected] = useState(false);
  const [resolvedProofMarkets, setResolvedProofMarkets] = useState<
    Array<{ pda: string; asset: SupportedAsset; market: MarketAccount }>
  >([]);
  const [rpcLatencyMs, setRpcLatencyMs] = useState<number | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const [interval, setIntervalTf] = useState<CandleInterval>("5m");
  const [rawCandles, setRawCandles] = useState<OhlcCandle[]>([]);

  const [preset, setPreset] = useState<StrategyPresetId>(initialUrl.preset);
  const [allocations, setAllocations] = useState<LegAllocationInput[]>(
    () => initialUrl.weights ?? [],
  );
  const [stakeUsdc, setStakeUsdc] = useState(initialUrl.stake);
  const [slippageBps, setSlippageBps] = useState(initialUrl.slip);
  const [ticketMode, setTicketMode] = useState<TicketMode>(initialUrl.mode);
  const [payoffViewMode, setPayoffViewMode] = useState<"curve" | "heatmap">(initialUrl.view);
  const [showPerpComparison, setShowPerpComparison] = useState(true);
  const [executing, setExecuting] = useState(false);
  const [lastResult, setLastResult] = useState<{
    label: string;
    result: BundleExecutionResult;
    timestamp: number;
  } | null>(null);
  const [lastError, setLastError] = useState<string | null>(null);

  // Transaction X-Ray live Devnet simulation state
  const [xrayOpen, setXrayOpen] = useState(false);
  const [xrayLoading, setXrayLoading] = useState(false);
  const [xrayData, setXrayData] = useState<XRayDiagnostics | null>(null);

  const [onChainPositions, setOnChainPositions] = useState<HeldLegPosition[]>([]);
  const [simPositions, setSimPositions] = useState<HeldLegPosition[]>([]);
  const [sessionTrades, setSessionTrades] = useState<SessionTradeRecord[]>([]);

  const [lowerTab, setLowerTab] = useState<LowerTab>(initialUrl.tab);
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [cmdPaletteOpen, setCmdPaletteOpen] = useState(false);
  const [mobileOrderOpen, setMobileOrderOpen] = useState(false);

  const activeStrip = useMemo(
    () => strips.find((s) => s.id === activeStripId) ?? strips[0] ?? null,
    [strips, activeStripId],
  );

  // Persist user-created GroupMarket PDAs across refreshes
  useEffect(() => {
    try {
      const userOnly = customGroupPdas.filter((p) => !seededGroupPdasInit.includes(p));
      localStorage.setItem(CUSTOM_GROUPS_STORAGE_KEY, JSON.stringify(userOnly));
    } catch {
      // ignore storage errors
    }
  }, [customGroupPdas]);

  // Match WalletContext collateral mint to active strip
  useEffect(() => {
    const legMint = activeStrip?.legs[0]?.market.collateralMint;
    if (!legMint) return;
    const isCusdc = wallet.cusdcMint ? legMint.equals(wallet.cusdcMint) : false;
    wallet.setActiveCollateral(legMint, isCusdc ? "cUSDC" : "mUSDC");
  }, [activeStrip?.id, activeStrip?.legs, wallet.cusdcMint, wallet.setActiveCollateral]);

  useEffect(() => {
    if (!activeStrip) return;
    if (preset === "custom") {
      if (pendingUrlWeightsRef.current) {
        setAllocations(pendingUrlWeightsRef.current.slice(0, activeStrip.legs.length));
        pendingUrlWeightsRef.current = null;
      }
      return;
    }
    setAllocations(getPresetAllocations(activeStrip, preset));
  }, [activeStrip?.id, preset]);

  // Single-wave parallel startup RPC batching (eliminates 6 serial group/leg RTTs!)
  const loadOnChainData = useCallback(async () => {
    setRefreshing(true);
    const t0 = performance.now();
    try {
      const curatedPdas = collectAllCuratedMarketPdas();
      const seededLegPdas = seededStripEntries.flatMap((s) =>
        (s.legPdas ?? []).map((p) => new PublicKey(p)),
      );
      const uniqueMarketPdas = Array.from(
        new Map([...curatedPdas, ...seededLegPdas].map((pk) => [pk.toBase58(), pk])).values(),
      );
      const groupPdas = customGroupPdas.map((s) => new PublicKey(s));
      const groupNs = wallet.readClient.program.account as unknown as {
        groupMarket: { fetchMultiple(a: PublicKey[]): Promise<(GroupMarketAccount | null)[]> };
      };

      const [pythMap, groups, initialMarkets] = await Promise.all([
        fetchOnChainPythPrices(wallet.connection),
        groupPdas.length > 0 ? groupNs.groupMarket.fetchMultiple(groupPdas) : Promise.resolve([]),
        fetchMarkets(wallet.readClient, uniqueMarketPdas),
      ]);

      setRpcLatencyMs(Math.round(performance.now() - t0));
      setPythPrices(pythMap);

      const mktMap = new Map<string, MarketAccount>();
      uniqueMarketPdas.forEach((pk, idx) => {
        const acct = initialMarkets[idx];
        if (acct) mktMap.set(pk.toBase58(), acct);
      });

      // Fetch any unseeded custom user group leg accounts in 1 single extra batch if needed
      const missingCustomLegs: PublicKey[] = [];
      groups.forEach((g) => {
        if (!g) return;
        g.legs.slice(0, g.legCount).forEach((lp) => {
          if (!mktMap.has(lp.toBase58())) missingCustomLegs.push(lp);
        });
      });
      if (missingCustomLegs.length > 0) {
        const extra = await fetchMarkets(wallet.readClient, missingCustomLegs);
        missingCustomLegs.forEach((pk, i) => {
          if (extra[i]) mktMap.set(pk.toBase58(), extra[i]!);
        });
      }

      const loadedStrips: ContourStrip[] = [];
      groups.forEach((group, idx) => {
        if (!group) return;
        const gPda = groupPdas[idx];
        const legPdas = group.legs.slice(0, group.legCount);
        const legMkts = legPdas.map((lp) => mktMap.get(lp.toBase58()) ?? null);
        const built = buildContourStripFromAccounts(gPda, group, legPdas, legMkts);
        if (built) loadedStrips.push(built);
      });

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

  // Real-time Solana Devnet WebSocket push subscription on Pyth PriceUpdateV2 accounts
  useEffect(() => {
    const unsub = subscribeOnChainPythPrices(wallet.connection, (asset, nextPrice) => {
      setWsConnected(true);
      setPythPrices((prev) => ({ ...prev, [asset]: nextPrice }));
    });
    return () => {
      unsub();
      setWsConnected(false);
    };
  }, [wallet.connection]);

  const activeAsset: SupportedAsset = activeStrip?.asset ?? "SOL";
  const activePyth = pythPrices[activeAsset];
  const liveSpot = activePyth?.price ?? activeStrip?.anchorPrice ?? 61.0;

  // Decoupled OHLC fetch (only runs when activeAsset or interval changes — never spams on Pyth ticks!)
  useEffect(() => {
    let cancelled = false;
    fetchAssetCandles(activeAsset, interval).then(({ candles: c }) => {
      if (!cancelled) setRawCandles(c);
    });
    return () => {
      cancelled = true;
    };
  }, [activeAsset, interval]);

  // Pin rightmost candle close/high/low synchronously to live WebSocket Pyth price
  const candles = useMemo(() => {
    if (rawCandles.length === 0) return rawCandles;
    if (!activePyth?.price || !Number.isFinite(activePyth.price)) return rawCandles;
    const last = rawCandles[rawCandles.length - 1];
    if (Math.abs(activePyth.price - last.close) / Math.max(last.close, 1e-6) >= 0.1) {
      return rawCandles;
    }
    const copy = rawCandles.slice();
    copy[copy.length - 1] = {
      ...last,
      close: activePyth.price,
      high: Math.max(last.high, activePyth.price),
      low: Math.min(last.low, activePyth.price),
    };
    return copy;
  }, [rawCandles, activePyth?.price]);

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

  // Detect matched YES + NO pairs across on-chain positions for 0%-fee `ix.redeemPair`
  const redeemablePairs = useMemo<RedeemPairSpec[]>(() => {
    const byMarket = new Map<
      string,
      { marketPda: PublicKey; collateralMint: PublicKey; yesRaw: number; noRaw: number; resolved: boolean }
    >();
    for (const pos of onChainPositions) {
      const k = pos.leg.marketPda.toBase58();
      const entry = byMarket.get(k) ?? {
        marketPda: pos.leg.marketPda,
        collateralMint: pos.leg.market.collateralMint,
        yesRaw: 0,
        noRaw: 0,
        resolved: pos.leg.state.resolved,
      };
      if (pos.side === "yes") entry.yesRaw = pos.tokensRaw;
      else entry.noRaw = pos.tokensRaw;
      byMarket.set(k, entry);
    }
    const pairs: RedeemPairSpec[] = [];
    for (const entry of byMarket.values()) {
      const pairRaw = Math.min(entry.yesRaw, entry.noRaw);
      if (!entry.resolved && pairRaw >= 1_000) {
        pairs.push({
          marketPda: entry.marketPda,
          collateralMint: entry.collateralMint,
          pairRaw,
        });
      }
    }
    return pairs;
  }, [onChainPositions]);

  // Debounced live Devnet BPF simulation whenever Transaction X-Ray drawer is open
  useEffect(() => {
    if (!xrayOpen || !wallet.client || !wallet.publicKey || !activeStrip) return;
    const specs: AtomicSwapLegSpec[] =
      ticketMode === "strategy"
        ? (solution?.orders ?? []).map((o) => ({
            leg: o.leg,
            direction: o.direction,
            amountInRaw: o.spendRaw,
            minOutRaw: o.minOutRaw,
            expectedOutRaw: o.expectedTokensRaw,
            probBefore: o.quote.priceBefore,
            probAfter: o.quote.priceAfter,
          }))
        : (coherence?.legs ?? []).map((lp) => ({
            leg: lp.leg,
            direction: lp.direction,
            amountInRaw: lp.spendRaw,
            minOutRaw: lp.minOutRaw,
            expectedOutRaw: Math.floor(lp.expectedTokens * USDC_MICRO),
            probBefore: lp.marketPrice,
            probAfter: lp.marketPrice,
          }));

    if (specs.length === 0) {
      setXrayData(null);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(() => {
      setXrayLoading(true);
      const totalFee =
        ticketMode === "strategy"
          ? (solution?.totalFeeUsdc ?? 0)
          : (coherence?.totalCostUsdc ?? 0) * 0.02;
      simulateAtomicBundleXRay({
        client: wallet.client!,
        connection: wallet.connection,
        signerPubkey: wallet.publicKey!,
        legs: specs,
        totalFeeUsdc: totalFee,
      })
        .then((diag) => {
          if (!cancelled) setXrayData(diag);
        })
        .catch(() => {
          // keep previous diagnostic state on transient RPC error
        })
        .finally(() => {
          if (!cancelled) setXrayLoading(false);
        });
    }, 300);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    xrayOpen,
    wallet.client,
    wallet.connection,
    wallet.publicKey,
    activeStrip?.id,
    ticketMode,
    solution,
    coherence,
  ]);

  // Bidirectional debounced URL state sync
  const buildCanonicalShareUrl = useCallback(() => {
    if (typeof window === "undefined") return "";
    const sp = new URLSearchParams();
    if (activeStrip) sp.set("strip", activeStrip.id);
    if (preset !== "straddle") sp.set("preset", preset);
    if (stakeUsdc !== 25) sp.set("stake", String(stakeUsdc));
    if (slippageBps !== 100) sp.set("slip", String(slippageBps));
    if (preset === "custom" && allocations.length > 0) {
      sp.set("w", encodeWeightsParam(allocations));
    }
    if (payoffViewMode !== "curve") sp.set("view", payoffViewMode);
    if (ticketMode !== "strategy") sp.set("mode", ticketMode);
    if (lowerTab !== "portfolio") sp.set("tab", lowerTab);
    const qs = sp.toString();
    return `${window.location.origin}${window.location.pathname}${qs ? `?${qs}` : ""}`;
  }, [activeStrip, preset, stakeUsdc, slippageBps, allocations, payoffViewMode, ticketMode, lowerTab]);

  useEffect(() => {
    if (typeof window === "undefined" || !activeStrip) return;
    const timer = window.setTimeout(() => {
      const nextUrl = buildCanonicalShareUrl();
      if (nextUrl && nextUrl !== window.location.href) {
        window.history.replaceState(null, "", nextUrl);
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [activeStrip, buildCanonicalShareUrl]);

  const handleCopyShareUrl = useCallback(() => {
    const url = buildCanonicalShareUrl();
    if (url) {
      navigator.clipboard?.writeText(url);
      toast.success("Shareable strategy URL copied");
    }
  }, [buildCanonicalShareUrl]);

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

  // Spatial click-band-to-sculpt from TradingView right ladder
  const handleClickBand = (legIndex: number, flipPolarity: boolean) => {
    setPreset("custom");
    setAllocations((prev) => {
      const cur = prev.find((a) => a.legIndex === legIndex) ?? {
        legIndex,
        weight: 0,
        side: "yes" as const,
      };
      const nextPatch: Partial<LegAllocationInput> = flipPolarity
        ? { side: cur.side === "yes" ? "no" : "yes", weight: cur.weight === 0 ? 50 : cur.weight }
        : {
            weight: cur.weight === 0 ? 50 : cur.weight === 50 ? 100 : cur.weight === 100 ? 0 : 50,
          };
      const exists = prev.some((a) => a.legIndex === legIndex);
      if (!exists) return [...prev, { ...cur, ...nextPatch }];
      return prev.map((a) => (a.legIndex === legIndex ? { ...a, ...nextPatch } : a));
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
    const presetLabel = preset === "custom" ? "Custom contour" : STRATEGY_PRESETS[preset].name;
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
    try {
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
    } catch (err) {
      const mapped = mapAnchorError(err);
      toast.error(mapped ? `${mapped.name}: ${mapped.msg ?? ""}` : err instanceof Error ? err.message : String(err));
    }
  };

  const handleClaimPosition = async (pos: HeldLegPosition) => {
    if (pos.simulated) return;
    const mintClient = wallet.clientForMint(pos.leg.market.collateralMint);
    if (!mintClient) return;
    try {
      const sig = await mintClient.send.claimWinnings(pos.leg.marketPda);
      toast.success("Winnings claimed", {
        action: {
          label: "Solscan",
          onClick: () => window.open(solscanTx(sig), "_blank", "noopener,noreferrer"),
        },
      });
      await Promise.all([wallet.refreshBalances(), scanUserPositions()]);
    } catch (err) {
      const mapped = mapAnchorError(err);
      toast.error(mapped ? `${mapped.name}: ${mapped.msg ?? ""}` : err instanceof Error ? err.message : String(err));
    }
  };

  const handleRedeemPairs = async () => {
    if (!wallet.publicKey || !wallet.client || redeemablePairs.length === 0) return;
    try {
      const res = await executeRedeemPairs({
        client: wallet.client,
        connection: wallet.connection,
        signerPubkey: wallet.publicKey,
        signAllTransactions: wallet.signAllTransactions,
        pairs: redeemablePairs,
      });
      toast.success(`Redeemed $${res.totalRedeemedUsdc.toFixed(2)} pairs at 0% fee`, {
        action: res.signatures[0]
          ? {
              label: "Solscan",
              onClick: () => window.open(solscanTx(res.signatures[0]), "_blank", "noopener,noreferrer"),
            }
          : undefined,
      });
      await Promise.all([loadOnChainData(), wallet.refreshBalances(), scanUserPositions()]);
    } catch (err) {
      const mapped = mapAnchorError(err);
      toast.error(mapped ? `${mapped.name}: ${mapped.msg ?? ""}` : err instanceof Error ? err.message : String(err));
    }
  };

  const handleFlattenAll = async () => {
    if (!wallet.publicKey || !wallet.client) return;
    const tradeable = onChainPositions.filter(
      (p) => !p.leg.state.resolved && !p.leg.state.expired && p.tokensRaw > 1000,
    );
    if (tradeable.length === 0) return;
    try {
      // Group exit legs by collateral mint and bundle <=2 swaps per 1.4M CU atomic tx
      const specs: AtomicSwapLegSpec[] = tradeable.map((pos) => {
        const dir = pos.side === "yes" ? "yesToUsdc" : "noToUsdc";
        const q = quoteSwap(pos.leg.market, dir, pos.tokensRaw);
        return {
          leg: pos.leg,
          direction: dir,
          amountInRaw: pos.tokensRaw,
          minOutRaw: minOutput(q, slippageBps),
          expectedOutRaw: q.out,
        };
      });
      const res = await buildAndExecuteAtomicBundle({
        client: wallet.client,
        connection: wallet.connection,
        signerPubkey: wallet.publicKey,
        signAllTransactions: wallet.signAllTransactions,
        legs: specs,
      });
      toast.success(`Flattened ${specs.length} legs in ${res.signatures.length} atomic tx(s)`, {
        action: res.signatures[0]
          ? {
              label: "Solscan",
              onClick: () => window.open(solscanTx(res.signatures[0]), "_blank", "noopener,noreferrer"),
            }
          : undefined,
      });
      await Promise.all([loadOnChainData(), wallet.refreshBalances(), scanUserPositions()]);
    } catch (err) {
      const mapped = mapAnchorError(err);
      toast.error(mapped ? `${mapped.name}: ${mapped.msg ?? ""}` : err instanceof Error ? err.message : String(err));
    }
  };

  // Hardened keyboard shortcuts (Cmd/Ctrl+K always works; single-key hotkeys strictly guarded)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCmdPaletteOpen((v) => !v);
        return;
      }
      if (e.key === "Escape") {
        setCreateModalOpen(false);
        setMobileOrderOpen(false);
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const el = e.target as HTMLElement | null;
      if (
        el &&
        (el.tagName === "INPUT" ||
          el.tagName === "TEXTAREA" ||
          el.tagName === "SELECT" ||
          el.isContentEditable)
      ) {
        return;
      }
      if (createModalOpen || cmdPaletteOpen || mobileOrderOpen) return;

      const k = e.key.toLowerCase();
      if (k === "1") setPreset("straddle");
      else if (k === "2") setPreset("condor");
      else if (k === "3") setPreset("bull_turbo");
      else if (k === "4") setPreset("crash_shield");
      else if (k === "5") setPreset("custom");
      else if (k === "h") setPayoffViewMode((v) => (v === "curve" ? "heatmap" : "curve"));
      else if (k === "x") setXrayOpen((v) => !v);
      else if (k === "t") setTicketMode("strategy");
      else if (k === "a") setTicketMode("coherence");
      else if (k === "s") handleCopyShareUrl();
      else if (k === "n") setCreateModalOpen(true);
      else if ((k === "[" || k === "]") && strips.length > 1 && activeStrip) {
        const idx = strips.findIndex((s) => s.id === activeStrip.id);
        const nextIdx =
          k === "]" ? (idx + 1) % strips.length : (idx - 1 + strips.length) % strips.length;
        setActiveStripId(strips[nextIdx].id);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [createModalOpen, cmdPaletteOpen, mobileOrderOpen, strips, activeStrip, handleCopyShareUrl]);

  const allPositions = useMemo(
    () => [...onChainPositions, ...simPositions],
    [onChainPositions, simPositions],
  );

  const highlightedBuckets = useMemo(
    () => allocations.filter((a) => a.weight > 0).map((a) => a.legIndex),
    [allocations],
  );

  const arbRoiByStripId = useMemo(() => {
    const rec: Record<string, number> = {};
    for (const item of allStripArbs) {
      if (item.arb.isRiskFreeDutchBook) rec[item.strip.id] = item.arb.netRoiPct;
    }
    return rec;
  }, [allStripArbs]);

  const liveArbCount = allStripArbs.filter((x) => x.arb.isRiskFreeDutchBook).length;
  const strategyDisplayName = preset === "custom" ? "Custom" : STRATEGY_PRESETS[preset].name;
  const walletReady = wallet.burnerStatus === "ready" || wallet.adapterConnected;
  const usdcBalance = wallet.balances?.usdc ?? 0;
  const mobilePreflight = stakeUsdc > usdcBalance + 0.001;

  const ticketSharedProps = {
    ticketMode,
    onChangeTicketMode: setTicketMode,
    strategyName: strategyDisplayName,
    stakeUsdc,
    onChangeStake: setStakeUsdc,
    slippageBps,
    onChangeSlippageBps: setSlippageBps,
    solution,
    coherence,
    walletReady,
    usdcBalance,
    collateralSymbol: wallet.activeCollateralSymbol,
    faucetError: wallet.burnerError,
    executing,
    xrayOpen,
    onToggleXray: () => setXrayOpen((v) => !v),
    xrayLoading,
    xrayData,
    lastResult,
    lastError,
    onExecuteStrategy: handleExecuteStrategy,
    onExecuteCoherence: handleExecuteCoherence,
  };

  return (
    <div className="min-h-dvh bg-[#0B0D11] text-[#F3F5F8] flex flex-col">
      <a
        href="#main-workbench"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-[5px] focus:bg-[#4C8DFF] focus:px-3 focus:py-1.5 focus:text-[12px] focus:font-semibold focus:text-[#070D19]"
      >
        Skip to trading workbench
      </a>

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
        wsConnected={wsConnected}
        onJumpToArb={() => setTicketMode("coherence")}
        onOpenCreateStrip={() => setCreateModalOpen(true)}
        onOpenCommandPalette={() => setCmdPaletteOpen(true)}
        onManualRefresh={() => void loadOnChainData()}
        refreshing={refreshing}
      />

      {/* FULL-BLEED SPLIT-PANE WORKBENCH */}
      <main
        id="main-workbench"
        className="flex flex-1 flex-col pb-[calc(76px+env(safe-area-inset-bottom))] lg:pb-0"
      >
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_360px] border-b border-[#1D222D]">
          {/* Left Primary Pane: TradingView v5 Chart + Interactive Payoff Sculptor 2.0 */}
          <div className="flex flex-col min-w-0">
            <LivePriceStripChart
              strip={activeStrip}
              pythPrice={activePyth}
              candles={candles}
              interval={interval}
              onChangeInterval={setIntervalTf}
              highlightedBuckets={highlightedBuckets}
              allocations={allocations}
              solution={solution}
              onClickBand={handleClickBand}
              onSelectDepthSize={(sz) => setStakeUsdc(sz)}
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
              viewMode={payoffViewMode}
              onChangeViewMode={setPayoffViewMode}
              onShareStrategy={handleCopyShareUrl}
            />
          </div>

          {/* Desktop Right Execution Dock */}
          <div className="hidden lg:block border-l border-[#1D222D]">
            <AtomicExecutionTicket {...ticketSharedProps} inputId="order-size-input" />
          </div>
        </div>

        {/* BOTTOM DOCKED BLOTTER */}
        <section className="flex-1 bg-[#0B0D11]">
          <div className="flex items-center justify-between border-b border-[#1D222D] px-4">
            <div role="tablist" aria-label="Workbench blotter" className="flex items-center gap-1 overflow-x-auto no-scrollbar">
              {(
                [
                  { id: "portfolio", label: `Positions (${allPositions.length})` },
                  {
                    id: "scanner",
                    label: liveArbCount > 0 ? `Arbitrage (${liveArbCount})` : "Arbitrage",
                  },
                  { id: "duels", label: "Duels" },
                  { id: "quant", label: "Liquidity & LVR" },
                ] as const
              ).map((tab) => {
                const active = lowerTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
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
            <span className="hidden md:inline font-num text-[11px] text-[#7A8394]">
              Solana Devnet
            </span>
          </div>

          {lowerTab === "portfolio" && (
            <PortfolioPanel
              positions={allPositions}
              redeemablePairs={redeemablePairs}
              sessionTrades={sessionTrades}
              pythPrices={pythPrices}
              resolvedProofMarkets={resolvedProofMarkets}
              onSellPosition={handleSellPosition}
              onClaimPosition={handleClaimPosition}
              onFlattenAll={handleFlattenAll}
              onRedeemPairs={handleRedeemPairs}
            />
          )}

          {lowerTab === "scanner" && (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[12px]">
                <thead className="border-b border-[#1D222D] text-[11px] font-medium text-[#7A8394]">
                  <tr>
                    <th scope="col" className="px-4 py-2 font-medium">Market strip</th>
                    <th scope="col" className="px-3 py-2 font-medium">Structure</th>
                    <th scope="col" className="px-3 py-2 text-right font-medium">Prob. sum</th>
                    <th scope="col" className="px-3 py-2 text-right font-medium">Signal</th>
                    <th scope="col" className="px-3 py-2 text-right font-medium">Est. net (${stakeUsdc})</th>
                    <th scope="col" className="px-4 py-2 text-right font-medium">Action</th>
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
                          className="inline-flex items-center gap-1 font-num text-[10.5px] text-[#7A8394] hover:text-[#4C8DFF]"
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
                          : "--"}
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
                          type="button"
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

          {lowerTab === "duels" && (
            <Suspense fallback={<div className="px-4 py-8 text-[12px] text-[#7A8394]">Loading duels…</div>}>
              <DuelVaultsPanel />
            </Suspense>
          )}

          {lowerTab === "quant" && (
            <Suspense fallback={<div className="px-4 py-8 text-[12px] text-[#7A8394]">Loading liquidity analytics…</div>}>
              <QuantLabPanel strip={activeStrip} onAfterLpChange={loadOnChainData} />
            </Suspense>
          )}
        </section>
      </main>

      {/* Mobile Sticky Bottom Execution Bar (< 1024px) */}
      <div className="fixed inset-x-0 bottom-0 z-40 lg:hidden border-t border-[#252C3A] bg-[#0F1218]/95 backdrop-blur-md px-3.5 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))]">
        <div className="flex items-center justify-between gap-2.5">
          <button
            type="button"
            data-testid="mobile-order-trigger"
            onClick={() => setMobileOrderOpen(true)}
            className="flex min-w-0 flex-1 flex-col items-start text-left py-0.5"
          >
            <div className="flex items-center gap-1.5 text-[12px] font-semibold text-[#F3F5F8] truncate">
              <span>{ticketMode === "coherence" ? "Arbitrage" : strategyDisplayName}</span>
              <span className="font-num text-[#8E96A4]">${stakeUsdc}</span>
            </div>
            <div className="font-num text-[11px] text-[#2BD47D]">
              Max ${(solution?.maxPayoutUsdc ?? 0).toFixed(2)} ({(solution?.peakMultiple ?? 0).toFixed(2)}x), Edit order
            </div>
          </button>

          <button
            type="button"
            disabled={executing}
            onClick={() =>
              void (ticketMode === "coherence"
                ? handleExecuteCoherence(mobilePreflight)
                : handleExecuteStrategy(mobilePreflight))
            }
            className={`min-h-[40px] shrink-0 rounded-[6px] px-4 text-[12.5px] font-semibold ${
              mobilePreflight
                ? "border border-[#4C8DFF]/60 bg-[#4C8DFF]/15 text-[#9BC0FF]"
                : "bg-[#2BD47D] text-[#08120C]"
            }`}
          >
            {mobilePreflight ? `Simulate $${stakeUsdc}` : `Trade $${stakeUsdc}`}
          </button>
        </div>
      </div>

      {/* Mobile Slide-Up Full Order Drawer (< 1024px) */}
      {mobileOrderOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden flex flex-col justify-end bg-black/70"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setMobileOrderOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Order execution ticket"
            data-testid="mobile-order-drawer"
            className="max-h-[85dvh] overflow-y-auto overscroll-contain rounded-t-[10px] border-t border-[#252C3A] bg-[#0F1218]"
          >
            <div className="flex items-center justify-between border-b border-[#1D222D] px-4 py-2.5">
              <span className="text-[13px] font-semibold text-[#F3F5F8]">Order ticket</span>
              <button
                type="button"
                data-testid="mobile-order-close"
                aria-label="Close order ticket"
                onClick={() => setMobileOrderOpen(false)}
                className="flex h-7 w-7 items-center justify-center rounded-[5px] text-[#8E96A4] hover:text-[#F3F5F8]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <AtomicExecutionTicket {...ticketSharedProps} inputId="order-size-input-mobile" />
          </div>
        </div>
      )}

      {/* Lazy Modals */}
      {createModalOpen && (
        <Suspense fallback={null}>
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
        </Suspense>
      )}

      <CommandPaletteModal
        open={cmdPaletteOpen}
        onOpenChange={setCmdPaletteOpen}
        strips={strips}
        pythPrices={pythPrices}
        arbRoiByStripId={arbRoiByStripId}
        openPositionCount={onChainPositions.length}
        redeemablePairsCount={redeemablePairs.length}
        onSelectStrip={(id) => {
          setActiveStripId(id);
          setLastError(null);
        }}
        onSelectPreset={setPreset}
        onSelectStake={setStakeUsdc}
        onSwitchToArb={() => setTicketMode("coherence")}
        onToggleHeatmap={() =>
          setPayoffViewMode((v) => (v === "curve" ? "heatmap" : "curve"))
        }
        onToggleXray={() => setXrayOpen((v) => !v)}
        onCopyShareUrl={handleCopyShareUrl}
        onOpenCreateStrip={() => setCreateModalOpen(true)}
        onFlattenAll={() => void handleFlattenAll()}
        onRedeemPairs={() => void handleRedeemPairs()}
        onUseFundedDemo={() => wallet.loadFundedDemoWallet()}
      />
    </div>
  );
}
export default App;
