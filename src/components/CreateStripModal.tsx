import React, { useState } from "react";
import { Loader2, PlusCircle, X } from "lucide-react";
import { useUnifiedWallet } from "../context/WalletContext";
import type { SupportedAsset } from "../lib/constants";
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

  if (!open) return null;

  const spot = pythPrices[asset]?.price ?? (asset === "SOL" ? 61.5 : asset === "BTC" ? 46850 : 1463);
  const preview = buildContourStripNames(asset, spot, spanPct, `${durationHours}H`);

  const handleLaunch = async () => {
    if (!wallet.client) return;
    setError(null);
    if ((wallet.balances?.sol ?? 0) < 0.16) {
      setError(
        `Creating a 4-leg GroupMarket requires ~0.16 Devnet SOL for on-chain rent (current balance: ${(wallet.balances?.sol ?? 0).toFixed(4)} SOL). Connect a funded Solflare/Phantom Devnet wallet or fund your builder key.`,
      );
      return;
    }
    if ((wallet.balances?.usdc ?? 0) < budgetPerLeg * 4) {
      setError(`Requires ${budgetPerLeg * 4} mUSDC total seed liquidity.`);
      return;
    }

    setCreating(true);
    try {
      const res = await wallet.client.flows.createGroup(
        {
          name: preview.groupName,
          legNames: preview.legNames,
          durationSecs: Math.max(durationHours * 3600, 300),
          budgetPerLegUsdc: budgetPerLeg,
        },
        (label, step) => setProgress(`Step ${step}: ${label}`),
      );
      setProgress(`Group deployed! PDA ${res.groupPda.slice(0, 8)}…`);
      await onCreatedGroup(res.groupPda);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
      <div className="w-full max-w-lg rounded-[4px] border border-[#2C3545] bg-[#0E1116] p-4 shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#1C212B] pb-2.5">
          <div className="flex items-center gap-2">
            <PlusCircle className="h-4 w-4 text-[#00E599]" />
            <h3 className="text-[13px] font-bold tracking-wider text-[#E6EAF2]">
              DEPLOY NEW 4-LEG PYTH CONTOUR STRIP
            </h3>
          </div>
          <button onClick={onClose} className="text-[#8A94A6] hover:text-[#E6EAF2]">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-3 grid grid-cols-3 gap-2">
          <div>
            <label className="block text-[10px] font-semibold text-[#8A94A6]">ASSET</label>
            <select
              value={asset}
              onChange={(e) => setAsset(e.target.value as SupportedAsset)}
              className="mt-1 w-full rounded-[3px] border border-[#2C3545] bg-[#08090C] px-2 py-1.5 font-mono-num text-[12px] text-[#E6EAF2]"
            >
              <option value="SOL">SOL/USD</option>
              <option value="BTC">BTC/USD</option>
              <option value="ETH">ETH/USD</option>
            </select>
          </div>
          <div>
            <label className="block text-[10px] font-semibold text-[#8A94A6]">BUCKET WIDTH (%)</label>
            <input
              type="number"
              min={1}
              max={15}
              step={0.5}
              value={spanPct}
              onChange={(e) => setSpanPct(Math.max(1, Number(e.target.value)))}
              className="mt-1 w-full rounded-[3px] border border-[#2C3545] bg-[#08090C] px-2 py-1.5 font-mono-num text-[12px] text-[#E6EAF2]"
            />
          </div>
          <div>
            <label className="block text-[10px] font-semibold text-[#8A94A6]">EXPIRY (HOURS)</label>
            <input
              type="number"
              min={1}
              max={240}
              value={durationHours}
              onChange={(e) => setDurationHours(Math.max(1, Number(e.target.value)))}
              className="mt-1 w-full rounded-[3px] border border-[#2C3545] bg-[#08090C] px-2 py-1.5 font-mono-num text-[12px] text-[#E6EAF2]"
            />
          </div>
        </div>

        <div className="mt-3">
          <label className="block text-[10px] font-semibold text-[#8A94A6]">
            SEED LIQUIDITY PER LEG (mUSDC × 4 = ${budgetPerLeg * 4} TOTAL)
          </label>
          <input
            type="number"
            min={10}
            max={250}
            value={budgetPerLeg}
            onChange={(e) => setBudgetPerLeg(Math.max(10, Number(e.target.value)))}
            className="mt-1 w-full rounded-[3px] border border-[#2C3545] bg-[#08090C] px-2.5 py-1.5 font-mono-num text-[12px] text-[#E6EAF2]"
          />
        </div>

        {/* Preview of Self-Describing On-Chain Metadata */}
        <div className="mt-3 rounded-[3px] border border-[#1C212B] bg-[#08090C] p-2.5 font-mono-num text-[10.5px]">
          <div className="text-[9.5px] uppercase text-[#5A6475]">
            SELF-DESCRIBING ON-CHAIN GROUP & LEG NAMES (ANCHORED TO LIVE PYTH SPOT)
          </div>
          <div className="mt-1 font-bold text-[#38BDF8]">{preview.groupName}</div>
          <div className="mt-1.5 grid grid-cols-2 gap-1 text-[#E6EAF2]">
            {preview.legNames.map((ln, idx) => (
              <div key={idx} className="rounded-[2px] border border-[#1C212B] px-1.5 py-1">
                L{idx}: {ln}
              </div>
            ))}
          </div>
        </div>

        {progress && (
          <div className="mt-2.5 rounded-[3px] border border-[#38BDF8]/40 bg-[#38BDF8]/10 px-2.5 py-1.5 font-mono-num text-[10.5px] text-[#38BDF8]">
            {progress}
          </div>
        )}

        {error && (
          <div className="mt-2.5 rounded-[3px] border border-[#FF4D6A]/50 bg-[#FF4D6A]/10 px-2.5 py-1.5 text-[10.5px] text-[#FF4D6A]">
            {error}
          </div>
        )}

        <div className="mt-4 flex justify-end gap-2">
          <button
            onClick={onClose}
            className="rounded-[3px] border border-[#1C212B] px-3 py-1.5 text-[11px] text-[#8A94A6] hover:text-[#E6EAF2]"
          >
            Cancel
          </button>
          <button
            disabled={creating}
            onClick={() => void handleLaunch()}
            className="flex items-center gap-1.5 rounded-[3px] bg-[#00E599] px-4 py-1.5 text-[11px] font-bold text-[#08090C] hover:bg-[#00cf89] disabled:opacity-50"
          >
            {creating && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            Deploy GroupMarket On-Chain
          </button>
        </div>
      </div>
    </div>
  );
}
