import React from "react";
import { Activity, Layers, Radio, Scale, Swords, X } from "lucide-react";

interface JudgeGuideModalProps {
  open: boolean;
  onClose: () => void;
}

export function JudgeGuideModal({ open, onClose }: JudgeGuideModalProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
      <div className="w-full max-w-xl rounded-[4px] border border-[#2C3545] bg-[#0E1116] p-5 shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#1C212B] pb-3">
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-[#00E599]" />
            <h2 className="text-[14px] font-bold tracking-wider text-[#E6EAF2]">
              CONTOUR — 30-SECOND ARCHITECTURE & JUDGE GUIDE
            </h2>
          </div>
          <button onClick={onClose} className="text-[#8A94A6] hover:text-[#E6EAF2]">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-3 space-y-3 text-[12px] leading-relaxed text-[#8A94A6]">
          <div className="flex gap-2.5">
            <Layers className="mt-0.5 h-4 w-4 shrink-0 text-[#00E599]" />
            <div>
              <strong className="text-[#E6EAF2]">1. Non-Linear Perps with Zero Wick Liquidation:</strong>{" "}
              Linear perps liquidate both longs and shorts on intra-window volatility wicks.
              CONTOUR packs multiple <code className="font-mono-num text-[#E6EAF2]">pm-AMM</code>{" "}
              outcome swaps (<code className="font-mono-num">client.ix.swap</code>) into{" "}
              <strong className="text-[#00E599]">1 atomic Solana transaction</strong> to express
              Breakout Straddles, Range Condors, Zero-Liq Bull Turbos, or Custom Sculpted payoffs.
            </div>
          </div>

          <div className="flex gap-2.5">
            <Scale className="mt-0.5 h-4 w-4 shrink-0 text-[#F5A623]" />
            <div>
              <strong className="text-[#E6EAF2]">2. Live Multi-Outcome Dutch-Book Arbitrage:</strong>{" "}
              Switch to the <strong className="text-[#F5A623]">COHERENCE ARB</strong> tab on{" "}
              <code className="font-mono-num">SOL BAND</code> or{" "}
              <code className="font-mono-num">REL PERP</code>. Because each{" "}
              <code className="font-mono-num">GroupMarket</code> leg trades on an independent
              Gaussian curve, CONTOUR scans <code className="font-mono-num">ΣP ≠ 100%</code> and
              computes exact net-of-2%-fee risk-free Buy-All-NO / Buy-All-YES arbitrage bundles.
            </div>
          </div>

          <div className="flex gap-2.5">
            <Radio className="mt-0.5 h-4 w-4 shrink-0 text-[#38BDF8]" />
            <div>
              <strong className="text-[#E6EAF2]">3. Direct On-Chain Solana Devnet Pyth Oracles:</strong>{" "}
              Every spot price is decoded straight from Solana Devnet Pyth Push{" "}
              <code className="font-mono-num">PriceUpdateV2</code> accounts in one batched RPC call
              (zero API keys, zero Hermes 401 failures), powering deterministic settlement proofs.
            </div>
          </div>

          <div className="flex gap-2.5">
            <Swords className="mt-0.5 h-4 w-4 shrink-0 text-[#00E599]" />
            <div>
              <strong className="text-[#E6EAF2]">4. 1-Tap Burner + BetVault v2 + Quant Lab:</strong>{" "}
              Auto-funded Devnet burner signs with zero popups (or connect Solflare/Phantom). If
              the public pm-AMM Devnet faucet hits its daily 429 cap, Preflight Mode compiles real
              Anchor instructions &amp; verifies packet size (&le;1,232B) against live Devnet state.
            </div>
          </div>
        </div>

        <div className="mt-4 flex items-center justify-between border-t border-[#1C212B] pt-3 text-[11px]">
          <span className="font-mono-num text-[#5A6475]">
            PROGRAM: GV1FMG…wN16y · HOTKEYS: [1-5] PRESETS
          </span>
          <button
            onClick={onClose}
            className="rounded-[3px] bg-[#00E599] px-4 py-1.5 font-bold text-[#08090C] hover:bg-[#00cf89]"
          >
            Enter Terminal
          </button>
        </div>
      </div>
    </div>
  );
}
