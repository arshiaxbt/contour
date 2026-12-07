import React, { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ExternalLink, RefreshCw, RotateCcw, X } from "lucide-react";
import {
  DEVNET_PROGRAM_ID,
  PYTH_DEVNET_FEEDS,
  shortenAddr,
  solscanAccount,
  type SupportedAsset,
} from "../lib/constants";
import { fmtPrice } from "../lib/number-format";
import type { PythOnChainPrice } from "../lib/pyth-onchain";

export type TelemetryKeySource = "env" | "override" | "none";

export interface TelemetryProviderView {
  id?: string;
  label?: string;
  maskedEndpoint?: string;
  host?: string;
  configured?: boolean;
  keySource?: TelemetryKeySource | string;
  health?: string;
  lastLatencyMs?: number | null;
  ewmaLatencyMs?: number | null;
  lastRttMs?: number | null;
  emaRttMs?: number | null;
  lastSlot?: number | null;
  slotLag?: number | null;
  hedgedWins?: number;
  winCount?: number;
  totalRequests?: number;
  consecutiveFailures?: number;
  errorCount?: number;
  lastError?: string | null;
}

export interface TelemetrySnapshotLike {
  mode?: string;
  preferredProvider?: string;
  activePrimaryId?: string;
  winnerId?: string;
  activeSecondaryId?: string | null;
  activeWsProviderId?: string;
  bestSlot?: number | null;
  activeSlot?: number | null;
  hedgeDelayMs?: number;
  lastProbeAt?: number | null;
  isProbing?: boolean;
  providers?: Partial<Record<string, TelemetryProviderView>>;
}

export interface RpcEndpointOverridesPatch {
  orbitflareApiKey?: string;
  heliusApiKey?: string;
  customRpcUrl?: string;
}

export interface NetworkTelemetryPopoverProps {
  open: boolean;
  onClose: () => void;
  triggerRef?: React.RefObject<HTMLElement | null>;
  snapshot?: TelemetrySnapshotLike | null;
  pythPrices: Record<SupportedAsset, PythOnChainPrice | null>;
  wsConnected: boolean;
  fallbackLatencyMs?: number | null;
  onRefreshTelemetry?: () => void | Promise<unknown>;
  onUpdateOverrides?: (patch: RpcEndpointOverridesPatch) => void | Promise<unknown>;
  onResetOverrides?: () => void | Promise<unknown>;
}

interface NormalizedProviderRow {
  id: "orbitflare" | "helius" | "public" | "custom";
  displayLabel: string;
  hostLabel: string;
  configured: boolean;
  keySource: TelemetryKeySource;
  health: string;
  latencyMs: number | null;
  slot: number | null;
  slotLag: number;
  wins: number;
  isPrimary: boolean;
  isWsActive: boolean;
}

const DEFAULT_HOSTS: Record<"orbitflare" | "helius" | "public" | "custom", string> = {
  orbitflare: "devnet.rpc.orbitflare.com",
  helius: "devnet.helius-rpc.com",
  public: "api.devnet.solana.com",
  custom: "custom-rpc",
};

const FOCUSABLE_SELECTOR =
  'a[href], button:not(:disabled), input:not(:disabled):not([type="hidden"]), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

function getFocusableElements(container: HTMLElement | null): HTMLElement[] {
  if (!container) return [];
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) =>
      !el.hasAttribute("disabled") &&
      el.getAttribute("aria-hidden") !== "true" &&
      (el.offsetWidth > 0 || el.offsetHeight > 0 || el.getClientRects().length > 0),
  );
}

function sanitizeHostOnly(endpointOrHost: string | undefined, fallback: string): string {
  if (!endpointOrHost) return fallback;
  const trimmed = endpointOrHost.trim();
  if (!trimmed) return fallback;
  try {
    if (/^https?:\/\//i.test(trimmed) || /^wss?:\/\//i.test(trimmed)) {
      const parsed = new URL(trimmed);
      return parsed.hostname || fallback;
    }
    return trimmed.split(/[/?#]/)[0] || fallback;
  } catch {
    return fallback;
  }
}

function normalizeKeySource(raw: string | undefined, configured: boolean): TelemetryKeySource {
  if (raw === "env" || raw === "override" || raw === "none") return raw;
  return configured ? "env" : "none";
}

function formatAgeSec(publishTime: number | undefined, nowSec: number): string {
  if (!publishTime || !Number.isFinite(publishTime) || publishTime <= 0) return "--";
  const age = Math.max(0, Math.round(nowSec - publishTime));
  if (age < 120) return `${age}s`;
  if (age < 7200) return `${Math.floor(age / 60)}m`;
  return `${Math.floor(age / 3600)}h`;
}

export function NetworkTelemetryPopover({
  open,
  onClose,
  triggerRef,
  snapshot,
  pythPrices,
  wsConnected,
  fallbackLatencyMs = null,
  onRefreshTelemetry,
  onUpdateOverrides,
  onResetOverrides,
}: NetworkTelemetryPopoverProps) {
  const popoverRef = useRef<HTMLDivElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const triggerRefLatest = useRef(triggerRef);
  triggerRefLatest.current = triggerRef;

  const [overridesOpen, setOverridesOpen] = useState(false);
  const [orbitflareKeyInput, setOrbitflareKeyInput] = useState("");
  const [heliusKeyInput, setHeliusKeyInput] = useState("");
  const [customUrlInput, setCustomUrlInput] = useState("");
  const [localProbing, setLocalProbing] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));
  const noticeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
    };
  }, []);

  // Deterministic focus capture, initial focus placement, Tab/Shift+Tab trap, outside-click & Escape dismiss, and focus restoration.
  // Depends strictly on [open] so live Pyth WebSocket ticks never reset user focus inside the popover.
  useEffect(() => {
    if (!open) {
      if (wasOpenRef.current) {
        wasOpenRef.current = false;
        const target = triggerRefLatest.current?.current ?? previousFocusRef.current;
        target?.focus({ preventScroll: true });
      }
      return;
    }

    wasOpenRef.current = true;
    previousFocusRef.current =
      triggerRefLatest.current?.current ??
      (document.activeElement instanceof HTMLElement ? document.activeElement : null);

    setNowSec(Math.floor(Date.now() / 1000));
    closeBtnRef.current?.focus({ preventScroll: true });

    const tickId = window.setInterval(() => {
      setNowSec(Math.floor(Date.now() / 1000));
    }, 2000);

    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (popoverRef.current?.contains(target)) return;
      if (triggerRefLatest.current?.current?.contains(target)) return;
      onCloseRef.current();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onCloseRef.current();
        return;
      }

      if (e.key === "Tab") {
        const focusables = getFocusableElements(popoverRef.current);
        if (focusables.length === 0) {
          e.preventDefault();
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement as HTMLElement | null;
        const inside = Boolean(active && popoverRef.current?.contains(active));

        if (e.shiftKey) {
          if (!inside || active === first) {
            e.preventDefault();
            last.focus({ preventScroll: true });
          }
        } else if (!inside || active === last) {
          e.preventDefault();
          first.focus({ preventScroll: true });
        }
      }
    };

    document.addEventListener("mousedown", onMouseDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearInterval(tickId);
      document.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const activePrimaryId = snapshot?.activePrimaryId ?? snapshot?.winnerId ?? "public";
  const activeWsProviderId = snapshot?.activeWsProviderId;
  const autoProbedOnOpenRef = useRef(false);

  const providerRows = useMemo<NormalizedProviderRow[]>(() => {
    const map = snapshot?.providers ?? {};
    const orderedIds: Array<{
      id: "orbitflare" | "helius" | "public" | "custom";
      title: string;
    }> = [
      { id: "orbitflare", title: "OrbitFlare Developer" },
      { id: "helius", title: "Helius Developer" },
      { id: "public", title: "Public Devnet" },
    ];
    if (map.custom?.configured) {
      orderedIds.push({ id: "custom", title: "Custom Devnet RPC" });
    }

    return orderedIds.map(({ id, title }) => {
      const raw = map[id];
      const configured = raw?.configured ?? id === "public";
      const keySource = normalizeKeySource(
        raw?.keySource,
        id === "public" ? false : configured,
      );
      const rawRtt =
        raw?.lastLatencyMs != null
          ? raw.lastLatencyMs
          : raw?.ewmaLatencyMs != null
            ? raw.ewmaLatencyMs
            : raw?.lastRttMs != null
              ? raw.lastRttMs
              : raw?.emaRttMs != null
                ? raw.emaRttMs
                : activePrimaryId === id
                  ? fallbackLatencyMs
                  : null;
      const latencyMs =
        rawRtt != null && Number.isFinite(rawRtt) && rawRtt >= 0
          ? Math.max(1, Math.round(rawRtt))
          : null;

      return {
        id,
        displayLabel: title,
        hostLabel: sanitizeHostOnly(raw?.host ?? raw?.maskedEndpoint, DEFAULT_HOSTS[id]),
        configured,
        keySource,
        health: raw?.health ?? (configured ? "healthy" : "unconfigured"),
        latencyMs,
        slot: raw?.lastSlot ?? null,
        slotLag: Math.max(0, Math.round(raw?.slotLag ?? 0)),
        wins: Math.max(0, Math.round(raw?.hedgedWins ?? raw?.winCount ?? 0)),
        isPrimary: configured && activePrimaryId === id,
        isWsActive: configured && activeWsProviderId === id,
      };
    });
  }, [snapshot, activePrimaryId, activeWsProviderId, fallbackLatencyMs]);

  useEffect(() => {
    if (!open) {
      autoProbedOnOpenRef.current = false;
      return;
    }
    if (autoProbedOnOpenRef.current || !onRefreshTelemetry || snapshot?.isProbing) return;
    const missingConfiguredSample = providerRows.some(
      (r) => r.configured && r.latencyMs === null,
    );
    if (missingConfiguredSample) {
      autoProbedOnOpenRef.current = true;
      void onRefreshTelemetry();
    }
  }, [open, onRefreshTelemetry, providerRows, snapshot?.isProbing]);

  const highestPythSlot = useMemo(() => {
    const slots = (["SOL", "BTC", "ETH"] as const)
      .map((a) => pythPrices[a]?.slot ?? 0)
      .filter((s) => s > 0);
    return slots.length > 0 ? Math.max(...slots) : null;
  }, [pythPrices]);

  const confirmedSlot =
    snapshot?.bestSlot ??
    snapshot?.activeSlot ??
    providerRows.find((r) => r.isPrimary)?.slot ??
    highestPythSlot;

  const maxHealthyLag = useMemo(() => {
    const activeRow = providerRows.find((r) => r.isPrimary);
    return activeRow?.slotLag ?? 0;
  }, [providerRows]);

  const maxObservedLatency = useMemo(() => {
    const vals = providerRows
      .map((r) => r.latencyMs ?? 0)
      .filter((v) => v > 0);
    return vals.length > 0 ? Math.max(...vals, 120) : 200;
  }, [providerRows]);

  const orbitflareRow = providerRows.find((r) => r.id === "orbitflare");
  const heliusRow = providerRows.find((r) => r.id === "helius");
  const customConfigured = Boolean(snapshot?.providers?.custom?.configured);

  const showNotice = (msg: string) => {
    setSavedNotice(msg);
    if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => {
      setSavedNotice(null);
      noticeTimerRef.current = null;
    }, 2200);
  };

  const handleReprobe = async () => {
    if (!onRefreshTelemetry || localProbing) return;
    setLocalProbing(true);
    try {
      await onRefreshTelemetry();
    } finally {
      setLocalProbing(false);
    }
  };

  const handleApplyOverrides = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onUpdateOverrides) return;
    const patch: RpcEndpointOverridesPatch = {};
    if (orbitflareKeyInput.trim()) patch.orbitflareApiKey = orbitflareKeyInput.trim();
    if (heliusKeyInput.trim()) patch.heliusApiKey = heliusKeyInput.trim();
    if (customUrlInput.trim()) patch.customRpcUrl = customUrlInput.trim();
    await onUpdateOverrides(patch);
    setOrbitflareKeyInput("");
    setHeliusKeyInput("");
    setCustomUrlInput("");
    showNotice("Overrides applied");
  };

  const handleReset = async () => {
    setOrbitflareKeyInput("");
    setHeliusKeyInput("");
    setCustomUrlInput("");
    if (onResetOverrides) {
      await onResetOverrides();
    } else if (onUpdateOverrides) {
      await onUpdateOverrides({
        orbitflareApiKey: "",
        heliusApiKey: "",
        customRpcUrl: "",
      });
    }
    showNotice("Reverted to default routing");
  };

  if (!open) return null;

  const isProbing = Boolean(snapshot?.isProbing) || localProbing;
  const wsProviderName =
    snapshot?.activeWsProviderId === "orbitflare"
      ? "OrbitFlare WSS"
      : snapshot?.activeWsProviderId === "helius"
        ? "Helius WSS"
        : "Solana WSS";

  return (
    <div
      ref={popoverRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby="network-telemetry-title"
      data-testid="network-telemetry-popover"
      style={{ transformOrigin: "top right" }}
      className="surface-floating absolute right-0 top-full z-50 mt-1.5 w-[388px] max-w-[calc(100vw-24px)] rounded-[8px] p-3.5 text-[#F3F5F8]"
    >
      {/* Header: Title + Confirmed Slot, Sync Badge & Close Button */}
      <div className="flex items-center justify-between gap-2 border-b border-[#1D222D] pb-2.5">
        <div>
          <h2
            id="network-telemetry-title"
            className="text-[13px] font-semibold tracking-[-0.01em] text-[#F3F5F8]"
          >
            Network and oracle telemetry
          </h2>
          <div className="mt-0.5 font-num text-[11px] text-[#8E96A4]">
            {confirmedSlot
              ? `Slot #${confirmedSlot.toLocaleString("en-US")}`
              : "Solana Devnet confirmed"}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <span
            className={`inline-flex items-center gap-1.5 rounded-[4px] border px-2 py-0.5 font-num text-[10.5px] font-medium ${
              maxHealthyLag <= 15
                ? "border-[#2BD47D]/35 bg-[#2BD47D]/12 text-[#2BD47D]"
                : "border-[#EAB308]/35 bg-[#EAB308]/12 text-[#EAB308]"
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                maxHealthyLag <= 15 ? "bg-[#2BD47D]" : "bg-[#EAB308]"
              }`}
            />
            {maxHealthyLag <= 15 ? "In sync" : `Lag +${maxHealthyLag}`}
          </span>

          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="Close network telemetry"
            className="flex h-7 w-7 items-center justify-center rounded-[5px] text-[#8E96A4] transition-colors hover:bg-[#161A23] hover:text-[#F3F5F8]"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Dual-RPC Provider Latency & Failover Matrix */}
      <div className="mt-2.5 space-y-1.5">
        {providerRows.map((row) => {
          const effectiveRtt =
            row.latencyMs ??
            (row.configured && row.id === "public" && fallbackLatencyMs != null
              ? Math.max(1, Math.round(fallbackLatencyMs))
              : null);
          const barPct =
            effectiveRtt != null
              ? Math.max(10, Math.min(100, Math.round((effectiveRtt / maxObservedLatency) * 100)))
              : 0;
          const isDegraded =
            row.health === "lagging" ||
            row.health === "rate_limited" ||
            row.health === "degraded" ||
            row.health === "down";
          const statusBadge = row.isPrimary
            ? "Primary"
            : row.configured
              ? isDegraded
                ? "Degraded"
                : row.isWsActive
                  ? "WSS stream"
                  : row.id === "orbitflare"
                    ? "WSS hedged"
                    : "Hedged"
              : "No key";

          const secondaryRightText =
            row.slot != null && row.wins > 0
              ? `Slot #${row.slot.toLocaleString("en-US")} (${row.wins}w)`
              : row.slot != null
                ? `Slot #${row.slot.toLocaleString("en-US")}`
                : row.wins > 0
                  ? `${row.wins} ${row.wins === 1 ? "win" : "wins"}`
                  : row.id === "orbitflare" && row.configured
                    ? "WSS hedged"
                    : null;

          return (
            <div
              key={row.id}
              className={`rounded-[6px] border px-2.5 py-2 ${
                row.isPrimary
                  ? "border-[#2BD47D]/35 bg-[#2BD47D]/[0.06]"
                  : "border-[#1D222D] bg-[#0B0D11]"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-[11.5px] font-medium text-[#F3F5F8]">
                      {row.displayLabel}
                    </span>
                    <span
                      className={`rounded-[3px] px-1.5 py-0.2 font-num text-[10px] font-medium ${
                        row.isPrimary || (!isDegraded && row.isWsActive)
                          ? "bg-[#2BD47D]/18 text-[#2BD47D]"
                          : row.configured
                            ? "bg-[#4C8DFF]/15 text-[#9BC0FF]"
                            : "bg-[#161A23] text-[#8E96A4]"
                      }`}
                    >
                      {statusBadge}
                    </span>
                  </div>
                  <div className="mt-0.5 truncate font-num text-[10.5px] text-[#8E96A4]">
                    {row.hostLabel}
                    {row.keySource === "env"
                      ? " (env)"
                      : row.keySource === "override"
                        ? " (override)"
                        : ""}
                  </div>
                </div>

                <div className="shrink-0 text-right">
                  <div
                    className={`font-num text-[12px] font-semibold ${
                      row.isPrimary
                        ? "text-[#2BD47D]"
                        : effectiveRtt != null
                          ? "text-[#F3F5F8]"
                          : "text-[#8E96A4]"
                    }`}
                  >
                    {effectiveRtt != null
                      ? `${effectiveRtt}ms`
                      : row.configured
                        ? isProbing
                          ? "Probing…"
                          : "WSS ready"
                        : "Unconfigured"}
                  </div>
                  {secondaryRightText && (
                    <div className="font-num text-[10px] text-[#8E96A4]">
                      {secondaryRightText}
                    </div>
                  )}
                </div>
              </div>

              {effectiveRtt != null && (
                <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-[#161A23]">
                  <div
                    className={`h-full rounded-full ${
                      row.isPrimary || row.isWsActive ? "bg-[#2BD47D]" : "bg-[#4C8DFF]"
                    }`}
                    style={{ width: `${barPct}%` }}
                  />
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* WebSocket Stream & On-Chain Pyth PriceUpdateV2 Oracles */}
      <div className="mt-2.5 border-t border-[#1D222D] pt-2.5">
        <div className="flex items-center justify-between text-[11.5px]">
          <span className="text-[#8E96A4]">WebSocket stream</span>
          <span
            className={`inline-flex items-center gap-1.5 font-num font-medium ${
              wsConnected ? "text-[#2BD47D]" : "text-[#9BC0FF]"
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                wsConnected ? "bg-[#2BD47D]" : "bg-[#4C8DFF]"
              }`}
            />
            {wsConnected ? `Streaming (${wsProviderName})` : "HTTP batch polling (20s)"}
          </span>
        </div>

        <div className="mt-2 flex items-center justify-between">
          <h3 className="text-[11px] font-medium text-[#8E96A4]">
            Pyth PriceUpdateV2 oracles
          </h3>
          <a
            href={solscanAccount(DEVNET_PROGRAM_ID)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[26px] items-center gap-1 rounded-[4px] px-1.5 font-num text-[10.5px] text-[#4C8DFF] hover:underline"
          >
            pm-AMM {shortenAddr(DEVNET_PROGRAM_ID.toBase58(), 4)}
            <ExternalLink className="h-2.5 w-2.5" aria-hidden="true" />
          </a>
        </div>

        <div className="mt-1 divide-y divide-[#1D222D] rounded-[6px] border border-[#1D222D] bg-[#0B0D11]">
          {(["SOL", "BTC", "ETH"] as const).map((asset) => {
            const feed = pythPrices[asset];
            const cfg = PYTH_DEVNET_FEEDS[asset];
            const ageLabel = formatAgeSec(feed?.publishTime, nowSec);
            return (
              <div
                key={asset}
                className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-[11px]"
              >
                <a
                  href={solscanAccount(cfg.account)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[26px] items-center gap-1 font-medium text-[#D6DBE5] transition-colors hover:text-[#4C8DFF]"
                >
                  <span>{cfg.symbol}</span>
                  <ExternalLink className="h-2.5 w-2.5 text-[#8E96A4]" aria-hidden="true" />
                </a>

                <div className="flex items-center gap-2 font-num">
                  <span className="font-medium text-[#F3F5F8]">
                    {fmtPrice(feed?.price ?? null, asset)}
                  </span>
                  {feed?.slot ? (
                    <span className="text-[10.5px] text-[#8E96A4]">
                      #{feed.slot.toLocaleString("en-US")}
                    </span>
                  ) : null}
                  <span className="text-[10.5px] text-[#8E96A4]">
                    {ageLabel === "--" ? "awaiting" : `${ageLabel} age`}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Action Strip & Collapsible Key-Safe Runtime Overrides */}
      <div className="mt-2.5 border-t border-[#1D222D] pt-2.5">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setOverridesOpen((v) => !v)}
            aria-expanded={overridesOpen}
            className="inline-flex min-h-[28px] items-center gap-1 rounded-[5px] px-2 text-[11.5px] font-medium text-[#D6DBE5] transition-colors hover:bg-[#161A23] hover:text-[#F3F5F8]"
          >
            <span>Runtime RPC overrides</span>
            <ChevronDown
              className={`h-3.5 w-3.5 text-[#8E96A4] transition-transform ${
                overridesOpen ? "rotate-180" : ""
              }`}
              aria-hidden="true"
            />
          </button>

          <button
            type="button"
            disabled={isProbing}
            onClick={() => void handleReprobe()}
            className="surface-pill inline-flex min-h-[28px] items-center gap-1.5 rounded-[5px] px-2.5 text-[11px] font-medium text-[#F3F5F8] disabled:opacity-60"
          >
            <RefreshCw
              className={`h-3 w-3 ${isProbing ? "animate-spin text-[#4C8DFF]" : "text-[#8E96A4]"}`}
              aria-hidden="true"
            />
            <span>{isProbing ? "Probing…" : "Re-probe"}</span>
          </button>
        </div>

        {savedNotice && (
          <p role="status" className="mt-1.5 px-2 text-[11px] text-[#2BD47D]">
            {savedNotice}
          </p>
        )}

        {overridesOpen && (
          <form onSubmit={(e) => void handleApplyOverrides(e)} className="mt-2.5 space-y-2">
            <div>
              <label
                htmlFor="telemetry-orbitflare-key"
                className="block text-[11px] font-medium text-[#8E96A4]"
              >
                OrbitFlare API key
              </label>
              <input
                id="telemetry-orbitflare-key"
                type="password"
                autoComplete="off"
                spellCheck={false}
                value={orbitflareKeyInput}
                onChange={(e) => setOrbitflareKeyInput(e.target.value)}
                placeholder={
                  orbitflareRow?.keySource === "env"
                    ? "Configured via environment"
                    : orbitflareRow?.keySource === "override"
                      ? "Override active (enter to replace)"
                      : "Enter OrbitFlare Devnet key"
                }
                className="mt-1 min-h-[32px] w-full rounded-[5px] border border-[#252C3A] bg-[#0B0D11] px-2.5 py-1 font-num text-[16px] text-[#F3F5F8] placeholder:text-[#8E96A4] lg:text-[11.5px]"
              />
            </div>

            <div>
              <label
                htmlFor="telemetry-helius-key"
                className="block text-[11px] font-medium text-[#8E96A4]"
              >
                Helius API key
              </label>
              <input
                id="telemetry-helius-key"
                type="password"
                autoComplete="off"
                spellCheck={false}
                value={heliusKeyInput}
                onChange={(e) => setHeliusKeyInput(e.target.value)}
                placeholder={
                  heliusRow?.keySource === "env"
                    ? "Configured via environment"
                    : heliusRow?.keySource === "override"
                      ? "Override active (enter to replace)"
                      : "Enter Helius Devnet key"
                }
                className="mt-1 min-h-[32px] w-full rounded-[5px] border border-[#252C3A] bg-[#0B0D11] px-2.5 py-1 font-num text-[16px] text-[#F3F5F8] placeholder:text-[#8E96A4] lg:text-[11.5px]"
              />
            </div>

            <div>
              <label
                htmlFor="telemetry-custom-rpc"
                className="block text-[11px] font-medium text-[#8E96A4]"
              >
                Custom Devnet RPC URL
              </label>
              <input
                id="telemetry-custom-rpc"
                type="url"
                autoComplete="off"
                spellCheck={false}
                value={customUrlInput}
                onChange={(e) => setCustomUrlInput(e.target.value)}
                placeholder={
                  customConfigured
                    ? "Custom endpoint active (enter to replace)"
                    : "https://api.devnet.solana.com"
                }
                className="mt-1 min-h-[32px] w-full rounded-[5px] border border-[#252C3A] bg-[#0B0D11] px-2.5 py-1 font-num text-[16px] text-[#F3F5F8] placeholder:text-[#8E96A4] lg:text-[11.5px]"
              />
            </div>

            <div className="flex items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={() => void handleReset()}
                className="inline-flex min-h-[30px] items-center gap-1 rounded-[5px] border border-[#252C3A] bg-[#161A23] px-2.5 text-[11.5px] font-medium text-[#D6DBE5] transition-colors hover:bg-[#1C212D]"
              >
                <RotateCcw className="h-3 w-3" aria-hidden="true" />
                <span>Reset</span>
              </button>

              <button
                type="submit"
                className="min-h-[30px] rounded-[5px] bg-[#F3F5F8] px-3 text-[11.5px] font-semibold text-[#0B0D11] transition-colors hover:bg-white"
              >
                Save overrides
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
