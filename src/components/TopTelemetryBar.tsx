import React, { useState } from "react";
import { WalletMultiButton } from "@solana/wallet-adapter-react-ui";
import {
  Activity,
  AlertTriangle,
  Check,
  Copy,
  ExternalLink,
  HelpCircle,
  Plus,
  RefreshCw,
  RotateCcw,
  Settings,
  Zap,
} from "lucide-react";
import { useUnifiedWallet } from "../context/WalletContext";
import {
  DEFAULT_DEVNET_RPC,
  PYTH_DEVNET_FEEDS,
  shortenAddr,
  solscanAccount,
  type SupportedAsset,
} from "../lib/constants";
import type { ContourStrip } from "../lib/contour-strips";
import type { PythOnChainPrice } from "../lib/pyth-onchain";

interface TopTelemetryBarProps {
  strips: ContourStrip[];
  activeStrip: ContourStrip | null;
  onSelectStrip: (pda: string) => void;
  pythPrices: Record<SupportedAsset, PythOnChainPrice | null>;
  sumProb: number | null;
  rpcLatencyMs: number | null;
  onJumpToArb: () => void;
  onOpenCreateStrip: () => void;
  onOpenJudgeGuide: () => void;
  onManualRefresh: () => void;
  refreshing: boolean;
}

export function TopTelemetryBar({
  strips,
  activeStrip,
  onSelectStrip,
  pythPrices,
  sumProb,
  rpcLatencyMs,
  onJumpToArb,
  onOpenCreateStrip,
  onOpenJudgeGuide,
  onManualRefresh,
  refreshing,
}: TopTelemetryBarProps) {
  const wallet = useUnifiedWallet();
  const [rpcModalOpen, setRpcModalOpen] = useState(false);
  const [rpcInput, setRpcInput] = useState(wallet.rpcUrl);
  const [burnerMenuOpen, setBurnerMenuOpen] = useState(false);
  const [copiedKey, setCopiedKey] = useState(false);
  const [faucetMsg, setFaucetMsg] = useState<string | null>(null);

  const driftPct = sumProb != null ? (sumProb - 1) * 100 : 0;
  const arbAlert = sumProb != null && Math.abs(driftPct) >= 2.0;

  const handleCopyKey = () => {
    const key = wallet.exportBurnerKey();
    if (key) {
      navigator.clipboard?.writeText(key);
      setCopiedKey(true);
      setTimeout(() => setCopiedKey(false), 1800);
    }
  };

  const handleFaucet = async () => {
    setFaucetMsg("Requesting...");
    const res = await wallet.requestFaucetTopup();
    setFaucetMsg(res.funded ? "+1,000 mUSDC" : res.reason || "Rate limited");
    setTimeout(() => setFaucetMsg(null), 3500);
  };

  return (
    <header className="sticky top-0 z-30 border-b border-[#1C212B] bg-[#08090C]/95 backdrop-blur-sm">
      <div className="flex h-12 items-center justify-between gap-2 px-3">
        {/* Left: Brand + Strip Switcher */}
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex items-center gap-2 shrink-0">
            <div className="flex h-6 w-6 items-center justify-center rounded-[3px] border border-[#00E599]/50 bg-[#00E599]/10">
              <Activity className="h-3.5 w-3.5 text-[#00E599]" />
            </div>
            <div className="leading-none">
              <span className="text-[13px] font-bold tracking-[0.14em] text-[#E6EAF2]">
                CONTOUR
              </span>
              <span className="ml-1.5 hidden xl:inline-block rounded-[2px] border border-[#1C212B] bg-[#0E1116] px-1.5 py-0.5 font-mono-num text-[9px] tracking-wider text-[#8A94A6]">
                PM-AMM · DEVNET
              </span>
            </div>
          </div>

          <div className="h-5 w-px bg-[#1C212B]" />

          {/* Active Strip Selector */}
          <div className="flex items-center gap-1 overflow-x-auto">
            {strips.map((strip) => {
              const isActive = activeStrip?.id === strip.id;
              return (
                <button
                  key={strip.id}
                  onClick={() => onSelectStrip(strip.id)}
                  className={`flex items-center gap-1.5 rounded-[3px] border px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                    isActive
                      ? "border-[#00E599]/60 bg-[#00E599]/10 text-[#E6EAF2]"
                      : "border-[#1C212B] bg-[#0E1116] text-[#8A94A6] hover:border-[#2C3545] hover:text-[#E6EAF2]"
                  }`}
                >
                  <span className="font-bold">{strip.shortTitle}</span>
                  <span className="font-mono-num text-[9.5px] text-[#8A94A6]">
                    {strip.expiryLabel}
                  </span>
                </button>
              );
            })}

            <button
              onClick={onOpenCreateStrip}
              title="Launch new 4-leg Contour Strip on Devnet"
              className="flex items-center gap-1 rounded-[3px] border border-dashed border-[#2C3545] bg-[#0E1116] px-2 py-1 text-[11px] text-[#8A94A6] hover:border-[#38BDF8] hover:text-[#38BDF8]"
            >
              <Plus className="h-3 w-3" />
              <span className="hidden sm:inline">Strip</span>
            </button>
          </div>
        </div>

        {/* Center: On-Chain Pyth Push Telemetry + Coherence Pill */}
        <div className="hidden lg:flex items-center gap-3">
          {(["SOL", "BTC", "ETH"] as SupportedAsset[]).map((asset) => {
            const p = pythPrices[asset];
            const dec = PYTH_DEVNET_FEEDS[asset].decimals;
            return (
              <a
                key={asset}
                href={solscanAccount(PYTH_DEVNET_FEEDS[asset].account)}
                target="_blank"
                rel="noreferrer"
                title={`On-chain Pyth Devnet PriceUpdateV2 account (${PYTH_DEVNET_FEEDS[asset].account.toBase58()})`}
                className="group flex items-center gap-1.5 rounded-[3px] border border-[#1C212B] bg-[#0E1116] px-2 py-1 hover:border-[#38BDF8]/50"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-[#38BDF8]" />
                <span className="text-[10px] font-semibold text-[#8A94A6]">{asset}</span>
                <span className="font-mono-num text-[11px] font-semibold text-[#E6EAF2]">
                  {p ? `$${p.price.toLocaleString("en-US", { minimumFractionDigits: dec, maximumFractionDigits: dec })}` : "—"}
                </span>
                <ExternalLink className="h-2.5 w-2.5 text-[#5A6475] opacity-0 group-hover:opacity-100" />
              </a>
            );
          })}

          {sumProb != null && (
            <button
              onClick={onJumpToArb}
              title="Sum of probabilities across all 4 strip legs. Click to open Coherence Arbitrage desk."
              className={`flex items-center gap-1.5 rounded-[3px] border px-2 py-1 font-mono-num text-[11px] font-semibold transition-colors ${
                arbAlert
                  ? "border-[#F5A623]/60 bg-[#F5A623]/12 text-[#F5A623] hover:bg-[#F5A623]/20"
                  : "border-[#1C212B] bg-[#0E1116] text-[#8A94A6] hover:border-[#2C3545]"
              }`}
            >
              {arbAlert && <AlertTriangle className="h-3 w-3" />}
              <span>ΣP {(sumProb * 100).toFixed(1)}%</span>
              {arbAlert && (
                <span className="text-[10px]">
                  ({driftPct > 0 ? "+" : ""}
                  {driftPct.toFixed(1)}% ARB)
                </span>
              )}
            </button>
          )}
        </div>

        {/* Right: Dual Wallet + RPC + Judge Guide */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            onClick={onManualRefresh}
            title="Refresh on-chain state"
            className="flex h-[30px] w-[30px] items-center justify-center rounded-[3px] border border-[#1C212B] bg-[#0E1116] text-[#8A94A6] hover:border-[#2C3545] hover:text-[#E6EAF2]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin text-[#00E599]" : ""}`} />
          </button>

          {/* Instant 1-Tap Burner Pill */}
          <div className="relative">
            <button
              onClick={() => {
                if (wallet.mode !== "burner") wallet.setMode("burner");
                setBurnerMenuOpen((v) => !v);
              }}
              className={`flex h-[30px] items-center gap-1.5 rounded-[3px] border px-2.5 text-[11px] transition-colors ${
                wallet.mode === "burner"
                  ? "border-[#00E599]/50 bg-[#00E599]/10 text-[#E6EAF2]"
                  : "border-[#1C212B] bg-[#0E1116] text-[#8A94A6] hover:text-[#E6EAF2]"
              }`}
            >
              <Zap className="h-3 w-3 text-[#00E599]" />
              <span className="hidden sm:inline font-semibold text-[#00E599]">1-TAP</span>
              <span className="font-mono-num font-semibold">
                {wallet.burnerStatus === "funding" || wallet.burnerStatus === "loading"
                  ? "Funding..."
                  : wallet.balances
                    ? `${wallet.balances.usdc.toLocaleString("en-US", { maximumFractionDigits: 1 })} ${wallet.activeCollateralSymbol}`
                    : "Ready"}
              </span>
            </button>

            {burnerMenuOpen && (
              <div className="absolute right-0 mt-1.5 w-72 rounded-[4px] border border-[#2C3545] bg-[#0E1116] p-3 shadow-2xl z-50">
                <div className="flex items-center justify-between border-b border-[#1C212B] pb-2">
                  <span className="text-[11px] font-bold tracking-wider text-[#00E599]">
                    INSTANT DEVNET BURNER
                  </span>
                  <span className="font-mono-num text-[10px] text-[#8A94A6]">
                    {wallet.burnerStatus.toUpperCase()}
                  </span>
                </div>
                <div className="mt-2 space-y-1.5 text-[11px]">
                  <div className="flex items-center justify-between">
                    <span className="text-[#8A94A6]">Address</span>
                    {wallet.burnerPubkey ? (
                      <a
                        href={solscanAccount(wallet.burnerPubkey)}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center gap-1 font-mono-num text-[#38BDF8] hover:underline"
                      >
                        {shortenAddr(wallet.burnerPubkey.toBase58(), 5)}
                        <ExternalLink className="h-2.5 w-2.5" />
                      </a>
                    ) : (
                      <span>—</span>
                    )}
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[#8A94A6]">{wallet.activeCollateralSymbol} Balance</span>
                    <span className="font-mono-num font-semibold text-[#E6EAF2]">
                      {wallet.balances
                        ? `${wallet.balances.usdc.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${wallet.activeCollateralSymbol}`
                        : "—"}
                    </span>
                  </div>
                  {wallet.cusdcMint && (
                    <div className="flex items-center justify-between text-[10px] text-[#5A6475]">
                      <span>cUSDC / mUSDC</span>
                      <span className="font-mono-num">
                        {wallet.balances ? `${wallet.balances.cusdc.toFixed(0)} / ${wallet.balances.musdc.toFixed(0)}` : "—"}
                      </span>
                    </div>
                  )}
                  <div className="flex items-center justify-between">
                    <span className="text-[#8A94A6]">Devnet SOL</span>
                    <span className="font-mono-num text-[#E6EAF2]">
                      {wallet.balances ? `${wallet.balances.sol.toFixed(4)} SOL` : "—"}
                    </span>
                  </div>
                  {wallet.burnerError && (
                    <div className="rounded-[3px] border border-[#FF4D6A]/40 bg-[#FF4D6A]/10 p-1.5 text-[10px] text-[#FF4D6A]">
                      {wallet.burnerError}
                    </div>
                  )}
                  <p className="text-[10px] leading-relaxed text-[#5A6475]">
                    Auto-funded browser wallet for zero-popup 1-tap Devnet trading. Devnet test tokens only.
                  </p>
                </div>

                <div className="mt-3 grid grid-cols-2 gap-1.5">
                  <button
                    onClick={handleFaucet}
                    className="rounded-[3px] border border-[#00E599]/40 bg-[#00E599]/10 px-2 py-1.5 text-[10px] font-semibold text-[#00E599] hover:bg-[#00E599]/20"
                  >
                    {faucetMsg || "Claim Faucet"}
                  </button>
                  <button
                    onClick={handleCopyKey}
                    className="flex items-center justify-center gap-1 rounded-[3px] border border-[#1C212B] bg-[#141820] px-2 py-1.5 text-[10px] text-[#E6EAF2] hover:border-[#2C3545]"
                  >
                    {copiedKey ? <Check className="h-3 w-3 text-[#00E599]" /> : <Copy className="h-3 w-3" />}
                    {copiedKey ? "Copied" : "Export Key"}
                  </button>
                  <button
                    onClick={() => {
                      wallet.loadFundedDemoWallet();
                      setBurnerMenuOpen(false);
                    }}
                    className="col-span-2 flex items-center justify-center gap-1 rounded-[3px] border border-[#00E599]/40 bg-[#00E599]/10 px-2 py-1 text-[10px] font-semibold text-[#00E599] hover:bg-[#00E599]/20"
                  >
                    <Zap className="h-3 w-3" />
                    Load Pre-Funded Demo Wallet (25k cUSDC)
                  </button>
                  <button
                    onClick={() => {
                      wallet.resetBurnerKey();
                      setBurnerMenuOpen(false);
                    }}
                    className="col-span-2 flex items-center justify-center gap-1 rounded-[3px] border border-[#1C212B] bg-[#08090C] px-2 py-1 text-[10px] text-[#8A94A6] hover:border-[#FF4D6A]/50 hover:text-[#FF4D6A]"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Generate Fresh Random Burner
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Native Solflare / Phantom Adapter Button */}
          <div className="hidden md:block">
            <WalletMultiButton />
          </div>

          {/* RPC Config Button */}
          <button
            onClick={() => {
              setRpcInput(wallet.rpcUrl);
              setRpcModalOpen(true);
            }}
            title="Configure OrbitFlare / Helius Devnet RPC"
            className="flex h-[30px] items-center gap-1 rounded-[3px] border border-[#1C212B] bg-[#0E1116] px-2 font-mono-num text-[10px] text-[#8A94A6] hover:border-[#2C3545] hover:text-[#E6EAF2]"
          >
            <Settings className="h-3 w-3" />
            <span className="hidden sm:inline">{rpcLatencyMs ? `${rpcLatencyMs}ms` : "RPC"}</span>
          </button>

          {/* 30s Judge Walkthrough Trigger */}
          <button
            onClick={onOpenJudgeGuide}
            title="30-Second Judge Walkthrough"
            className="flex h-[30px] items-center gap-1 rounded-[3px] border border-[#38BDF8]/40 bg-[#38BDF8]/10 px-2 text-[11px] font-semibold text-[#38BDF8] hover:bg-[#38BDF8]/20"
          >
            <HelpCircle className="h-3.5 w-3.5" />
            <span className="hidden xl:inline">Guide</span>
          </button>
        </div>
      </div>

      {/* Custom RPC Modal */}
      {rpcModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-md rounded-[4px] border border-[#2C3545] bg-[#0E1116] p-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#1C212B] pb-2.5">
              <h3 className="text-[13px] font-bold tracking-wide text-[#E6EAF2]">
                SOLANA DEVNET RPC ENDPOINT
              </h3>
              <button
                onClick={() => setRpcModalOpen(false)}
                className="text-[12px] text-[#8A94A6] hover:text-[#E6EAF2]"
              >
                ESC
              </button>
            </div>
            <p className="mt-2.5 text-[11px] leading-relaxed text-[#8A94A6]">
              CONTOUR batches market & Pyth reads into single RPC calls to minimize rate limits.
              Paste your hackathon <strong className="text-[#E6EAF2]">OrbitFlare</strong> or{" "}
              <strong className="text-[#E6EAF2]">Helius</strong> Devnet RPC URL below for dedicated
              low-latency throughput.
            </p>
            <input
              type="url"
              value={rpcInput}
              onChange={(e) => setRpcInput(e.target.value)}
              placeholder="https://devnet.orbitflare.com/?api_key=..."
              className="mt-3 w-full rounded-[3px] border border-[#2C3545] bg-[#08090C] px-2.5 py-2 font-mono-num text-[11px] text-[#E6EAF2] focus:border-[#38BDF8] focus:outline-none"
            />
            <div className="mt-3 flex items-center justify-between gap-2">
              <button
                onClick={() => {
                  wallet.updateRpcUrl(null);
                  setRpcInput(DEFAULT_DEVNET_RPC);
                  setRpcModalOpen(false);
                }}
                className="rounded-[3px] border border-[#1C212B] px-3 py-1.5 text-[11px] text-[#8A94A6] hover:text-[#E6EAF2]"
              >
                Reset Default
              </button>
              <div className="flex gap-2">
                <button
                  onClick={() => setRpcModalOpen(false)}
                  className="rounded-[3px] border border-[#1C212B] px-3 py-1.5 text-[11px] text-[#8A94A6] hover:text-[#E6EAF2]"
                >
                  Cancel
                </button>
                <button
                  onClick={() => {
                    wallet.updateRpcUrl(rpcInput);
                    setRpcModalOpen(false);
                  }}
                  className="rounded-[3px] bg-[#00E599] px-3 py-1.5 text-[11px] font-bold text-[#08090C] hover:bg-[#00cf89]"
                >
                  Apply RPC
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </header>
  );
}
