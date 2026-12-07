import React, { useEffect, useMemo, useRef, useState } from "react";
import { WalletReadyState, type WalletName } from "@solana/wallet-adapter-base";
import { useWallet, type Wallet as AdapterWalletEntry } from "@solana/wallet-adapter-react";
import { Check, Copy, ExternalLink, LogOut, X } from "lucide-react";
import { useUnifiedWallet } from "../context/WalletContext";
import { shortenAddr, solscanAccount } from "../lib/constants";
import { clampNegZero } from "../lib/number-format";

export interface HeadlessWalletModalProps {
  open: boolean;
  onClose: () => void;
  triggerRef?: React.RefObject<HTMLElement | null>;
}

type ModalSection = "devnet" | "browser";

const FUNDED_DEMO_PUBKEY = "HqaBodJpCgBEAUAZngpsZiBHfa3q5ZfXfL5HypdHmMfR";

const FALLBACK_WALLET_LINKS: ReadonlyArray<{ name: string; url: string; tag: string }> = [
  { name: "Phantom", url: "https://phantom.app/download", tag: "P" },
  { name: "Solflare", url: "https://solflare.com/download", tag: "S" },
];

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

function isSafeIconUrl(icon: unknown): icon is string {
  return (
    typeof icon === "string" &&
    (icon.startsWith("data:image/") || icon.startsWith("https://"))
  );
}

function fmtTokenBalance(val: number | null | undefined, decimals = 2): string {
  if (val == null || !Number.isFinite(val)) return "--";
  const clean = Math.max(0, clampNegZero(val));
  return clean.toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function HeadlessWalletModal({
  open,
  onClose,
  triggerRef,
}: HeadlessWalletModalProps) {
  const unified = useUnifiedWallet();
  const { wallets, wallet, select, connect, disconnect, connected, connecting, publicKey } =
    useWallet();

  const [section, setSection] = useState<ModalSection>(() =>
    unified.mode === "adapter" && connected ? "browser" : "devnet",
  );
  const [copiedKey, setCopiedKey] = useState(false);
  const [faucetStatus, setFaucetStatus] = useState<string | null>(null);
  const [faucetPending, setFaucetPending] = useState(false);
  const [connectingTarget, setConnectingTarget] = useState<string | null>(null);
  const [connectError, setConnectError] = useState<string | null>(null);

  const dialogRef = useRef<HTMLDivElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const devnetTabRef = useRef<HTMLButtonElement>(null);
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

  // Deterministic focus capture, initial focus placement, Tab/Shift+Tab trap, Escape dismiss, and focus restoration.
  // Depends strictly on [open] so live Pyth WebSocket re-renders never reset focus mid-dialog.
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

      if (e.key === "Tab") {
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
      }
    };

    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open]);

  // Race-free Wallet Standard connection when autoConnect={false}:
  // Waits until WalletProvider commits the selected adapter before invoking connect().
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
        const msg = err instanceof Error && err.message ? err.message : "Wallet connection declined";
        setConnectError(msg);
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

  const detectedCount = useMemo(
    () =>
      orderedWallets.filter(
        (w) =>
          w.readyState === WalletReadyState.Installed ||
          w.readyState === WalletReadyState.Loadable,
      ).length,
    [orderedWallets],
  );

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, current: ModalSection) => {
    let next: ModalSection | null = null;
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      next = current === "devnet" ? "browser" : "devnet";
    } else if (e.key === "Home") {
      next = "devnet";
    } else if (e.key === "End") {
      next = "browser";
    }
    if (!next) return;
    e.preventDefault();
    setSection(next);
    const btn = next === "devnet" ? devnetTabRef.current : browserTabRef.current;
    btn?.focus({ preventScroll: true });
  };

  const handleWalletClick = (entry: AdapterWalletEntry) => {
    setConnectError(null);
    if (entry.readyState === WalletReadyState.NotDetected) {
      if (entry.adapter.url) {
        window.open(entry.adapter.url, "_blank", "noopener,noreferrer");
      }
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
            const msg =
              err instanceof Error && err.message ? err.message : "Wallet connection declined";
            setConnectError(msg);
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
    setFaucetStatus("Requesting…");
    try {
      const res = await unified.requestFaucetTopup();
      setFaucetStatus(res.funded ? "+1,000 mUSDC funded" : res.reason || "Rate limited");
    } catch {
      setFaucetStatus("Faucet unavailable");
    } finally {
      setFaucetPending(false);
      if (faucetTimerRef.current !== null) window.clearTimeout(faucetTimerRef.current);
      faucetTimerRef.current = window.setTimeout(() => {
        setFaucetStatus(null);
        faucetTimerRef.current = null;
      }, 3200);
    }
  };

  if (!open) return null;

  const isAdapterActive = unified.mode === "adapter" && connected && Boolean(publicKey);
  const activePubkeyStr = unified.publicKey?.toBase58() ?? null;
  const burnerPubkeyStr = unified.burnerPubkey?.toBase58() ?? null;
  const isFundedDemoActive =
    unified.mode === "burner" && burnerPubkeyStr === FUNDED_DEMO_PUBKEY;

  return (
    <div
      className="dialog-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/72 p-4"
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
        className="surface-floating w-full max-w-[420px] rounded-[10px] p-4 text-[#F3F5F8]"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#1D222D] pb-3">
          <div>
            <h2
              id="headless-wallet-modal-title"
              className="text-[15px] font-semibold tracking-[-0.015em] text-[#F3F5F8]"
            >
              Wallet and collateral
            </h2>
            <p className="mt-0.5 text-[12px] text-[#8E96A4]">
              {isAdapterActive
                ? `Signing with ${wallet?.adapter.name ?? "browser wallet"} on Solana Devnet`
                : "Instant non-custodial Devnet trading account active"}
            </p>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="Close wallet dialog"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[5px] text-[#8E96A4] transition-colors hover:bg-[#161A23] hover:text-[#F3F5F8]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Active Signer & Collateral Summary */}
        <div className="mt-3 rounded-[6px] border border-[#1D222D] bg-[#0B0D11] p-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <span
                className={`h-2 w-2 shrink-0 rounded-full ${
                  isAdapterActive || unified.burnerStatus === "ready"
                    ? "bg-[#2BD47D]"
                    : "bg-[#EAB308]"
                }`}
              />
              <span className="truncate text-[12px] font-medium text-[#F3F5F8]">
                {isAdapterActive
                  ? wallet?.adapter.name ?? "Browser wallet"
                  : isFundedDemoActive
                    ? "Funded Devnet demo account"
                    : "Devnet trading account"}
              </span>
            </div>
            {activePubkeyStr && (
              <a
                href={solscanAccount(activePubkeyStr)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[28px] shrink-0 items-center gap-1 rounded-[4px] px-1.5 font-num text-[11.5px] text-[#4C8DFF] transition-colors hover:bg-[#161A23] hover:underline"
              >
                {shortenAddr(activePubkeyStr, 4)}
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </a>
            )}
          </div>

          <div className="mt-2.5 grid grid-cols-3 gap-2 border-t border-[#1D222D] pt-2.5">
            <div>
              <div className="text-[11px] text-[#8E96A4]">cUSDC</div>
              <div className="mt-0.5 font-num text-[12.5px] font-semibold text-[#F3F5F8]">
                {fmtTokenBalance(unified.balances?.cusdc, 0)}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-[#8E96A4]">mUSDC</div>
              <div className="mt-0.5 font-num text-[12.5px] font-semibold text-[#F3F5F8]">
                {fmtTokenBalance(unified.balances?.musdc, 0)}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-[#8E96A4]">Devnet SOL</div>
              <div className="mt-0.5 font-num text-[12.5px] font-medium text-[#D6DBE5]">
                {fmtTokenBalance(unified.balances?.sol, 3)}
              </div>
            </div>
          </div>
        </div>

        {/* WAI-ARIA Roving Segmented Mode Tabs */}
        <div
          role="tablist"
          aria-label="Account connection method"
          className="mt-3 grid grid-cols-2 gap-1 rounded-[6px] border border-[#1D222D] bg-[#0B0D11] p-1"
        >
          <button
            ref={devnetTabRef}
            id="wallet-tab-devnet"
            type="button"
            role="tab"
            aria-selected={section === "devnet"}
            aria-controls={section === "devnet" ? "wallet-tabpanel-devnet" : undefined}
            tabIndex={section === "devnet" ? 0 : -1}
            onClick={() => setSection("devnet")}
            onKeyDown={(e) => handleTabKeyDown(e, "devnet")}
            className={`relative min-h-[30px] rounded-[4px] border px-2.5 text-[12px] font-medium transition-colors ${
              section === "devnet"
                ? "border-[#353F54] bg-[#191F2C] text-[#F3F5F8] after:absolute after:inset-x-3 after:bottom-0 after:h-[2px] after:rounded-full after:bg-[#4C8DFF]"
                : "border-transparent text-[#8E96A4] hover:text-[#D6DBE5]"
            }`}
          >
            Devnet account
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
            className={`relative min-h-[30px] rounded-[4px] border px-2.5 text-[12px] font-medium transition-colors ${
              section === "browser"
                ? "border-[#353F54] bg-[#191F2C] text-[#F3F5F8] after:absolute after:inset-x-3 after:bottom-0 after:h-[2px] after:rounded-full after:bg-[#4C8DFF]"
                : "border-transparent text-[#8E96A4] hover:text-[#D6DBE5]"
            }`}
          >
            {detectedCount > 0 ? `Browser wallets (${detectedCount})` : "Browser wallets"}
          </button>
        </div>

        {/* Tab A: Instant Devnet Trading Account */}
        {section === "devnet" && (
          <div
            id="wallet-tabpanel-devnet"
            role="tabpanel"
            aria-labelledby="wallet-tab-devnet"
            className="mt-3 space-y-2.5"
          >
            {unified.mode !== "burner" && (
              <button
                type="button"
                onClick={() => {
                  unified.setMode("burner");
                  onClose();
                }}
                className="min-h-[34px] w-full rounded-[6px] border border-[#4C8DFF]/45 bg-[#4C8DFF]/15 px-3 text-[12px] font-medium text-[#9BC0FF] transition-colors hover:bg-[#4C8DFF]/22"
              >
                Switch active signer to Devnet account
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                unified.loadFundedDemoWallet();
                onClose();
              }}
              className={`min-h-[36px] w-full rounded-[6px] px-3 text-[12px] font-semibold transition-colors ${
                isFundedDemoActive
                  ? "border border-[#2BD47D]/40 bg-[#2BD47D]/15 text-[#2BD47D] hover:bg-[#2BD47D]/22"
                  : "bg-[#2BD47D] text-[#08120C] hover:bg-[#35DF88]"
              }`}
            >
              {isFundedDemoActive
                ? "Funded 24,980 cUSDC demo account active"
                : "Use funded 24,980 cUSDC demo account"}
            </button>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={faucetPending}
                onClick={() => void handleFaucet()}
                className="surface-pill min-h-[34px] rounded-[6px] px-2.5 text-[11.5px] font-medium text-[#D6DBE5] disabled:opacity-60"
              >
                {faucetStatus || "Top up mUSDC faucet"}
              </button>

              <button
                type="button"
                onClick={handleCopyKey}
                className="surface-pill flex min-h-[34px] items-center justify-center gap-1.5 rounded-[6px] px-2.5 text-[11.5px] font-medium text-[#D6DBE5]"
              >
                {copiedKey ? (
                  <Check className="h-3.5 w-3.5 text-[#2BD47D]" aria-hidden="true" />
                ) : (
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{copiedKey ? "Key copied" : "Export private key"}</span>
              </button>
            </div>

            <div className="flex items-center justify-between border-t border-[#1D222D] pt-2.5">
              {burnerPubkeyStr ? (
                <a
                  href={solscanAccount(burnerPubkeyStr)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[28px] items-center gap-1 rounded-[4px] px-1.5 text-[11.5px] text-[#8E96A4] transition-colors hover:text-[#F3F5F8]"
                >
                  <span>View Devnet account on Solscan</span>
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
              ) : (
                <span className="text-[11.5px] text-[#8E96A4]">Initializing keypair…</span>
              )}

              <button
                type="button"
                onClick={() => {
                  unified.resetBurnerKey();
                }}
                className="min-h-[28px] rounded-[4px] px-2 text-[11.5px] text-[#8E96A4] transition-colors hover:bg-[#161A23] hover:text-[#FF5C70]"
              >
                Reset keypair
              </button>
            </div>
          </div>
        )}

        {/* Tab B: Headless Wallet Standard Browser Wallets */}
        {section === "browser" && (
          <div
            id="wallet-tabpanel-browser"
            role="tabpanel"
            aria-labelledby="wallet-tab-browser"
            className="mt-3 space-y-2"
          >
            {connectError && (
              <div
                role="alert"
                className="rounded-[6px] border border-[#F0445A]/40 bg-[#F0445A]/10 px-3 py-2 text-[11.5px] text-[#FF5C70]"
              >
                {connectError}
              </div>
            )}

            {orderedWallets.length > 0 ? (
              <div className="scroll-pane max-h-[220px] space-y-1.5 overflow-y-auto pr-0.5">
                {orderedWallets.map((entry) => {
                  const name = entry.adapter.name;
                  const isDetected =
                    entry.readyState === WalletReadyState.Installed ||
                    entry.readyState === WalletReadyState.Loadable;
                  const isThisConnected = connected && wallet?.adapter.name === name;
                  const isThisConnecting =
                    connectingTarget === name ||
                    (connecting && wallet?.adapter.name === name);
                  const iconUrl = isSafeIconUrl(entry.adapter.icon) ? entry.adapter.icon : null;

                  return (
                    <button
                      key={name}
                      type="button"
                      onClick={() => handleWalletClick(entry)}
                      className={`flex min-h-[38px] w-full items-center justify-between rounded-[6px] border px-3 py-1.5 text-left text-[12px] transition-colors ${
                        isThisConnected && unified.mode === "adapter"
                          ? "border-[#2BD47D]/45 bg-[#2BD47D]/[0.07] text-[#F3F5F8]"
                          : "border-[#252C3A] bg-[#161A23] text-[#F3F5F8] hover:border-[#353F54] hover:bg-[#1C212D]"
                      }`}
                    >
                      <span className="flex items-center gap-2.5 font-medium">
                        {iconUrl ? (
                          <img
                            src={iconUrl}
                            alt=""
                            className="h-4 w-4 shrink-0 rounded-[3px] outline outline-1 -outline-offset-1 outline-white/10"
                          />
                        ) : (
                          <span
                            aria-hidden="true"
                            className="flex h-4 w-4 shrink-0 items-center justify-center rounded-[3px] bg-[#252C3A] font-num text-[10px] font-semibold text-[#D6DBE5]"
                          >
                            {name.slice(0, 1).toUpperCase()}
                          </span>
                        )}
                        <span>{name}</span>
                      </span>

                      <span
                        className={`font-num text-[11px] ${
                          isThisConnected
                            ? "font-medium text-[#2BD47D]"
                            : isThisConnecting
                              ? "text-[#9BC0FF]"
                              : isDetected
                                ? "text-[#D6DBE5]"
                                : "text-[#8E96A4]"
                        }`}
                      >
                        {isThisConnected
                          ? unified.mode === "adapter"
                            ? "Connected"
                            : "Use wallet"
                          : isThisConnecting
                            ? "Connecting…"
                            : isDetected
                              ? "Detected"
                              : "Install ↗"}
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="space-y-2">
                <p className="rounded-[6px] border border-[#1D222D] bg-[#0B0D11] px-3 py-2 text-[11.5px] leading-relaxed text-[#8E96A4]">
                  No Wallet Standard browser extension was detected. Install Phantom or Solflare, or
                  trade immediately with the funded Devnet account.
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {FALLBACK_WALLET_LINKS.map((item) => (
                    <a
                      key={item.name}
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="surface-pill flex min-h-[36px] items-center justify-between rounded-[6px] px-2.5 text-[12px] font-medium text-[#F3F5F8]"
                    >
                      <span className="flex items-center gap-2">
                        <span
                          aria-hidden="true"
                          className="flex h-4 w-4 items-center justify-center rounded-[3px] bg-[#252C3A] font-num text-[10px] font-semibold text-[#D6DBE5]"
                        >
                          {item.tag}
                        </span>
                        <span>{item.name}</span>
                      </span>
                      <ExternalLink className="h-3 w-3 text-[#8E96A4]" aria-hidden="true" />
                    </a>
                  ))}
                </div>
              </div>
            )}

            {connected && (
              <div className="flex items-center justify-between border-t border-[#1D222D] pt-2.5">
                <span className="font-num text-[11px] text-[#8E96A4]">
                  {publicKey ? shortenAddr(publicKey.toBase58(), 6) : "Connected"}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    void disconnect().finally(() => {
                      unified.setMode("burner");
                    });
                  }}
                  className="inline-flex min-h-[28px] items-center gap-1.5 rounded-[5px] px-2 text-[11.5px] font-medium text-[#8E96A4] transition-colors hover:bg-[#161A23] hover:text-[#FF5C70]"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Disconnect</span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
