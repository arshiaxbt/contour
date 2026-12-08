import React, { useEffect, useRef, useState } from "react";
import { Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { useUnifiedWallet } from "../context/WalletContext";
import { DEVNET_USDC_MINT, type SupportedAsset } from "../lib/constants";
import { buildContourStripNames } from "../lib/contour-strips";
import type { PythOnChainPrice } from "../lib/pyth-onchain";
import { CryptoLogo } from "./CryptoLogo";

export interface CreateStripModalProps {
  open: boolean;
  onClose: () => void;
  pythPrices: Record<SupportedAsset, PythOnChainPrice | null>;
  onCreatedGroup: (groupPda: string) => Promise<void>;
}

const COINS: ReadonlyArray<{ id: SupportedAsset; name: string }> = [
  { id: "SOL", name: "Solana" },
  { id: "BTC", name: "Bitcoin" },
  { id: "ETH", name: "Ethereum" },
];

const FALLBACK_SPOT: Record<SupportedAsset, number> = { SOL: 61.0, BTC: 46650, ETH: 1456 };

function fmtUsd(n: number, asset: SupportedAsset): string {
  const digits = asset === "BTC" || n >= 1000 ? 0 : 2;
  return `$${n.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
}

const FIELD_LABEL = "block text-[14px] font-semibold text-[#454745]";
const FIELD_INPUT =
  "mt-1.5 h-12 w-full rounded-[14px] border border-[#D5D8D2] bg-[#F3F5F1] px-3.5 text-[16px] font-semibold text-[#0E0F0C] tabular-nums transition-[border-color,background-color] duration-150 hover:border-[#B9BDB5] focus:border-[#163300] focus:bg-white focus:outline-none";

export function CreateStripModal({
  open,
  onClose,
  pythPrices,
  onCreatedGroup,
}: CreateStripModalProps) {
  const wallet = useUnifiedWallet();
  const [asset, setAsset] = useState<SupportedAsset>("SOL");
  const [spanPct, setSpanPct] = useState(3.0);
  const [durationHours, setDurationHours] = useState(24);
  const [budgetPerLeg, setBudgetPerLeg] = useState(25);
  const [creating, setCreating] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const firstFieldRef = useRef<HTMLInputElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const creatingRef = useRef(creating);
  creatingRef.current = creating;

  useEffect(() => {
    if (!open) return;
    const previousFocus =
      typeof document !== "undefined" ? (document.activeElement as HTMLElement | null) : null;

    const focusFrame = window.requestAnimationFrame(() => {
      const checked = dialogRef.current?.querySelector<HTMLInputElement>(
        'input[name="strip-asset"]:checked',
      );
      if (checked) checked.focus();
      else if (firstFieldRef.current) firstFieldRef.current.focus();
      else dialogRef.current?.focus();
    });

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !creatingRef.current) {
        e.preventDefault();
        onCloseRef.current();
        return;
      }
      if (e.key === "Tab" && dialogRef.current) {
        const dialog = dialogRef.current;
        const focusables = Array.from(
          dialog.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
          ),
        ).filter((el) => {
          if (el.getClientRects().length === 0) return false;
          // Only the checked radio in a group is a tab stop.
          if (el instanceof HTMLInputElement && el.type === "radio" && !el.checked) return false;
          return true;
        });

        if (focusables.length === 0) {
          e.preventDefault();
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement as HTMLElement | null;

        if (e.shiftKey) {
          if (!active || active === first || !dialog.contains(active)) {
            e.preventDefault();
            last.focus();
          }
        } else if (!active || active === last || !dialog.contains(active)) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.cancelAnimationFrame(focusFrame);
      window.removeEventListener("keydown", onKeyDown);
      if (
        previousFocus &&
        typeof previousFocus.focus === "function" &&
        document.contains(previousFocus)
      ) {
        previousFocus.focus();
      }
    };
  }, [open]);

  if (!open) return null;

  const spot = pythPrices[asset]?.price ?? FALLBACK_SPOT[asset];
  const preview = buildContourStripNames(asset, spot, spanPct, `${durationHours}H`);
  const [t1, t2, t3] = preview.thresholds;
  const zones = [
    { label: "Under", range: fmtUsd(t1, asset) },
    { label: "Between", range: `${fmtUsd(t1, asset)} to ${fmtUsd(t2, asset)}` },
    { label: "Between", range: `${fmtUsd(t2, asset)} to ${fmtUsd(t3, asset)}` },
    { label: "Over", range: fmtUsd(t3, asset) },
  ];
  const totalSeed = budgetPerLeg * 4;

  const handleLaunch = async () => {
    const targetMint = wallet.cusdcMint ?? DEVNET_USDC_MINT;
    const mintClient = wallet.clientForMint(targetMint);
    if (!mintClient) {
      setError("Connect a wallet first.");
      return;
    }
    setError(null);

    const sol = wallet.balances?.sol ?? 0;
    if (sol < 0.16) {
      setError(`You need about 0.16 test SOL for network fees. You have ${sol.toFixed(2)}.`);
      return;
    }
    const avail = wallet.cusdcMint ? (wallet.balances?.cusdc ?? 0) : (wallet.balances?.musdc ?? 0);
    if (avail < totalSeed) {
      setError(`You need $${totalSeed} to start this market.`);
      return;
    }

    setCreating(true);
    try {
      const res = await mintClient.flows.createGroup(
        {
          name: preview.groupName,
          legNames: preview.legNames,
          durationSecs: Math.max(durationHours * 3600, 300),
          budgetPerLegUsdc: budgetPerLeg,
        },
        (label, step) => setProgress(`Step ${step}: ${label}`),
      );
      toast.success(`${COINS.find((c) => c.id === asset)?.name ?? asset} market created`);
      await onCreatedGroup(res.groupPda);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setCreating(false);
      setProgress(null);
    }
  };

  return (
    <div
      className="dialog-backdrop fixed inset-0 z-50 flex items-center justify-center bg-[#0E0F0C]/40 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !creating) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="create-strip-title"
        aria-busy={creating}
        data-testid="create-strip-modal"
        tabIndex={-1}
        className="surface-floating scroll-pane max-h-[calc(100dvh-32px)] w-full max-w-[480px] overflow-y-auto rounded-[24px] bg-white p-6 text-[#0E0F0C] focus:outline-none"
      >
        <div className="flex items-start justify-between gap-4">
          <h2
            id="create-strip-title"
            className="font-display text-[24px] font-extrabold leading-[1.15] tracking-[-0.02em] text-[#163300]"
          >
            Create a custom price market
          </h2>
          <button
            type="button"
            disabled={creating}
            onClick={onClose}
            aria-label="Close"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#F3F5F1] text-[#454745] transition-[background-color,transform] duration-150 hover:bg-[#E8EBE6] hover:text-[#163300] active:scale-[0.97] disabled:opacity-50"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <fieldset id="strip-asset" className="mt-5">
          <legend className={FIELD_LABEL}>Coin</legend>
          <div className="mt-1.5 grid grid-cols-3 gap-2">
            {COINS.map((c, i) => (
              <label key={c.id} className="relative block">
                <input
                  ref={i === 0 ? firstFieldRef : undefined}
                  type="radio"
                  name="strip-asset"
                  value={c.id}
                  checked={asset === c.id}
                  onChange={() => setAsset(c.id)}
                  className="peer sr-only"
                />
                <span className="flex h-12 cursor-pointer select-none items-center justify-center gap-2 rounded-full border border-[#D5D8D2] bg-white text-[15px] font-semibold text-[#454745] transition-[background-color,border-color,color,transform] duration-150 hover:border-[#B9BDB5] active:scale-[0.97] peer-checked:border-[#163300] peer-checked:bg-[#E2F6D5] peer-checked:text-[#163300] peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[#163300]">
                  <CryptoLogo asset={c.id} size={20} />
                  <span>{c.name}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        <div className="mt-4 grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="strip-span" className={FIELD_LABEL}>
              Zone width (%)
            </label>
            <input
              id="strip-span"
              type="number"
              inputMode="decimal"
              min={1}
              max={15}
              step={0.5}
              value={spanPct}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v)) setSpanPct(Math.min(15, Math.max(1, v)));
              }}
              className={FIELD_INPUT}
            />
          </div>
          <div>
            <label htmlFor="strip-hours" className={FIELD_LABEL}>
              Ends in (hours)
            </label>
            <input
              id="strip-hours"
              type="number"
              inputMode="numeric"
              min={1}
              max={240}
              value={durationHours}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v)) setDurationHours(Math.min(240, Math.max(1, v)));
              }}
              className={FIELD_INPUT}
            />
          </div>
        </div>

        <div className="mt-4">
          <label htmlFor="strip-seed" className={FIELD_LABEL}>
            Starting money per zone
          </label>
          <div className="relative">
            <span
              aria-hidden="true"
              className="pointer-events-none absolute left-3.5 top-1/2 mt-[3px] -translate-y-1/2 text-[16px] font-semibold text-[#555953]"
            >
              $
            </span>
            <input
              id="strip-seed"
              type="number"
              inputMode="numeric"
              min={10}
              max={250}
              value={budgetPerLeg}
              aria-describedby="strip-seed-total"
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v)) setBudgetPerLeg(Math.min(250, Math.max(10, v)));
              }}
              className={`${FIELD_INPUT} pl-7`}
            />
          </div>
          <p id="strip-seed-total" className="mt-1.5 text-[14px] text-[#555953] tabular-nums">
            ${totalSeed} total
          </p>
        </div>

        <div className="mt-5 rounded-[20px] bg-[#F3F5F1] p-4">
          <div className="flex items-baseline justify-between gap-2">
            <h3 className="text-[14px] font-semibold text-[#454745]">Your 4 price zones</h3>
            <span className="text-[14px] text-[#555953] tabular-nums">Now {fmtUsd(spot, asset)}</span>
          </div>
          <ul className="mt-3 grid grid-cols-2 gap-2">
            {zones.map((z, idx) => (
              <li key={idx} className="rounded-[14px] bg-white px-3 py-2.5">
                <span className="block text-[14px] text-[#555953]">{z.label}</span>
                <span className="font-display block truncate text-[16px] font-extrabold tracking-[-0.01em] text-[#163300] tabular-nums">
                  {z.range}
                </span>
              </li>
            ))}
          </ul>
        </div>

        {progress && (
          <p
            role="status"
            aria-live="polite"
            className="mt-4 rounded-[14px] bg-[#E2F6D5] px-3.5 py-2.5 text-[14px] font-medium text-[#163300]"
          >
            {progress}
          </p>
        )}
        {error && (
          <p
            role="alert"
            className="mt-4 rounded-[14px] bg-[#FCE8E9] px-3.5 py-2.5 text-[14px] font-medium text-[#A72027]"
          >
            {error}
          </p>
        )}

        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button
            type="button"
            disabled={creating}
            onClick={onClose}
            className="surface-pill inline-flex min-h-[48px] items-center justify-center rounded-full px-5 text-[15px] font-semibold active:scale-[0.97] disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={creating}
            onClick={() => void handleLaunch()}
            className="wise-cta inline-flex min-h-[48px] items-center justify-center gap-2 px-6 text-[16px] active:scale-[0.97] disabled:opacity-60"
          >
            {creating && <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden="true" />}
            {creating ? "Creating…" : "Create market"}
          </button>
        </div>
      </div>
    </div>
  );
}
