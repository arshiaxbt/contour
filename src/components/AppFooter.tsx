import React from "react";
import { CryptoLogo, SocialBrandIcon } from "./CryptoLogo";
import type { TopNavRoute } from "./TopTelemetryBar";

export interface AppFooterProps {
  activeNav: TopNavRoute;
  onSelectNav: (nav: TopNavRoute) => void;
  rpcLatencyMs?: number | null;
  wsConnected?: boolean;
  onOpenNetworkTelemetry?: () => void;
}

const SOCIAL_PILL_CLASS =
  "inline-flex min-h-[38px] items-center gap-1.5 rounded-full border border-[#D5D8D2] bg-white px-3.5 text-[14px] font-bold text-[#163300] transition-[background-color,border-color,transform] duration-150 hover:border-[#163300]/35 hover:bg-[#E2F6D5] active:scale-[0.97]";

export function AppFooter({
  activeNav,
  onSelectNav,
  rpcLatencyMs = null,
  wsConnected = false,
  onOpenNetworkTelemetry,
}: AppFooterProps) {
  const cleanMs =
    rpcLatencyMs != null && Number.isFinite(rpcLatencyMs) && rpcLatencyMs > 0
      ? Math.round(rpcLatencyMs)
      : null;

  const handleOpenTelemetry = () => {
    if (onOpenNetworkTelemetry) {
      onOpenNetworkTelemetry();
      return;
    }
    if (typeof document !== "undefined") {
      document
        .querySelector<HTMLButtonElement>('[data-testid="network-telemetry-trigger"]')
        ?.click();
    }
  };

  return (
    <footer
      data-testid="app-footer"
      className={`mt-auto shrink-0 border-t border-[#D5D8D2] bg-[#E2E6DF]/70 text-[#0E0F0C] ${
        activeNav === "pick" ? "pb-[calc(96px+env(safe-area-inset-bottom))] lg:pb-0" : ""
      }`}
    >
      <div className="mx-auto flex w-full max-w-[1380px] flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-7 lg:px-10">
        {/* Left: Brand + Live Solana status */}
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="inline-flex items-center gap-2" translate="no">
            <span
              aria-hidden="true"
              className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-[#9FE870]"
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
                <path
                  d="M3 14.5 C 6 14.5 6 8.5 9 8.5 C 12 8.5 12 14.5 15 14.5 C 18 14.5 18 8.5 21 8.5"
                  stroke="#163300"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                />
              </svg>
            </span>
            <span className="font-display text-[19px] font-black leading-none tracking-[-0.03em] text-[#163300]">
              Contour
            </span>
          </span>

          <button
            type="button"
            onClick={handleOpenTelemetry}
            className="inline-flex min-h-[34px] items-center gap-1.5 rounded-full border border-[#D5D8D2] bg-white px-3 text-[14px] font-semibold text-[#163300] transition-[background-color,border-color,transform] duration-150 hover:border-[#B9BDB5] hover:bg-[#F3F5F1] active:scale-[0.97]"
          >
            <span
              aria-hidden="true"
              className={`h-2 w-2 rounded-full ${
                wsConnected || cleanMs != null ? "bg-[#1F7A34]" : "bg-[#163300]"
              }`}
            />
            <CryptoLogo asset="SOL" size={16} />
            <span>Live on Solana</span>
            {cleanMs != null && (
              <span className="text-[#454745] tabular-nums">{cleanMs}ms</span>
            )}
          </button>

          <a
            href="https://x.com/0xarshia"
            target="_blank"
            rel="noopener noreferrer"
            data-testid="footer-link-creator"
            className="inline-flex min-h-[34px] items-center gap-1.5 rounded-full border border-[#D5D8D2] bg-white px-3 text-[14px] font-semibold text-[#163300] transition-[background-color,border-color,transform] duration-150 hover:border-[#163300]/35 hover:bg-[#E2F6D5] active:scale-[0.97]"
          >
            <span className="text-[#454745]">Creator</span>
            <SocialBrandIcon brand="x" size={13} />
            <span>@0xarshia</span>
          </a>
        </div>

        {/* Right: 4 Crisp Icon + Label Pills */}
        <div className="flex flex-wrap items-center gap-2">
          <a
            href="https://x.com/contourmarkets"
            target="_blank"
            rel="noopener noreferrer"
            data-testid="footer-link-x"
            title="Contour on X (@contourmarkets)"
            className={SOCIAL_PILL_CLASS}
          >
            <SocialBrandIcon brand="x" size={15} />
            <span>X</span>
            <span className="sr-only"> (@contourmarkets, opens in new tab)</span>
          </a>

          <a
            href="https://github.com/arshiaxbt/contour"
            target="_blank"
            rel="noopener noreferrer"
            data-testid="footer-link-github"
            className={SOCIAL_PILL_CLASS}
          >
            <SocialBrandIcon brand="github" size={16} />
            <span>GitHub</span>
            <span className="sr-only"> (opens in new tab)</span>
          </a>

          <button
            type="button"
            onClick={() => onSelectNav("guide")}
            data-testid="footer-link-docs"
            className={SOCIAL_PILL_CLASS}
          >
            <SocialBrandIcon brand="docs" size={16} />
            <span>Docs</span>
          </button>

          <a
            href="https://solscan.io/account/GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y?cluster=devnet"
            target="_blank"
            rel="noopener noreferrer"
            data-testid="footer-link-solscan"
            className={SOCIAL_PILL_CLASS}
          >
            <SocialBrandIcon brand="solscan" size={18} />
            <span>Solscan</span>
            <span className="sr-only"> (opens in new tab)</span>
          </a>
        </div>
      </div>
    </footer>
  );
}

export default AppFooter;
