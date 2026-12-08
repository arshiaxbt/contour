import React, { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, RefreshCw, X } from "lucide-react";
import { PYTH_DEVNET_FEEDS, type SupportedAsset } from "../lib/constants";
import { fmtPrice } from "../lib/number-format";
import type { PythOnChainPrice } from "../lib/pyth-onchain";
import { redactRpcSecrets } from "../lib/rpc-router";
import { CryptoLogo, SocialBrandIcon } from "./CryptoLogo";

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

type ProviderId = "orbitflare" | "helius" | "public" | "custom";

interface ProviderRow {
  id: ProviderId;
  name: string;
  host: string;
  configured: boolean;
  keySource: TelemetryKeySource;
  degraded: boolean;
  latencyMs: number | null;
  isPrimary: boolean;
  isStream: boolean;
}

const PROVIDER_NAMES: Record<ProviderId, string> = {
  orbitflare: "OrbitFlare",
  helius: "Helius",
  public: "Public Solana",
  custom: "Custom RPC",
};

const DEFAULT_HOSTS: Record<ProviderId, string> = {
  orbitflare: "devnet.rpc.orbitflare.com",
  helius: "devnet.helius-rpc.com",
  public: "api.devnet.solana.com",
  custom: "custom",
};

const ASSET_NAMES: Record<SupportedAsset, string> = {
  SOL: "Solana",
  BTC: "Bitcoin",
  ETH: "Ethereum",
};

const FOCUSABLE_SELECTOR =
  'a[href], button:not(:disabled), input:not(:disabled):not([type="hidden"]), select:not(:disabled), textarea:not(:disabled), summary, [tabindex]:not([tabindex="-1"])';

function getFocusableElements(container: HTMLElement | null): HTMLElement[] {
  if (!container) return [];
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => !el.hasAttribute("disabled") && el.getClientRects().length > 0,
  );
}

/** Hostname only, then scrubbed again so no key fragment can reach the DOM. */
function safeHost(endpointOrHost: string | undefined, fallback: string): string {
  const raw = (endpointOrHost ?? "").trim();
  if (!raw) return fallback;
  let host = fallback;
  try {
    host = /^(https?|wss?):\/\//i.test(raw) ? new URL(raw).hostname || fallback : raw.split(/[/?#]/)[0] || fallback;
  } catch {
    host = fallback;
  }
  return redactRpcSecrets(host);
}

function normalizeKeySource(raw: string | undefined, configured: boolean): TelemetryKeySource {
  if (raw === "env" || raw === "override" || raw === "none") return raw;
  return configured ? "env" : "none";
}

function ageLabel(publishTime: number | undefined, nowSec: number): string {
  if (!publishTime || !Number.isFinite(publishTime) || publishTime <= 0) return "waiting";
  const age = Math.max(0, Math.round(nowSec - publishTime));
  if (age < 120) return `${age}s ago`;
  if (age < 7200) return `${Math.floor(age / 60)}m ago`;
  return `${Math.floor(age / 3600)}h ago`;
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
  const autoProbedRef = useRef(false);
  const noticeTimerRef = useRef<number | null>(null);

  const [orbitflareKey, setOrbitflareKey] = useState("");
  const [heliusKey, setHeliusKey] = useState("");
  const [customUrl, setCustomUrl] = useState("");
  const [localProbing, setLocalProbing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
    };
  }, []);

  // Focus capture, initial focus, Tab trap, outside-click & Escape close, focus restoration.
  useEffect(() => {
    if (!open) {
      autoProbedRef.current = false;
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

    const tick = window.setInterval(() => setNowSec(Math.floor(Date.now() / 1000)), 2000);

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
      if (e.key !== "Tab") return;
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
    };

    document.addEventListener("mousedown", onMouseDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearInterval(tick);
      document.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const primaryId = snapshot?.activePrimaryId ?? snapshot?.winnerId ?? "public";
  const streamId = snapshot?.activeWsProviderId;

  const rows = useMemo<ProviderRow[]>(() => {
    const map = snapshot?.providers ?? {};
    const ids: ProviderId[] = ["orbitflare", "helius", "public"];
    if (map.custom?.configured) ids.push("custom");
    return ids.map((id) => {
      const p = map[id];
      const configured = p?.configured ?? id === "public";
      const raw =
        p?.lastLatencyMs ??
        p?.ewmaLatencyMs ??
        p?.lastRttMs ??
        p?.emaRttMs ??
        (primaryId === id ? fallbackLatencyMs : null);
      const latencyMs = raw != null && Number.isFinite(raw) && raw >= 0 ? Math.max(1, Math.round(raw)) : null;
      const health = p?.health ?? (configured ? "healthy" : "unconfigured");
      return {
        id,
        name: PROVIDER_NAMES[id],
        host: safeHost(p?.host ?? p?.maskedEndpoint, DEFAULT_HOSTS[id]),
        configured,
        keySource: normalizeKeySource(p?.keySource, id === "public" ? false : configured),
        degraded: ["lagging", "rate_limited", "degraded", "down"].includes(health),
        latencyMs,
        isPrimary: configured && primaryId === id,
        isStream: configured && streamId === id,
      };
    });
  }, [snapshot, primaryId, streamId, fallbackLatencyMs]);

  useEffect(() => {
    if (!open || autoProbedRef.current || !onRefreshTelemetry || snapshot?.isProbing) return;
    if (rows.some((r) => r.configured && r.latencyMs === null)) {
      autoProbedRef.current = true;
      void onRefreshTelemetry();
    }
  }, [open, onRefreshTelemetry, rows, snapshot?.isProbing]);

  const primary = rows.find((r) => r.isPrimary) ?? rows.find((r) => r.configured) ?? rows[0];
  const bestMs = rows
    .map((r) => (r.configured ? r.latencyMs : null))
    .filter((v): v is number => v != null)
    .reduce<number | null>((min, v) => (min == null || v < min ? v : min), null);
  const slowest = Math.max(120, ...rows.map((r) => r.latencyMs ?? 0));
  const slot =
    snapshot?.bestSlot ??
    snapshot?.activeSlot ??
    Math.max(0, ...(["SOL", "BTC", "ETH"] as const).map((a) => pythPrices[a]?.slot ?? 0));
  const isSlow = Boolean(primary?.degraded) || (bestMs != null && bestMs > 900);
  const status = isSlow ? "Slow" : "Fast";
  const isProbing = Boolean(snapshot?.isProbing) || localProbing;
  const orbit = rows.find((r) => r.id === "orbitflare");
  const helius = rows.find((r) => r.id === "helius");

  const flash = (msg: string) => {
    setNotice(msg);
    if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => {
      setNotice(null);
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

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onUpdateOverrides) return;
    const patch: RpcEndpointOverridesPatch = {};
    if (orbitflareKey.trim()) patch.orbitflareApiKey = orbitflareKey.trim();
    if (heliusKey.trim()) patch.heliusApiKey = heliusKey.trim();
    if (customUrl.trim()) patch.customRpcUrl = customUrl.trim();
    await onUpdateOverrides(patch);
    setOrbitflareKey("");
    setHeliusKey("");
    setCustomUrl("");
    flash("Saved");
  };

  const handleReset = async () => {
    setOrbitflareKey("");
    setHeliusKey("");
    setCustomUrl("");
    if (onResetOverrides) await onResetOverrides();
    else await onUpdateOverrides?.({ orbitflareApiKey: "", heliusApiKey: "", customRpcUrl: "" });
    flash("Back to default");
  };

  if (!open) return null;

  const inputClass =
    "mt-1 h-11 w-full rounded-[14px] border border-[#D5D8D2] bg-white px-3.5 text-[16px] text-[#0E0F0C] placeholder:text-[#555953] focus:border-[#163300] lg:text-[14px]";
  const keyPlaceholder = (src: TelemetryKeySource | undefined, name: string) =>
    src === "env" ? "Default key" : src === "override" ? "Saved" : `${name} key`;

  return (
    <div
      ref={popoverRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby="network-telemetry-title"
      data-testid="network-telemetry-popover"
      style={{ transformOrigin: "top right" }}
      className="surface-floating absolute right-0 top-full z-50 mt-2 max-h-[calc(100dvh-96px)] w-[380px] max-w-[calc(100vw-24px)] overflow-y-auto rounded-[24px] bg-white p-5 text-[#0E0F0C]"
    >
      <div className="flex items-center justify-between">
        <h2
          id="network-telemetry-title"
          className="font-display text-[20px] font-extrabold tracking-[-0.02em] text-[#163300]"
        >
          Solana connection
        </h2>
        <button
          ref={closeBtnRef}
          type="button"
          onClick={onClose}
          aria-label="Close connection details"
          className="grid h-10 w-10 place-items-center rounded-full bg-[#F3F5F1] text-[#163300] transition-colors hover:bg-[#E4E8E1]"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>

      {/* Status hero */}
      <div className="mt-4 flex items-center justify-between rounded-[20px] bg-[#F3F5F1] px-5 py-4">
        <div className="flex items-center gap-3">
          <span
            aria-hidden="true"
            className={`h-3 w-3 rounded-full ${isSlow ? "bg-[#B7791F]" : "bg-[#1F7A34]"}`}
          />
          <span className="font-display text-[28px] font-extrabold leading-none tracking-[-0.03em] text-[#163300]">
            {status}
          </span>
        </div>
        <div className="text-right">
          <div className="font-display text-[20px] font-extrabold text-[#0E0F0C]">
            {bestMs != null ? `${bestMs} ms` : "--"}
          </div>
          <div className="text-[14px] text-[#454745]">
            {slot > 0 ? `Slot ${slot.toLocaleString("en-US")}` : "Devnet"}
          </div>
        </div>
      </div>

      {/* Providers */}
      <div className="mt-4 flex items-center justify-between">
        <h3 className="text-[15px] font-bold text-[#163300]">Servers</h3>
        <button
          type="button"
          disabled={isProbing}
          onClick={() => void handleReprobe()}
          className="inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-[14px] font-semibold text-[#163300] transition-colors hover:bg-[#F3F5F1] disabled:opacity-60"
        >
          <RefreshCw className={`h-4 w-4 ${isProbing ? "motion-safe:animate-spin" : ""}`} aria-hidden="true" />
          {isProbing ? "Checking…" : "Refresh"}
        </button>
      </div>
      <ul className="mt-2 space-y-2">
        {rows.map((r) => {
          const pct = r.latencyMs != null ? Math.max(8, Math.min(100, (r.latencyMs / slowest) * 100)) : 0;
          const role = !r.configured
            ? "Off"
            : r.degraded
              ? "Slow"
              : r.isPrimary
                ? "Active"
                : r.isStream
                  ? "Stream"
                  : "Backup";
          return (
            <li
              key={r.id}
              className={`rounded-[16px] px-4 py-3 ${
                r.isPrimary ? "bg-[#E2F6D5] shadow-[inset_0_0_0_2px_#163300]" : "bg-[#F3F5F1]"
              }`}
            >
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-[15px] font-bold text-[#163300]">
                    {r.id === "helius" ? (
                      <SocialBrandIcon brand="helius" size={18} />
                    ) : r.id === "public" ? (
                      <CryptoLogo asset="SOL" size={18} />
                    ) : (
                      <span
                        aria-hidden="true"
                        className="grid h-[18px] w-[18px] shrink-0 place-items-center rounded-full bg-[#163300] text-[#9FE870]"
                      >
                        <svg width="11" height="11" viewBox="0 0 16 16" fill="none">
                          <path
                            d="M9.2 1.8 3.6 9h4.1l-.9 5.2L12.4 7H8.3l.9-5.2Z"
                            fill="currentColor"
                          />
                        </svg>
                      </span>
                    )}
                    <span className="truncate">{r.name}</span>
                  </div>
                  <div className="truncate text-[14px] text-[#454745]">{role}</div>
                </div>
                <div className="shrink-0 font-display text-[18px] font-extrabold text-[#0E0F0C]">
                  {r.latencyMs != null ? `${r.latencyMs} ms` : r.configured ? (isProbing ? "…" : "Ready") : "--"}
                </div>
              </div>
              {r.latencyMs != null && (
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white">
                  <div
                    className={`h-full rounded-full ${r.isPrimary ? "bg-[#163300]" : "bg-[#868A84]"}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              )}
            </li>
          );
        })}
      </ul>

      {/* Live prices */}
      <div className="mt-4 flex items-center justify-between gap-2">
        <h3 className="text-[15px] font-bold text-[#163300]">Live prices</h3>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#F3F5F1] px-2.5 py-1 text-[14px] font-semibold text-[#163300]">
          <CryptoLogo asset="PYTH" size={18} />
          <span>Pyth {wsConnected ? "live" : "20s"}</span>
        </span>
      </div>
      <ul className="mt-2 divide-y divide-[#D5D8D2] rounded-[16px] bg-[#F3F5F1] px-4">
        {(["SOL", "BTC", "ETH"] as const).map((asset) => {
          const feed = pythPrices[asset];
          return (
            <li key={asset} className="flex items-center justify-between py-2.5">
              <span className="inline-flex items-center gap-2 text-[15px] font-semibold text-[#163300]">
                <CryptoLogo asset={asset} size={20} />
                <span>{ASSET_NAMES[asset]}</span>
              </span>
              <span className="flex items-baseline gap-3">
                <span className="font-display text-[16px] font-extrabold text-[#0E0F0C]">
                  {fmtPrice(feed?.price ?? null, asset)}
                </span>
                <span className="w-[64px] text-right text-[14px] text-[#454745]">
                  {ageLabel(feed?.publishTime, nowSec)}
                </span>
              </span>
            </li>
          );
        })}
      </ul>
      <p className="sr-only">
        Price accounts: {(["SOL", "BTC", "ETH"] as const).map((a) => PYTH_DEVNET_FEEDS[a].symbol).join(", ")}
      </p>

      {/* Custom RPC */}
      <details className="group mt-4 rounded-[16px] bg-[#F3F5F1] px-4 py-1">
        <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between text-[15px] font-bold text-[#163300] [&::-webkit-details-marker]:hidden">
          Custom RPC
          <ChevronDown className="h-4 w-4 transition-transform duration-150 group-open:rotate-180" aria-hidden="true" />
        </summary>
        <form onSubmit={(e) => void handleSave(e)} className="space-y-3 pb-4 pt-1">
          <div>
            <label htmlFor="telemetry-orbitflare-key" className="text-[14px] font-semibold text-[#454745]">
              OrbitFlare key
            </label>
            <input
              id="telemetry-orbitflare-key"
              type="password"
              autoComplete="off"
              spellCheck={false}
              value={orbitflareKey}
              onChange={(e) => setOrbitflareKey(e.target.value)}
              placeholder={keyPlaceholder(orbit?.keySource, "OrbitFlare")}
              className={inputClass}
            />
          </div>
          <div>
            <label htmlFor="telemetry-helius-key" className="text-[14px] font-semibold text-[#454745]">
              Helius key
            </label>
            <input
              id="telemetry-helius-key"
              type="password"
              autoComplete="off"
              spellCheck={false}
              value={heliusKey}
              onChange={(e) => setHeliusKey(e.target.value)}
              placeholder={keyPlaceholder(helius?.keySource, "Helius")}
              className={inputClass}
            />
          </div>
          <div>
            <label htmlFor="telemetry-custom-rpc" className="text-[14px] font-semibold text-[#454745]">
              Custom URL
            </label>
            <input
              id="telemetry-custom-rpc"
              type="url"
              autoComplete="off"
              spellCheck={false}
              value={customUrl}
              onChange={(e) => setCustomUrl(e.target.value)}
              placeholder="https://"
              className={inputClass}
            />
          </div>
          <div className="flex items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={() => void handleReset()}
              className="h-10 rounded-full px-4 text-[14px] font-semibold text-[#163300] hover:bg-white"
            >
              Reset
            </button>
            <span aria-live="polite" className="text-[14px] font-semibold text-[#054D28]">
              {notice}
            </span>
            <button type="submit" className="wise-cta h-10 px-5 text-[15px]">
              Save
            </button>
          </div>
        </form>
      </details>
    </div>
  );
}
