import React, { useEffect, useMemo, useRef, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { Plus, RefreshCw, Search } from "lucide-react";
import { useUnifiedWallet } from "../context/WalletContext";
import {
  PYTH_DEVNET_FEEDS,
  shortenAddr,
  solscanAccount,
  type SupportedAsset,
} from "../lib/constants";
import type { ContourStrip } from "../lib/contour-strips";
import { clampNegZero, fmtPrice } from "../lib/number-format";
import type { PythOnChainPrice } from "../lib/pyth-onchain";
import { HeadlessWalletModal } from "./HeadlessWalletModal";
import {
  NetworkTelemetryPopover,
  type RpcEndpointOverridesPatch,
  type TelemetrySnapshotLike,
} from "./NetworkTelemetryPopover";

export type WorkspaceMode = "pro" | "express";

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
  setRpcUrl?: (url: string | null) => void;
  updateRpcUrl?: (url: string | null) => void;
}

function isSafeIconUrl(icon: unknown): icon is string {
  return (
    typeof icon === "string" &&
    (icon.startsWith("data:image/") || icon.startsWith("https://"))
  );
}

function shortProviderName(id: string | undefined): string {
  if (id === "orbitflare") return "OrbitFlare";
  if (id === "helius") return "Helius";
  if (id === "custom") return "Custom RPC";
  return "Devnet";
}

function handleHorizontalButtonGroupKeyDown(e: React.KeyboardEvent<HTMLElement>) {
  if (
    e.key !== "ArrowRight" &&
    e.key !== "ArrowLeft" &&
    e.key !== "Home" &&
    e.key !== "End"
  ) {
    return;
  }
  const buttons = Array.from(
    e.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"),
  ).filter((b) => b.offsetWidth > 0 || b.offsetHeight > 0);
  if (buttons.length === 0) return;

  const activeIdx = buttons.indexOf(document.activeElement as HTMLButtonElement);
  if (activeIdx === -1) return;

  e.preventDefault();
  let nextIdx = activeIdx;
  if (e.key === "ArrowRight") nextIdx = (activeIdx + 1) % buttons.length;
  else if (e.key === "ArrowLeft") nextIdx = (activeIdx - 1 + buttons.length) % buttons.length;
  else if (e.key === "Home") nextIdx = 0;
  else if (e.key === "End") nextIdx = buttons.length - 1;

  const target = buttons[nextIdx];
  target?.focus({ preventScroll: true });
  target?.scrollIntoView({ block: "nearest", inline: "nearest" });
}

export function TopTelemetryBar({
  strips,
  activeStrip,
  onSelectStrip,
  pythPrices,
  arbBadgePct,
  rpcLatencyMs = null,
  wsConnected = false,
  rpcSnapshot,
  onRefreshRpcTelemetry,
  onUpdateRpcOverrides,
  onResetRpcOverrides,
  workspaceMode = "pro",
  onToggleWorkspaceMode,
  onChangeWorkspaceMode,
  onJumpToArb,
  onOpenCreateStrip,
  onOpenCommandPalette,
  onManualRefresh,
  refreshing,
}: TopTelemetryBarProps) {
  const wallet = useUnifiedWallet();
  const adapter = useWallet();
  const walletRpc = wallet as unknown as WalletContextWithOptionalRpc;

  const [walletModalOpen, setWalletModalOpen] = useState(false);
  const [telemetryOpen, setTelemetryOpen] = useState(false);
  const walletTriggerRef = useRef<HTMLButtonElement>(null);
  const telemetryTriggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (walletModalOpen) setTelemetryOpen(false);
  }, [walletModalOpen]);

  const effectiveSnapshot: TelemetrySnapshotLike | null =
    rpcSnapshot ?? walletRpc.rpcSnapshot ?? null;

  const primaryProviderInfo = useMemo(() => {
    const activeId =
      effectiveSnapshot?.activePrimaryId ?? effectiveSnapshot?.winnerId ?? undefined;
    const providerEntry =
      activeId && effectiveSnapshot?.providers ? effectiveSnapshot.providers[activeId] : undefined;
    const rawRtt =
      providerEntry?.lastLatencyMs ??
      providerEntry?.ewmaLatencyMs ??
      providerEntry?.lastRttMs ??
      providerEntry?.emaRttMs ??
      rpcLatencyMs;
    const rttMs =
      rawRtt != null && Number.isFinite(rawRtt) && rawRtt > 0
        ? Math.max(1, Math.round(rawRtt))
        : null;
    const label = activeId ? shortProviderName(activeId) : "RPC";
    const health = providerEntry?.health ?? "healthy";
    const degraded =
      health === "lagging" || health === "rate_limited" || health === "down" || health === "degraded";
    return { label, rttMs, degraded };
  }, [effectiveSnapshot, rpcLatencyMs]);

  const handleToggleWorkspace = () => {
    const next: WorkspaceMode = workspaceMode === "pro" ? "express" : "pro";
    if (onToggleWorkspaceMode) {
      onToggleWorkspaceMode();
    } else if (onChangeWorkspaceMode) {
      onChangeWorkspaceMode(next);
    }
  };

  const handleRefreshTelemetry = async () => {
    if (onRefreshRpcTelemetry) {
      await onRefreshRpcTelemetry();
    } else if (walletRpc.refreshRpcTelemetry) {
      await walletRpc.refreshRpcTelemetry();
    } else {
      onManualRefresh();
    }
  };

  const handleUpdateOverrides = async (patch: RpcEndpointOverridesPatch) => {
    if (onUpdateRpcOverrides) {
      await onUpdateRpcOverrides(patch);
    } else if (walletRpc.updateRpcOverrides) {
      await walletRpc.updateRpcOverrides(patch);
    } else if (patch.customRpcUrl !== undefined) {
      const nextUrl = patch.customRpcUrl.trim() || null;
      if (walletRpc.updateRpcUrl) walletRpc.updateRpcUrl(nextUrl);
      else if (walletRpc.setRpcUrl) walletRpc.setRpcUrl(nextUrl);
    }
  };

  const handleResetOverrides = async () => {
    if (onResetRpcOverrides) {
      await onResetRpcOverrides();
    } else if (onUpdateRpcOverrides) {
      await onUpdateRpcOverrides({
        orbitflareApiKey: "",
        heliusApiKey: "",
        customRpcUrl: "",
      });
    } else if (walletRpc.updateRpcOverrides) {
      await walletRpc.updateRpcOverrides({
        orbitflareApiKey: "",
        heliusApiKey: "",
        customRpcUrl: "",
      });
    } else if (walletRpc.updateRpcUrl) {
      walletRpc.updateRpcUrl(null);
    }
  };

  const activeAsset: SupportedAsset = activeStrip?.asset ?? "SOL";
  const activePyth = pythPrices[activeAsset];
  const formattedSpot = fmtPrice(activePyth?.price ?? null, activeAsset);

  const isAdapterActive =
    wallet.mode === "adapter" && adapter.connected && Boolean(adapter.publicKey);
  const adapterIcon =
    isAdapterActive && isSafeIconUrl(adapter.wallet?.adapter.icon)
      ? adapter.wallet?.adapter.icon
      : null;
  const activeShortAddr = wallet.publicKey
    ? shortenAddr(wallet.publicKey.toBase58(), 4)
    : null;

  const walletPrimaryLabel = useMemo(() => {
    if (adapter.connecting) return "Connecting…";
    if (
      wallet.mode === "burner" &&
      (wallet.burnerStatus === "loading" || wallet.burnerStatus === "funding") &&
      !wallet.balances
    ) {
      return "Connecting…";
    }
    if (wallet.balances && Number.isFinite(wallet.balances.usdc)) {
      const cleanBal = Math.max(0, clampNegZero(wallet.balances.usdc));
      return `${cleanBal.toLocaleString("en-US", {
        maximumFractionDigits: 0,
      })} ${wallet.activeCollateralSymbol}`;
    }
    if (isAdapterActive && activeShortAddr) return activeShortAddr;
    return "Account";
  }, [
    adapter.connecting,
    wallet.mode,
    wallet.burnerStatus,
    wallet.balances,
    wallet.activeCollateralSymbol,
    isAdapterActive,
    activeShortAddr,
  ]);

  const safeArbPct =
    arbBadgePct != null && Number.isFinite(arbBadgePct) ? clampNegZero(arbBadgePct) : null;

  return (
    <header className="sticky top-0 z-30 shrink-0 border-b border-[#1D222D] bg-[#0F1218]">
      <div className="flex h-11 items-center justify-between gap-2.5 px-2.5 sm:px-4">
        {/* Left: Single Page H1 Wordmark + Pro/Express Switch + Market Strip Navigation */}
        <div className="flex min-w-0 items-center gap-1.5 sm:gap-2.5">
          <div className="flex shrink-0 items-center gap-1.5" translate="no">
            <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
              <path
                d="M2 13.5C5 13.5 5.5 4.5 9 4.5C12.5 4.5 13 13.5 16 13.5"
                fill="none"
                stroke="#F3F5F8"
                strokeWidth="1.75"
                strokeLinecap="round"
              />
              <circle cx="9" cy="4.5" r="2" fill="#4C8DFF" />
            </svg>
            <h1 className="text-[14.5px] font-semibold leading-[1.2] tracking-[-0.02em] text-[#F3F5F8]">
              Contour
            </h1>
          </div>

          {/* Pro / Express Segmented Desk Mode Switch (WCAG 2.5.3 Label-in-Name & 1.4.1 non-color border) */}
          <button
            type="button"
            role="switch"
            aria-checked={workspaceMode === "express"}
            data-testid="toggle-express-mode"
            onClick={handleToggleWorkspace}
            className="inline-flex h-7 shrink-0 items-center rounded-[6px] border border-[#252C3A] bg-[#0B0D11] p-0.5 text-[11px] font-medium"
            title="Switch between Pro split-pane workbench and Express thesis view"
          >
            <span className="sr-only">Workspace mode: </span>
            <span
              className={`inline-flex h-[22px] items-center rounded-[4px] border px-1.5 sm:px-2 transition-colors ${
                workspaceMode === "pro"
                  ? "border-[#353F54] bg-[#1C2230] text-[#F3F5F8]"
                  : "border-transparent text-[#8E96A4]"
              }`}
            >
              Pro
            </span>
            <span
              className={`inline-flex h-[22px] items-center rounded-[4px] border px-1.5 sm:px-2 transition-colors ${
                workspaceMode === "express"
                  ? "border-[#353F54] bg-[#1C2230] text-[#F3F5F8]"
                  : "border-transparent text-[#8E96A4]"
              }`}
            >
              Express
            </span>
          </button>

          <div className="hidden md:block h-4 w-px shrink-0 bg-[#1D222D]" aria-hidden="true" />

          {/* Market Strip Navigation (Desktop — supports ArrowLeft/ArrowRight/Home/End keyboard navigation) */}
          <nav
            aria-label="Markets"
            onKeyDown={handleHorizontalButtonGroupKeyDown}
            className="hidden md:flex min-w-0 items-center gap-0.5 overflow-x-auto no-scrollbar"
          >
            {strips.map((strip) => {
              const isActive = activeStrip?.id === strip.id;
              return (
                <button
                  key={strip.id}
                  type="button"
                  aria-current={isActive ? "true" : undefined}
                  onClick={() => onSelectStrip(strip.id)}
                  className={`relative flex h-7 items-center gap-1 rounded-[5px] px-2.5 text-[11.5px] font-medium whitespace-nowrap transition-colors ${
                    isActive
                      ? "bg-[#191F2C] text-[#F3F5F8] after:absolute after:inset-x-2 after:bottom-0 after:h-[2px] after:rounded-full after:bg-[#4C8DFF]"
                      : "text-[#8E96A4] hover:bg-[#141821] hover:text-[#D6DBE5]"
                  }`}
                >
                  <span>{strip.shortTitle}</span>
                </button>
              );
            })}

            <button
              type="button"
              onClick={onOpenCreateStrip}
              className="flex h-7 min-w-[28px] items-center justify-center gap-1 rounded-[5px] px-2 text-[11.5px] text-[#8E96A4] transition-colors hover:bg-[#141821] hover:text-[#F3F5F8] whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="sr-only xl:hidden">Create new strip</span>
              <span className="hidden xl:inline">New strip</span>
            </button>
          </nav>
        </div>

        {/* Right: Pyth Spot, Cmd+K, Arb Badge, Refresh, Unified Wallet Pill & Network Telemetry Pill */}
        <div className="flex shrink-0 items-center gap-1.5">
          <a
            href={solscanAccount(PYTH_DEVNET_FEEDS[activeAsset].account)}
            target="_blank"
            rel="noopener noreferrer"
            className="hidden xl:inline-flex h-7 items-center gap-1.5 rounded-[5px] px-2 text-[12px] text-[#8E96A4] transition-colors hover:bg-[#161A23] hover:text-[#F3F5F8]"
            title={
              wsConnected
                ? "Live Solana WebSocket Pyth PriceUpdateV2 stream (open Solscan)"
                : "On-chain Devnet Pyth PriceUpdateV2 account (open Solscan)"
            }
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                wsConnected ? "bg-[#2BD47D]" : "bg-[#4C8DFF]"
              }`}
            />
            <span>{activeAsset}/USD</span>
            <span className="font-num font-medium text-[#F3F5F8]">{formattedSpot}</span>
          </a>

          <button
            type="button"
            onClick={onOpenCommandPalette}
            className="hidden sm:inline-flex h-7 items-center gap-1.5 rounded-[5px] border border-[#252C3A] bg-[#0B0D11] px-2 text-[11px] text-[#8E96A4] transition-colors hover:border-[#353F54] hover:text-[#F3F5F8]"
          >
            <Search className="h-3 w-3" aria-hidden="true" />
            <span className="sr-only">Open command palette </span>
            <span className="font-num">⌘K</span>
          </button>

          {safeArbPct != null && safeArbPct > 0.2 && (
            <button
              type="button"
              onClick={onJumpToArb}
              className="hidden lg:inline-flex h-7 items-center rounded-[5px] border border-[#EAB308]/35 bg-[#EAB308]/12 px-2 font-num text-[11px] font-medium text-[#EAB308] transition-colors hover:bg-[#EAB308]/20"
            >
              Arb +{safeArbPct.toFixed(1)}%
            </button>
          )}

          <button
            type="button"
            onClick={onManualRefresh}
            aria-label="Refresh on-chain data"
            className="hidden sm:flex h-7 w-7 items-center justify-center rounded-[5px] text-[#8E96A4] transition-colors hover:bg-[#161A23] hover:text-[#F3F5F8]"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${refreshing ? "animate-spin text-[#4C8DFF]" : ""}`}
              aria-hidden="true"
            />
          </button>

          {/* Unified Wallet & Collateral Pill */}
          <button
            ref={walletTriggerRef}
            type="button"
            data-testid="wallet-collateral-trigger"
            aria-haspopup="dialog"
            aria-expanded={walletModalOpen}
            onClick={() => setWalletModalOpen(true)}
            className="surface-pill inline-flex h-7 items-center gap-1.5 rounded-[5px] px-2 sm:px-2.5 text-[11px] sm:text-[12px]"
          >
            <span className="sr-only">Wallet and collateral: </span>
            {adapterIcon ? (
              <img
                src={adapterIcon}
                alt=""
                className="h-3.5 w-3.5 shrink-0 rounded-[3px] outline outline-1 -outline-offset-1 outline-white/10"
              />
            ) : (
              <span
                className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                  isAdapterActive || wallet.burnerStatus === "ready"
                    ? "bg-[#2BD47D]"
                    : "bg-[#EAB308]"
                }`}
              />
            )}
            <span className="max-w-[92px] truncate font-num font-medium text-[#F3F5F8] sm:max-w-none">
              {walletPrimaryLabel}
            </span>
            {activeShortAddr && wallet.balances && (
              <span className="hidden 2xl:inline border-l border-[#252C3A] pl-2 font-num text-[11px] text-[#8E96A4]">
                {activeShortAddr}
              </span>
            )}
          </button>

          {/* Live Network Telemetry Pill + Origin-Aware Popover */}
          <div className="relative">
            <button
              ref={telemetryTriggerRef}
              type="button"
              data-testid="network-telemetry-trigger"
              aria-haspopup="dialog"
              aria-expanded={telemetryOpen}
              onClick={() => setTelemetryOpen((v) => !v)}
              className="surface-pill inline-flex h-7 items-center gap-1.5 rounded-[5px] px-1.5 sm:px-2 font-num text-[11px] text-[#D6DBE5]"
            >
              <span className="sr-only">Network telemetry: </span>
              <span
                className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                  primaryProviderInfo.degraded
                    ? "bg-[#EAB308]"
                    : wsConnected
                      ? "bg-[#2BD47D]"
                      : "bg-[#4C8DFF]"
                }`}
              />
              <span className="hidden lg:inline text-[#F3F5F8]">
                {primaryProviderInfo.rttMs != null
                  ? `${primaryProviderInfo.label} ${primaryProviderInfo.rttMs}ms`
                  : primaryProviderInfo.label}
              </span>
              <span className="lg:hidden text-[#F3F5F8]">
                {primaryProviderInfo.rttMs != null ? `${primaryProviderInfo.rttMs}ms` : "RPC"}
              </span>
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
        </div>
      </div>

      {/* Mobile Market Switcher + Live Pyth Spot Bar (< 768px) */}
      <nav
        aria-label="Mobile markets"
        onKeyDown={handleHorizontalButtonGroupKeyDown}
        className="flex md:hidden items-center justify-between gap-2 border-t border-[#1D222D] bg-[#0B0D11] px-3 py-1"
      >
        <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto no-scrollbar pr-1">
          {strips.map((strip) => {
            const isActive = activeStrip?.id === strip.id;
            return (
              <button
                key={strip.id}
                type="button"
                aria-current={isActive ? "true" : undefined}
                onClick={() => onSelectStrip(strip.id)}
                className={`relative inline-flex min-h-[28px] items-center rounded-[5px] px-2.5 text-[11.5px] font-medium whitespace-nowrap transition-colors ${
                  isActive
                    ? "bg-[#191F2C] text-[#F3F5F8] after:absolute after:inset-x-2 after:bottom-0 after:h-[2px] after:rounded-full after:bg-[#4C8DFF]"
                    : "text-[#8E96A4] hover:bg-[#141821] hover:text-[#D6DBE5]"
                }`}
              >
                {strip.shortTitle}
              </button>
            );
          })}
        </div>
        <span className="shrink-0 border-l border-[#1D222D] pl-2.5 font-num text-[11.5px] font-medium text-[#F3F5F8]">
          {activeAsset} {formattedSpot}
        </span>
      </nav>

      {/* Kept mounted so Wallet Standard select -> connect useEffect never unmounts mid-handshake */}
      <HeadlessWalletModal
        open={walletModalOpen}
        onClose={() => setWalletModalOpen(false)}
        triggerRef={walletTriggerRef}
      />
    </header>
  );
}
