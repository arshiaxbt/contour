import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { PublicKey } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { mapAnchorError, type GroupMarketAccount, type MarketAccount } from "@pm-amm/sdk";
import { X } from "lucide-react";
import { useUnifiedWallet } from "./context/WalletContext";
import { useTheme } from "./context/ThemeContext";
import {
  CURATED_DEVNET_STRIPS,
  VERIFIED_RESOLVED_DEVNET_MARKETS,
  collectAllCuratedMarketPdas,
} from "./config/curated-devnet-strips";
import seededManifest from "./config/seeded-markets.json";
import {
  USDC_MICRO,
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
  prefetchBacktestCandles,
  subscribeOnChainPythPrices,
  type CandleInterval,
  type OhlcCandle,
  type PythOnChainPrice,
} from "./lib/pyth-onchain";
import {
  analyzeCoherenceArb,
  getPresetAllocations,
  solveContourStrategy,
  solveEqualPayoutWeights,
  solveKellyEdgeWeights,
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
import { TopTelemetryBar, type TopNavRoute } from "./components/TopTelemetryBar";
import { AppFooter } from "./components/AppFooter";
import { WelcomeOnboardingModal, WELCOME_STORAGE_KEY } from "./components/WelcomeOnboardingModal";
import { BeginnerPickStage } from "./components/BeginnerPickStage";
import {
  AtomicExecutionTicket,
  type TicketMode,
} from "./components/AtomicExecutionTicket";
import {
  PortfolioPanel,
  type HeldLegPosition,
  type SessionTradeRecord,
} from "./components/PortfolioPanel";
import type { ShareCardSource } from "./components/StrategyShareCardModal";

const LazyToaster = React.lazy(() =>
  import("sonner").then((m) => ({ default: m.Toaster })),
);
const CommandPaletteModal = React.lazy(() =>
  import("./components/CommandPaletteModal").then((m) => ({ default: m.CommandPaletteModal })),
);

interface MobileOrderDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  ticketProps: Omit<React.ComponentProps<typeof AtomicExecutionTicket>, "inputId">;
}

const MobileVaulOrderDrawer = React.lazy(async () => {
  const { Drawer } = await import("vaul");
  function VaulOrderSheet({ open, onOpenChange, ticketProps }: MobileOrderDrawerProps) {
    return (
      <Drawer.Root
        open={open}
        onOpenChange={onOpenChange}
        direction="bottom"
        shouldScaleBackground={false}
        noBodyStyles
      >
        <Drawer.Portal>
          <Drawer.Overlay className="fixed inset-0 z-50 bg-[#0E0F0C]/40" />
          <Drawer.Content
            data-testid="mobile-order-drawer"
            className="fixed inset-x-0 bottom-0 z-50 flex max-h-[90dvh] flex-col rounded-t-[28px] border-t border-[#D5D8D2] bg-[#FFFFFF] text-[#0E0F0C] outline-none"
          >
            <div className="pt-3 pb-1" aria-hidden="true">
              <Drawer.Handle aria-hidden="true" />
            </div>
            <div className="flex shrink-0 items-center justify-between px-5 pt-1 pb-1.5">
              <Drawer.Title className="text-[14px] font-semibold text-[#454745]">
                Checkout
              </Drawer.Title>
              <Drawer.Description className="sr-only">
                Choose your amount and lock in your pick on Solana Devnet.
              </Drawer.Description>
              <button
                type="button"
                data-testid="mobile-order-close"
                aria-label="Close order sheet"
                onClick={() => onOpenChange(false)}
                className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-[#F3F5F1] text-[#163300] transition-colors hover:bg-[#E4E8E1]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <div className="scroll-pane flex-1 min-h-0 overflow-y-auto overscroll-contain">
              <AtomicExecutionTicket {...ticketProps} inputId="order-size-input-mobile" />
            </div>
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>
    );
  }
  return { default: VaulOrderSheet };
});

const AlphaScannerPanel = React.lazy(() =>
  import("./components/AlphaScannerPanel").then((m) => ({ default: m.AlphaScannerPanel })),
);
const WickBacktesterPanel = React.lazy(() =>
  import("./components/WickBacktesterPanel").then((m) => ({ default: m.WickBacktesterPanel })),
);
const StrategyShareCardModal = React.lazy(() =>
  import("./components/StrategyShareCardModal").then((m) => ({
    default: m.StrategyShareCardModal,
  })),
);
const DuelVaultsPanel = React.lazy(() =>
  import("./components/DuelVaultsPanel").then((m) => ({ default: m.DuelVaultsPanel })),
);
const QuantLabPanel = React.lazy(() =>
  import("./components/QuantLabPanel").then((m) => ({ default: m.QuantLabPanel })),
);
const CreateStripModal = React.lazy(() =>
  import("./components/CreateStripModal").then((m) => ({ default: m.CreateStripModal })),
);
const GuidePanel = React.lazy(() =>
  import("./components/GuidePanel").then((m) => ({ default: m.GuidePanel })),
);

const CUSTOM_GROUPS_STORAGE_KEY = "contour.customGroups.v1";
const DESKTOP_MEDIA_QUERY = "(min-width: 1024px)";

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
      nav: "pick" as TopNavRoute,
      pro: false,
      preset: "straddle" as StrategyPresetId,
      stake: 25,
      slip: 100,
      weights: null as LegAllocationInput[] | null,
      view: "curve" as "curve" | "heatmap",
      mode: "strategy" as TicketMode,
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

  const navParam = sp.get("nav");
  const tabParam = sp.get("tab");
  let nav: TopNavRoute = "pick";
  if (sp.has("vault") || navParam === "duels" || tabParam === "duels") {
    nav = "duels";
  } else if (navParam === "deals" || tabParam === "scanner") {
    nav = "deals";
  } else if (navParam === "safety" || tabParam === "backtest") {
    nav = "safety";
  } else if (navParam === "picks" || tabParam === "quant" || tabParam === "portfolio") {
    nav = "picks";
  } else if (navParam === "guide" || navParam === "about" || tabParam === "guide") {
    nav = "guide";
  }

  const pro = sp.get("pro") === "1" || view === "heatmap";

  return {
    strip: sp.get("strip"),
    nav,
    pro,
    preset,
    stake,
    slip,
    weights: parseWeightsParam(sp.get("w")),
    view: view as "curve" | "heatmap",
    mode,
  };
}

export function App() {
  const wallet = useUnifiedWallet();
  const { resolvedTheme } = useTheme();
  const initialUrl = useMemo(() => parseInitialUrlState(), []);
  const pendingUrlWeightsRef = useRef<LegAllocationInput[] | null>(initialUrl.weights);
  const mainRef = useRef<HTMLElement | null>(null);

  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window !== "undefined" ? window.matchMedia(DESKTOP_MEDIA_QUERY).matches : true,
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    const mql = window.matchMedia(DESKTOP_MEDIA_QUERY);
    const onChange = (e: MediaQueryListEvent) => setIsDesktop(e.matches);
    setIsDesktop(mql.matches);
    mql.addEventListener("change", onChange);
    return () => mql.removeEventListener("change", onChange);
  }, []);

  // Warm-preload CommandPaletteModal & Pro analytical surfaces after initial settle so Cmd+K & Pro switch are instant
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void import("./components/CommandPaletteModal");
      void import("./components/PayoffContourCanvas");
      void import("./components/LivePriceStripChart");
      void import("./components/CreateStripModal");
    }, 2600);
    return () => window.clearTimeout(timer);
  }, []);

  const seededStripEntries =
    (seededManifest as { strips?: Array<{ groupPda: string; legPdas?: string[] }> }).strips || [];
  const seededGroupPdasInit = seededStripEntries.map((s) => s.groupPda);

  const [activeNav, setActiveNav] = useState<TopNavRoute>(initialUrl.nav);
  const [proMode, setProMode] = useState<boolean>(initialUrl.pro);
  const [strips, setStrips] = useState<ContourStrip[]>([]);
  const stripsRef = useRef<ContourStrip[]>(strips);
  stripsRef.current = strips;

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

  const [xrayOpen, setXrayOpen] = useState(false);
  const [xrayLoading, setXrayLoading] = useState(false);
  const [xrayData, setXrayData] = useState<XRayDiagnostics | null>(null);

  const [onChainPositions, setOnChainPositions] = useState<HeldLegPosition[]>([]);
  const [simPositions, setSimPositions] = useState<HeldLegPosition[]>([]);
  const [sessionTrades, setSessionTrades] = useState<SessionTradeRecord[]>([]);

  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [cmdPaletteOpen, setCmdPaletteOpen] = useState(false);
  const [mobileOrderOpen, setMobileOrderOpen] = useState(false);
  const [shareCardOpen, setShareCardOpen] = useState(false);
  const [shareCardSource, setShareCardSource] = useState<ShareCardSource | null>(null);
  const [welcomeOpen, setWelcomeOpen] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    const sp = new URLSearchParams(window.location.search);
    if (sp.get("welcome") === "1") return true;
    if (
      sp.get("welcome") === "0" ||
      sp.has("pro") ||
      sp.has("nav") ||
      sp.has("tab") ||
      sp.has("vault") ||
      sp.has("view")
    ) {
      return false;
    }
    try {
      return !window.localStorage.getItem(WELCOME_STORAGE_KEY);
    } catch {
      return false;
    }
  });
  const [toasterReady, setToasterReady] = useState(false);
  const [walletModalRequest, setWalletModalRequest] = useState<{
    nonce: number;
    section: "demo" | "browser";
  } | null>(null);
  const [politeAnnouncement, setPoliteAnnouncement] = useState("");

  const runWithViewTransition = useCallback((updateFn: () => void, afterFocus?: () => void) => {
    const docWithVt =
      typeof document !== "undefined"
        ? (document as Document & {
            startViewTransition?: (cb: () => void) => { finished: Promise<void> };
          })
        : null;
    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (!docWithVt?.startViewTransition || prefersReduced) {
      flushSync(updateFn);
      afterFocus?.();
      return;
    }
    try {
      const vt = docWithVt.startViewTransition(() => {
        flushSync(updateFn);
      });
      afterFocus?.();
      void vt.finished.catch(() => {});
    } catch {
      updateFn();
      afterFocus?.();
    }
  }, []);

  const handleSelectNav = useCallback(
    (nextNav: TopNavRoute) => {
      const navAnnouncements: Record<TopNavRoute, string> = {
        pick: "Opened Pick view",
        deals: "Opened Best deals view",
        duels: "Opened 1v1 friend challenges view",
        safety: "Opened zero-liquidation safety replay view",
        picks: "Opened My picks and pool rewards view",
        guide: "Opened Guide and how Contour works",
      };
      runWithViewTransition(
        () => {
          setActiveNav(nextNav);
          setPoliteAnnouncement(navAnnouncements[nextNav]);
        },
        () => {
          mainRef.current?.focus({ preventScroll: true });
          if (typeof window !== "undefined") {
            window.scrollTo({ top: 0, behavior: "auto" });
          }
        },
      );
    },
    [runWithViewTransition],
  );

  const handleToggleProMode = useCallback(() => {
    runWithViewTransition(() => {
      setProMode((prev) => {
        const next = !prev;
        setPoliteAnnouncement(next ? "Turned on Pro view" : "Turned off Pro view");
        return next;
      });
    });
  }, [runWithViewTransition]);

  const notify = useCallback(
    (
      kind: "success" | "info" | "error",
      message: string,
      options?: { action?: { label: string; onClick: () => void } },
    ) => {
      setToasterReady(true);
      setPoliteAnnouncement(message);
      void import("sonner").then(({ toast }) => {
        window.setTimeout(() => {
          toast[kind](message, options);
        }, 16);
      });
    },
    [],
  );

  const loadRequestIdRef = useRef(0);
  const posRequestIdRef = useRef(0);

  const activeStrip = useMemo(
    () => strips.find((s) => s.id === activeStripId) ?? strips[0] ?? null,
    [strips, activeStripId],
  );

  useEffect(() => {
    try {
      const userOnly = customGroupPdas.filter((p) => !seededGroupPdasInit.includes(p));
      localStorage.setItem(CUSTOM_GROUPS_STORAGE_KEY, JSON.stringify(userOnly));
    } catch {
      // ignore storage errors
    }
  }, [customGroupPdas]);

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

  // Monotonically guarded single-wave startup & 20s RPC batch loader
  const loadOnChainData = useCallback(async () => {
    const reqId = ++loadRequestIdRef.current;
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

      if (reqId !== loadRequestIdRef.current) return;

      const mktMap = new Map<string, MarketAccount>();
      uniqueMarketPdas.forEach((pk, idx) => {
        const acct = initialMarkets[idx];
        if (acct) mktMap.set(pk.toBase58(), acct);
      });

      const missingCustomLegs: PublicKey[] = [];
      groups.forEach((g) => {
        if (!g) return;
        g.legs.slice(0, g.legCount).forEach((lp) => {
          if (!mktMap.has(lp.toBase58())) missingCustomLegs.push(lp);
        });
      });
      if (missingCustomLegs.length > 0) {
        const extra = await fetchMarkets(wallet.readClient, missingCustomLegs);
        if (reqId !== loadRequestIdRef.current) return;
        missingCustomLegs.forEach((pk, i) => {
          if (extra[i]) mktMap.set(pk.toBase58(), extra[i]!);
        });
      }

      if (reqId !== loadRequestIdRef.current) return;

      setRpcLatencyMs(Math.round(performance.now() - t0));
      setPythPrices(pythMap);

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
      if (reqId === loadRequestIdRef.current) {
        console.error("Failed loading Devnet state:", err);
      }
    } finally {
      if (reqId === loadRequestIdRef.current) {
        setRefreshing(false);
      }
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
    const unsub = subscribeOnChainPythPrices(
      wallet.connection,
      (asset, nextPrice) => {
        setWsConnected(true);
        setPythPrices((prev) => ({ ...prev, [asset]: nextPrice }));
      },
      (connected) => {
        setWsConnected(connected);
      },
    );
    return () => {
      unsub();
      setWsConnected(false);
    };
  }, [wallet.connection]);

  const activeAsset: SupportedAsset = activeStrip?.asset ?? "SOL";
  const activePyth = pythPrices[activeAsset];
  const liveSpot = activePyth?.price ?? activeStrip?.anchorPrice ?? 61.0;

  useEffect(() => {
    let cancelled = false;
    fetchAssetCandles(activeAsset, interval).then(({ candles: c }) => {
      if (!cancelled) setRawCandles(c);
    });
    return () => {
      cancelled = true;
    };
  }, [activeAsset, interval]);

  // Warm-preload 300-bar 15m/1h historical candles post-LCP so Safety replay opens instantaneously
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void prefetchBacktestCandles(activeAsset);
    }, 650);
    return () => window.clearTimeout(timer);
  }, [activeAsset]);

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

  // Stable primitive PDA signature so position scanning is decoupled from 20s reserve refreshes
  const stripPdaSignature = useMemo(
    () =>
      strips
        .map((s) => `${s.id}:${s.legs.map((l) => l.marketPda.toBase58()).join(",")}`)
        .join("|"),
    [strips],
  );

  const scanUserPositions = useCallback(async () => {
    const currentStrips = stripsRef.current;
    if (!wallet.publicKey || currentStrips.length === 0) {
      setOnChainPositions([]);
      return;
    }
    const reqId = ++posRequestIdRef.current;
    try {
      const checks: Array<{
        strip: ContourStrip;
        leg: ContourStrip["legs"][number];
        side: "yes" | "no";
        ata: PublicKey;
      }> = [];
      for (const s of currentStrips) {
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

      if (reqId !== posRequestIdRef.current) return;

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
  }, [wallet.publicKey, wallet.connection, wallet.readClient]);

  useEffect(() => {
    if (!stripPdaSignature) {
      setOnChainPositions([]);
      return;
    }
    void scanUserPositions();
  }, [stripPdaSignature, scanUserPositions]);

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

  const redeemablePairs = useMemo<RedeemPairSpec[]>(() => {
    const byMarket = new Map<
      string,
      {
        marketPda: PublicKey;
        collateralMint: PublicKey;
        yesRaw: number;
        noRaw: number;
        resolved: boolean;
      }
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

  const buildCanonicalShareUrl = useCallback(() => {
    if (typeof window === "undefined") return "";
    const sp = new URLSearchParams();
    if (activeStrip) sp.set("strip", activeStrip.id);
    if (activeNav !== "pick") sp.set("nav", activeNav);
    if (proMode) sp.set("pro", "1");
    if (preset !== "straddle") sp.set("preset", preset);
    if (stakeUsdc !== 25) sp.set("stake", String(stakeUsdc));
    if (slippageBps !== 100) sp.set("slip", String(slippageBps));
    if (preset === "custom" && allocations.length > 0) {
      sp.set("w", encodeWeightsParam(allocations));
    }
    if (payoffViewMode !== "curve") sp.set("view", payoffViewMode);
    if (ticketMode !== "strategy") sp.set("mode", ticketMode);
    const currentVault = new URLSearchParams(window.location.search).get("vault");
    if (currentVault && activeNav === "duels") {
      sp.set("vault", currentVault);
    }
    const qs = sp.toString();
    return `${window.location.origin}${window.location.pathname}${qs ? `?${qs}` : ""}`;
  }, [
    activeStrip,
    activeNav,
    proMode,
    preset,
    stakeUsdc,
    slippageBps,
    allocations,
    payoffViewMode,
    ticketMode,
  ]);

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
      notify("success", "Share link copied");
    }
  }, [buildCanonicalShareUrl, notify]);

  const openStrategyShareCard = useCallback(() => {
    setShareCardSource(null);
    setShareCardOpen(true);
  }, []);

  const openPositionShareCard = useCallback(
    (pos: HeldLegPosition, exitValueUsdc: number) => {
      const posStrip = strips.find((s) => s.id === pos.stripId) ?? activeStrip;
      const posSpot = posStrip
        ? (pythPrices[posStrip.asset]?.price ?? posStrip.anchorPrice)
        : liveSpot;
      setShareCardSource({
        kind: "position",
        position: pos,
        exitValueUsdc,
        strip: posStrip,
        spotPrice: posSpot,
      });
      setShareCardOpen(true);
    },
    [strips, activeStrip, pythPrices, liveSpot],
  );

  const handleApplyAllocations = useCallback((next: LegAllocationInput[]) => {
    pendingUrlWeightsRef.current = null;
    setTicketMode("strategy");
    setPreset("custom");
    setAllocations(next);
  }, []);

  const handleOptimizeEqualize = useCallback(() => {
    if (!activeStrip) return;
    const next = solveEqualPayoutWeights(activeStrip, allocations, stakeUsdc);
    handleApplyAllocations(next);
    setPoliteAnnouncement("Equalized payouts across picked zones");
  }, [activeStrip, allocations, stakeUsdc, handleApplyAllocations]);

  const handleOptimizeKelly = useCallback(() => {
    if (!activeStrip) return;
    const next = solveKellyEdgeWeights(activeStrip, stakeUsdc, liveSpot);
    handleApplyAllocations(next);
    setPoliteAnnouncement("Applied best live odds weights");
  }, [activeStrip, stakeUsdc, liveSpot, handleApplyAllocations]);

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

  const handleClickBand = (legIndex: number, flipPolarity = false) => {
    setTicketMode("strategy");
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
            weight: cur.weight > 0 ? 0 : 50,
            side: "yes",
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
    targetStripOverride?: ContourStrip,
  ) => {
    const targetStrip = targetStripOverride ?? activeStrip;
    if (!wallet.publicKey || !targetStrip) return;
    const targetMint = targetStrip.legs[0]?.market.collateralMint;
    const bundleClient = (targetMint ? wallet.clientForMint(targetMint) : null) ?? wallet.client;
    if (!bundleClient) return;

    setExecuting(true);
    setLastError(null);
    try {
      const result: BundleExecutionResult = preflightOnly
        ? await simulateAtomicBundlePreflight({
            client: bundleClient,
            connection: wallet.connection,
            signerPubkey: wallet.publicKey,
            legs: specs,
          })
        : await buildAndExecuteAtomicBundle({
            client: bundleClient,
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
          asset: targetStrip.asset,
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
        notify("info", `Simulated ${label} (${result.serializedBytes.join("+")}B verified)`);
        const newSims: HeldLegPosition[] = specs.map((sp) => ({
          id: `sim-${sp.leg.marketPda.toBase58()}-${sp.direction}-${Date.now()}`,
          stripId: targetStrip.id,
          stripTitle: targetStrip.title,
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
        notify("success", `Locked in ${label} on Solana Devnet`, {
          action: firstSig
            ? {
                label: "Solscan",
                onClick: () => window.open(solscanTx(firstSig), "_blank", "noopener,noreferrer"),
              }
            : undefined,
        });
        await Promise.all([
          loadOnChainData(),
          wallet.refreshBalances(),
          scanUserPositions(),
          wallet.refreshGlobalTape(),
        ]);
      }
    } catch (err) {
      const mapped = mapAnchorError(err);
      const msg = mapped
        ? `Program error ${mapped.code} (${mapped.name}): ${mapped.msg ?? ""}`
        : err instanceof Error
          ? err.message
          : String(err);
      setLastError(msg);
      notify("error", msg);
    } finally {
      setExecuting(false);
    }
  };

  const handleExecuteStrategy = async (preflightOnly: boolean) => {
    if (!solution || solution.orders.length === 0) return;
    const presetLabel = preset === "custom" ? "Custom pick" : STRATEGY_PRESETS[preset].name;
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
      coherence.isRiskFreeDutchBook ? "4-zone bundle deal" : "Full-set rebalance",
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
      notify("success", `Cashed out ${pos.leg.label}`, {
        action: {
          label: "Solscan",
          onClick: () => window.open(solscanTx(sig), "_blank", "noopener,noreferrer"),
        },
      });
      await Promise.all([
        loadOnChainData(),
        wallet.refreshBalances(),
        scanUserPositions(),
        wallet.refreshGlobalTape(),
      ]);
    } catch (err) {
      const mapped = mapAnchorError(err);
      notify(
        "error",
        mapped
          ? `${mapped.name}: ${mapped.msg ?? ""}`
          : err instanceof Error
            ? err.message
            : String(err),
      );
    }
  };

  const handleClaimPosition = async (pos: HeldLegPosition) => {
    if (pos.simulated) return;
    const mintClient = wallet.clientForMint(pos.leg.market.collateralMint);
    if (!mintClient) return;
    try {
      const sig = await mintClient.send.claimWinnings(pos.leg.marketPda);
      notify("success", "Winnings claimed", {
        action: {
          label: "Solscan",
          onClick: () => window.open(solscanTx(sig), "_blank", "noopener,noreferrer"),
        },
      });
      await Promise.all([
        wallet.refreshBalances(),
        scanUserPositions(),
        wallet.refreshGlobalTape(),
      ]);
    } catch (err) {
      const mapped = mapAnchorError(err);
      notify(
        "error",
        mapped
          ? `${mapped.name}: ${mapped.msg ?? ""}`
          : err instanceof Error
            ? err.message
            : String(err),
      );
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
      notify("success", `Merged $${res.totalRedeemedUsdc.toFixed(2)} matched pairs at 0% fee`, {
        action: res.signatures[0]
          ? {
              label: "Solscan",
              onClick: () =>
                window.open(solscanTx(res.signatures[0]), "_blank", "noopener,noreferrer"),
            }
          : undefined,
      });
      await Promise.all([
        loadOnChainData(),
        wallet.refreshBalances(),
        scanUserPositions(),
        wallet.refreshGlobalTape(),
      ]);
    } catch (err) {
      const mapped = mapAnchorError(err);
      notify(
        "error",
        mapped
          ? `${mapped.name}: ${mapped.msg ?? ""}`
          : err instanceof Error
            ? err.message
            : String(err),
      );
    }
  };

  const handleFlattenAll = async () => {
    if (!wallet.publicKey || !wallet.client) return;
    const tradeable = onChainPositions.filter(
      (p) => !p.leg.state.resolved && !p.leg.state.expired && p.tokensRaw > 1000,
    );
    if (tradeable.length === 0) return;
    try {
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
      notify("success", `Cashed out ${specs.length} picks in ${res.signatures.length} tx(s)`, {
        action: res.signatures[0]
          ? {
              label: "Solscan",
              onClick: () =>
                window.open(solscanTx(res.signatures[0]), "_blank", "noopener,noreferrer"),
            }
          : undefined,
      });
      await Promise.all([
        loadOnChainData(),
        wallet.refreshBalances(),
        scanUserPositions(),
        wallet.refreshGlobalTape(),
      ]);
    } catch (err) {
      const mapped = mapAnchorError(err);
      notify(
        "error",
        mapped
          ? `${mapped.name}: ${mapped.msg ?? ""}`
          : err instanceof Error
            ? err.message
            : String(err),
      );
    }
  };

  // Hardened 0ms keyboard shortcuts (Cmd/Ctrl+K always works; single-key hotkeys strictly guarded)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCmdPaletteOpen((v) => !v);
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
      if (
        createModalOpen ||
        cmdPaletteOpen ||
        mobileOrderOpen ||
        shareCardOpen ||
        Boolean(document.querySelector('[role="dialog"]'))
      ) {
        return;
      }

      const k = e.key.toLowerCase();
      if (k === "1") {
        setTicketMode("strategy");
        setPreset("straddle");
      } else if (k === "2") {
        setTicketMode("strategy");
        setPreset("condor");
      } else if (k === "3") {
        setTicketMode("strategy");
        setPreset("bull_turbo");
      } else if (k === "4") {
        setTicketMode("strategy");
        setPreset("crash_shield");
      } else if (k === "5") {
        setTicketMode("strategy");
        setPreset("custom");
      } else if (k === "h") {
        setProMode(true);
        setPayoffViewMode((v) => (v === "curve" ? "heatmap" : "curve"));
        if (activeNav !== "pick") handleSelectNav("pick");
      } else if (k === "x") {
        setXrayOpen((v) => !v);
        if (activeNav !== "pick") handleSelectNav("pick");
      } else if (k === "t") {
        setTicketMode("strategy");
        if (activeNav !== "pick") handleSelectNav("pick");
      } else if (k === "a") {
        handleSelectNav("deals");
      } else if (k === "e") {
        handleToggleProMode();
      } else if (k === "w") {
        handleSelectNav("safety");
      } else if (k === "s") {
        handleCopyShareUrl();
      } else if (k === "n") {
        setCreateModalOpen(true);
      } else if ((k === "[" || k === "]") && strips.length > 1 && activeStrip) {
        const idx = strips.findIndex((s) => s.id === activeStrip.id);
        const nextIdx =
          k === "]" ? (idx + 1) % strips.length : (idx - 1 + strips.length) % strips.length;
        setActiveStripId(strips[nextIdx].id);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    createModalOpen,
    cmdPaletteOpen,
    mobileOrderOpen,
    shareCardOpen,
    strips,
    activeStrip,
    activeNav,
    handleSelectNav,
    handleToggleProMode,
    handleCopyShareUrl,
  ]);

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

  const strategyDisplayName = preset === "custom" ? "Custom" : STRATEGY_PRESETS[preset].name;
  const walletReady = wallet.burnerStatus === "ready" || wallet.adapterConnected;
  const usdcBalance = wallet.balances?.usdc ?? 0;
  const mobilePreflight = stakeUsdc > usdcBalance + 0.001;
  const mobileMaxPayout =
    ticketMode === "coherence"
      ? (coherence?.guaranteedOrExpectedPayoutUsdc ?? 0)
      : (solution?.maxPayoutUsdc ?? 0);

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
    proMode,
    onOpenShareCard: openStrategyShareCard,
  };

  return (
    <div className="min-h-[100dvh] bg-[#E8EBE6] text-[#0E0F0C] flex flex-col">
      <a href="#main-workbench" className="skip-link">
        Skip to main content
      </a>

      <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {politeAnnouncement}
      </div>

      {(toasterReady ||
        createModalOpen ||
        shareCardOpen ||
        activeNav === "duels" ||
        activeNav === "picks") && (
        <Suspense fallback={null}>
          <LazyToaster
            theme={resolvedTheme}
            position="bottom-right"
            toastOptions={{
              style: {
                background: resolvedTheme === "dark" ? "#161D17" : "#FFFFFF",
                border: resolvedTheme === "dark" ? "1px solid #2A372C" : "1px solid #D5D8D2",
                borderRadius: "16px",
                color: resolvedTheme === "dark" ? "#F2F5F0" : "#0E0F0C",
                fontFamily: "Inter, sans-serif",
                fontSize: "14px",
              },
            }}
          />
        </Suspense>
      )}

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
        rpcSnapshot={wallet.rpcSnapshot}
        onRefreshRpcTelemetry={wallet.refreshRpcTelemetry}
        onUpdateRpcOverrides={wallet.updateRpcOverrides}
        onResetRpcOverrides={wallet.resetRpcOverrides}
        activeNav={activeNav}
        onSelectNav={handleSelectNav}
        proMode={proMode}
        onToggleProMode={handleToggleProMode}
        activePicksCount={onChainPositions.length}
        onOpenShareCard={openStrategyShareCard}
        onOpenWelcome={() => setWelcomeOpen(true)}
        walletModalRequest={walletModalRequest}
        workspaceMode={proMode ? "pro" : "express"}
        onToggleWorkspaceMode={handleToggleProMode}
        onChangeWorkspaceMode={(mode) => {
          runWithViewTransition(() => {
            setProMode(mode === "pro");
          });
        }}
        onJumpToArb={() => {
          setTicketMode("coherence");
          handleSelectNav("deals");
        }}
        onOpenCreateStrip={() => setCreateModalOpen(true)}
        onOpenCommandPalette={() => setCmdPaletteOpen(true)}
        onManualRefresh={() => void loadOnChainData()}
        refreshing={refreshing}
      />

      <main
        id="main-workbench"
        ref={mainRef}
        tabIndex={-1}
        style={{ viewTransitionName: "workbench-stage" }}
        className={`flex-1 w-full max-w-[1380px] mx-auto px-4 sm:px-7 lg:px-10 pt-2 outline-none ${
          !isDesktop && activeNav === "pick"
            ? "pb-[calc(92px+env(safe-area-inset-bottom))]"
            : "pb-4"
        }`}
      >
        {activeNav === "pick" &&
          (isDesktop ? (
            <div className="grid grid-cols-[minmax(0,1fr)_396px] gap-6 items-start">
              <div className="pane-container min-w-0">
                <BeginnerPickStage
                  strips={strips}
                  activeStrip={activeStrip}
                  onSelectStrip={(id) => {
                    setActiveStripId(id);
                    setLastError(null);
                  }}
                  pythPrices={pythPrices}
                  spotPrice={liveSpot}
                  candles={candles}
                  preset={preset}
                  onSelectPreset={(p) => {
                    setTicketMode("strategy");
                    setPreset(p);
                  }}
                  allocations={allocations}
                  onChangeAllocation={handleChangeAllocation}
                  onApplyAllocations={handleApplyAllocations}
                  onOptimizeEqualize={handleOptimizeEqualize}
                  onOptimizeKelly={handleOptimizeKelly}
                  stakeUsdc={stakeUsdc}
                  solution={solution}
                  proMode={proMode}
                  showPerpComparison={showPerpComparison}
                  onTogglePerpComparison={() => setShowPerpComparison((v) => !v)}
                  viewMode={payoffViewMode}
                  onChangeViewMode={setPayoffViewMode}
                  interval={interval}
                  onChangeInterval={setIntervalTf}
                  highlightedBuckets={highlightedBuckets}
                  onClickBand={handleClickBand}
                  onSelectDepthSize={(sz) => setStakeUsdc(sz)}
                  onShareStrategy={handleCopyShareUrl}
                  onOpenShareCard={openStrategyShareCard}
                  onOpenCreateStrip={() => setCreateModalOpen(true)}
                />
              </div>

              <div className="sticky top-[84px]">
                <AtomicExecutionTicket {...ticketSharedProps} inputId="order-size-input" />
              </div>
            </div>
          ) : (
            <div className="pane-container min-w-0">
              <BeginnerPickStage
                strips={strips}
                activeStrip={activeStrip}
                onSelectStrip={(id) => {
                  setActiveStripId(id);
                  setLastError(null);
                }}
                pythPrices={pythPrices}
                spotPrice={liveSpot}
                candles={candles}
                preset={preset}
                onSelectPreset={(p) => {
                  setTicketMode("strategy");
                  setPreset(p);
                }}
                allocations={allocations}
                onChangeAllocation={handleChangeAllocation}
                onApplyAllocations={handleApplyAllocations}
                onOptimizeEqualize={handleOptimizeEqualize}
                onOptimizeKelly={handleOptimizeKelly}
                stakeUsdc={stakeUsdc}
                solution={solution}
                proMode={proMode}
                showPerpComparison={showPerpComparison}
                onTogglePerpComparison={() => setShowPerpComparison((v) => !v)}
                viewMode={payoffViewMode}
                onChangeViewMode={setPayoffViewMode}
                interval={interval}
                onChangeInterval={setIntervalTf}
                highlightedBuckets={highlightedBuckets}
                onClickBand={handleClickBand}
                onSelectDepthSize={(sz) => setStakeUsdc(sz)}
                onShareStrategy={handleCopyShareUrl}
                onOpenShareCard={openStrategyShareCard}
                onOpenCreateStrip={() => setCreateModalOpen(true)}
              />
            </div>
          ))}

        {activeNav === "deals" && (
          <Suspense fallback={null}>
            <AlphaScannerPanel
              strips={strips}
              activeStripId={activeStrip?.id ?? activeStripId}
              pythPrices={pythPrices}
              stakeUsdc={stakeUsdc}
              slippageBps={slippageBps}
              cusdcMint={wallet.cusdcMint}
              allStripArbs={allStripArbs}
              onLoadArb={(stripId) => {
                setActiveStripId(stripId);
                setTicketMode("coherence");
                setLastError(null);
                handleSelectNav("pick");
              }}
              onLoadPythEdge={(stripId, nextAllocs) => {
                pendingUrlWeightsRef.current = nextAllocs;
                setActiveStripId(stripId);
                setTicketMode("strategy");
                setPreset("custom");
                setAllocations(nextAllocs);
                setLastError(null);
                handleSelectNav("pick");
              }}
            />
          </Suspense>
        )}

        {activeNav === "duels" && (
          <Suspense fallback={null}>
            <DuelVaultsPanel />
          </Suspense>
        )}

        {activeNav === "safety" && (
          <Suspense fallback={null}>
            <WickBacktesterPanel
              activeStrip={activeStrip}
              allStrips={strips}
              pythPrices={pythPrices}
              preset={preset}
              allocations={allocations}
              stakeUsdc={stakeUsdc}
              slippageBps={slippageBps}
              spotPrice={liveSpot}
              solution={solution}
              candles={candles}
              onSelectPreset={setPreset}
              onSelectStrip={(id) => {
                setActiveStripId(id);
                setLastError(null);
              }}
            />
          </Suspense>
        )}

        {activeNav === "picks" && (
          <div className="space-y-6">
            <PortfolioPanel
              positions={allPositions}
              redeemablePairs={redeemablePairs}
              sessionTrades={sessionTrades}
              globalTape={wallet.globalTape}
              pythPrices={pythPrices}
              resolvedProofMarkets={resolvedProofMarkets}
              onSellPosition={handleSellPosition}
              onClaimPosition={handleClaimPosition}
              onFlattenAll={handleFlattenAll}
              onRedeemPairs={handleRedeemPairs}
              onOpenShareCard={openStrategyShareCard}
              onSharePosition={openPositionShareCard}
            />
            <Suspense fallback={null}>
              <QuantLabPanel strip={activeStrip} onAfterLpChange={loadOnChainData} />
            </Suspense>
          </div>
        )}

        {activeNav === "guide" && (
          <Suspense fallback={null}>
            <GuidePanel
              onStartPicking={() => handleSelectNav("pick")}
              onOpenSafety={() => handleSelectNav("safety")}
              onOpenDeals={() => handleSelectNav("deals")}
            />
          </Suspense>
        )}
      </main>

      <AppFooter
        activeNav={activeNav}
        onSelectNav={handleSelectNav}
        rpcLatencyMs={rpcLatencyMs}
        wsConnected={wsConnected}
        onOpenNetworkTelemetry={() => {
          document
            .querySelector<HTMLButtonElement>('[data-testid="network-telemetry-trigger"]')
            ?.click();
        }}
      />

      {/* Mobile Sticky Bottom Checkout Bar + Vaul Order Sheet (< 1024px on Pick view) */}
      {!isDesktop && activeNav === "pick" && (
        <>
          <div className="fixed inset-x-0 bottom-0 z-40 border-t border-[#D5D8D2] bg-[#FFFFFF]/95 backdrop-blur-md px-4 pt-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom))]">
            <div className="flex items-center justify-between gap-3">
              <button
                type="button"
                data-testid="mobile-order-trigger"
                onClick={() => setMobileOrderOpen(true)}
                className="flex min-h-[44px] min-w-0 flex-1 flex-col items-start justify-center text-left"
              >
                <div className="flex items-center gap-2 text-[14px] font-bold text-[#163300] truncate">
                  <span>Your pick</span>
                  <span className="font-num text-[#454745]">${stakeUsdc}</span>
                </div>
                <div className="font-num text-[14px] font-semibold text-[#054D28]">
                  Win up to ${mobileMaxPayout.toFixed(2)}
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
                className="wise-cta min-h-[44px] shrink-0 px-5 text-[15px]"
              >
                {mobilePreflight ? `Simulate $${stakeUsdc}` : `Lock in $${stakeUsdc}`}
              </button>
            </div>
          </div>

          <Suspense fallback={null}>
            <MobileVaulOrderDrawer
              open={mobileOrderOpen}
              onOpenChange={setMobileOrderOpen}
              ticketProps={ticketSharedProps}
            />
          </Suspense>
        </>
      )}

      <WelcomeOnboardingModal
        open={welcomeOpen}
        proMode={proMode}
        demoBalanceUsd={usdcBalance > 0 ? usdcBalance : undefined}
        onChooseMode={(wantPro) => {
          runWithViewTransition(() => {
            setProMode(wantPro);
            setPoliteAnnouncement(wantPro ? "Started in Pro view" : "Started in Simple view");
          });
        }}
        onSelectAccount={(choice) => {
          if (choice === "wallet") {
            setWalletModalRequest((prev) => ({
              nonce: (prev?.nonce ?? 0) + 1,
              section: "browser",
            }));
          } else if (wallet.mode !== "burner") {
            wallet.loadFundedDemoWallet();
          }
        }}
        onClose={() => setWelcomeOpen(false)}
      />

      {/* Lazy Top-Layer Modals */}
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

      {shareCardOpen && (
        <Suspense fallback={null}>
          <StrategyShareCardModal
            open={shareCardOpen}
            onClose={() => {
              setShareCardOpen(false);
              setShareCardSource(null);
            }}
            strip={activeStrip}
            preset={preset}
            strategyName={strategyDisplayName}
            spotPrice={liveSpot}
            stakeUsdc={stakeUsdc}
            solution={solution}
            showPerpComparison={showPerpComparison}
            source={shareCardSource}
            shareUrl={buildCanonicalShareUrl()}
          />
        </Suspense>
      )}

      {cmdPaletteOpen && (
        <Suspense fallback={null}>
          <CommandPaletteModal
            open={cmdPaletteOpen}
            onOpenChange={setCmdPaletteOpen}
            strips={strips}
            pythPrices={pythPrices}
            arbRoiByStripId={arbRoiByStripId}
            openPositionCount={onChainPositions.length}
            redeemablePairsCount={redeemablePairs.length}
            workspaceMode={proMode ? "pro" : "express"}
            onSelectNav={handleSelectNav}
            onSelectStrip={(id) => {
              setActiveStripId(id);
              setLastError(null);
              if (activeNav !== "pick") handleSelectNav("pick");
            }}
            onSelectPreset={(p) => {
              setTicketMode("strategy");
              setPreset(p);
              if (activeNav !== "pick") handleSelectNav("pick");
            }}
            onSelectStake={(amt) => {
              setStakeUsdc(amt);
              if (activeNav !== "pick") handleSelectNav("pick");
            }}
            onSwitchToArb={() => {
              handleSelectNav("deals");
            }}
            onToggleHeatmap={() => {
              setProMode(true);
              setPayoffViewMode((v) => (v === "curve" ? "heatmap" : "curve"));
              if (activeNav !== "pick") handleSelectNav("pick");
            }}
            onToggleXray={() => {
              setProMode(true);
              setXrayOpen((v) => !v);
              if (activeNav !== "pick") handleSelectNav("pick");
            }}
            onCopyShareUrl={handleCopyShareUrl}
            onOpenCreateStrip={() => setCreateModalOpen(true)}
            onFlattenAll={() => void handleFlattenAll()}
            onRedeemPairs={() => void handleRedeemPairs()}
            onUseFundedDemo={() => wallet.loadFundedDemoWallet()}
            onToggleWorkspaceMode={handleToggleProMode}
            onOpenWickBacktester={() => handleSelectNav("safety")}
            onOpenShareCard={openStrategyShareCard}
            onOptimizeEqualize={() => {
              handleOptimizeEqualize();
              if (activeNav !== "pick") handleSelectNav("pick");
            }}
            onOptimizeKelly={() => {
              handleOptimizeKelly();
              if (activeNav !== "pick") handleSelectNav("pick");
            }}
            onOpenNetworkTelemetry={() => {
              window.setTimeout(() => {
                document
                  .querySelector<HTMLButtonElement>('[data-testid="network-telemetry-trigger"]')
                  ?.click();
              }, 0);
            }}
          />
        </Suspense>
      )}
    </div>
  );
}

export default App;
