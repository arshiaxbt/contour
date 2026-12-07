import React, { useEffect, useRef, useState } from "react";
import { Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { useUnifiedWallet } from "../context/WalletContext";
import { DEVNET_USDC_MINT, type SupportedAsset } from "../lib/constants";
import { buildContourStripNames } from "../lib/contour-strips";
import type { PythOnChainPrice } from "../lib/pyth-onchain";

interface CreateStripModalProps {
  open: boolean;
  onClose: () => void;
  pythPrices: Record<SupportedAsset, PythOnChainPrice | null>;
  onCreatedGroup: (groupPda: string) => Promise<void>;
}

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
  const assetSelectRef = useRef<HTMLSelectElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const creatingRef = useRef(creating);
  creatingRef.current = creating;

  useEffect(() => {
    if (!open) return;
    const previousFocus =
      typeof document !== "undefined" ? (document.activeElement as HTMLElement | null) : null;

    const focusFrame = window.requestAnimationFrame(() => {
      if (assetSelectRef.current) {
        assetSelectRef.current.focus();
      } else {
        dialogRef.current?.focus();
      }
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
        ).filter((el) => el.offsetParent !== null || el.getClientRects().length > 0);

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
        } else {
          if (!active || active === last || !dialog.contains(active)) {
            e.preventDefault();
            first.focus();
          }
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

  const spot = pythPrices[asset]?.price ?? (asset === "SOL" ? 61.0 : asset === "BTC" ? 46650 : 1456);
  const preview = buildContourStripNames(asset, spot, spanPct, `${durationHours}H`);

  const handleLaunch = async () => {
    const targetMint = wallet.cusdcMint ?? DEVNET_USDC_MINT;
    const mintClient = wallet.clientForMint(targetMint);
    if (!mintClient) return;
    setError(null);

    if ((wallet.balances?.sol ?? 0) < 0.16) {
      setError(
        `Creating a 4-leg GroupMarket requires ~0.16 Devnet SOL for rent (current: ${(wallet.balances?.sol ?? 0).toFixed(4)} SOL).`,
      );
      return;
    }
    const avail = wallet.cusdcMint ? (wallet.balances?.cusdc ?? 0) : (wallet.balances?.musdc ?? 0);
    if (avail < budgetPerLeg * 4) {
      setError(`Requires ${budgetPerLeg * 4} collateral total across 4 legs.`);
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
      toast.success(`Deployed ${asset} 4-leg strip on Solana Devnet`);
      await onCreatedGroup(res.groupPda);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setCreating(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !creating) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="create-strip-title"
        data-testid="create-strip-modal"
        tabIndex={-1}
        className="surface-floating w-full max-w-lg rounded-[8px] border border-[#252C3A] bg-[#12161F] p-5 shadow-2xl overscroll-contain"
      >
        <div className="flex items-center justify-between pb-3 border-b border-[#1D222D]">
          <h2 id="create-strip-title" className="text-[15px] font-semibold text-[#F3F5F8]">
            Deploy 4-leg outcome strip
          </h2>
          <button
            type="button"
            disabled={creating}
            onClick={onClose}
            aria-label="Close modal"
            className="inline-flex h-7 w-7 items-center justify-center rounded-[4px] text-[#8E96A4] hover:bg-[#161A23] hover:text-[#F3F5F8]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-4 grid grid-cols-3 gap-3">
          <div>
            <label htmlFor="strip-asset" className="block text-[11.5px] text-[#8E96A4]">
              Asset
            </label>
            <select
              ref={assetSelectRef}
              id="strip-asset"
              value={asset}
              onChange={(e) => setAsset(e.target.value as SupportedAsset)}
              className="mt-1 w-full rounded-[5px] border border-[#252C3A] bg-[#0B0D11] px-2.5 py-1.5 font-num text-[12px] text-[#F3F5F8]"
            >
              <option value="SOL">SOL/USD</option>
              <option value="BTC">BTC/USD</option>
              <option value="ETH">ETH/USD</option>
            </select>
          </div>
          <div>
            <label htmlFor="strip-span" className="block text-[11.5px] text-[#8E96A4]">
              Band width (%)
            </label>
            <input
              id="strip-span"
              type="number"
              min={1}
              max={15}
              step={0.5}
              value={spanPct}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v)) setSpanPct(Math.min(15, Math.max(1, v)));
              }}
              className="mt-1 w-full rounded-[5px] border border-[#252C3A] bg-[#0B0D11] px-2.5 py-1.5 font-num text-[12px] text-[#F3F5F8]"
            />
          </div>
          <div>
            <label htmlFor="strip-hours" className="block text-[11.5px] text-[#8E96A4]">
              Expiry (hours)
            </label>
            <input
              id="strip-hours"
              type="number"
              min={1}
              max={240}
              value={durationHours}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v)) setDurationHours(Math.min(240, Math.max(1, v)));
              }}
              className="mt-1 w-full rounded-[5px] border border-[#252C3A] bg-[#0B0D11] px-2.5 py-1.5 font-num text-[12px] text-[#F3F5F8]"
            />
          </div>
        </div>

        <div className="mt-3">
          <label htmlFor="strip-seed" className="block text-[11.5px] text-[#8E96A4]">
            Seed liquidity per leg (${budgetPerLeg * 4} total)
          </label>
          <input
            id="strip-seed"
            type="number"
            min={10}
            max={250}
            value={budgetPerLeg}
            onChange={(e) => {
              const v = Number(e.target.value);
              if (Number.isFinite(v)) setBudgetPerLeg(Math.min(250, Math.max(10, v)));
            }}
            className="mt-1 w-full rounded-[5px] border border-[#252C3A] bg-[#0B0D11] px-3 py-1.5 font-num text-[12px] text-[#F3F5F8]"
          />
        </div>

        <div className="mt-4 rounded-[6px] border border-[#1D222D] bg-[#0B0D11] p-3 text-[11.5px]">
          <div className="text-[#7A8394]">On-chain strike bands anchored to Pyth spot</div>
          <div className="mt-2 grid grid-cols-2 gap-1.5 font-num text-[#D6DBE5]">
            {preview.legNames.map((ln, idx) => (
              <div key={idx} className="truncate">
                {ln}
              </div>
            ))}
          </div>
        </div>

        {progress && (
          <p role="status" aria-live="polite" className="mt-3 font-num text-[11.5px] text-[#4C8DFF]">
            {progress}
          </p>
        )}
        {error && (
          <p role="alert" className="mt-3 text-[11.5px] text-[#FF5C70]">
            {error}
          </p>
        )}

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            disabled={creating}
            onClick={onClose}
            className="min-h-[32px] rounded-[5px] border border-[#252C3A] px-3.5 py-1.5 text-[12px] text-[#8E96A4] hover:text-[#F3F5F8]"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={creating}
            onClick={() => void handleLaunch()}
            className="inline-flex min-h-[32px] items-center gap-1.5 rounded-[5px] bg-[#2BD47D] px-4 py-1.5 text-[12px] font-semibold text-[#08120C] hover:bg-[#35de87] disabled:opacity-50"
          >
            {creating && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
            Deploy strip
          </button>
        </div>
      </div>
    </div>
  );
}
