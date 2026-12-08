import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { CryptoLogo } from "./CryptoLogo";

export const WELCOME_STORAGE_KEY = "contour.welcomeSeen.v1";

export interface WelcomeOnboardingModalProps {
  open: boolean;
  proMode: boolean;
  onChooseMode: (pro: boolean) => void;
  onClose: () => void;
  demoBalanceUsd?: number;
}

const FOCUSABLE_SELECTOR =
  'a[href], button:not(:disabled), input:not(:disabled):not([type="hidden"]), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

function getFocusableElements(container: HTMLElement | null): HTMLElement[] {
  if (!container) return [];
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) =>
      !el.hasAttribute("disabled") &&
      el.tabIndex >= 0 &&
      !el.closest('[aria-hidden="true"], [inert]') &&
      el.getClientRects().length > 0,
  );
}

function SimpleZonesGraphic() {
  return (
    <svg
      viewBox="0 0 232 76"
      className="mt-3 h-[76px] w-full rounded-[14px] border border-[#D5D8D2] bg-white"
      aria-hidden="true"
    >
      {/* Zone 1: <$59 picked */}
      <rect x="8" y="10" width="50" height="56" rx="10" fill="#9FE870" stroke="#163300" strokeWidth="1.5" />
      <text x="33" y="32" textAnchor="middle" fill="#163300" fontSize="11" fontWeight="700" fontFamily="Inter, sans-serif">
        &lt;$59
      </text>
      <text x="33" y="51" textAnchor="middle" fill="#163300" fontSize="13" fontWeight="800" fontFamily="Inter Tight, Inter, sans-serif">
        2.18x
      </text>

      {/* Zone 2: quiet */}
      <rect x="63" y="10" width="50" height="56" rx="10" fill="#F3F5F1" stroke="#D5D8D2" strokeWidth="1" />
      <text x="88" y="33" textAnchor="middle" fill="#555953" fontSize="10.5" fontWeight="600" fontFamily="Inter, sans-serif">
        $59-61
      </text>
      <rect x="74" y="45" width="28" height="6" rx="3" fill="#D5D8D2" />

      {/* Zone 3: quiet */}
      <rect x="119" y="10" width="50" height="56" rx="10" fill="#F3F5F1" stroke="#D5D8D2" strokeWidth="1" />
      <text x="144" y="33" textAnchor="middle" fill="#555953" fontSize="10.5" fontWeight="600" fontFamily="Inter, sans-serif">
        $61-63
      </text>
      <rect x="130" y="45" width="28" height="6" rx="3" fill="#D5D8D2" />

      {/* Zone 4: >$63 picked */}
      <rect x="174" y="10" width="50" height="56" rx="10" fill="#9FE870" stroke="#163300" strokeWidth="1.5" />
      <text x="199" y="32" textAnchor="middle" fill="#163300" fontSize="11" fontWeight="700" fontFamily="Inter, sans-serif">
        &gt;$63
      </text>
      <text x="199" y="51" textAnchor="middle" fill="#163300" fontSize="13" fontWeight="800" fontFamily="Inter Tight, Inter, sans-serif">
        2.18x
      </text>
    </svg>
  );
}

function ProChartsGraphic() {
  return (
    <svg
      viewBox="0 0 232 76"
      className="mt-3 h-[76px] w-full rounded-[14px] border border-[#D5D8D2] bg-white"
      aria-hidden="true"
    >
      {/* Subtle grid baseline */}
      <line x1="12" y1="44" x2="220" y2="44" stroke="#D5D8D2" strokeWidth="1" strokeDasharray="3 3" />

      {/* Mini candlesticks */}
      <g opacity="0.85">
        <line x1="26" y1="36" x2="26" y2="58" stroke="#1F7A34" strokeWidth="1.4" />
        <rect x="23" y="41" width="6" height="11" rx="1.5" fill="#1F7A34" />

        <line x1="42" y1="30" x2="42" y2="52" stroke="#1F7A34" strokeWidth="1.4" />
        <rect x="39" y="34" width="6" height="12" rx="1.5" fill="#1F7A34" />

        <line x1="58" y1="33" x2="58" y2="56" stroke="#A72027" strokeWidth="1.4" />
        <rect x="55" y="37" width="6" height="13" rx="1.5" fill="#A72027" />

        <line x1="74" y1="24" x2="74" y2="47" stroke="#1F7A34" strokeWidth="1.4" />
        <rect x="71" y="28" width="6" height="13" rx="1.5" fill="#1F7A34" />
      </g>

      {/* Step payoff area + bold forest line */}
      <path
        d="M 96 20 L 132 20 L 132 58 L 176 58 L 176 18 L 218 18 L 218 64 L 96 64 Z"
        fill="#9FE870"
        fillOpacity="0.42"
      />
      <path
        d="M 96 20 L 132 20 L 132 58 L 176 58 L 176 18 L 218 18"
        fill="none"
        stroke="#163300"
        strokeWidth="2.3"
        strokeLinejoin="round"
        strokeLinecap="round"
      />

      {/* Smooth live spline curve */}
      <path
        d="M 96 26 C 118 26, 134 52, 154 52 C 174 52, 190 22, 218 22"
        fill="none"
        stroke="#1D4ED8"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <circle cx="154" cy="52" r="4" fill="#163300" />
      <circle cx="154" cy="52" r="2" fill="#9FE870" />
    </svg>
  );
}

export function WelcomeOnboardingModal({
  open,
  proMode,
  onChooseMode,
  onClose,
  demoBalanceUsd = 24979,
}: WelcomeOnboardingModalProps) {
  const [draftPro, setDraftPro] = useState<boolean>(proMode);
  const dialogRef = useRef<HTMLDivElement>(null);
  const startBtnRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (open) {
      setDraftPro(proMode);
    }
  }, [open, proMode]);

  const markSeenAndClose = () => {
    try {
      window.localStorage.setItem(WELCOME_STORAGE_KEY, "1");
    } catch {
      // Ignore restricted storage environments.
    }
    onCloseRef.current();
  };

  useEffect(() => {
    if (!open) {
      if (wasOpenRef.current) {
        wasOpenRef.current = false;
        const prev = previousFocusRef.current;
        if (prev && prev.isConnected && typeof prev.focus === "function") {
          prev.focus({ preventScroll: true });
        }
      }
      return;
    }

    wasOpenRef.current = true;
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const frame = window.requestAnimationFrame(() => {
      startBtnRef.current?.focus({ preventScroll: true });
    });

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        try {
          window.localStorage.setItem(WELCOME_STORAGE_KEY, "1");
        } catch {
          // Ignore storage error.
        }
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
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  if (!open || typeof document === "undefined") return null;

  const formattedDemo = `$${Math.max(0, Math.round(demoBalanceUsd)).toLocaleString("en-US")}`;

  return createPortal(
    <div
      className="dialog-backdrop fixed inset-0 z-50 flex items-center justify-center bg-[#0E0F0C]/45 p-4 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) markSeenAndClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="welcome-onboarding-title"
        data-testid="welcome-onboarding-modal"
        className="surface-floating scroll-pane max-h-[calc(100dvh-32px)] w-full max-w-[580px] overflow-y-auto rounded-[28px] bg-white p-6 text-[#0E0F0C] sm:p-7"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span
              aria-hidden="true"
              className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#9FE870]"
            >
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
                <path
                  d="M3 14.5 C 6 14.5 6 8.5 9 8.5 C 12 8.5 12 14.5 15 14.5 C 18 14.5 18 8.5 21 8.5"
                  stroke="#163300"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                />
              </svg>
            </span>
            <h2
              id="welcome-onboarding-title"
              className="font-display text-[26px] font-extrabold leading-[1.12] tracking-[-0.025em] text-[#163300] sm:text-[28px]"
            >
              Welcome to Contour
            </h2>
          </div>

          <button
            type="button"
            data-testid="welcome-close-btn"
            aria-label="Close welcome"
            onClick={markSeenAndClose}
            className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[#F3F5F1] text-[#163300] transition-[background-color,transform] duration-150 hover:bg-[#E4E8E1] active:scale-[0.97]"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {/* 3 Compact Visual Step Chips */}
        <div className="mt-4 flex flex-wrap gap-2">
          <span className="inline-flex items-center rounded-full bg-[#F3F5F1] px-3.5 py-1.5 text-[14px] font-bold text-[#163300]">
            1. Pick price zones
          </span>
          <span className="inline-flex items-center rounded-full bg-[#E2F6D5] px-3.5 py-1.5 text-[14px] font-bold text-[#163300]">
            2. $0 liquidations
          </span>
          <span className="inline-flex items-center rounded-full bg-[#F3F5F1] px-3.5 py-1.5 text-[14px] font-bold text-[#163300]">
            3. Cash out 24/7
          </span>
        </div>

        {/* 2 Big Tappable Mode Cards */}
        <div className="mt-4 grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          <button
            type="button"
            data-testid="welcome-pick-simple"
            aria-pressed={!draftPro}
            onClick={() => setDraftPro(false)}
            className={`flex flex-col rounded-[22px] p-4 text-left transition-[background-color,border-color,box-shadow,transform] duration-150 active:scale-[0.985] ${
              !draftPro
                ? "border border-transparent bg-[#E2F6D5] shadow-[inset_0_0_0_2px_#163300]"
                : "border border-[#D5D8D2] bg-[#F3F5F1]/70 hover:border-[#163300]"
            }`}
          >
            <div className="flex w-full items-center justify-between gap-2">
              <span className="font-display text-[20px] font-extrabold tracking-[-0.015em] text-[#163300]">
                Simple
              </span>
              <span className="rounded-full bg-[#9FE870] px-2.5 py-0.5 text-[14px] font-bold text-[#163300]">
                Recommended
              </span>
            </div>
            <SimpleZonesGraphic />
            <span className="mt-3 text-[14px] font-semibold text-[#163300]">
              Tap price zones in 2 clicks.
            </span>
          </button>

          <button
            type="button"
            data-testid="welcome-pick-pro"
            aria-pressed={draftPro}
            onClick={() => setDraftPro(true)}
            className={`flex flex-col rounded-[22px] p-4 text-left transition-[background-color,border-color,box-shadow,transform] duration-150 active:scale-[0.985] ${
              draftPro
                ? "border border-transparent bg-[#E2F6D5] shadow-[inset_0_0_0_2px_#163300]"
                : "border border-[#D5D8D2] bg-[#F3F5F1]/70 hover:border-[#163300]"
            }`}
          >
            <div className="flex w-full items-center justify-between gap-2">
              <span className="font-display text-[20px] font-extrabold tracking-[-0.015em] text-[#163300]">
                Pro
              </span>
              <span className="rounded-full border border-[#D5D8D2] bg-white px-2.5 py-0.5 text-[14px] font-semibold text-[#163300]">
                Charts &amp; math
              </span>
            </div>
            <ProChartsGraphic />
            <span className="mt-3 text-[14px] font-semibold text-[#163300]">
              Payoff curve, heatmap, candles &amp; X-Ray.
            </span>
          </button>
        </div>

        {/* Bottom Action Row */}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
          <span className="inline-flex items-center gap-2 text-[14px] font-semibold text-[#454745] tabular-nums">
            <CryptoLogo asset="USDC" size={18} />
            <span>{formattedDemo} demo ready</span>
          </span>

          <button
            ref={startBtnRef}
            type="button"
            data-testid="welcome-start-btn"
            onClick={() => {
              try {
                window.localStorage.setItem(WELCOME_STORAGE_KEY, "1");
              } catch {
                // Ignore storage error.
              }
              onChooseMode(draftPro);
              onClose();
            }}
            className="wise-cta inline-flex min-h-[48px] items-center justify-center px-6 text-[16px] active:scale-[0.97]"
          >
            {draftPro ? "Start in Pro" : "Start in Simple"}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

export default WelcomeOnboardingModal;
