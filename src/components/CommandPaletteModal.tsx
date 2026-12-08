import React, { useEffect, useId, useRef } from "react";
import { Command } from "cmdk";
import type { ContourStrip } from "../lib/contour-strips";
import type { PythOnChainPrice } from "../lib/pyth-onchain";
import type { SupportedAsset } from "../lib/constants";
import type { StrategyPresetId } from "../lib/payoff-solver";
import { fmtPrice } from "../lib/number-format";
import { CryptoLogo } from "./CryptoLogo";
import type { TopNavRoute } from "./TopTelemetryBar";

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const ASSET_NAME: Record<SupportedAsset, string> = {
  SOL: "Solana",
  BTC: "Bitcoin",
  ETH: "Ethereum",
};

const PRESETS: ReadonlyArray<{ id: StrategyPresetId; label: string; hint: string; keywords: string[] }> = [
  { id: "straddle", label: "Big move", hint: "Up or down a lot", keywords: ["straddle", "breakout", "volatile"] },
  { id: "condor", label: "Stays calm", hint: "Stays near now", keywords: ["condor", "range", "flat"] },
  { id: "bull_turbo", label: "Goes up", hint: "Price rises", keywords: ["bull", "turbo", "long", "up"] },
  { id: "crash_shield", label: "Drops", hint: "Price falls", keywords: ["crash", "shield", "short", "down"] },
  { id: "custom", label: "Custom pick", hint: "Shape it yourself", keywords: ["custom", "contour"] },
];

export interface CommandPaletteModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  strips: ContourStrip[];
  pythPrices: Record<SupportedAsset, PythOnChainPrice | null>;
  arbRoiByStripId: Record<string, number>;
  openPositionCount: number;
  redeemablePairsCount: number;
  workspaceMode?: "pro" | "express";
  onSelectStrip: (id: string) => void;
  onSelectPreset: (p: StrategyPresetId) => void;
  onSelectStake: (amt: number) => void;
  onSwitchToArb: () => void;
  onToggleHeatmap: () => void;
  onToggleXray: () => void;
  onCopyShareUrl: () => void;
  onOpenCreateStrip: () => void;
  onFlattenAll: () => void;
  onRedeemPairs: () => void;
  onUseFundedDemo: () => void;
  onToggleWorkspaceMode?: () => void;
  onOpenWickBacktester?: () => void;
  onOpenShareCard?: () => void;
  onOpenNetworkTelemetry?: () => void;
  onOptimizeEqualize?: () => void;
  onOptimizeKelly?: () => void;
  /** Wise top-nav routing (Pick / Deals / 1v1 / Safety / My Picks). */
  onSelectNav?: (nav: TopNavRoute) => void;
}

const ITEM_CLASS =
  "flex min-h-[44px] cursor-pointer select-none items-center justify-between gap-3 rounded-[14px] px-3 py-2 text-[15px] font-medium text-[#0E0F0C] outline-none transition-colors duration-100 data-[disabled=true]:cursor-not-allowed data-[disabled=true]:opacity-50";

const HINT_CLASS = "shrink-0 text-[14px] font-medium text-[#555953] tabular-nums";

export function CommandPaletteModal({
  open,
  onOpenChange,
  strips,
  pythPrices,
  arbRoiByStripId,
  openPositionCount,
  redeemablePairsCount,
  workspaceMode = "express",
  onSelectStrip,
  onSelectPreset,
  onSelectStake,
  onSwitchToArb,
  onToggleHeatmap,
  onToggleXray,
  onCopyShareUrl,
  onOpenCreateStrip,
  onFlattenAll,
  onRedeemPairs,
  onUseFundedDemo,
  onToggleWorkspaceMode,
  onOpenWickBacktester,
  onOpenShareCard,
  onOpenNetworkTelemetry,
  onOptimizeEqualize,
  onOptimizeKelly,
  onSelectNav,
}: CommandPaletteModalProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onOpenChangeRef = useRef(onOpenChange);
  onOpenChangeRef.current = onOpenChange;

  useEffect(() => {
    if (!open) return;
    previousFocusRef.current = document.activeElement as HTMLElement | null;
    const dialogEl = dialogRef.current;
    inputRef.current?.focus({ preventScroll: true });

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onOpenChangeRef.current(false);
        return;
      }
      if (e.key === "Tab" && dialogEl) {
        const focusables = Array.from(
          dialogEl.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
        ).filter((el) => el.getClientRects().length > 0);
        if (focusables.length === 0) {
          e.preventDefault();
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement as HTMLElement | null;
        if (e.shiftKey) {
          if (!active || active === first || !dialogEl.contains(active)) {
            e.preventDefault();
            last.focus({ preventScroll: true });
          }
        } else if (!active || active === last || !dialogEl.contains(active)) {
          e.preventDefault();
          first.focus({ preventScroll: true });
        }
      }
    };

    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      const prev = previousFocusRef.current;
      const active = document.activeElement;
      if (
        prev &&
        prev.isConnected &&
        typeof prev.focus === "function" &&
        (!active || active === document.body || dialogEl?.contains(active))
      ) {
        prev.focus({ preventScroll: true });
      }
    };
  }, [open]);

  if (!open) return null;

  const run = (fn: () => void) => {
    fn();
    onOpenChange(false);
  };

  const go = (nav: TopNavRoute, fallback?: () => void) => {
    if (onSelectNav) onSelectNav(nav);
    else fallback?.();
  };

  const canDuel = Boolean(onSelectNav);
  const canSafety = Boolean(onSelectNav || onOpenWickBacktester);
  const canPicks = Boolean(onSelectNav);

  return (
    // 0ms open: keyboard-summoned, high-frequency surface (no entry animation).
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-[#0E0F0C]/40 px-4 pt-[12vh]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onOpenChange(false);
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-testid="command-palette"
        className="w-full max-w-[560px] overflow-hidden rounded-[24px] border border-[#D5D8D2] bg-white text-[#0E0F0C] shadow-[var(--shadow-floating)]"
      >
        <h2 id={titleId} className="sr-only">
          Quick search
        </h2>
        <Command
          label="Search actions and markets"
          loop
          className="flex flex-col [&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:pt-3 [&_[cmdk-group-heading]]:text-[14px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:text-[#555953]"
        >
          <div className="flex items-center gap-2 border-b border-[#D5D8D2] px-4">
            <svg aria-hidden="true" viewBox="0 0 20 20" className="h-5 w-5 shrink-0 text-[#454745]" fill="none">
              <circle cx="9" cy="9" r="5.75" stroke="currentColor" strokeWidth="1.8" />
              <path d="m13.5 13.5 3.5 3.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            </svg>
            <Command.Input
              ref={inputRef}
              autoFocus
              placeholder="What do you want to do?"
              className="h-14 w-full bg-transparent text-[16px] font-medium text-[#0E0F0C] placeholder:text-[#555953] focus:outline-none"
            />
            <button
              type="button"
              aria-label="Close quick search"
              onClick={() => onOpenChange(false)}
              className="inline-flex min-h-[32px] min-w-[44px] shrink-0 items-center justify-center rounded-full bg-[#F3F5F1] px-3 text-[14px] font-semibold text-[#454745] transition-[background-color,transform] duration-150 hover:bg-[#E8EBE6] active:scale-[0.97]"
            >
              Esc
            </button>
          </div>

          <Command.List className="scroll-pane max-h-[min(420px,60vh)] overflow-y-auto overscroll-contain p-2">
            <Command.Empty className="py-8 text-center text-[15px] text-[#454745]">
              Nothing found
            </Command.Empty>

            <Command.Group heading="Go to">
              <Command.Item
                value="nav-pick"
                keywords={["go to pick", "home", "predict", "price"]}
                onSelect={() => run(() => go("pick"))}
                className={ITEM_CLASS}
              >
                <span>Go to Pick</span>
              </Command.Item>
              <Command.Item
                value="nav-deals"
                keywords={["find best deals", "arbitrage", "edge", "cheap", "odds"]}
                onSelect={() => run(() => go("deals", onSwitchToArb))}
                className={ITEM_CLASS}
              >
                <span>Find best deals</span>
              </Command.Item>
              {canDuel && (
                <Command.Item
                  value="nav-duels"
                  keywords={["challenge a friend", "1v1", "duel", "bet", "vault"]}
                  onSelect={() => run(() => go("duels"))}
                  className={ITEM_CLASS}
                >
                  <span>Challenge a friend 1v1</span>
                </Command.Item>
              )}
              {canSafety && (
                <Command.Item
                  value="nav-safety"
                  keywords={["watch safety replay", "liquidation", "wick", "backtest", "safe"]}
                  onSelect={() => run(() => go("safety", onOpenWickBacktester))}
                  className={ITEM_CLASS}
                >
                  <span>Watch safety replay</span>
                </Command.Item>
              )}
              {canPicks && (
                <Command.Item
                  value="nav-picks"
                  keywords={["my picks", "positions", "portfolio", "activity"]}
                  onSelect={() => run(() => go("picks"))}
                  className={ITEM_CLASS}
                >
                  <span>My Picks</span>
                  {openPositionCount > 0 && <span className={HINT_CLASS}>{openPositionCount}</span>}
                </Command.Item>
              )}
              <Command.Item
                value="nav-guide"
                keywords={["open guide", "how it works", "help", "docs", "learn", "faq"]}
                onSelect={() => run(() => go("guide"))}
                className={ITEM_CLASS}
              >
                <span>Open Guide &amp; how it works</span>
              </Command.Item>
            </Command.Group>

            <Command.Group heading="Quick actions">
              <Command.Item
                value="share-my-pick"
                keywords={["share my pick", "card", "image", "link", "copy"]}
                onSelect={() => run(onOpenShareCard ?? onCopyShareUrl)}
                className={ITEM_CLASS}
              >
                <span>Share my pick</span>
              </Command.Item>
              {onOptimizeEqualize && (
                <Command.Item
                  value="optimize-equalize-payouts"
                  keywords={["equalize payouts", "balance", "even", "wing"]}
                  onSelect={() => run(onOptimizeEqualize)}
                  className={ITEM_CLASS}
                >
                  <span>Equalize payouts</span>
                  <span className={HINT_CLASS}>Same win either way</span>
                </Command.Item>
              )}
              {onOptimizeKelly && (
                <Command.Item
                  value="optimize-best-odds"
                  keywords={["best odds", "kelly", "edge", "optimize", "pyth"]}
                  onSelect={() => run(onOptimizeKelly)}
                  className={ITEM_CLASS}
                >
                  <span>Best odds</span>
                  <span className={HINT_CLASS}>Use live prices</span>
                </Command.Item>
              )}
              <Command.Item
                value="use-demo-wallet"
                keywords={["demo", "wallet", "test", "funds", "try"]}
                onSelect={() => run(onUseFundedDemo)}
                className={ITEM_CLASS}
              >
                <span>Use demo wallet</span>
              </Command.Item>
              <Command.Item
                value="create-market"
                keywords={["create a custom price market", "new", "deploy", "strip"]}
                onSelect={() => run(onOpenCreateStrip)}
                className={ITEM_CLASS}
              >
                <span>Create a custom price market</span>
              </Command.Item>
            </Command.Group>

            <Command.Group heading="Your guess">
              {PRESETS.map((p) => (
                <Command.Item
                  key={p.id}
                  value={`preset-${p.id}`}
                  keywords={[p.label, p.hint, ...p.keywords]}
                  onSelect={() => run(() => onSelectPreset(p.id))}
                  className={ITEM_CLASS}
                >
                  <span>{p.label}</span>
                  <span className={HINT_CLASS}>{p.hint}</span>
                </Command.Item>
              ))}
            </Command.Group>

            <Command.Group heading="Coins">
              {strips.map((s) => {
                const spot = pythPrices[s.asset]?.price;
                const deal = arbRoiByStripId[s.id];
                return (
                  <Command.Item
                    key={s.id}
                    value={`strip-${s.id}`}
                    keywords={[ASSET_NAME[s.asset], s.title, s.shortTitle, s.asset, s.expiryLabel]}
                    onSelect={() => run(() => onSelectStrip(s.id))}
                    className={ITEM_CLASS}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <CryptoLogo asset={s.asset} size={18} />
                      <span className="truncate">{ASSET_NAME[s.asset]}</span>
                      <span className="truncate text-[14px] text-[#555953]">{s.expiryLabel}</span>
                      {deal != null && deal > 0.2 && (
                        <span className="shrink-0 rounded-full bg-[#DCF5E4] px-2 py-0.5 text-[14px] font-semibold text-[#054D28]">
                          Deal
                        </span>
                      )}
                    </span>
                    <span className={HINT_CLASS}>{fmtPrice(spot, s.asset)}</span>
                  </Command.Item>
                );
              })}
            </Command.Group>

            <Command.Group heading="Amount">
              {[10, 25, 50, 100].map((amt) => (
                <Command.Item
                  key={amt}
                  value={`stake-${amt}`}
                  keywords={["put in", "amount", "stake", String(amt)]}
                  onSelect={() => run(() => onSelectStake(amt))}
                  className={ITEM_CLASS}
                >
                  <span>Put in ${amt}</span>
                </Command.Item>
              ))}
            </Command.Group>

            {(openPositionCount > 0 || redeemablePairsCount > 0) && (
              <Command.Group heading="My money">
                {openPositionCount > 0 && (
                  <Command.Item
                    value="flatten-all"
                    keywords={["cash out all", "close", "exit", "sell"]}
                    onSelect={() => run(onFlattenAll)}
                    className={`${ITEM_CLASS} text-[#A72027]`}
                  >
                    <span>Cash out all</span>
                    <span className={HINT_CLASS}>{openPositionCount}</span>
                  </Command.Item>
                )}
                {redeemablePairsCount > 0 && (
                  <Command.Item
                    value="redeem-pairs"
                    keywords={["merge matching pairs", "redeem", "yes no"]}
                    onSelect={() => run(onRedeemPairs)}
                    className={ITEM_CLASS}
                  >
                    <span>Merge matching pairs</span>
                    <span className={HINT_CLASS}>No fee</span>
                  </Command.Item>
                )}
              </Command.Group>
            )}

            <Command.Group heading="Settings">
              {onToggleWorkspaceMode && (
                <Command.Item
                  value="toggle-pro-view"
                  keywords={["pro view", "express", "advanced", "simple", "mode"]}
                  onSelect={() => run(onToggleWorkspaceMode)}
                  className={ITEM_CLASS}
                >
                  <span>{workspaceMode === "pro" ? "Turn off Pro view" : "Turn on Pro view"}</span>
                </Command.Item>
              )}
              {onOpenNetworkTelemetry && (
                <Command.Item
                  value="connection-details"
                  keywords={["connection details", "network", "rpc", "speed", "helius", "orbitflare"]}
                  onSelect={() => run(onOpenNetworkTelemetry)}
                  className={ITEM_CLASS}
                >
                  <span>Connection details</span>
                </Command.Item>
              )}
              <Command.Item
                value="copy-link"
                keywords={["copy link", "url", "share"]}
                onSelect={() => run(onCopyShareUrl)}
                className={ITEM_CLASS}
              >
                <span>Copy link</span>
              </Command.Item>
            </Command.Group>

            <Command.Group heading="Pro tools">
              <Command.Item
                value="toggle-heatmap"
                keywords={["heatmap", "map", "time", "early exit"]}
                onSelect={() => run(onToggleHeatmap)}
                className={ITEM_CLASS}
              >
                <span>Show or hide heatmap</span>
              </Command.Item>
              <Command.Item
                value="toggle-xray"
                keywords={["xray", "x-ray", "transaction", "compute"]}
                onSelect={() => run(onToggleXray)}
                className={ITEM_CLASS}
              >
                <span>Show or hide X-Ray</span>
              </Command.Item>
            </Command.Group>
          </Command.List>
        </Command>
      </div>
    </div>
  );
}
