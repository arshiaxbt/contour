import React from "react";
import { ArrowUpRight } from "lucide-react";
import { CryptoLogo, SocialBrandIcon } from "./CryptoLogo";
import type { TopNavRoute } from "./TopTelemetryBar";

export interface AppFooterProps {
  activeNav: TopNavRoute;
  onSelectNav: (nav: TopNavRoute) => void;
  rpcLatencyMs?: number | null;
  wsConnected?: boolean;
  onOpenNetworkTelemetry?: () => void;
}

const FOOTER_ROUTES: ReadonlyArray<{ id: TopNavRoute; label: string }> = [
  { id: "pick", label: "Pick" },
  { id: "deals", label: "Deals" },
  { id: "duels", label: "1v1" },
  { id: "safety", label: "Safety" },
  { id: "guide", label: "Guide" },
];

const EXTERNAL_LINKS: ReadonlyArray<{ label: string; href: string }> = [
  { label: "Docs", href: "https://github.com/arshiaxbt/contour#readme" },
  { label: "Design System", href: "https://github.com/arshiaxbt/contour/blob/main/DESIGN.md" },
  {
    label: "Contract",
    href: "https://solscan.io/account/GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y?cluster=devnet",
  },
  {
    label: "Pyth Oracles",
    href: "https://solscan.io/account/7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE?cluster=devnet",
  },
];

const SOCIAL_PILL_CLASS =
  "inline-flex min-h-[38px] items-center gap-1.5 rounded-full border border-[#D5D8D2] bg-white px-3.5 text-[14px] font-semibold text-[#163300] transition-[background-color,border-color,transform] duration-150 hover:border-[#163300]/35 hover:bg-[#E2F6D5] active:scale-[0.97]";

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
      <div className="mx-auto w-full max-w-[1380px] px-4 py-6 sm:px-7 lg:px-10">
        {/* Top Row: Brand + Live Solana status + 1-liner on left, Official Social/Dev Pills on right */}
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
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
              className="inline-flex min-h-[32px] items-center gap-1.5 rounded-full border border-[#D5D8D2] bg-white px-3 text-[14px] font-semibold text-[#163300] transition-[background-color,border-color,transform] duration-150 hover:border-[#B9BDB5] hover:bg-[#F3F5F1] active:scale-[0.97]"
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

            <span aria-hidden="true" className="hidden h-4 w-px bg-[#B9BDB5] xl:inline-block" />

            <p className="w-full text-[14px] font-medium text-[#454745] xl:w-auto">
              Simple crypto price picks with zero liquidations.
            </p>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <a
              href="https://x.com/0xarshia"
              target="_blank"
              rel="noopener noreferrer"
              data-testid="footer-link-x"
              className={SOCIAL_PILL_CLASS}
            >
              <SocialBrandIcon brand="x" size={15} />
              <span>X</span>
              <span className="sr-only"> (@0xarshia, opens in new tab)</span>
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
              <SocialBrandIcon brand="solscan" size={16} />
              <span>Solscan</span>
              <span className="sr-only"> (opens in new tab)</span>
            </a>
          </div>
        </div>

        {/* Bottom Row: Horizontal App Routes + Verified Protocol Links */}
        <nav
          aria-label="Footer"
          className="mt-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-[#D5D8D2]/80 pt-3.5"
        >
          <div className="flex flex-wrap items-center gap-1">
            {FOOTER_ROUTES.map((route) => {
              const active = activeNav === route.id;
              return (
                <button
                  key={route.id}
                  type="button"
                  aria-current={active ? "page" : undefined}
                  onClick={() => onSelectNav(route.id)}
                  className={`inline-flex min-h-[34px] items-center rounded-full px-3 text-[14px] transition-[background-color,color,transform] duration-150 active:scale-[0.97] ${
                    active
                      ? "bg-[#163300]/[0.09] font-bold text-[#163300]"
                      : "font-semibold text-[#454745] hover:bg-white/70 hover:text-[#163300]"
                  }`}
                >
                  {route.label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
            {EXTERNAL_LINKS.map((link) => (
              <a
                key={link.label}
                href={link.href}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[34px] items-center gap-1 rounded-full px-2.5 text-[14px] font-semibold text-[#163300] transition-[background-color,transform] duration-150 hover:bg-white/70 hover:underline active:scale-[0.97]"
              >
                <span>{link.label}</span>
                <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-[#454745]" aria-hidden="true" />
                <span className="sr-only"> (opens in new tab)</span>
              </a>
            ))}
          </div>
        </nav>
      </div>
    </footer>
  );
}

export default AppFooter;
