import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { WalletReadyState, type WalletName } from "@solana/wallet-adapter-base";
import { useWallet, type Wallet as AdapterWalletEntry } from "@solana/wallet-adapter-react";
import { Check, ChevronDown, Copy, ExternalLink, LogOut, Monitor, Moon, Sun, X } from "lucide-react";
import { useTheme, type ThemePreference } from "../context/ThemeContext";
import { useUnifiedWallet } from "../context/WalletContext";
import { DEVNET_USDC_MINT, shortenAddr, solscanAccount } from "../lib/constants";
import { clampNegZero } from "../lib/number-format";
import { CryptoLogo } from "./CryptoLogo";

export interface HeadlessWalletModalProps {
  open: boolean;
  onClose: () => void;
  triggerRef?: React.RefObject<HTMLElement | null>;
  initialSection?: "demo" | "browser";
}

type ModalSection = "demo" | "browser";

const WALLET_THEME_OPTIONS: ReadonlyArray<{
  id: ThemePreference;
  label: string;
  Icon: typeof Sun;
}> = [
  { id: "light", label: "Light", Icon: Sun },
  { id: "dark", label: "Dark", Icon: Moon },
  { id: "system", label: "System", Icon: Monitor },
];

const FUNDED_DEMO_PUBKEY = "HqaBodJpCgBEAUAZngpsZiBHfa3q5ZfXfL5HypdHmMfR";

const FALLBACK_WALLET_LINKS: ReadonlyArray<{ name: string; url: string }> = [
  { name: "Phantom", url: "https://phantom.app/download" },
  { name: "Solflare", url: "https://solflare.com/download" },
];

const FOCUSABLE_SELECTOR =
  'a[href], button:not(:disabled), input:not(:disabled):not([type="hidden"]), select:not(:disabled), textarea:not(:disabled), summary, [tabindex]:not([tabindex="-1"])';

function getFocusableElements(container: HTMLElement | null): HTMLElement[] {
  if (!container) return [];
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter((el) => {
    if (el.hasAttribute("disabled") || el.tabIndex < 0) return false;
    if (el.closest('[aria-hidden="true"], [inert]')) return false;
    const closedDetails = el.closest("details:not([open])");
    if (closedDetails && el.tagName !== "SUMMARY") return false;
    return el.getClientRects().length > 0;
  });
}

function isSafeIconUrl(icon: unknown): icon is string {
  return (
    typeof icon === "string" &&
    (icon.startsWith("data:image/") || icon.startsWith("https://"))
  );
}

function fmtDollars(val: number | null | undefined, decimals = 0): string {
  if (val == null || !Number.isFinite(val)) return "--";
  const clean = Math.max(0, clampNegZero(val));
  return `$${clean.toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

export function HeadlessWalletModal({
  open,
  onClose,
  triggerRef,
  initialSection,
}: HeadlessWalletModalProps) {
  const unified = useUnifiedWallet();
  const { themePreference, setThemePreference } = useTheme();
  const { wallets, wallet, select, connect, disconnect, connected, connecting } = useWallet();

  const [section, setSection] = useState<ModalSection>(() =>
    initialSection ?? (unified.mode === "adapter" && connected ? "browser" : "demo"),
  );
  const [copiedKey, setCopiedKey] = useState(false);
  const [faucetStatus, setFaucetStatus] = useState<string | null>(null);
  const [faucetPending, setFaucetPending] = useState(false);
  const [connectingTarget, setConnectingTarget] = useState<string | null>(null);
  const [connectError, setConnectError] = useState<string | null>(null);

  const dialogRef = useRef<HTMLDivElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const demoTabRef = useRef<HTMLButtonElement>(null);
  const browserTabRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const triggerRefLatest = useRef(triggerRef);
  triggerRefLatest.current = triggerRef;

  const pendingWalletNameRef = useRef<WalletName | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const faucetTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      if (faucetTimerRef.current !== null) window.clearTimeout(faucetTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (open && initialSection) {
      setSection(initialSection);
    }
  }, [open, initialSection]);

  // Focus capture, initial focus, cyclic Tab trap, Escape close, and focus restoration.
  // Depends only on [open] so live balance/price re-renders never steal focus.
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
    setConnectError(null);
    closeBtnRef.current?.focus({ preventScroll: true });

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (e.key !== "Tab") return;
      const focusables = getFocusableElements(dialogRef.current);
      if (focusables.length === 0) {
        e.preventDefault();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement as HTMLElement | null;
      const inside = Boolean(active && dialogRef.current?.contains(active));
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

    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open]);

  // Race-free Wallet Standard connect when autoConnect={false}: wait until the
  // provider commits the selected adapter before calling connect().
  useEffect(() => {
    const target = pendingWalletNameRef.current;
    if (!target || wallet?.adapter.name !== target) return;

    if (connected) {
      pendingWalletNameRef.current = null;
      setConnectingTarget(null);
      unified.setMode("adapter");
      onClose();
      return;
    }
    if (connecting) return;

    pendingWalletNameRef.current = null;
    connect()
      .then(() => {
        setConnectingTarget(null);
        unified.setMode("adapter");
        onClose();
      })
      .catch((err: unknown) => {
        setConnectingTarget(null);
        setConnectError(err instanceof Error && err.message ? err.message : "Connection declined");
      });
  }, [wallet, connected, connecting, connect, unified, onClose]);

  const orderedWallets = useMemo<AdapterWalletEntry[]>(() => {
    const rank = (state: WalletReadyState) => {
      if (state === WalletReadyState.Installed) return 0;
      if (state === WalletReadyState.Loadable) return 1;
      if (state === WalletReadyState.NotDetected) return 2;
      return 3;
    };
    return wallets
      .filter((w) => w.readyState !== WalletReadyState.Unsupported)
      .slice()
      .sort((a, b) => rank(a.readyState) - rank(b.readyState));
  }, [wallets]);

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, current: ModalSection) => {
    let next: ModalSection | null = null;
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") next = current === "demo" ? "browser" : "demo";
    else if (e.key === "Home") next = "demo";
    else if (e.key === "End") next = "browser";
    if (!next) return;
    e.preventDefault();
    setSection(next);
    (next === "demo" ? demoTabRef.current : browserTabRef.current)?.focus({ preventScroll: true });
  };

  const handleWalletClick = (entry: AdapterWalletEntry) => {
    setConnectError(null);
    if (entry.readyState === WalletReadyState.NotDetected) {
      if (entry.adapter.url) window.open(entry.adapter.url, "_blank", "noopener,noreferrer");
      return;
    }

    const targetName = entry.adapter.name;
    if (wallet?.adapter.name === targetName) {
      if (connected) {
        unified.setMode("adapter");
        onClose();
        return;
      }
      if (!connecting) {
        setConnectingTarget(targetName);
        connect()
          .then(() => {
            setConnectingTarget(null);
            unified.setMode("adapter");
            onClose();
          })
          .catch((err: unknown) => {
            setConnectingTarget(null);
            setConnectError(err instanceof Error && err.message ? err.message : "Connection declined");
          });
      }
      return;
    }

    setConnectingTarget(targetName);
    pendingWalletNameRef.current = targetName;
    select(targetName);
  };

  const handleCopyKey = () => {
    const key = unified.exportBurnerKey();
    if (!key) return;
    navigator.clipboard?.writeText(key).catch(() => {});
    setCopiedKey(true);
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedKey(false);
      copyTimerRef.current = null;
    }, 1800);
  };

  const handleFaucet = async () => {
    if (faucetPending) return;
    setFaucetPending(true);
    setFaucetStatus("Sending…");
    try {
      const res = await unified.requestFaucetTopup();
      setFaucetStatus(res.funded ? "+$1,000 added" : "Try again later");
    } catch {
      setFaucetStatus("Try again later");
    } finally {
      setFaucetPending(false);
      if (faucetTimerRef.current !== null) window.clearTimeout(faucetTimerRef.current);
      faucetTimerRef.current = window.setTimeout(() => {
        setFaucetStatus(null);
        faucetTimerRef.current = null;
      }, 3200);
    }
  };

  if (!open || typeof document === "undefined") return null;

  const activePubkeyStr = unified.publicKey?.toBase58() ?? null;
  const burnerPubkeyStr = unified.burnerPubkey?.toBase58() ?? null;
  const isDemoActive = unified.mode === "burner" && burnerPubkeyStr === FUNDED_DEMO_PUBKEY;
  const mainActive = unified.activeCollateralSymbol !== "mUSDC";
  const canToggleMain = Boolean(unified.cusdcMint);

  const tabClass = (active: boolean) =>
    `relative h-10 rounded-full px-4 text-[15px] transition-colors duration-150 ${
      active
        ? "bg-white font-bold text-[#163300] shadow-[0_1px_3px_rgba(22,51,0,0.12)]"
        : "font-semibold text-[#454745] hover:text-[#163300]"
    }`;

  return createPortal(
    <div
      className="dialog-backdrop fixed inset-0 z-50 flex items-center justify-center bg-[#0E0F0C]/40 p-4 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="headless-wallet-modal-title"
        data-testid="headless-wallet-modal"
        className="surface-floating max-h-[calc(100dvh-32px)] w-full max-w-[440px] overflow-y-auto rounded-[24px] bg-white p-6 text-[#0E0F0C]"
      >
        <div className="flex items-center justify-between">
          <h2
            id="headless-wallet-modal-title"
            className="font-display text-[22px] font-extrabold tracking-[-0.02em] text-[#163300]"
          >
            Your wallet
          </h2>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="Close wallet"
            className="grid h-10 w-10 place-items-center rounded-full bg-[#F3F5F1] text-[#163300] transition-colors hover:bg-[#E4E8E1]"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {/* Balance */}
        <div className="mt-5 rounded-[20px] bg-[#F3F5F1] p-5">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-2 text-[14px] font-semibold text-[#454745]">
              <CryptoLogo asset="USDC" size={20} />
              <span>Balance</span>
            </span>
            {activePubkeyStr && (
              <a
                href={solscanAccount(activePubkeyStr)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[28px] items-center gap-1 rounded-full px-2 text-[14px] font-semibold text-[#163300] hover:underline"
              >
                {shortenAddr(activePubkeyStr, 4)}
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="sr-only">(opens Solscan)</span>
              </a>
            )}
          </div>
          <div className="mt-1 font-display text-[40px] font-extrabold leading-none tracking-[-0.03em] text-[#0E0F0C]">
            {fmtDollars(unified.balances?.usdc)}
          </div>

          <div
            className="mt-4 grid grid-cols-2 gap-1 rounded-full bg-white p-1"
            role="group"
            aria-label="Which dollars to use"
          >
            <button
              type="button"
              aria-pressed={mainActive}
              disabled={!canToggleMain}
              onClick={() =>
                unified.cusdcMint && unified.setActiveCollateral(unified.cusdcMint, "cUSDC")
              }
              className={`inline-flex h-9 items-center justify-center gap-1.5 rounded-full text-[14px] font-semibold transition-colors ${
                mainActive ? "bg-[#163300] text-white" : "text-[#454745] hover:text-[#163300]"
              }`}
            >
              <CryptoLogo asset="USDC" size={16} />
              <span>Main {fmtDollars(unified.balances?.cusdc)}</span>
            </button>
            <button
              type="button"
              aria-pressed={!mainActive}
              onClick={() => unified.setActiveCollateral(DEVNET_USDC_MINT, "mUSDC")}
              className={`inline-flex h-9 items-center justify-center gap-1.5 rounded-full text-[14px] font-semibold transition-colors ${
                !mainActive ? "bg-[#163300] text-white" : "text-[#454745] hover:text-[#163300]"
              }`}
            >
              <CryptoLogo asset="USDC" size={16} />
              <span>Test {fmtDollars(unified.balances?.musdc)}</span>
            </button>
          </div>

          <div className="mt-3 flex items-center justify-between text-[14px] font-semibold text-[#454745]">
            <span className="inline-flex items-center gap-1.5">
              <CryptoLogo asset="SOL" size={18} />
              <span>SOL fees</span>
            </span>
            <span className="text-[#163300] tabular-nums">
              {unified.balances
                ? `${Math.max(0, clampNegZero(unified.balances.sol)).toFixed(3)} SOL`
                : "--"}
            </span>
          </div>
        </div>

        {/* Tabs */}
        <div
          role="tablist"
          aria-label="How to connect"
          className="mt-5 inline-flex rounded-full bg-[#F3F5F1] p-1"
        >
          <button
            ref={demoTabRef}
            id="wallet-tab-demo"
            type="button"
            role="tab"
            aria-selected={section === "demo"}
            aria-controls={section === "demo" ? "wallet-tabpanel-demo" : undefined}
            tabIndex={section === "demo" ? 0 : -1}
            onClick={() => setSection("demo")}
            onKeyDown={(e) => handleTabKeyDown(e, "demo")}
            className={tabClass(section === "demo")}
          >
            Demo
          </button>
          <button
            ref={browserTabRef}
            id="wallet-tab-browser"
            type="button"
            role="tab"
            aria-selected={section === "browser"}
            aria-controls={section === "browser" ? "wallet-tabpanel-browser" : undefined}
            tabIndex={section === "browser" ? 0 : -1}
            onClick={() => setSection("browser")}
            onKeyDown={(e) => handleTabKeyDown(e, "browser")}
            className={tabClass(section === "browser")}
          >
            Browser wallet
          </button>
        </div>

        {section === "demo" && (
          <div
            id="wallet-tabpanel-demo"
            role="tabpanel"
            aria-labelledby="wallet-tab-demo"
            className="mt-4 space-y-2.5"
          >
            {isDemoActive && unified.mode === "burner" ? (
              <div className="flex h-[52px] items-center justify-center gap-2 rounded-full bg-[#E2F6D5] text-[16px] font-bold text-[#163300]">
                <Check className="h-5 w-5" aria-hidden="true" />
                Demo active
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  unified.loadFundedDemoWallet();
                  onClose();
                }}
                className="wise-cta h-[52px] w-full text-[17px]"
              >
                Use $24,979 demo
              </button>
            )}

            <button
              type="button"
              disabled={faucetPending}
              onClick={() => void handleFaucet()}
              className="h-12 w-full rounded-full bg-white text-[15px] font-bold text-[#163300] shadow-[inset_0_0_0_2px_#163300] transition-colors hover:bg-[#F3F5F1] disabled:opacity-60"
            >
              <span aria-live="polite">{faucetStatus ?? "Free test funds"}</span>
            </button>

            <details className="group rounded-[16px] bg-[#F3F5F1] px-4 py-1">
              <summary className="flex min-h-[40px] cursor-pointer list-none items-center justify-between text-[14px] font-semibold text-[#454745] [&::-webkit-details-marker]:hidden">
                More options
                <ChevronDown
                  className="h-4 w-4 transition-transform duration-150 group-open:rotate-180"
                  aria-hidden="true"
                />
              </summary>
              <div className="flex flex-wrap gap-2 pb-3 pt-1">
                <button
                  type="button"
                  onClick={handleCopyKey}
                  className="inline-flex h-9 items-center gap-1.5 rounded-full bg-white px-3.5 text-[14px] font-semibold text-[#163300]"
                >
                  {copiedKey ? (
                    <Check className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Copy className="h-4 w-4" aria-hidden="true" />
                  )}
                  {copiedKey ? "Copied" : "Copy key"}
                </button>
                {unified.mode !== "burner" && (
                  <button
                    type="button"
                    onClick={() => {
                      unified.setMode("burner");
                      onClose();
                    }}
                    className="inline-flex h-9 items-center rounded-full bg-white px-3.5 text-[14px] font-semibold text-[#163300]"
                  >
                    Use demo
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => unified.resetBurnerKey()}
                  className="inline-flex h-9 items-center rounded-full bg-white px-3.5 text-[14px] font-semibold text-[#A72027]"
                >
                  Reset demo
                </button>
              </div>
            </details>
          </div>
        )}

        {section === "browser" && (
          <div
            id="wallet-tabpanel-browser"
            role="tabpanel"
            aria-labelledby="wallet-tab-browser"
            className="mt-4 space-y-2"
          >
            {connectError && (
              <p role="alert" className="rounded-[14px] bg-[#FCE8E9] px-4 py-2.5 text-[14px] font-semibold text-[#A72027]">
                {connectError}
              </p>
            )}

            {orderedWallets.length > 0 ? (
              <div className="scroll-pane max-h-[240px] space-y-2 overflow-y-auto">
                {orderedWallets.map((entry) => {
                  const name = entry.adapter.name;
                  const detected =
                    entry.readyState === WalletReadyState.Installed ||
                    entry.readyState === WalletReadyState.Loadable;
                  const isConnected = connected && wallet?.adapter.name === name;
                  const isConnecting =
                    connectingTarget === name || (connecting && wallet?.adapter.name === name);
                  const iconUrl = isSafeIconUrl(entry.adapter.icon) ? entry.adapter.icon : null;
                  return (
                    <button
                      key={name}
                      type="button"
                      onClick={() => handleWalletClick(entry)}
                      className={`flex h-14 w-full items-center justify-between rounded-[16px] px-4 text-left transition-colors ${
                        isConnected && unified.mode === "adapter"
                          ? "bg-[#E2F6D5] shadow-[inset_0_0_0_2px_#163300]"
                          : "bg-[#F3F5F1] hover:bg-[#E4E8E1]"
                      }`}
                    >
                      <span className="flex items-center gap-3 text-[16px] font-bold text-[#163300]">
                        {iconUrl ? (
                          <img src={iconUrl} alt="" className="h-7 w-7 rounded-[8px]" />
                        ) : (
                          <span
                            aria-hidden="true"
                            className="grid h-7 w-7 place-items-center rounded-[8px] bg-white font-display text-[14px] font-black"
                          >
                            {name.slice(0, 1)}
                          </span>
                        )}
                        {name}
                      </span>
                      <span className="text-[14px] font-semibold text-[#454745]">
                        {isConnected
                          ? unified.mode === "adapter"
                            ? "Connected"
                            : "Use"
                          : isConnecting
                            ? "Connecting…"
                            : detected
                              ? "Connect"
                              : "Install"}
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                {FALLBACK_WALLET_LINKS.map((item) => (
                  <a
                    key={item.name}
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex h-14 items-center justify-between rounded-[16px] bg-[#F3F5F1] px-4 text-[16px] font-bold text-[#163300] hover:bg-[#E4E8E1]"
                  >
                    Get {item.name}
                    <ExternalLink className="h-4 w-4" aria-hidden="true" />
                  </a>
                ))}
              </div>
            )}

            {connected && (
              <div className="space-y-2 pt-1">
                <button
                  type="button"
                  disabled={faucetPending}
                  onClick={() => void handleFaucet()}
                  className="h-11 w-full rounded-full bg-white text-[15px] font-bold text-[#163300] shadow-[inset_0_0_0_2px_#163300] transition-colors hover:bg-[#F3F5F1] disabled:opacity-60"
                >
                  <span aria-live="polite">{faucetStatus ?? "Free test funds"}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    void disconnect().finally(() => unified.setMode("burner"));
                  }}
                  className="inline-flex h-10 items-center gap-2 rounded-full px-3 text-[14px] font-semibold text-[#A72027] hover:bg-[#FCE8E9]"
                >
                  <LogOut className="h-4 w-4" aria-hidden="true" />
                  Disconnect
                </button>
              </div>
            )}
          </div>
        )}

        {/* Compact 1-row Theme bar (Light | Dark | System) */}
        <div className="mt-5 flex items-center justify-between gap-2 border-t border-[#D5D8D2] pt-4">
          <span className="text-[14px] font-semibold text-[#454745]">Theme</span>
          <div
            role="group"
            aria-label="Theme"
            className="inline-flex items-center gap-0.5 rounded-full bg-[#F3F5F1] p-1"
          >
            {WALLET_THEME_OPTIONS.map(({ id, label, Icon }) => {
              const active = themePreference === id;
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setThemePreference(id)}
                  className={`inline-flex min-h-[32px] items-center gap-1 rounded-full px-2.5 text-[14px] font-bold transition-colors duration-150 ${
                    active
                      ? "bg-[#163300] text-white"
                      : "text-[#454745] hover:text-[#163300]"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
