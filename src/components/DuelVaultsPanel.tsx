import React, { useCallback, useEffect, useState } from "react";
import { PublicKey } from "@solana/web3.js";
import {
  Check,
  Copy,
  ExternalLink,
  Loader2,
  Plus,
  Swords,
  Users,
} from "lucide-react";
import type { BetVaultAccount } from "@pm-amm/sdk";
import { useUnifiedWallet } from "../context/WalletContext";
import { CURATED_BET_VAULTS } from "../config/curated-devnet-strips";
import seededManifestRaw from "../config/seeded-markets.json";
import { DEVNET_USDC_MINT, USDC_MICRO, shortenAddr, solscanAccount, solscanTx } from "../lib/constants";
import { decodeOnChainName } from "../lib/pm-amm-helpers";

const seededBetVaults = ((seededManifestRaw as { betVaults?: Array<{ betVaultPda: string; asset: string }> }).betVaults || []);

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
  const [statusMsg, setStatusMsg] = useState<{ ok: boolean; text: string; tx?: string } | null>(
    null,
  );

  // Create Duel form state
  const [showCreate, setShowCreate] = useState(false);
  const [newName, setNewName] = useState("DUEL: SOL breaks $68 before Dec 15?");
  const [newMinTotal, setNewMinTotal] = useState(20);
  const [newLpBps, setNewLpBps] = useState(5000);
  const [creating, setCreating] = useState(false);

  const loadVaults = useCallback(async () => {
    setLoading(true);
    try {
      const combined = [
        ...seededBetVaults.map((v) => ({
          pda: v.betVaultPda,
          category: `CONTOUR ${v.asset} Duel`,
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
    setStatusMsg(null);
    try {
      const isCusdc = wallet.cusdcMint ? v.account.collateralMint.equals(wallet.cusdcMint) : false;
      const avail = isCusdc ? (wallet.balances?.cusdc ?? 0) : (wallet.balances?.musdc ?? 0);
      const sym = isCusdc ? "cUSDC" : "mUSDC";
      if (avail < commitAmount) {
        setStatusMsg({
          ok: false,
          text: `Need ${commitAmount} ${sym} to commit on-chain (wallet has ${avail.toFixed(2)} ${sym}). Try our CONTOUR cUSDC duels above or connect funded Solflare/Phantom.`,
        });
        return;
      }
      const sig = await mintClient.send.betCommit(v.pda, side, commitAmount);
      setStatusMsg({
        ok: true,
        text: `Committed ${commitAmount} ${sym} to ${side.toUpperCase()} pot on BetVault v2!`,
        tx: sig,
      });
      await Promise.all([loadVaults(), wallet.refreshBalances()]);
    } catch (err) {
      setStatusMsg({
        ok: false,
        text: err instanceof Error ? err.message : String(err),
      });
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
    setStatusMsg(null);
    try {
      if ((wallet.balances?.sol ?? 0) < 0.015) {
        setStatusMsg({
          ok: false,
          text: "Creating a new BetVault PDA requires ~0.015 Devnet SOL for account rent.",
        });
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
        setVaults((prev) => [{ pda, account: acct, category: "Custom Duel" }, ...prev]);
      }
      setStatusMsg({
        ok: true,
        text: `Created BetVault v2 #${res.vaultId}! Share the link for 1v1 crowd commitment.`,
        tx: res.signature,
      });
      setShowCreate(false);
    } catch (err) {
      setStatusMsg({
        ok: false,
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setCreating(false);
    }
  };

  const handleShare = (pdaStr: string) => {
    const url = `${window.location.origin}${window.location.pathname}?vault=${pdaStr}`;
    navigator.clipboard?.writeText(url);
    setCopiedPda(pdaStr);
    setTimeout(() => setCopiedPda(null), 1800);
  };

  return (
    <div className="space-y-3">
      {/* Header Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-[4px] border border-[#1C212B] bg-[#0E1116] px-3 py-2.5">
        <div className="flex items-center gap-2">
          <Swords className="h-4 w-4 text-[#F5A623]" />
          <div>
            <div className="text-[12px] font-bold tracking-wide text-[#E6EAF2]">
              1v1 & CROWD DUEL BET VAULTS (PM-AMM BETVAULT V2)
            </div>
            <div className="text-[10.5px] text-[#8A94A6]">
              Crowd YES/NO stakes set the opening odds; `lpBps` of the pot auto-seeds a live
              pm-AMM pool whose 1% creator fees accrue back to the winning bettors.
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 rounded-[3px] border border-[#1C212B] bg-[#08090C] px-2 py-1 font-mono-num text-[11px]">
            <span className="text-[10px] text-[#5A6475]">STAKE:</span>
            <input
              type="number"
              min={1}
              max={200}
              value={commitAmount}
              onChange={(e) => setCommitAmount(Math.max(1, Number(e.target.value)))}
              className="w-12 bg-transparent text-right font-bold text-[#E6EAF2] focus:outline-none"
            />
            <span className="text-[10px] text-[#8A94A6]">mUSDC</span>
          </div>
          <button
            onClick={() => setShowCreate((v) => !v)}
            className="flex items-center gap-1 rounded-[3px] bg-[#00E599] px-2.5 py-1.5 text-[11px] font-bold text-[#08090C] hover:bg-[#00cf89]"
          >
            <Plus className="h-3.5 w-3.5" />
            New Duel Vault
          </button>
        </div>
      </div>

      {statusMsg && (
        <div
          className={`flex flex-wrap items-center justify-between gap-2 rounded-[3px] border px-3 py-2 text-[11px] ${
            statusMsg.ok
              ? "border-[#00E599]/50 bg-[#00E599]/10 text-[#00E599]"
              : "border-[#FF4D6A]/50 bg-[#FF4D6A]/10 text-[#FF4D6A]"
          }`}
        >
          <span>{statusMsg.text}</span>
          {statusMsg.tx && (
            <a
              href={solscanTx(statusMsg.tx)}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 font-mono-num underline"
            >
              Solscan Tx <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>
      )}

      {/* Create Duel Drawer */}
      {showCreate && (
        <form
          onSubmit={handleCreateDuel}
          className="grid grid-cols-1 gap-3 rounded-[4px] border border-[#2C3545] bg-[#141820] p-3 md:grid-cols-12"
        >
          <div className="md:col-span-6">
            <label className="block text-[10px] font-semibold uppercase text-[#8A94A6]">
              Duel Thesis (Max 64 Bytes On-Chain)
            </label>
            <input
              type="text"
              maxLength={64}
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              className="mt-1 w-full rounded-[3px] border border-[#2C3545] bg-[#08090C] px-2.5 py-1.5 text-[12px] text-[#E6EAF2] focus:border-[#00E599] focus:outline-none"
            />
          </div>
          <div className="md:col-span-2">
            <label className="block text-[10px] font-semibold uppercase text-[#8A94A6]">
              Min Pot (mUSDC)
            </label>
            <input
              type="number"
              min={2}
              value={newMinTotal}
              onChange={(e) => setNewMinTotal(Math.max(2, Number(e.target.value)))}
              className="mt-1 w-full rounded-[3px] border border-[#2C3545] bg-[#08090C] px-2.5 py-1.5 font-mono-num text-[12px] text-[#E6EAF2]"
            />
          </div>
          <div className="md:col-span-2">
            <label className="block text-[10px] font-semibold uppercase text-[#8A94A6]">
              AMM LP Seed (%)
            </label>
            <select
              value={newLpBps}
              onChange={(e) => setNewLpBps(Number(e.target.value))}
              className="mt-1 w-full rounded-[3px] border border-[#2C3545] bg-[#08090C] px-2 py-1.5 font-mono-num text-[12px] text-[#E6EAF2]"
            >
              <option value={2500}>25%</option>
              <option value={5000}>50% (Default)</option>
              <option value={7500}>75%</option>
            </select>
          </div>
          <div className="md:col-span-2 flex items-end">
            <button
              type="submit"
              disabled={creating}
              className="flex w-full items-center justify-center gap-1 rounded-[3px] bg-[#00E599] py-1.5 text-[11px] font-bold text-[#08090C] hover:bg-[#00cf89] disabled:opacity-50"
            >
              {creating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Deploy On-Chain"}
            </button>
          </div>
        </form>
      )}

      {/* Live On-Chain BetVault Grid */}
      {loading ? (
        <div className="rounded-[4px] border border-[#1C212B] bg-[#0E1116] p-6 text-center text-[11px] text-[#8A94A6]">
          Fetching live BetVault v2 PDAs from Solana Devnet...
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {vaults.map((v) => {
            const pdaStr = v.pda.toBase58();
            const yesUsdc = v.account.yesTotal.toNumber() / USDC_MICRO;
            const noUsdc = v.account.noTotal.toNumber() / USDC_MICRO;
            const totalUsdc = yesUsdc + noUsdc;
            const yesPct = totalUsdc > 0 ? (yesUsdc / totalUsdc) * 100 : 50;
            const now = Math.floor(Date.now() / 1000);
            const commitOpen = !v.account.launched && v.account.commitEndTs.toNumber() > now;

            return (
              <div
                key={pdaStr}
                className="flex flex-col justify-between rounded-[4px] border border-[#1C212B] bg-[#0E1116] p-3"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="rounded-[2px] border border-[#1C212B] bg-[#08090C] px-1.5 py-0.5 font-mono-num text-[9.5px] text-[#8A94A6]">
                        {v.category} · {v.account.launched ? "AMM POOL LIVE" : commitOpen ? "COMMIT PHASE" : "AWAITING LAUNCH"}
                      </span>
                      <h4 className="mt-1.5 text-[13px] font-bold text-[#E6EAF2]">
                        {decodeOnChainName(v.account.name)}
                      </h4>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        onClick={() => handleShare(pdaStr)}
                        title="Copy shareable 1v1 Duel URL"
                        className="rounded-[2px] border border-[#1C212B] bg-[#08090C] p-1 text-[#8A94A6] hover:text-[#38BDF8]"
                      >
                        {copiedPda === pdaStr ? (
                          <Check className="h-3.5 w-3.5 text-[#00E599]" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                      </button>
                      <a
                        href={solscanAccount(pdaStr)}
                        target="_blank"
                        rel="noreferrer"
                        className="rounded-[2px] border border-[#1C212B] bg-[#08090C] p-1 text-[#8A94A6] hover:text-[#00E599]"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    </div>
                  </div>

                  {/* YES / NO Pot Ratio Bar */}
                  <div className="mt-3">
                    <div className="flex items-center justify-between font-mono-num text-[10.5px]">
                      <span className="font-semibold text-[#00E599]">
                        YES {yesPct.toFixed(1)}% (${yesUsdc.toFixed(1)})
                      </span>
                      <span className="font-semibold text-[#FF4D6A]">
                        NO {(100 - yesPct).toFixed(1)}% (${noUsdc.toFixed(1)})
                      </span>
                    </div>
                    <div className="mt-1 flex h-2 overflow-hidden rounded-[2px] bg-[#1C212B]">
                      <div
                        style={{ width: `${yesPct}%` }}
                        className="bg-[#00E599] transition-all"
                      />
                      <div
                        style={{ width: `${100 - yesPct}%` }}
                        className="bg-[#FF4D6A] transition-all"
                      />
                    </div>
                  </div>

                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 font-mono-num text-[10px] text-[#8A94A6]">
                    <span className="flex items-center gap-1">
                      <Users className="h-3 w-3" />
                      {v.account.commitCount} commits · Total ${totalUsdc.toFixed(1)} mUSDC
                    </span>
                    <span>LP Seed: {(v.account.lpBps / 100).toFixed(0)}%</span>
                    <span>PDA {shortenAddr(pdaStr, 4)}</span>
                  </div>
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2 border-t border-[#1C212B] pt-2.5">
                  {commitOpen ? (
                    <>
                      <button
                        disabled={busyKey !== null}
                        onClick={() => void handleCommit(v, "yes")}
                        className="flex items-center justify-center gap-1 rounded-[3px] border border-[#00E599]/50 bg-[#00E599]/12 py-1.5 font-mono-num text-[11px] font-bold text-[#00E599] hover:bg-[#00E599]/20"
                      >
                        {busyKey === `${pdaStr}-yes` ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          `COMMIT YES ($${commitAmount})`
                        )}
                      </button>
                      <button
                        disabled={busyKey !== null}
                        onClick={() => void handleCommit(v, "no")}
                        className="flex items-center justify-center gap-1 rounded-[3px] border border-[#FF4D6A]/50 bg-[#FF4D6A]/12 py-1.5 font-mono-num text-[11px] font-bold text-[#FF4D6A] hover:bg-[#FF4D6A]/20"
                      >
                        {busyKey === `${pdaStr}-no` ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          `COMMIT NO ($${commitAmount})`
                        )}
                      </button>
                    </>
                  ) : (
                    <a
                      href={solscanAccount(v.account.launched ? v.account.market : v.pda)}
                      target="_blank"
                      rel="noreferrer"
                      className="col-span-2 flex items-center justify-center gap-1.5 rounded-[3px] border border-[#2C3545] bg-[#141820] py-1.5 font-mono-num text-[10.5px] font-semibold text-[#E6EAF2] hover:border-[#38BDF8] hover:text-[#38BDF8]"
                    >
                      {v.account.launched
                        ? `Launched AMM Market (${shortenAddr(v.account.market.toBase58(), 5)})`
                        : "Inspect Vault PDA on Solscan"}
                      <ExternalLink className="h-3 w-3" />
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
