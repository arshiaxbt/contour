import React, { useCallback, useEffect, useState } from "react";
import { PublicKey } from "@solana/web3.js";
import { Check, Copy, ExternalLink, Loader2, Plus } from "lucide-react";
import { toast } from "sonner";
import type { BetVaultAccount } from "@pm-amm/sdk";
import { useUnifiedWallet } from "../context/WalletContext";
import { CURATED_BET_VAULTS } from "../config/curated-devnet-strips";
import seededManifestRaw from "../config/seeded-markets.json";
import {
  DEVNET_USDC_MINT,
  USDC_MICRO,
  solscanAccount,
  solscanTx,
} from "../lib/constants";
import { decodeOnChainName } from "../lib/pm-amm-helpers";

const seededBetVaults =
  (seededManifestRaw as { betVaults?: Array<{ betVaultPda: string; asset: string }> }).betVaults ||
  [];

interface LoadedBetVault {
  pda: PublicKey;
  account: BetVaultAccount;
  category: string;
}

export function DuelVaultsPanel() {
  const wallet = useUnifiedWallet();
  const [vaults, setVaults] = useState<LoadedBetVault[]>([]);
  const [loading, setLoading] = useState(true);
  const [commitAmount, setCommitAmount] = useState(10);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [copiedPda, setCopiedPda] = useState<string | null>(null);

  const [showCreate, setShowCreate] = useState(false);
  const [newName, setNewName] = useState("SOL breaks $68 before Dec 15?");
  const [newMinTotal, setNewMinTotal] = useState(20);
  const [newLpBps, setNewLpBps] = useState(5000);
  const [creating, setCreating] = useState(false);

  const loadVaults = useCallback(async () => {
    setLoading(true);
    try {
      const combined = [
        ...seededBetVaults.map((v) => ({
          pda: v.betVaultPda,
          category: `${v.asset} duel`,
        })),
        ...CURATED_BET_VAULTS.map((v) => ({ pda: v.pda, category: v.category })),
      ];
      const results = await Promise.all(
        combined.map(async (item) => {
          try {
            const pda = new PublicKey(item.pda);
            const account = await wallet.readClient.fetchBetVault(pda);
            return account ? { pda, account, category: item.category } : null;
          } catch {
            return null;
          }
        }),
      );
      setVaults(results.filter((v): v is LoadedBetVault => v !== null));
    } finally {
      setLoading(false);
    }
  }, [wallet.readClient]);

  useEffect(() => {
    void loadVaults();
  }, [loadVaults]);

  const handleCommit = async (v: LoadedBetVault, side: "yes" | "no") => {
    const mintClient = wallet.clientForMint(v.account.collateralMint);
    if (!mintClient) return;
    const key = `${v.pda.toBase58()}-${side}`;
    setBusyKey(key);
    try {
      const isCusdc = wallet.cusdcMint ? v.account.collateralMint.equals(wallet.cusdcMint) : false;
      const avail = isCusdc ? (wallet.balances?.cusdc ?? 0) : (wallet.balances?.musdc ?? 0);
      const sym = isCusdc ? "cUSDC" : "mUSDC";
      if (avail < commitAmount) {
        toast.error(`Requires ${commitAmount} ${sym} (wallet has ${avail.toFixed(2)} ${sym}).`);
        return;
      }
      const sig = await mintClient.send.betCommit(v.pda, side, commitAmount);
      toast.success(`Committed $${commitAmount} ${sym} to ${side === "yes" ? "Yes" : "No"}`, {
        action: {
          label: "Solscan",
          onClick: () => window.open(solscanTx(sig), "_blank", "noopener,noreferrer"),
        },
      });
      await Promise.all([loadVaults(), wallet.refreshBalances()]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyKey(null);
    }
  };

  const handleCreateDuel = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetMint = wallet.cusdcMint ?? DEVNET_USDC_MINT;
    const mintClient = wallet.clientForMint(targetMint);
    if (!mintClient) return;
    setCreating(true);
    try {
      if ((wallet.balances?.sol ?? 0) < 0.015) {
        toast.error("Creating a BetVault requires ~0.015 Devnet SOL for rent.");
        return;
      }
      const res = await mintClient.send.createBetVault({
        name: newName.trim().slice(0, 64),
        commitDurationSecs: 86400 * 2,
        marketDurationSecs: 86400 * 5,
        minTotal: newMinTotal,
        lpBps: newLpBps,
        collateralMint: targetMint,
      });
      const pda = new PublicKey(res.betVaultPda);
      const acct = await wallet.readClient.fetchBetVault(pda);
      if (acct) {
        setVaults((prev) => [{ pda, account: acct, category: "Custom duel" }, ...prev]);
      }
      toast.success("Duel vault deployed on Devnet", {
        action: {
          label: "Solscan",
          onClick: () => window.open(solscanTx(res.signature), "_blank", "noopener,noreferrer"),
        },
      });
      setShowCreate(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setCreating(false);
    }
  };

  const handleShare = (pdaStr: string) => {
    const url = `${window.location.origin}${window.location.pathname}?vault=${pdaStr}`;
    navigator.clipboard?.writeText(url);
    setCopiedPda(pdaStr);
    toast.success("Duel link copied");
    setTimeout(() => setCopiedPda(null), 1600);
  };

  return (
    <div className="divide-y divide-[#1D222D]">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
        <p className="text-[12px] text-[#8E96A4]">
          Peer-to-peer BetVault v2 pools where crowd stakes set launch odds and seed AMM liquidity.
        </p>
        <div className="flex items-center gap-2">
          <label className="flex items-center gap-1.5 text-[12px] text-[#8E96A4]">
            <span>Stake</span>
            <input
              type="number"
              min={1}
              max={250}
              value={commitAmount}
              onChange={(e) => setCommitAmount(Math.max(1, Number(e.target.value)))}
              className="w-16 rounded-[5px] border border-[#252C3A] bg-[#0B0D11] px-2 py-1 text-right font-num text-[12px] text-[#F3F5F8]"
            />
          </label>
          <button
            onClick={() => setShowCreate((v) => !v)}
            className="inline-flex items-center gap-1 rounded-[5px] bg-[#F3F5F8] px-3 py-1.5 text-[12px] font-semibold text-[#0B0D11] hover:bg-white"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            New duel
          </button>
        </div>
      </div>

      {/* Inline Create Form */}
      {showCreate && (
        <form
          onSubmit={handleCreateDuel}
          className="grid grid-cols-1 gap-3 bg-[#131720] px-4 py-3 md:grid-cols-12"
        >
          <div className="md:col-span-6">
            <label htmlFor="duel-thesis" className="block text-[11px] text-[#8E96A4]">
              Question (max 64 bytes)
            </label>
            <input
              id="duel-thesis"
              type="text"
              maxLength={64}
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              className="mt-1 w-full rounded-[5px] border border-[#252C3A] bg-[#0B0D11] px-2.5 py-1.5 text-[12px] text-[#F3F5F8]"
            />
          </div>
          <div className="md:col-span-2">
            <label htmlFor="duel-min" className="block text-[11px] text-[#8E96A4]">
              Min pot
            </label>
            <input
              id="duel-min"
              type="number"
              min={2}
              value={newMinTotal}
              onChange={(e) => setNewMinTotal(Math.max(2, Number(e.target.value)))}
              className="mt-1 w-full rounded-[5px] border border-[#252C3A] bg-[#0B0D11] px-2.5 py-1.5 font-num text-[12px] text-[#F3F5F8]"
            />
          </div>
          <div className="md:col-span-2">
            <label htmlFor="duel-lp" className="block text-[11px] text-[#8E96A4]">
              AMM LP share
            </label>
            <select
              id="duel-lp"
              value={newLpBps}
              onChange={(e) => setNewLpBps(Number(e.target.value))}
              className="mt-1 w-full rounded-[5px] border border-[#252C3A] bg-[#0B0D11] px-2 py-1.5 font-num text-[12px] text-[#F3F5F8]"
            >
              <option value={2500}>25%</option>
              <option value={5000}>50%</option>
              <option value={7500}>75%</option>
            </select>
          </div>
          <div className="md:col-span-2 flex items-end">
            <button
              type="submit"
              disabled={creating}
              className="flex w-full items-center justify-center gap-1 rounded-[5px] bg-[#2BD47D] py-1.5 text-[12px] font-semibold text-[#08120C] hover:bg-[#35de87] disabled:opacity-50"
            >
              {creating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Deploy"}
            </button>
          </div>
        </form>
      )}

      {/* Vaults Table */}
      {loading ? (
        <div className="px-4 py-8 text-center text-[12px] text-[#5C6472]">
          Loading BetVaults from Solana Devnet…
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-[#1D222D]">
          {vaults.map((v) => {
            const pdaStr = v.pda.toBase58();
            const yesUsdc = v.account.yesTotal.toNumber() / USDC_MICRO;
            const noUsdc = v.account.noTotal.toNumber() / USDC_MICRO;
            const totalUsdc = yesUsdc + noUsdc;
            const yesPct = totalUsdc > 0 ? (yesUsdc / totalUsdc) * 100 : 50;
            const now = Math.floor(Date.now() / 1000);
            const commitOpen = !v.account.launched && v.account.commitEndTs.toNumber() > now;
            const isCusdc = wallet.cusdcMint
              ? v.account.collateralMint.equals(wallet.cusdcMint)
              : false;
            const sym = isCusdc ? "cUSDC" : "mUSDC";

            return (
              <div
                key={pdaStr}
                className="flex flex-col justify-between border-b border-[#1D222D] p-4"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-[11px] text-[#5C6472]">
                        <span>{v.category}</span>
                        <span>{sym}</span>
                        <span>
                          {v.account.launched
                            ? "AMM live"
                            : commitOpen
                              ? "Open commits"
                              : "Ready to launch"}
                        </span>
                      </div>
                      <h3 className="mt-1 text-[13px] font-semibold text-[#F3F5F8]">
                        {decodeOnChainName(v.account.name).replace(/^DUEL\|/i, "")}
                      </h3>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        onClick={() => handleShare(pdaStr)}
                        aria-label="Copy duel link"
                        className="rounded-[4px] p-1 text-[#8E96A4] hover:bg-[#161A23] hover:text-[#F3F5F8]"
                      >
                        {copiedPda === pdaStr ? (
                          <Check className="h-3.5 w-3.5 text-[#2BD47D]" aria-hidden="true" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                      </button>
                      <a
                        href={solscanAccount(pdaStr)}
                        target="_blank"
                        rel="noreferrer"
                        aria-label="View vault on Solscan"
                        className="rounded-[4px] p-1 text-[#8E96A4] hover:bg-[#161A23] hover:text-[#F3F5F8]"
                      >
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      </a>
                    </div>
                  </div>

                  {/* Pot Split Bar */}
                  <div className="mt-3">
                    <div className="flex justify-between font-num text-[11px]">
                      <span className="text-[#2BD47D]">
                        Yes {yesPct.toFixed(0)}% (${yesUsdc.toFixed(0)})
                      </span>
                      <span className="text-[#F0445A]">
                        No {(100 - yesPct).toFixed(0)}% (${noUsdc.toFixed(0)})
                      </span>
                    </div>
                    <div className="mt-1 flex h-1.5 overflow-hidden rounded-full bg-[#1C2230]">
                      <div style={{ width: `${yesPct}%` }} className="bg-[#2BD47D]" />
                      <div style={{ width: `${100 - yesPct}%` }} className="bg-[#F0445A]" />
                    </div>
                  </div>
                </div>

                <div className="mt-3.5 flex items-center justify-between gap-2 pt-2">
                  <span className="font-num text-[11px] text-[#5C6472]">
                    {v.account.commitCount} {v.account.commitCount === 1 ? "commit" : "commits"},{" "}
                    {(v.account.lpBps / 100).toFixed(0)}% LP
                  </span>
                  {commitOpen ? (
                    <div className="flex gap-1.5">
                      <button
                        disabled={busyKey !== null}
                        onClick={() => void handleCommit(v, "yes")}
                        className="rounded-[5px] bg-[#2BD47D]/15 px-3 py-1 text-[11.5px] font-medium text-[#2BD47D] hover:bg-[#2BD47D]/24"
                      >
                        {busyKey === `${pdaStr}-yes` ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          `Yes $${commitAmount}`
                        )}
                      </button>
                      <button
                        disabled={busyKey !== null}
                        onClick={() => void handleCommit(v, "no")}
                        className="rounded-[5px] bg-[#F0445A]/15 px-3 py-1 text-[11.5px] font-medium text-[#F0445A] hover:bg-[#F0445A]/24"
                      >
                        {busyKey === `${pdaStr}-no` ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          `No $${commitAmount}`
                        )}
                      </button>
                    </div>
                  ) : (
                    <a
                      href={solscanAccount(v.account.launched ? v.account.market : v.pda)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[11.5px] text-[#4C8DFF] hover:underline"
                    >
                      Inspect pool
                      <ExternalLink className="h-3 w-3" aria-hidden="true" />
                    </a>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
