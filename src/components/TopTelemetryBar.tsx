import React, { useEffect, useRef, useState } from "react";
import { WalletMultiButton } from "@solana/wallet-adapter-react-ui";
import { Check, Copy, ExternalLink, Plus, RefreshCw, Settings } from "lucide-react";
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
  onSelectStrip: (id: string) => void;
  pythPrices: Record<SupportedAsset, PythOnChainPrice | null>;
  arbBadgePct: number | null;
  rpcLatencyMs: number | null;
  onJumpToArb: () => void;
  onOpenCreateStrip: () => void;
  onManualRefresh: () => void;
  refreshing: boolean;
}

export function TopTelemetryBar({
  strips,
  activeStrip,
  onSelectStrip,
  pythPrices,
  arbBadgePct,
  rpcLatencyMs,
  onJumpToArb,
  onOpenCreateStrip,
  onManualRefresh,
  refreshing,
}: TopTelemetryBarProps) {
  const wallet = useUnifiedWallet();
  const [rpcModalOpen, setRpcModalOpen] = useState(false);
  const [rpcInput, setRpcInput] = useState(wallet.rpcUrl);
  const [accountOpen, setAccountOpen] = useState(false);
  const [copiedKey, setCopiedKey] = useState(false);
  const [faucetMsg, setFaucetMsg] = useState<string | null>(null);
  const accountRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!accountOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (accountRef.current && !accountRef.current.contains(e.target as Node)) {
        setAccountOpen(false);
      }
    };
    document.addEventListener("mousedown", onOutside);
    return () => document.removeEventListener("mousedown", onOutside);
  }, [accountOpen]);

  const handleCopyKey = () => {
    const key = wallet.exportBurnerKey();
    if (key) {
      navigator.clipboard?.writeText(key);
      setCopiedKey(true);
      setTimeout(() => setCopiedKey(false), 1800);
    }
  };

  const handleFaucet = async () => {
    setFaucetMsg("Requesting…");
    const res = await wallet.requestFaucetTopup();
    setFaucetMsg(res.funded ? "+1,000 mUSDC" : res.reason || "Rate limited");
    setTimeout(() => setFaucetMsg(null), 3200);
  };

  const activeAsset: SupportedAsset = activeStrip?.asset ?? "SOL";
  const activePyth = pythPrices[activeAsset];
  const activeDec = PYTH_DEVNET_FEEDS[activeAsset].decimals;

  return (
    <header className="sticky top-0 z-30 border-b border-[#1D222D] bg-[#0B0D11]">
      <div className="flex h-12 items-center justify-between gap-3 px-4">
        {/* Left: Wordmark + Market Switcher */}
        <div className="flex items-center gap-4 min-w-0">
          <div className="flex items-center gap-2 shrink-0" translate="no">
            <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
              <path
                d="M2 13.5C5 13.5 5.5 4.5 9 4.5C12.5 4.5 13 13.5 16 13.5"
                fill="none"
                stroke="#F3F5F8"
                strokeWidth="1.75"
                strokeLinecap="round"
              />
              <circle cx="9" cy="4.5" r="2" fill="#4C8DFF" />
            </svg>
            <span className="text-[14px] font-semibold tracking-[-0.02em] text-[#F3F5F8]">
              Contour
            </span>
          </div>

          <div className="h-4 w-px bg-[#1D222D] shrink-0" />

          {/* Clean Market Strip Tabs (Desktop) */}
          <nav
            aria-label="Markets"
            className="hidden md:flex items-center gap-0.5 overflow-x-auto no-scrollbar min-w-0"
          >
            {strips.map((strip) => {
              const isActive = activeStrip?.id === strip.id;
              return (
                <button
                  key={strip.id}
                  onClick={() => onSelectStrip(strip.id)}
                  className={`flex items-center gap-1 rounded-[5px] px-2 py-1 text-[11.5px] font-medium whitespace-nowrap transition-colors ${
                    isActive
                      ? "bg-[#191E2A] text-[#F3F5F8]"
                      : "text-[#8E96A4] hover:bg-[#131720] hover:text-[#D6DBE5]"
                  }`}
                >
                  <span>{strip.shortTitle}</span>
                </button>
              );
            })}

            <button
              onClick={onOpenCreateStrip}
              aria-label="Create new strip"
              className="flex items-center gap-1 rounded-[5px] px-2 py-1 text-[11.5px] text-[#8E96A4] hover:bg-[#131720] hover:text-[#F3F5F8] whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden xl:inline">New strip</span>
            </button>
          </nav>
        </div>

        {/* Right: Active Oracle Spot, Arb Trigger, Account & RPC */}
        <div className="flex items-center gap-2 shrink-0">
          {/* Active On-Chain Pyth Oracle Readout */}
          <a
            href={solscanAccount(PYTH_DEVNET_FEEDS[activeAsset].account)}
            target="_blank"
            rel="noreferrer"
            className="hidden xl:flex items-center gap-1.5 rounded-[5px] px-2 py-1 text-[12px] text-[#8E96A4] hover:bg-[#131720] hover:text-[#F3F5F8]"
            title="Inspect on-chain Pyth Push oracle account on Solscan"
          >
            <span className="h-1.5 w-1.5 rounded-full bg-[#4C8DFF]" />
            <span>{activeAsset}/USD</span>
            <span className="font-num font-medium text-[#F3F5F8]">
              {activePyth
                ? `$${activePyth.price.toLocaleString("en-US", {
                    minimumFractionDigits: activeDec,
                    maximumFractionDigits: activeDec,
                  })}`
                : "—"}
            </span>
          </a>

          {arbBadgePct != null && arbBadgePct > 0.2 && (
            <button
              onClick={onJumpToArb}
              className="hidden md:inline-flex items-center rounded-[5px] border border-[#EAB308]/35 bg-[#EAB308]/10 px-2 py-1 font-num text-[11px] font-medium text-[#EAB308] hover:bg-[#EAB308]/18"
            >
              Arb +{arbBadgePct.toFixed(1)}%
            </button>
          )}

          <button
            onClick={onManualRefresh}
            aria-label="Refresh on-chain data"
            className="flex h-7 w-7 items-center justify-center rounded-[5px] text-[#8E96A4] hover:bg-[#161A23] hover:text-[#F3F5F8]"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${refreshing ? "animate-spin text-[#4C8DFF]" : ""}`}
              aria-hidden="true"
            />
          </button>

          {/* Trading Wallet Dropdown */}
          <div className="relative" ref={accountRef}>
            <button
              onClick={() => {
                if (wallet.mode !== "burner") wallet.setMode("burner");
                setAccountOpen((v) => !v);
              }}
              className="flex h-7 items-center gap-2 rounded-[5px] border border-[#252C3A] bg-[#161A23] px-2.5 text-[12px] hover:border-[#353F54]"
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  wallet.burnerStatus === "ready" ? "bg-[#2BD47D]" : "bg-[#EAB308]"
                }`}
              />
              <span className="font-num font-medium text-[#F3F5F8]">
                {wallet.burnerStatus === "loading" || wallet.burnerStatus === "funding"
                  ? "Connecting…"
                  : wallet.balances
                    ? `${wallet.balances.usdc.toLocaleString("en-US", {
                        maximumFractionDigits: 2,
                      })} ${wallet.activeCollateralSymbol}`
                    : "Ready"}
              </span>
            </button>

            {accountOpen && (
              <div className="absolute right-0 mt-1.5 w-72 rounded-[8px] border border-[#252C3A] bg-[#0F1218] p-3.5 shadow-2xl z-50">
                <div className="flex items-center justify-between pb-2.5 border-b border-[#1D222D]">
                  <span className="text-[12px] font-semibold text-[#F3F5F8]">
                    Devnet trading account
                  </span>
                  {wallet.burnerPubkey && (
                    <a
                      href={solscanAccount(wallet.burnerPubkey)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-num text-[11px] text-[#4C8DFF] hover:underline"
                    >
                      {shortenAddr(wallet.burnerPubkey.toBase58(), 4)}
                      <ExternalLink className="h-3 w-3" aria-hidden="true" />
                    </a>
                  )}
                </div>

                <div className="mt-2.5 space-y-1.5 text-[12px]">
                  <div className="flex justify-between">
                    <span className="text-[#8E96A4]">{wallet.activeCollateralSymbol} balance</span>
                    <span className="font-num font-medium text-[#F3F5F8]">
                      {wallet.balances
                        ? `${wallet.balances.usdc.toLocaleString("en-US", {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}`
                        : "—"}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#8E96A4]">Devnet SOL</span>
                    <span className="font-num text-[#D6DBE5]">
                      {wallet.balances ? wallet.balances.sol.toFixed(4) : "—"}
                    </span>
                  </div>
                  {wallet.cusdcMint && (
                    <div className="flex justify-between text-[11px] text-[#5C6472]">
                      <span>cUSDC / mUSDC</span>
                      <span className="font-num">
                        {wallet.balances
                          ? `${wallet.balances.cusdc.toFixed(0)} / ${wallet.balances.musdc.toFixed(0)}`
                          : "—"}
                      </span>
                    </div>
                  )}
                </div>

                <div className="mt-3 space-y-1.5">
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      onClick={handleFaucet}
                      className="rounded-[5px] border border-[#252C3A] bg-[#161A23] px-2.5 py-1.5 text-[11px] font-medium text-[#D6DBE5] hover:bg-[#1D2330]"
                    >
                      {faucetMsg || "Claim mUSDC"}
                    </button>
                    <button
                      onClick={handleCopyKey}
                      className="flex items-center justify-center gap-1 rounded-[5px] border border-[#252C3A] bg-[#161A23] px-2.5 py-1.5 text-[11px] font-medium text-[#D6DBE5] hover:bg-[#1D2330]"
                    >
                      {copiedKey ? (
                        <Check className="h-3 w-3 text-[#2BD47D]" aria-hidden="true" />
                      ) : (
                        <Copy className="h-3 w-3" aria-hidden="true" />
                      )}
                      {copiedKey ? "Copied" : "Export key"}
                    </button>
                  </div>
                  <button
                    onClick={() => {
                      wallet.loadFundedDemoWallet();
                      setAccountOpen(false);
                    }}
                    className="w-full rounded-[5px] bg-[#2BD47D]/15 px-2.5 py-1.5 text-[11px] font-medium text-[#2BD47D] hover:bg-[#2BD47D]/22"
                  >
                    Use funded cUSDC account
                  </button>
                  <button
                    onClick={() => {
                      wallet.resetBurnerKey();
                      setAccountOpen(false);
                    }}
                    className="w-full rounded-[5px] px-2.5 py-1 text-[11px] text-[#8E96A4] hover:text-[#F0445A]"
                  >
                    Generate new keypair
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="hidden lg:block">
            <WalletMultiButton />
          </div>

          <button
            onClick={() => {
              setRpcInput(wallet.rpcUrl);
              setRpcModalOpen(true);
            }}
            aria-label="RPC endpoint settings"
            className="flex h-7 items-center gap-1 rounded-[5px] px-2 font-num text-[11px] text-[#8E96A4] hover:bg-[#161A23] hover:text-[#F3F5F8]"
          >
            <Settings className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">{rpcLatencyMs ? `${rpcLatencyMs}ms` : "RPC"}</span>
          </button>
        </div>
      </div>

      {/* Mobile Market Switcher Bar */}
      <nav
        aria-label="Mobile markets"
        className="flex md:hidden items-center gap-1 overflow-x-auto no-scrollbar border-t border-[#1D222D] px-3 py-1.5"
      >
        {strips.map((strip) => {
          const isActive = activeStrip?.id === strip.id;
          return (
            <button
              key={strip.id}
              onClick={() => onSelectStrip(strip.id)}
              className={`rounded-[5px] px-2.5 py-1 text-[11.5px] font-medium whitespace-nowrap transition-colors ${
                isActive
                  ? "bg-[#191E2A] text-[#F3F5F8]"
                  : "text-[#8E96A4] hover:bg-[#131720] hover:text-[#D6DBE5]"
              }`}
            >
              {strip.shortTitle}
            </button>
          );
        })}
      </nav>

      {/* Custom RPC Modal */}
      {rpcModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-md rounded-[8px] border border-[#252C3A] bg-[#0F1218] p-5 shadow-2xl">
            <div className="flex items-center justify-between">
              <h2 className="text-[14px] font-semibold text-[#F3F5F8]">Solana Devnet RPC</h2>
              <button
                onClick={() => setRpcModalOpen(false)}
                className="text-[12px] text-[#8E96A4] hover:text-[#F3F5F8]"
              >
                Close
              </button>
            </div>
            <p className="mt-2 text-[12px] leading-relaxed text-[#8E96A4]">
              Market and oracle reads are batched to minimize public RPC throttling. Paste a
              dedicated OrbitFlare or Helius Devnet URL for lower latency.
            </p>
            <label htmlFor="rpc-endpoint-input" className="sr-only">
              RPC URL
            </label>
            <input
              id="rpc-endpoint-input"
              type="url"
              spellCheck={false}
              autoComplete="off"
              value={rpcInput}
              onChange={(e) => setRpcInput(e.target.value)}
              placeholder="https://devnet.orbitflare.com/?api_key=…"
              className="mt-3 w-full rounded-[6px] border border-[#252C3A] bg-[#0B0D11] px-3 py-2 font-num text-[12px] text-[#F3F5F8]"
            />
            <div className="mt-4 flex items-center justify-between">
              <button
                onClick={() => {
                  wallet.updateRpcUrl(null);
                  setRpcInput(DEFAULT_DEVNET_RPC);
                  setRpcModalOpen(false);
                }}
                className="text-[12px] text-[#8E96A4] hover:text-[#F3F5F8]"
              >
                Reset default
              </button>
              <div className="flex gap-2">
                <button
                  onClick={() => setRpcModalOpen(false)}
                  className="rounded-[5px] border border-[#252C3A] px-3 py-1.5 text-[12px] text-[#8E96A4] hover:text-[#F3F5F8]"
                >
                  Cancel
                </button>
                <button
                  onClick={() => {
                    wallet.updateRpcUrl(rpcInput);
                    setRpcModalOpen(false);
                  }}
                  className="rounded-[5px] bg-[#F3F5F8] px-3.5 py-1.5 text-[12px] font-semibold text-[#0B0D11] hover:bg-white"
                >
                  Save endpoint
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </header>
  );
}
