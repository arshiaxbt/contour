import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { PublicKey } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { mapAnchorError, type GroupMarketAccount, type MarketAccount } from "@pm-amm/sdk";
import { X } from "lucide-react";
import {
  Group,
  Panel,
  Separator,
  useDefaultLayout,
  usePanelRef,
} from "react-resizable-panels";
import { useUnifiedWallet } from "./context/WalletContext";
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
import { TopTelemetryBar, type WorkspaceMode } from "./components/TopTelemetryBar";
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
import type { ExpressThesisCardModel } from "./components/ExpressThesisPanel";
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
          <Drawer.Overlay className="fixed inset-0 z-50 bg-black/70" />
          <Drawer.Content
            data-testid="mobile-order-drawer"
            className="fixed inset-x-0 bottom-0 z-50 flex max-h-[88dvh] flex-col rounded-t-[12px] border-t border-[#252C3A] bg-[#0F1218] text-[#F3F5F8] outline-none"
          >
            <div className="pt-2.5 pb-1" aria-hidden="true">
              <Drawer.Handle aria-hidden="true" />
            </div>
            <div className="flex shrink-0 items-center justify-between border-b border-[#1D222D] px-4 py-2">
              <Drawer.Title className="text-[13px] font-semibold text-[#F3F5F8]">
                Order ticket
              </Drawer.Title>
              <Drawer.Description className="sr-only">
                Configure order size, slippage tolerance, and atomic multi-leg execution on Solana
                Devnet.
              </Drawer.Description>
              <button
                type="button"
                data-testid="mobile-order-close"
                aria-label="Close order ticket"
                onClick={() => onOpenChange(false)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-[5px] text-[#8E96A4] hover:bg-[#161A23] hover:text-[#F3F5F8]"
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

const ExpressThesisPanel = React.lazy(() =>
  import("./components/ExpressThesisPanel").then((m) => ({ default: m.ExpressThesisPanel })),
);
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

type LowerTab = "portfolio" | "scanner" | "backtest" | "duels" | "quant";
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
      desk: "pro" as WorkspaceMode,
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
  const desk: WorkspaceMode = sp.get("desk") === "express" ? "express" : "pro";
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
    : tabParam === "scanner" ||
        tabParam === "backtest" ||
        tabParam === "duels" ||
        tabParam === "quant"
      ? tabParam
      : "portfolio";

  return {
    strip: sp.get("strip"),
    desk,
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

  // Warm-preload CommandPaletteModal & ExpressThesisPanel post-LCP so first Cmd+K and View Transition are instant
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void import("./components/CommandPaletteModal");
      void import("./components/ExpressThesisPanel");
    }, 1200);
    return () => window.clearTimeout(timer);
  }, []);

  const blotterPanelRef = usePanelRef();
  const [blotterExpanded, setBlotterExpanded] = useState<boolean>(
    () =>
      initialUrl.tab === "scanner" ||
      initialUrl.tab === "backtest" ||
      initialUrl.tab === "duels" ||
      initialUrl.tab === "quant",
  );

  const vLayout = useDefaultLayout({
    id: "contour-v3-v",
    panelIds: ["workbench-top", "blotter-dock"],
    onlySaveAfterUserInteractions: true,
  });

  const hLayout = useDefaultLayout({
    id: "contour-v3-h",
    panelIds: ["analytics-pane", "order-dock"],
    onlySaveAfterUserInteractions: true,
  });

  const seededStripEntries =
    (seededManifest as { strips?: Array<{ groupPda: string; legPdas?: string[] }> }).strips || [];
  const seededGroupPdasInit = seededStripEntries.map((s) => s.groupPda);

  const [workspaceMode, setWorkspaceMode] = useState<WorkspaceMode>(initialUrl.desk);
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

  const [lowerTab, setLowerTab] = useState<LowerTab>(initialUrl.tab);
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [cmdPaletteOpen, setCmdPaletteOpen] = useState(false);
  const [mobileOrderOpen, setMobileOrderOpen] = useState(false);
  const [shareCardOpen, setShareCardOpen] = useState(false);
  const [shareCardSource, setShareCardSource] = useState<ShareCardSource | null>(null);
  const [toasterReady, setToasterReady] = useState(false);
  const [politeAnnouncement, setPoliteAnnouncement] = useState("");
  const blotterTabRefs = useRef<Array<HTMLButtonElement | null>>([]);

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

  const switchWorkspaceMode = useCallback(
    (nextMode: WorkspaceMode, routeFocusToToggle = false) => {
      runWithViewTransition(
        () => {
          setWorkspaceMode(nextMode);
          setPoliteAnnouncement(
            nextMode === "express"
              ? "Switched to Express thesis mode"
              : "Switched to Pro workbench mode",
          );
        },
        routeFocusToToggle
          ? () => {
              document
                .querySelector<HTMLButtonElement>('[data-testid="toggle-express-mode"]')
                ?.focus({ preventScroll: true });
            }
          : undefined,
      );
    },
    [runWithViewTransition],
  );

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

  // Warm-preload 300-bar 15m/1h historical candles post-LCP so Wick Backtest opens instantaneously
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
    if (workspaceMode === "express") sp.set("desk", "express");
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
  }, [
    activeStrip,
    workspaceMode,
    preset,
    stakeUsdc,
    slippageBps,
    allocations,
    payoffViewMode,
    ticketMode,
    lowerTab,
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
      notify("success", "Shareable strategy URL copied");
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

  const handleSelectLowerTab = useCallback(
    (nextTab: LowerTab, focusTabIndex?: number) => {
      const tabAnnouncements: Record<LowerTab, string> = {
        portfolio: "Opened Positions and on-chain tape blotter",
        scanner: "Opened Cross-asset Arbitrage and Pyth alpha scanner",
        backtest: "Opened 72-hour wick liquidation backtester",
        duels: "Opened peer-to-peer oracle duels",
        quant: "Opened liquidity and LVR analytics lab",
      };
      runWithViewTransition(
        () => {
          setLowerTab(nextTab);
          setPoliteAnnouncement(tabAnnouncements[nextTab]);
        },
        focusTabIndex !== undefined
          ? () => {
              const btn = blotterTabRefs.current[focusTabIndex];
              btn?.focus({ preventScroll: true });
              btn?.scrollIntoView({ block: "nearest", inline: "nearest" });
            }
          : undefined,
      );
      if (
        nextTab === "scanner" ||
        nextTab === "backtest" ||
        nextTab === "duels" ||
        nextTab === "quant"
      ) {
        blotterPanelRef.current?.resize("44%");
        setBlotterExpanded(true);
      } else if (nextTab === "portfolio") {
        const api = blotterPanelRef.current;
        if (api && api.getSize().asPercentage > 36) {
          api.resize("28%");
        }
        setBlotterExpanded(false);
      }
    },
    [blotterPanelRef, runWithViewTransition],
  );

  // If deep-linked directly onto a rich blotter tab, expand blotter to 44% on mount
  useEffect(() => {
    if (!isDesktop) return;
    if (
      initialUrl.tab === "scanner" ||
      initialUrl.tab === "backtest" ||
      initialUrl.tab === "duels" ||
      initialUrl.tab === "quant"
    ) {
      blotterPanelRef.current?.resize("44%");
    }
  }, [isDesktop, initialUrl.tab, blotterPanelRef]);

  const handleApplyAllocations = useCallback((next: LegAllocationInput[]) => {
    pendingUrlWeightsRef.current = null;
    setWorkspaceMode("pro");
    setTicketMode("strategy");
    setPreset("custom");
    setAllocations(next);
  }, []);

  const handleOptimizeEqualize = useCallback(() => {
    if (!activeStrip) return;
    const next = solveEqualPayoutWeights(activeStrip, allocations, stakeUsdc);
    handleApplyAllocations(next);
    setPoliteAnnouncement("Equalized wing payouts across active bands");
  }, [activeStrip, allocations, stakeUsdc, handleApplyAllocations]);

  const handleOptimizeKelly = useCallback(() => {
    if (!activeStrip) return;
    const next = solveKellyEdgeWeights(activeStrip, stakeUsdc, liveSpot);
    handleApplyAllocations(next);
    setPoliteAnnouncement("Applied Pyth oracle Kelly EV weights");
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
        notify("success", `Executed ${label} on Solana Devnet`, {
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

  const handleExecuteExpressThesis = async (
    card: ExpressThesisCardModel,
    preflightOnly: boolean,
  ) => {
    if (card.specs.length === 0) return;
    if (card.targetStrip.id !== activeStripId) {
      setActiveStripId(card.targetStrip.id);
    }
    await runBundle(card.label, card.specs, preflightOnly, card.targetStrip);
  };

  const handleOpenInProDesk = useCallback(
    (card: ExpressThesisCardModel) => {
      setActiveStripId(card.targetStrip.id);
      setTicketMode(card.ticketMode);
      if (card.preset) {
        setPreset(card.preset);
      }
      setLastError(null);
      switchWorkspaceMode("pro", true);
    },
    [switchWorkspaceMode],
  );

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
      notify("success", `Closed ${pos.leg.label}`, {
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
      notify("success", `Redeemed $${res.totalRedeemedUsdc.toFixed(2)} pairs at 0% fee`, {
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
      notify("success", `Flattened ${specs.length} legs in ${res.signatures.length} atomic tx(s)`, {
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
      if (k === "1") setPreset("straddle");
      else if (k === "2") setPreset("condor");
      else if (k === "3") setPreset("bull_turbo");
      else if (k === "4") setPreset("crash_shield");
      else if (k === "5") setPreset("custom");
      else if (k === "h") setPayoffViewMode((v) => (v === "curve" ? "heatmap" : "curve"));
      else if (k === "x") setXrayOpen((v) => !v);
      else if (k === "t") setTicketMode("strategy");
      else if (k === "a") setTicketMode("coherence");
      else if (k === "e") switchWorkspaceMode(workspaceMode === "pro" ? "express" : "pro");
      else if (k === "w") handleSelectLowerTab("backtest");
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
  }, [
    createModalOpen,
    cmdPaletteOpen,
    mobileOrderOpen,
    shareCardOpen,
    strips,
    activeStrip,
    workspaceMode,
    switchWorkspaceMode,
    handleCopyShareUrl,
    handleSelectLowerTab,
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

  const liveArbCount = allStripArbs.filter((x) => x.arb.isRiskFreeDutchBook).length;
  const strategyDisplayName = preset === "custom" ? "Custom" : STRATEGY_PRESETS[preset].name;
  const walletReady = wallet.burnerStatus === "ready" || wallet.adapterConnected;
  const usdcBalance = wallet.balances?.usdc ?? 0;
  const mobilePreflight = stakeUsdc > usdcBalance + 0.001;

  const getBalanceForStrip = useCallback(
    (strip: ContourStrip): { balanceUsdc: number; symbol: string } => {
      const legMint = strip.legs[0]?.market.collateralMint;
      const isCusdc = Boolean(legMint && wallet.cusdcMint && legMint.equals(wallet.cusdcMint));
      const symbol = isCusdc ? "cUSDC" : "mUSDC";
      if (legMint && legMint.equals(wallet.activeCollateralMint)) {
        return { balanceUsdc: usdcBalance, symbol };
      }
      return { balanceUsdc: symbol === wallet.activeCollateralSymbol ? usdcBalance : 0, symbol };
    },
    [wallet.cusdcMint, wallet.activeCollateralMint, wallet.activeCollateralSymbol, usdcBalance],
  );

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

  const blotterTabs: ReadonlyArray<{ id: LowerTab; label: string; testId?: string }> = [
    { id: "portfolio", label: `Positions (${allPositions.length})` },
    {
      id: "scanner",
      label: liveArbCount > 0 ? `Arbitrage (${liveArbCount})` : "Arbitrage",
    },
    { id: "backtest", label: "Wick Backtest", testId: "tab-wick-backtester" },
    { id: "duels", label: "Duels" },
    { id: "quant", label: "Liquidity & LVR" },
  ];

  const activeBlotterTabId = `blotter-tab-${lowerTab}`;
  const activeBlotterPanelId = `blotter-tabpanel-${lowerTab}`;

  const renderBlotterHeader = (showResizeButton: boolean) => (
    <div className="flex shrink-0 items-center justify-between border-b border-[#1D222D] bg-[#0F1218] px-4">
      <div
        role="tablist"
        aria-label="Workbench blotter views"
        className="flex items-center gap-1 overflow-x-auto no-scrollbar"
      >
        {blotterTabs.map((tab, idx) => {
          const active = lowerTab === tab.id;
          const tabId = `blotter-tab-${tab.id}`;
          return (
            <button
              key={tab.id}
              id={tabId}
              ref={(el) => {
                blotterTabRefs.current[idx] = el;
              }}
              type="button"
              role="tab"
              data-testid={tab.testId}
              aria-selected={active}
              aria-controls={active ? activeBlotterPanelId : undefined}
              tabIndex={active ? 0 : -1}
              onClick={() => handleSelectLowerTab(tab.id)}
              onKeyDown={(e) => {
                let nextIdx: number | null = null;
                if (e.key === "ArrowRight") {
                  nextIdx = (idx + 1) % blotterTabs.length;
                } else if (e.key === "ArrowLeft") {
                  nextIdx = (idx - 1 + blotterTabs.length) % blotterTabs.length;
                } else if (e.key === "Home") {
                  nextIdx = 0;
                } else if (e.key === "End") {
                  nextIdx = blotterTabs.length - 1;
                }
                if (nextIdx !== null) {
                  e.preventDefault();
                  handleSelectLowerTab(blotterTabs[nextIdx].id, nextIdx);
                }
              }}
              className={`min-h-[36px] shrink-0 border-b-2 px-3 py-2 text-[12px] font-medium whitespace-nowrap transition-colors ${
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

      <div className="hidden md:flex items-center gap-2.5 shrink-0 pl-2">
        <span className="font-num text-[11px] text-[#7A8394]">Solana Devnet</span>
        {showResizeButton && (
          <button
            type="button"
            onClick={() => {
              const api = blotterPanelRef.current;
              if (!api) return;
              if (api.getSize().asPercentage > 36) {
                api.resize("28%");
                setBlotterExpanded(false);
              } else {
                api.resize("44%");
                setBlotterExpanded(true);
              }
            }}
            aria-label={
              blotterExpanded ? "Compact blotter height" : "Expand blotter height"
            }
            className="inline-flex min-h-[26px] items-center justify-center rounded-[4px] border border-[#252C3A] bg-[#161A23] px-2 text-[11px] font-medium text-[#8E96A4] transition-colors hover:text-[#F3F5F8]"
          >
            {blotterExpanded ? "Compact" : "Expand"}
          </button>
        )}
      </div>
    </div>
  );

  const renderBlotterBody = () => (
    <>
      {lowerTab === "portfolio" && (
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
      )}

      {lowerTab === "scanner" && (
        <Suspense
          fallback={
            <div className="px-4 py-8 text-[12px] text-[#7A8394]">
              Loading cross-asset arbitrage &amp; Pyth alpha scanner…
            </div>
          }
        >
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
              setWorkspaceMode("pro");
              setTicketMode("coherence");
              setLastError(null);
              if (!isDesktop) {
                window.scrollTo({ top: 0, behavior: "smooth" });
              }
            }}
            onLoadPythEdge={(stripId, nextAllocations) => {
              pendingUrlWeightsRef.current = null;
              setActiveStripId(stripId);
              setWorkspaceMode("pro");
              setTicketMode("strategy");
              setPreset("custom");
              setAllocations(nextAllocations);
              setLastError(null);
              if (!isDesktop) {
                window.scrollTo({ top: 0, behavior: "smooth" });
              }
            }}
          />
        </Suspense>
      )}

      {lowerTab === "backtest" && (
        <Suspense
          fallback={
            <div className="px-4 py-8 text-[12px] text-[#7A8394]">
              Loading 72h historical wick backtester…
            </div>
          }
        >
          <WickBacktesterPanel
            activeStrip={activeStrip}
            preset={preset}
            allocations={allocations}
            stakeUsdc={stakeUsdc}
            slippageBps={slippageBps}
            spotPrice={liveSpot}
            solution={solution}
            candles={candles}
            onSelectPreset={setPreset}
          />
        </Suspense>
      )}

      {lowerTab === "duels" && (
        <Suspense
          fallback={<div className="px-4 py-8 text-[12px] text-[#7A8394]">Loading duels…</div>}
        >
          <DuelVaultsPanel />
        </Suspense>
      )}

      {lowerTab === "quant" && (
        <Suspense
          fallback={
            <div className="px-4 py-8 text-[12px] text-[#7A8394]">
              Loading liquidity analytics…
            </div>
          }
        >
          <QuantLabPanel strip={activeStrip} onAfterLpChange={loadOnChainData} />
        </Suspense>
      )}
    </>
  );

  const renderExpressWorkbench = () => (
    <Suspense
      fallback={
        <div className="px-4 py-10 text-[12px] text-[#7A8394]">Loading Express thesis desk…</div>
      }
    >
      <ExpressThesisPanel
        activeStrip={activeStrip}
        allStrips={strips}
        spotPrice={liveSpot}
        pythPrices={pythPrices}
        allStripArbs={allStripArbs}
        stakeUsdc={stakeUsdc}
        onChangeStake={setStakeUsdc}
        slippageBps={slippageBps}
        walletReady={walletReady}
        usdcBalance={usdcBalance}
        collateralSymbol={wallet.activeCollateralSymbol}
        getBalanceForStrip={getBalanceForStrip}
        executing={executing}
        onExecuteThesis={handleExecuteExpressThesis}
        onOpenInProDesk={handleOpenInProDesk}
      />
    </Suspense>
  );

  return (
    <div className="min-h-dvh lg:h-dvh lg:max-h-dvh lg:overflow-hidden bg-[#0B0D11] text-[#F3F5F8] flex flex-col">
      <a href="#main-workbench" className="skip-link">
        Skip to main workbench
      </a>

      <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {politeAnnouncement}
      </div>

      {(toasterReady ||
        createModalOpen ||
        shareCardOpen ||
        lowerTab === "duels" ||
        lowerTab === "quant") && (
        <Suspense fallback={null}>
          <LazyToaster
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
        workspaceMode={workspaceMode}
        onToggleWorkspaceMode={() =>
          switchWorkspaceMode(workspaceMode === "pro" ? "express" : "pro")
        }
        onChangeWorkspaceMode={(mode) => switchWorkspaceMode(mode)}
        onJumpToArb={() => {
          if (workspaceMode !== "pro") switchWorkspaceMode("pro");
          setTicketMode("coherence");
        }}
        onOpenCreateStrip={() => setCreateModalOpen(true)}
        onOpenCommandPalette={() => setCmdPaletteOpen(true)}
        onManualRefresh={() => void loadOnChainData()}
        refreshing={refreshing}
      />

      {isDesktop ? (
        /* DESKTOP (>= 1024px): Locked 100dvh Zero-Page-Scroll Resizable Split-Pane Workbench */
        <main id="main-workbench" className="flex flex-1 min-h-0 overflow-hidden">
          <Group
            id="contour-v3-v"
            orientation="vertical"
            defaultLayout={vLayout.defaultLayout}
            onLayoutChanged={vLayout.onLayoutChanged}
            resizeTargetMinimumSize={{ fine: 10, coarse: 20 }}
          >
            {/* Upper Stage: Either Full-Width Express Thesis Desk or Pro Horizontal Split */}
            <Panel
              id="workbench-top"
              defaultSize="72%"
              minSize="46%"
              style={{ overflow: "hidden" }}
              className="flex flex-col min-h-0 min-w-0"
            >
              <div
                style={{ viewTransitionName: "workbench-stage" }}
                className="flex h-full min-h-0 min-w-0 flex-col"
              >
                {workspaceMode === "express" ? (
                  <div className="pane-container-fill scroll-pane overflow-y-auto bg-[#0B0D11]">
                    {renderExpressWorkbench()}
                  </div>
                ) : (
                  <Group
                    id="contour-v3-h"
                    orientation="horizontal"
                    defaultLayout={hLayout.defaultLayout}
                    onLayoutChanged={hLayout.onLayoutChanged}
                    resizeTargetMinimumSize={{ fine: 10, coarse: 20 }}
                  >
                    {/* Left Analytics Stack: Flex-Resizable TradingView v5 Chart + Payoff Sculptor */}
                    <Panel
                      id="analytics-pane"
                      defaultSize="74%"
                      minSize={560}
                      style={{ overflow: "hidden" }}
                      className="flex flex-col min-w-0 min-h-0"
                    >
                      <div className="pane-container-fill scroll-pane flex flex-col overflow-y-auto">
                        <div className="flex-1 min-h-[240px]">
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
                        </div>
                        <div className="shrink-0">
                          <PayoffContourCanvas
                            strip={activeStrip}
                            spotPrice={liveSpot}
                            preset={preset}
                            onSelectPreset={setPreset}
                            allocations={allocations}
                            onChangeAllocation={handleChangeAllocation}
                            onApplyAllocations={handleApplyAllocations}
                            onOptimizeEqualize={handleOptimizeEqualize}
                            onOptimizeKelly={handleOptimizeKelly}
                            stakeUsdc={stakeUsdc}
                            solution={solution}
                            showPerpComparison={showPerpComparison}
                            onTogglePerpComparison={() => setShowPerpComparison((v) => !v)}
                            viewMode={payoffViewMode}
                            onChangeViewMode={setPayoffViewMode}
                            onShareStrategy={handleCopyShareUrl}
                            onOpenShareCard={openStrategyShareCard}
                          />
                        </div>
                      </div>
                    </Panel>

                    <Separator className="workbench-separator" />

                    {/* Right Execution Dock: Pixel-Preserved Resizable Order Ticket */}
                    <Panel
                      id="order-dock"
                      defaultSize={368}
                      minSize={328}
                      maxSize={440}
                      groupResizeBehavior="preserve-pixel-size"
                      style={{ overflow: "hidden" }}
                      className="flex flex-col min-h-0 bg-[#0F1218]"
                    >
                      <div className="pane-container-fill scroll-pane overflow-y-auto bg-[#0F1218]">
                        <AtomicExecutionTicket {...ticketSharedProps} inputId="order-size-input" />
                      </div>
                    </Panel>
                  </Group>
                )}
              </div>
            </Panel>

            <Separator className="workbench-separator" />

            {/* Bottom Docked Blotter: Always Visible Above the Fold at 1440x900 */}
            <Panel
              id="blotter-dock"
              panelRef={blotterPanelRef}
              defaultSize="28%"
              minSize="16%"
              onResize={(size) => setBlotterExpanded(size.asPercentage > 36)}
              style={{ overflow: "hidden" }}
              className="flex flex-col min-h-0 min-w-0 bg-[#0B0D11]"
            >
              {renderBlotterHeader(true)}
              <div
                id={activeBlotterPanelId}
                role="tabpanel"
                aria-labelledby={activeBlotterTabId}
                style={{ viewTransitionName: "blotter-panel" }}
                className="pane-container scroll-pane flex-1 min-h-0 overflow-y-auto"
              >
                {renderBlotterBody()}
              </div>
            </Panel>
          </Group>
        </main>
      ) : (
        /* MOBILE (< 1024px): Natural Vertical Scroll + Sticky Bottom Bar + Vaul Order Drawer */
        <>
          <main
            id="main-workbench"
            className="flex flex-1 flex-col pb-[calc(76px+env(safe-area-inset-bottom))]"
          >
            <div style={{ viewTransitionName: "workbench-stage" }} className="pane-container">
              {workspaceMode === "express" ? (
                <div className="border-b border-[#1D222D]">{renderExpressWorkbench()}</div>
              ) : (
                <div className="flex flex-col min-w-0 border-b border-[#1D222D]">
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
                    onApplyAllocations={handleApplyAllocations}
                    onOptimizeEqualize={handleOptimizeEqualize}
                    onOptimizeKelly={handleOptimizeKelly}
                    stakeUsdc={stakeUsdc}
                    solution={solution}
                    showPerpComparison={showPerpComparison}
                    onTogglePerpComparison={() => setShowPerpComparison((v) => !v)}
                    viewMode={payoffViewMode}
                    onChangeViewMode={setPayoffViewMode}
                    onShareStrategy={handleCopyShareUrl}
                    onOpenShareCard={openStrategyShareCard}
                  />
                </div>
              )}
            </div>

            <section className="flex-1 bg-[#0B0D11]">
              {renderBlotterHeader(false)}
              <div
                id={activeBlotterPanelId}
                role="tabpanel"
                aria-labelledby={activeBlotterTabId}
                style={{ viewTransitionName: "blotter-panel" }}
                className="pane-container"
              >
                {renderBlotterBody()}
              </div>
            </section>
          </main>

          {/* Mobile Sticky Bottom Execution Bar (< 1024px) */}
          <div className="fixed inset-x-0 bottom-0 z-40 border-t border-[#252C3A] bg-[#0F1218]/95 backdrop-blur-md px-3.5 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))]">
            <div className="flex items-center justify-between gap-2.5">
              <button
                type="button"
                data-testid="mobile-order-trigger"
                onClick={() => setMobileOrderOpen(true)}
                className="flex min-h-[40px] min-w-0 flex-1 flex-col items-start justify-center text-left py-0.5"
              >
                <div className="flex items-center gap-1.5 text-[12px] font-semibold text-[#F3F5F8] truncate">
                  <span>{ticketMode === "coherence" ? "Arbitrage" : strategyDisplayName}</span>
                  <span className="font-num text-[#8E96A4]">${stakeUsdc}</span>
                </div>
                <div className="font-num text-[11px] text-[#2BD47D]">
                  Max ${(solution?.maxPayoutUsdc ?? 0).toFixed(2)} (
                  {(solution?.peakMultiple ?? 0).toFixed(2)}x), Edit order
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

          {/* Vaul Mobile Slide-Up Order Drawer (< 1024px) */}
          <Suspense fallback={null}>
            <MobileVaulOrderDrawer
              open={mobileOrderOpen}
              onOpenChange={setMobileOrderOpen}
              ticketProps={ticketSharedProps}
            />
          </Suspense>
        </>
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
            workspaceMode={workspaceMode}
            onSelectStrip={(id) => {
              setActiveStripId(id);
              setLastError(null);
            }}
            onSelectPreset={(p) => {
              setWorkspaceMode("pro");
              setPreset(p);
            }}
            onSelectStake={setStakeUsdc}
            onSwitchToArb={() => {
              setWorkspaceMode("pro");
              setTicketMode("coherence");
            }}
            onToggleHeatmap={() => {
              setWorkspaceMode("pro");
              setPayoffViewMode((v) => (v === "curve" ? "heatmap" : "curve"));
            }}
            onToggleXray={() => {
              setWorkspaceMode("pro");
              setXrayOpen((v) => !v);
            }}
            onCopyShareUrl={handleCopyShareUrl}
            onOpenCreateStrip={() => setCreateModalOpen(true)}
            onFlattenAll={() => void handleFlattenAll()}
            onRedeemPairs={() => void handleRedeemPairs()}
            onUseFundedDemo={() => wallet.loadFundedDemoWallet()}
            onToggleWorkspaceMode={() =>
              switchWorkspaceMode(workspaceMode === "pro" ? "express" : "pro")
            }
            onOpenWickBacktester={() => handleSelectLowerTab("backtest")}
            onOpenShareCard={openStrategyShareCard}
            onOptimizeEqualize={handleOptimizeEqualize}
            onOptimizeKelly={handleOptimizeKelly}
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
