import React, { useEffect, useId, useRef } from "react";
import { Command } from "cmdk";
import type { ContourStrip } from "../lib/contour-strips";
import type { PythOnChainPrice } from "../lib/pyth-onchain";
import type { SupportedAsset } from "../lib/constants";
import type { StrategyPresetId } from "../lib/payoff-solver";
import { fmtPrice } from "../lib/number-format";

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

interface CommandPaletteModalProps {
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
}

export function CommandPaletteModal({
  open,
  onOpenChange,
  strips,
  pythPrices,
  arbRoiByStripId,
  openPositionCount,
  redeemablePairsCount,
  workspaceMode = "pro",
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

    // Move initial focus immediately to the search combobox input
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
        } else {
          if (!active || active === last || !dialogEl.contains(active)) {
            e.preventDefault();
            first.focus({ preventScroll: true });
          }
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

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/65 pt-[15vh] px-4"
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
        className="surface-floating w-full max-w-[540px] rounded-[8px] border border-[#252C3A] bg-[#12161F] text-[#F3F5F8] overflow-hidden"
      >
        <h2 id={titleId} className="sr-only">
          Contour command palette
        </h2>
        <Command label="Search markets, strategies, and commands" loop className="flex flex-col">
          <div className="flex items-center border-b border-[#1D222D] px-3.5">
            <Command.Input
              ref={inputRef}
              autoFocus
              placeholder="Jump to market, strategy preset, or action…"
              className="h-11 w-full bg-transparent text-[16px] lg:text-[13px] text-[#F3F5F8] placeholder:text-[#7A8394] focus:outline-none"
            />
            <button
              type="button"
              aria-label="Close command palette"
              onClick={() => onOpenChange(false)}
              className="inline-flex min-h-[26px] min-w-[34px] items-center justify-center rounded-[4px] border border-[#252C3A] px-2 py-1 font-num text-[11px] text-[#8E96A4] transition-colors hover:text-[#F3F5F8]"
            >
              Esc
            </button>
          </div>

        <Command.List className="max-h-[340px] overflow-y-auto overscroll-contain [scrollbar-gutter:stable] p-1.5">
          <Command.Empty className="py-6 text-center text-[12px] text-[#7A8394]">
            No matching markets or commands.
          </Command.Empty>

          <Command.Group heading="Markets">
            {strips.map((s) => {
              const spot = pythPrices[s.asset]?.price;
              const arb = arbRoiByStripId[s.id];
              return (
                <Command.Item
                  key={s.id}
                  value={`strip-${s.id}`}
                  keywords={[s.title, s.shortTitle, s.asset]}
                  onSelect={() => run(() => onSelectStrip(s.id))}
                  className="flex cursor-pointer items-center justify-between rounded-[5px] px-2.5 py-2 text-[12.5px] text-[#D6DBE5]"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-medium text-[#F3F5F8] truncate">{s.shortTitle}</span>
                    <span className="truncate text-[11.5px] text-[#9CA5B5]">{s.title}</span>
                  </div>
                  <div className="flex items-center gap-2 font-num text-[11.5px] shrink-0">
                    {arb != null && arb > 0.2 && (
                      <span className="rounded-[4px] bg-[#EAB308]/15 px-1.5 py-0.5 text-[10.5px] font-semibold text-[#EAB308]">
                        Arb +{arb.toFixed(1)}%
                      </span>
                    )}
                    <span className="text-[#8E96A4]">{fmtPrice(spot, s.asset)}</span>
                  </div>
                </Command.Item>
              );
            })}
          </Command.Group>

          <Command.Group heading="Strategies">
            {(
              [
                { id: "straddle", label: "Breakout Straddle", key: "1" },
                { id: "condor", label: "Range Condor", key: "2" },
                { id: "bull_turbo", label: "Zero-Liq Bull Turbo", key: "3" },
                { id: "crash_shield", label: "Tail Crash Shield", key: "4" },
                { id: "custom", label: "Custom Contour", key: "5" },
              ] as const
            ).map((p) => (
              <Command.Item
                key={p.id}
                value={`preset-${p.id}`}
                keywords={[p.label, "strategy", "preset"]}
                onSelect={() => run(() => onSelectPreset(p.id))}
                className="flex cursor-pointer items-center justify-between rounded-[5px] px-2.5 py-1.5 text-[12.5px] text-[#D6DBE5]"
              >
                <span>{p.label}</span>
                <span className="font-num text-[11px] text-[#9CA5B5]">{p.key}</span>
              </Command.Item>
            ))}
            <Command.Item
              value="action-arbitrage"
              keywords={["arbitrage", "dutch book", "coherence"]}
              onSelect={() => run(onSwitchToArb)}
              className="flex cursor-pointer items-center justify-between rounded-[5px] px-2.5 py-1.5 text-[12.5px] text-[#EAB308]"
            >
              <span>Load Dutch-Book Arbitrage</span>
              <span className="font-num text-[11px] text-[#9CA5B5]">A</span>
            </Command.Item>
            {onOptimizeEqualize && (
              <Command.Item
                value="optimize-equalize-payouts"
                keywords={["equalize", "wing", "payout", "balance", "symmetry", "straddle"]}
                onSelect={() => run(onOptimizeEqualize)}
                className="flex cursor-pointer items-center justify-between rounded-[5px] px-2.5 py-1.5 text-[12.5px] text-[#D6DBE5]"
              >
                <span>Equalize strategy wing payouts</span>
                <span className="font-num text-[11px] text-[#9CA5B5]">EQ</span>
              </Command.Item>
            )}
            {onOptimizeKelly && (
              <Command.Item
                value="optimize-kelly-ev"
                keywords={["kelly", "pyth", "ev", "optimize", "alpha", "fair value", "edge"]}
                onSelect={() => run(onOptimizeKelly)}
                className="flex cursor-pointer items-center justify-between rounded-[5px] px-2.5 py-1.5 text-[12.5px] text-[#2BD47D]"
              >
                <span>Optimize weights for Pyth Kelly EV</span>
                <span className="font-num text-[11px] text-[#9CA5B5]">EV</span>
              </Command.Item>
            )}
          </Command.Group>

          <Command.Group heading="Views & execution">
            {onToggleWorkspaceMode && (
              <Command.Item
                value="toggle-desk-mode"
                keywords={["express", "pro", "desk", "mode", "thesis", "toggle"]}
                onSelect={() => run(onToggleWorkspaceMode)}
                className="flex cursor-pointer items-center justify-between rounded-[5px] px-2.5 py-1.5 text-[12.5px] text-[#D6DBE5]"
              >
                <span>
                  {workspaceMode === "express"
                    ? "Switch to Pro desk mode"
                    : "Toggle Express / Pro desk mode"}
                </span>
                <span className="font-num text-[11px] text-[#9CA5B5]">E</span>
              </Command.Item>
            )}
            {onOpenWickBacktester && (
              <Command.Item
                value="open-wick-backtester"
                keywords={["wick", "backtest", "backtester", "72h", "liquidation", "perp"]}
                onSelect={() => run(onOpenWickBacktester)}
                className="flex cursor-pointer items-center justify-between rounded-[5px] px-2.5 py-1.5 text-[12.5px] text-[#D6DBE5]"
              >
                <span>Open 72h wick liquidation backtester</span>
                <span className="font-num text-[11px] text-[#9CA5B5]">W</span>
              </Command.Item>
            )}
            {onOpenShareCard && (
              <Command.Item
                value="open-share-card"
                keywords={["retina", "pnl", "share", "card", "image", "png", "export"]}
                onSelect={() => run(onOpenShareCard)}
                className="flex cursor-pointer items-center justify-between rounded-[5px] px-2.5 py-1.5 text-[12.5px] text-[#D6DBE5]"
              >
                <span>Generate Retina PnL share card</span>
                <span className="font-num text-[11px] text-[#9CA5B5]">PNG</span>
              </Command.Item>
            )}
            {onOpenNetworkTelemetry && (
              <Command.Item
                value="inspect-network-telemetry"
                keywords={[
                  "rpc",
                  "network",
                  "telemetry",
                  "dual",
                  "helius",
                  "orbitflare",
                  "pyth",
                  "latency",
                ]}
                onSelect={() => run(onOpenNetworkTelemetry)}
                className="flex cursor-pointer items-center justify-between rounded-[5px] px-2.5 py-1.5 text-[12.5px] text-[#D6DBE5]"
              >
                <span>Inspect dual-RPC network telemetry</span>
                <span className="font-num text-[11px] text-[#9CA5B5]">RPC</span>
              </Command.Item>
            )}
            <Command.Item
              value="toggle-heatmap"
              keywords={["heatmap", "2d", "price time", "early exit"]}
              onSelect={() => run(onToggleHeatmap)}
              className="flex cursor-pointer items-center justify-between rounded-[5px] px-2.5 py-1.5 text-[12.5px] text-[#D6DBE5]"
            >
              <span>Toggle 2D Price × Time early-exit heatmap</span>
              <span className="font-num text-[11px] text-[#9CA5B5]">H</span>
            </Command.Item>
            <Command.Item
              value="toggle-xray"
              keywords={["xray", "preflight", "compute units", "simulate"]}
              onSelect={() => run(onToggleXray)}
              className="flex cursor-pointer items-center justify-between rounded-[5px] px-2.5 py-1.5 text-[12.5px] text-[#D6DBE5]"
            >
              <span>Toggle Transaction X-Ray BPF preflight</span>
              <span className="font-num text-[11px] text-[#9CA5B5]">X</span>
            </Command.Item>
            <Command.Item
              value="copy-share-url"
              keywords={["share", "link", "url", "copy"]}
              onSelect={() => run(onCopyShareUrl)}
              className="flex cursor-pointer items-center justify-between rounded-[5px] px-2.5 py-1.5 text-[12.5px] text-[#D6DBE5]"
            >
              <span>Copy shareable strategy URL</span>
              <span className="font-num text-[11px] text-[#9CA5B5]">S</span>
            </Command.Item>
            <Command.Item
              value="new-strip"
              keywords={["deploy", "create", "strip", "group"]}
              onSelect={() => run(onOpenCreateStrip)}
              className="flex cursor-pointer items-center justify-between rounded-[5px] px-2.5 py-1.5 text-[12.5px] text-[#D6DBE5]"
            >
              <span>Deploy new 4-leg outcome strip</span>
              <span className="font-num text-[11px] text-[#9CA5B5]">N</span>
            </Command.Item>
          </Command.Group>

          <Command.Group heading="Positions & account">
            {openPositionCount > 0 && (
              <Command.Item
                value="flatten-all"
                keywords={["flatten", "close all", "exit", "positions"]}
                onSelect={() => run(onFlattenAll)}
                className="flex cursor-pointer items-center justify-between rounded-[5px] px-2.5 py-1.5 text-[12.5px] text-[#FF5C70]"
              >
                <span>Flatten all open positions ({openPositionCount} legs)</span>
                <span className="font-num text-[11px] text-[#9CA5B5]">Atomic</span>
              </Command.Item>
            )}
            {redeemablePairsCount > 0 && (
              <Command.Item
                value="redeem-pairs"
                keywords={["redeem", "pair", "zero fee", "yes no"]}
                onSelect={() => run(onRedeemPairs)}
                className="flex cursor-pointer items-center justify-between rounded-[5px] px-2.5 py-1.5 text-[12.5px] text-[#2BD47D]"
              >
                <span>Redeem matched Yes+No pairs (0% fee)</span>
                <span className="font-num text-[11px] text-[#9CA5B5]">{redeemablePairsCount}</span>
              </Command.Item>
            )}
            {[10, 25, 50, 100].map((amt) => (
              <Command.Item
                key={amt}
                value={`stake-${amt}`}
                keywords={["order size", "stake", String(amt)]}
                onSelect={() => run(() => onSelectStake(amt))}
                className="flex cursor-pointer items-center justify-between rounded-[5px] px-2.5 py-1.5 text-[12.5px] text-[#D6DBE5]"
              >
                <span>Set order size to ${amt}</span>
                <span className="font-num text-[11px] text-[#9CA5B5]">${amt}</span>
              </Command.Item>
            ))}
            <Command.Item
              value="use-demo-wallet"
              keywords={["demo", "cusdc", "wallet", "funded"]}
              onSelect={() => run(onUseFundedDemo)}
              className="flex cursor-pointer items-center justify-between rounded-[5px] px-2.5 py-1.5 text-[12.5px] text-[#2BD47D]"
            >
              <span>Use funded Devnet cUSDC account</span>
            </Command.Item>
          </Command.Group>
        </Command.List>
        </Command>
      </div>
    </div>
  );
}
