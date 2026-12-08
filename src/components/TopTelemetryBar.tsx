import React, { useEffect, useMemo, useRef, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { LayoutGroup, motion, useReducedMotion } from "motion/react";
import { CircleHelp, Monitor, Moon, Search, Sun } from "lucide-react";
import { useTheme, type ThemePreference } from "../context/ThemeContext";
import { useUnifiedWallet } from "../context/WalletContext";
import type { SupportedAsset } from "../lib/constants";
import type { ContourStrip } from "../lib/contour-strips";
import { clampNegZero } from "../lib/number-format";
import type { PythOnChainPrice } from "../lib/pyth-onchain";
import { HeadlessWalletModal } from "./HeadlessWalletModal";
import {
  NetworkTelemetryPopover,
  type RpcEndpointOverridesPatch,
  type TelemetrySnapshotLike,
} from "./NetworkTelemetryPopover";

export type WorkspaceMode = "pro" | "express";
export type TopNavRoute = "pick" | "deals" | "duels" | "safety" | "picks" | "guide";

export interface TopTelemetryBarProps {
  strips: ContourStrip[];
  activeStrip: ContourStrip | null;
  onSelectStrip: (id: string) => void;
  pythPrices: Record<SupportedAsset, PythOnChainPrice | null>;
  arbBadgePct: number | null;
  rpcLatencyMs?: number | null;
  wsConnected?: boolean;
  rpcSnapshot?: TelemetrySnapshotLike | null;
  onRefreshRpcTelemetry?: () => void | Promise<unknown>;
  onUpdateRpcOverrides?: (patch: RpcEndpointOverridesPatch) => void | Promise<unknown>;
  onResetRpcOverrides?: () => void | Promise<unknown>;
  workspaceMode?: WorkspaceMode;
  onToggleWorkspaceMode?: () => void;
  onChangeWorkspaceMode?: (mode: WorkspaceMode) => void;
  activeNav?: TopNavRoute;
  onSelectNav?: (nav: TopNavRoute) => void;
  proMode?: boolean;
  onToggleProMode?: () => void;
  activePicksCount?: number;
  onOpenShareCard?: () => void;
  onOpenWelcome?: () => void;
  walletModalRequest?: { nonce: number; section: "demo" | "browser" } | null;
  onJumpToArb: () => void;
  onOpenCreateStrip: () => void;
  onOpenCommandPalette: () => void;
  onManualRefresh: () => void;
  refreshing: boolean;
}

interface WalletContextWithOptionalRpc {
  rpcSnapshot?: TelemetrySnapshotLike | null;
  refreshRpcTelemetry?: () => Promise<void>;
  updateRpcOverrides?: (patch: RpcEndpointOverridesPatch) => void | Promise<unknown>;
  resetRpcOverrides?: () => Promise<void>;
  setRpcUrl?: (url: string | null) => void;
  updateRpcUrl?: (url: string | null) => void;
}

const NAV_ITEMS: ReadonlyArray<{ id: TopNavRoute; label: string; testId: string }> = [
  { id: "pick", label: "Pick", testId: "nav-pick" },
  { id: "deals", label: "Deals", testId: "nav-deals" },
  { id: "duels", label: "1v1", testId: "nav-duels" },
  { id: "safety", label: "Safety", testId: "nav-safety" },
  { id: "picks", label: "My Picks", testId: "nav-picks" },
  { id: "guide", label: "Guide", testId: "nav-guide" },
];

const PILL_SPRING = { type: "spring", stiffness: 520, damping: 40, mass: 0.7 } as const;

function isSafeIconUrl(icon: unknown): icon is string {
  return (
    typeof icon === "string" &&
    (icon.startsWith("data:image/") || icon.startsWith("https://"))
  );
}

/** Lime orb with a sine wave that drifts on hover (motion-safe only). */
function WaveOrb({ animate }: { animate: boolean }) {
  return (
    <span
      aria-hidden="true"
      className="relative grid h-8 w-8 shrink-0 place-items-center overflow-hidden rounded-full bg-[#9FE870]"
    >
      <svg width="32" height="32" viewBox="0 0 32 32" className="absolute inset-0">
        <defs>
          <clipPath id="contour-orb-clip">
            <circle cx="16" cy="16" r="16" />
          </clipPath>
        </defs>
        <g clipPath="url(#contour-orb-clip)">
          <motion.path
            d="M-16 19 C -12 19 -12 11 -8 11 C -4 11 -4 19 0 19 C 4 19 4 11 8 11 C 12 11 12 19 16 19 C 20 19 20 11 24 11 C 28 11 28 19 32 19 C 36 19 36 11 40 11 C 44 11 44 19 48 19"
            fill="none"
            stroke="#163300"
            strokeWidth="2.6"
            strokeLinecap="round"
            variants={{
              rest: { x: 0 },
              hover: animate
                ? { x: -16, transition: { duration: 1.1, ease: "linear", repeat: Infinity } }
                : { x: 0 },
            }}
          />
        </g>
      </svg>
    </span>
  );
}

export function TopTelemetryBar({
  arbBadgePct,
  rpcLatencyMs = null,
  wsConnected = false,
  rpcSnapshot,
  onRefreshRpcTelemetry,
  onUpdateRpcOverrides,
  onResetRpcOverrides,
  workspaceMode = "express",
  onToggleWorkspaceMode,
  onChangeWorkspaceMode,
  activeNav = "pick",
  onSelectNav,
  proMode,
  onToggleProMode,
  activePicksCount = 0,
  onOpenWelcome,
  walletModalRequest = null,
  pythPrices,
  onOpenCommandPalette,
  onManualRefresh,
}: TopTelemetryBarProps) {
  const wallet = useUnifiedWallet();
  const adapter = useWallet();
  const { themePreference, resolvedTheme, setThemePreference } = useTheme();
  const walletRpc = wallet as unknown as WalletContextWithOptionalRpc;
  const reduceMotion = useReducedMotion();

  const [walletModalOpen, setWalletModalOpen] = useState(false);
  const [walletInitialSection, setWalletInitialSection] = useState<"demo" | "browser" | undefined>(
    undefined,
  );
  const [telemetryOpen, setTelemetryOpen] = useState(false);
  const walletTriggerRef = useRef<HTMLButtonElement>(null);
  const telemetryTriggerRef = useRef<HTMLButtonElement>(null);
  const lastWalletNonceRef = useRef<number>(0);

  useEffect(() => {
    if (walletModalOpen) setTelemetryOpen(false);
  }, [walletModalOpen]);

  useEffect(() => {
    if (
      walletModalRequest &&
      walletModalRequest.nonce > 0 &&
      walletModalRequest.nonce !== lastWalletNonceRef.current
    ) {
      lastWalletNonceRef.current = walletModalRequest.nonce;
      setWalletInitialSection(walletModalRequest.section);
      setWalletModalOpen(true);
    }
  }, [walletModalRequest]);

  const handleCycleThemePref = () => {
    const next: ThemePreference =
      themePreference === "light" ? "dark" : themePreference === "dark" ? "system" : "light";
    setThemePreference(next);
  };

  const themeLabel =
    themePreference === "light"
      ? "Theme: Light (switch theme)"
      : themePreference === "dark"
        ? "Theme: Dark (switch theme)"
        : "Theme: System (switch theme)";

  const isPro = proMode ?? workspaceMode === "pro";

  const handleTogglePro = () => {
    if (onToggleProMode) onToggleProMode();
    else if (onToggleWorkspaceMode) onToggleWorkspaceMode();
    else onChangeWorkspaceMode?.(isPro ? "express" : "pro");
  };

  const effectiveSnapshot: TelemetrySnapshotLike | null =
    rpcSnapshot ?? walletRpc.rpcSnapshot ?? null;

  const network = useMemo(() => {
    const activeId = effectiveSnapshot?.activePrimaryId ?? effectiveSnapshot?.winnerId;
    const entry = activeId ? effectiveSnapshot?.providers?.[activeId] : undefined;
    const raw =
      entry?.lastLatencyMs ?? entry?.ewmaLatencyMs ?? entry?.lastRttMs ?? entry?.emaRttMs ?? rpcLatencyMs;
    const rtt = raw != null && Number.isFinite(raw) && raw > 0 ? Math.round(raw) : null;
    const health = entry?.health ?? "healthy";
    const degraded =
      health === "lagging" || health === "rate_limited" || health === "down" || health === "degraded";
    if (degraded || (rtt != null && rtt > 900)) return { label: "Slow", tone: "warn" as const };
    if (rtt == null && !wsConnected) return { label: "Live", tone: "ok" as const };
    return { label: "Fast", tone: "ok" as const };
  }, [effectiveSnapshot, rpcLatencyMs, wsConnected]);

  const handleRefreshTelemetry = async () => {
    if (onRefreshRpcTelemetry) await onRefreshRpcTelemetry();
    else if (walletRpc.refreshRpcTelemetry) await walletRpc.refreshRpcTelemetry();
    else onManualRefresh();
  };

  const handleUpdateOverrides = async (patch: RpcEndpointOverridesPatch) => {
    if (onUpdateRpcOverrides) await onUpdateRpcOverrides(patch);
    else if (walletRpc.updateRpcOverrides) await walletRpc.updateRpcOverrides(patch);
    else if (patch.customRpcUrl !== undefined) {
      const next = patch.customRpcUrl.trim() || null;
      (walletRpc.updateRpcUrl ?? walletRpc.setRpcUrl)?.(next);
    }
  };

  const handleResetOverrides = async () => {
    if (onResetRpcOverrides) await onResetRpcOverrides();
    else if (walletRpc.resetRpcOverrides) await walletRpc.resetRpcOverrides();
    else
      await handleUpdateOverrides({ orbitflareApiKey: "", heliusApiKey: "", customRpcUrl: "" });
  };

  const isAdapterActive =
    wallet.mode === "adapter" && adapter.connected && Boolean(adapter.publicKey);
  const adapterIcon =
    isAdapterActive && isSafeIconUrl(adapter.wallet?.adapter.icon)
      ? adapter.wallet?.adapter.icon
      : null;

  const walletLabel = useMemo(() => {
    if (adapter.connecting) return "Connecting…";
    if (wallet.balances && Number.isFinite(wallet.balances.usdc)) {
      const bal = Math.max(0, clampNegZero(wallet.balances.usdc));
      return `$${bal.toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
    }
    if (wallet.burnerStatus === "loading" || wallet.burnerStatus === "funding") return "Loading…";
    return "Connect";
  }, [adapter.connecting, wallet.balances, wallet.burnerStatus]);

  const dealsHot = (arbBadgePct ?? 0) > 0.3;

  const handleNavKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    if (!["ArrowRight", "ArrowLeft", "Home", "End"].includes(e.key)) return;
    const buttons = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>("button"));
    const idx = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (idx === -1) return;
    e.preventDefault();
    const next =
      e.key === "Home"
        ? 0
        : e.key === "End"
          ? buttons.length - 1
          : (idx + (e.key === "ArrowRight" ? 1 : -1) + buttons.length) % buttons.length;
    buttons[next]?.focus();
  };

  return (
    <header className="sticky top-0 z-30 shrink-0 border-b border-[#D5D8D2]/80 bg-[#E8EBE6]">
      <div className="mx-auto flex max-w-[1400px] flex-wrap items-center gap-x-1.5 gap-y-2 px-3 py-2.5 sm:gap-x-3 sm:px-4 sm:py-3 lg:h-[72px] lg:flex-nowrap lg:px-8 lg:py-0">
        {/* Brand */}
        <motion.div
          className="order-1 flex shrink-0 items-center gap-2 sm:gap-2.5"
          initial="rest"
          animate="rest"
          whileHover="hover"
          translate="no"
        >
          <WaveOrb animate={!reduceMotion} />
          <h1 className="font-display text-[22px] font-black leading-none tracking-[-0.04em] text-[#163300] sm:text-[24px]">
            Contour
          </h1>
        </motion.div>

        {/* Primary navigation */}
        <nav
          aria-label="Primary"
          onKeyDown={handleNavKeyDown}
          className="order-3 -mx-1 flex w-full items-center justify-between gap-0 overflow-x-auto px-1 no-scrollbar sm:mx-0 sm:justify-start sm:gap-1 lg:order-2 lg:mx-auto lg:w-auto lg:overflow-visible"
        >
          <LayoutGroup id="wise-top-nav-group">
            {NAV_ITEMS.map((item) => {
              const active = activeNav === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  data-testid={item.testId}
                  aria-current={active ? "page" : undefined}
                  onClick={() => onSelectNav?.(item.id)}
                  className={`relative inline-flex h-10 shrink-0 items-center gap-1 rounded-full px-1.5 text-[14px] sm:gap-1.5 sm:px-3.5 sm:text-[15px] xl:px-4 transition-[color,transform] duration-150 active:scale-[0.97] ${
                    active ? "font-bold text-[#163300]" : "font-semibold text-[#454745] hover:text-[#163300]"
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="wise-top-nav"
                      transition={reduceMotion ? { duration: 0 } : PILL_SPRING}
                      className={`absolute inset-0 rounded-full ${
                        resolvedTheme === "dark"
                          ? "bg-[#9FE870]/16 ring-1 ring-inset ring-[#9FE870]/35"
                          : "bg-[#163300]/[0.09]"
                      }`}
                      aria-hidden="true"
                    />
                  )}
                  <span className="relative">{item.label}</span>
                  {item.id === "deals" && dealsHot && (
                    <span className="relative flex h-2 w-2">
                      <span className="absolute inset-0 rounded-full bg-[#9FE870] ring-2 ring-[#163300]/70" aria-hidden="true" />
                      <span className="sr-only">, new deal</span>
                    </span>
                  )}
                  {item.id === "picks" && activePicksCount > 0 && (
                    <span className="relative inline-flex min-w-[20px] items-center justify-center rounded-full bg-[#163300] px-1 sm:min-w-[22px] sm:px-1.5 text-[14px] font-bold leading-[20px] text-white tabular-nums">
                      {activePicksCount}
                    </span>
                  )}
                </button>
              );
            })}
          </LayoutGroup>
        </nav>

        {/* Right cluster */}
        <div className="order-2 ml-auto flex shrink-0 items-center gap-1 sm:gap-2 lg:order-3 lg:ml-0">
          {/* High-visibility Wise Segmented Mode Pill: Simple | Pro */}
          <span data-testid="toggle-express-mode" className="inline-flex">
            <button
              type="button"
              role="switch"
              aria-checked={isPro}
              data-testid="pro-mode-switch"
              onClick={handleTogglePro}
              className="inline-flex h-10 items-center gap-0.5 rounded-full border-2 border-[#163300]/20 bg-white p-0.5 shadow-sm transition-[border-color,transform] duration-150 hover:border-[#163300]/45 active:scale-[0.97] sm:gap-1 sm:p-1"
            >
              <span
                className={`inline-flex h-7 items-center rounded-full px-1.5 text-[14px] font-extrabold leading-none transition-colors duration-150 sm:px-3 ${
                  !isPro ? "bg-[#163300] text-white" : "text-[#454745]"
                }`}
              >
                Simple
              </span>
              <span
                className={`inline-flex h-7 items-center rounded-full px-1.5 text-[14px] font-extrabold leading-none transition-colors duration-150 sm:px-3 ${
                  isPro
                    ? "bg-[#9FE870] text-[#163300] shadow-[inset_0_0_0_1.5px_#163300]"
                    : "bg-[#E2F6D5] text-[#163300]"
                }`}
              >
                Pro
              </span>
              <span className="sr-only"> mode</span>
            </button>
          </span>

          <button
            type="button"
            data-testid="theme-mode-toggle"
            aria-label={themeLabel}
            title={themeLabel}
            onClick={handleCycleThemePref}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-[#163300] shadow-[0_1px_2px_rgba(22,51,0,0.06)] transition-[background-color,transform] duration-150 hover:bg-[#E2F6D5] active:scale-[0.97] sm:h-10 sm:w-10"
          >
            {themePreference === "light" ? (
              <Sun className="h-[17px] w-[17px]" aria-hidden="true" />
            ) : themePreference === "dark" ? (
              <Moon className="h-[17px] w-[17px]" aria-hidden="true" />
            ) : (
              <Monitor className="h-[17px] w-[17px]" aria-hidden="true" />
            )}
          </button>

          {onOpenWelcome && (
            <button
              type="button"
              data-testid="reopen-welcome-btn"
              aria-label="Welcome guide"
              onClick={onOpenWelcome}
              className="hidden h-10 w-10 items-center justify-center rounded-full bg-white text-[#163300] shadow-[0_1px_2px_rgba(22,51,0,0.06)] transition-[background-color,transform] duration-150 hover:bg-[#E2F6D5] active:scale-[0.97] sm:inline-flex"
            >
              <CircleHelp className="h-[18px] w-[18px]" aria-hidden="true" />
            </button>
          )}

          <button
            type="button"
            data-testid="cmdk-trigger"
            onClick={onOpenCommandPalette}
            className="hidden h-10 items-center gap-1.5 rounded-full bg-white px-3.5 text-[14px] font-semibold text-[#163300] shadow-[0_1px_2px_rgba(22,51,0,0.06)] transition-[background-color,transform] duration-150 hover:bg-[#F3F5F1] active:scale-[0.97] sm:inline-flex"
          >
            <Search className="h-4 w-4" aria-hidden="true" />
            <span className="sr-only">Quick search </span>
            <kbd className="font-sans">⌘K</kbd>
          </button>

          <div className="relative">
            <button
              ref={telemetryTriggerRef}
              type="button"
              data-testid="network-telemetry-trigger"
              aria-haspopup="dialog"
              aria-expanded={telemetryOpen}
              onClick={() => setTelemetryOpen((v) => !v)}
              className="inline-flex h-10 items-center gap-1.5 rounded-full bg-white px-2 sm:gap-2 sm:px-3.5 text-[14px] font-semibold text-[#163300] shadow-[0_1px_2px_rgba(22,51,0,0.06)] transition-[background-color,transform] duration-150 hover:bg-[#F3F5F1] active:scale-[0.97]"
            >
              <span className="sr-only">Network speed and settings: </span>
              <span
                aria-hidden="true"
                className={`h-2.5 w-2.5 rounded-full ${
                  network.tone === "ok" ? "bg-[#1F7A34]" : "bg-[#B7791F]"
                }`}
              />
              <span>{network.label}</span>
            </button>

            <NetworkTelemetryPopover
              open={telemetryOpen}
              onClose={() => setTelemetryOpen(false)}
              triggerRef={telemetryTriggerRef}
              snapshot={effectiveSnapshot}
              pythPrices={pythPrices}
              wsConnected={wsConnected}
              fallbackLatencyMs={rpcLatencyMs}
              onRefreshTelemetry={handleRefreshTelemetry}
              onUpdateOverrides={handleUpdateOverrides}
              onResetOverrides={handleResetOverrides}
            />
          </div>

          <button
            ref={walletTriggerRef}
            type="button"
            data-testid="wallet-connect-trigger"
            aria-haspopup="dialog"
            aria-expanded={walletModalOpen}
            onClick={() => {
              setWalletInitialSection(undefined);
              setWalletModalOpen(true);
            }}
            className={`inline-flex h-10 items-center gap-1 rounded-full px-2.5 font-display text-[15px] sm:gap-2 sm:px-4 sm:text-[16px] font-extrabold tracking-[-0.01em] shadow-[0_1px_2px_rgba(22,51,0,0.06)] transition-[background-color,transform] duration-150 active:scale-[0.97] ${
              walletLabel === "Connect"
                ? "bg-[#9FE870] text-[#163300] hover:bg-[#8EE05A]"
                : "bg-white text-[#163300] hover:bg-[#F3F5F1]"
            }`}
          >
            <span className="sr-only">Wallet: </span>
            {adapterIcon && (
              <img src={adapterIcon} alt="" className="h-5 w-5 rounded-full" />
            )}
            <span>{walletLabel}</span>
          </button>
        </div>
      </div>

      {/* Kept mounted so the Wallet Standard select -> connect effect never unmounts mid-handshake */}
      <HeadlessWalletModal
        open={walletModalOpen}
        onClose={() => setWalletModalOpen(false)}
        triggerRef={walletTriggerRef}
        initialSection={walletInitialSection}
      />
    </header>
  );
}
