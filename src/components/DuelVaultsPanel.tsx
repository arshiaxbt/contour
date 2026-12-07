import React, { useCallback, useEffect, useRef, useState } from "react";
import { PublicKey } from "@solana/web3.js";
import { Check, Copy, ExternalLink, Loader2, Plus } from "lucide-react";
import { toast } from "sonner";
import type { BetPositionAccount, BetVaultAccount } from "@pm-amm/sdk";
import { betKeptCollateral } from "@pm-amm/sdk/math";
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
  position: BetPositionAccount | null;
  category: string;
  sharedHighlight?: boolean;
}

export function DuelVaultsPanel() {
  const wallet = useUnifiedWallet();
  const [vaults, setVaults] = useState<LoadedBetVault[]>([]);
  const [loading, setLoading] = useState(true);
  const [commitAmount, setCommitAmount] = useState(10);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [copiedPda, setCopiedPda] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const [showCreate, setShowCreate] = useState(false);
  const [newName, setNewName] = useState("SOL breaks $68 before Dec 15?");
  const [newMinTotal, setNewMinTotal] = useState(20);
  const [newLpBps, setNewLpBps] = useState(5000);
  const [creating, setCreating] = useState(false);

  const utf8Bytes = new TextEncoder().encode(newName).length;

  const loadVaults = useCallback(async () => {
    setLoading(true);
    try {
      const combined: Array<{ pda: string; category: string; shared?: boolean }> = [];
      const seen = new Set<string>();

      // Deep-link ?vault=<pda> support for any custom shared BetVault v2
      if (typeof window !== "undefined") {
        const sharedVault = new URLSearchParams(window.location.search).get("vault");
        if (sharedVault) {
          try {
            const pk = new PublicKey(sharedVault);
            const s = pk.toBase58();
            seen.add(s);
            combined.push({ pda: s, category: "Shared duel", shared: true });
          } catch {
            // ignore invalid base58 query param
          }
        }
      }

      for (const v of seededBetVaults) {
        if (!seen.has(v.betVaultPda)) {
          seen.add(v.betVaultPda);
          combined.push({ pda: v.betVaultPda, category: `${v.asset} duel` });
        }
      }
      for (const v of CURATED_BET_VAULTS) {
        if (!seen.has(v.pda)) {
          seen.add(v.pda);
          combined.push({ pda: v.pda, category: v.category });
        }
      }

      const pdas = combined.map((c) => new PublicKey(c.pda));
      const ns = wallet.readClient.program.account as unknown as {
        betVault: { fetchMultiple(a: PublicKey[]): Promise<(BetVaultAccount | null)[]> };
        betPosition: { fetchMultiple(a: PublicKey[]): Promise<(BetPositionAccount | null)[]> };
      };

      const posPdas = wallet.publicKey
        ? pdas.map((pda) => wallet.readClient.betPosition(pda, wallet.publicKey!))
        : [];

      const [accounts, positions] = await Promise.all([
        ns.betVault.fetchMultiple(pdas),
        posPdas.length > 0 ? ns.betPosition.fetchMultiple(posPdas) : Promise.resolve([]),
      ]);

      const loaded: LoadedBetVault[] = [];
      combined.forEach((item, idx) => {
        const acct = accounts[idx];
        if (acct) {
          loaded.push({
            pda: pdas[idx],
            account: acct,
            position: positions[idx] ?? null,
            category: item.category,
            sharedHighlight: item.shared,
          });
        }
      });
      setVaults(loaded);
    } finally {
      setLoading(false);
    }
  }, [wallet.readClient, wallet.publicKey]);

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

  const handleLifecycleAction = async (
    v: LoadedBetVault,
    action: "launch" | "claim" | "refund",
  ) => {
    const mintClient = wallet.clientForMint(v.account.collateralMint);
    if (!mintClient) return;
    const key = `${v.pda.toBase58()}-${action}`;
    setBusyKey(key);
    try {
      let sig = "";
      if (action === "launch") {
        const res = await mintClient.send.launchBetVault(v.pda);
        sig = typeof res === "string" ? res : res.signature;
      } else if (action === "claim") {
        sig = await mintClient.send.claimBet(v.pda);
      } else {
        sig = await mintClient.send.refundBet(v.pda);
      }
      toast.success(
        action === "launch"
          ? "BetVault AMM launched"
          : action === "claim"
            ? "Duel payout claimed"
            : "Duel stake refunded",
        {
          action: {
            label: "Solscan",
            onClick: () => window.open(solscanTx(sig), "_blank", "noopener,noreferrer"),
          },
        },
      );
      await Promise.all([loadVaults(), wallet.refreshBalances()]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyKey(null);
    }
  };

  const handleCreateDuel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (utf8Bytes === 0 || utf8Bytes > 64) {
      toast.error("Duel question must be 1–64 UTF-8 bytes.");
      return;
    }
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
        name: newName.trim(),
        commitDurationSecs: 86400 * 2,
        marketDurationSecs: 86400 * 5,
        minTotal: newMinTotal,
        lpBps: newLpBps,
        collateralMint: targetMint,
      });
      const pda = new PublicKey(res.betVaultPda);
      const acct = await wallet.readClient.fetchBetVault(pda);
      if (acct) {
        setVaults((prev) => [{ pda, account: acct, position: null, category: "Custom duel" }, ...prev]);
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
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      copyTimerRef.current = null;
      setCopiedPda(null);
    }, 1600);
  };

  return (
    <div className="@container w-full min-w-0 divide-y divide-[#1D222D]">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-[12.5px] font-semibold text-[#F3F5F8]">
            Peer-to-peer BetVault duels
          </h2>
          <p className="text-[12px] text-[#8E96A4]">
            Crowd stakes set launch odds and seed dynamic pm-AMM liquidity.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <label
            htmlFor="duel-commit-stake"
            className="flex items-center gap-1.5 text-[12px] text-[#8E96A4]"
          >
            <span>Stake</span>
            <input
              id="duel-commit-stake"
              type="number"
              min={1}
              max={250}
              value={commitAmount}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v)) setCommitAmount(Math.min(250, Math.max(1, v)));
              }}
              className="w-16 rounded-[5px] border border-[#252C3A] bg-[#0B0D11] px-2 py-1 text-right font-num text-[12px] text-[#F3F5F8]"
            />
          </label>
          <button
            type="button"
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
          className="grid grid-cols-1 gap-3 bg-[#131720] px-4 py-3 @[720px]:grid-cols-12"
        >
          <div className="@[720px]:col-span-6">
            <div className="flex items-center justify-between text-[11px]">
              <label htmlFor="duel-thesis" className="text-[#8E96A4]">
                Question (max 64 UTF-8 bytes)
              </label>
              <span className={`font-num ${utf8Bytes > 64 ? "text-[#FF5C70]" : "text-[#7A8394]"}`}>
                {utf8Bytes}/64B
              </span>
            </div>
            <input
              id="duel-thesis"
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              className="mt-1 w-full rounded-[5px] border border-[#252C3A] bg-[#0B0D11] px-2.5 py-1.5 text-[12px] text-[#F3F5F8]"
            />
          </div>
          <div className="@[720px]:col-span-2">
            <label htmlFor="duel-min" className="block text-[11px] text-[#8E96A4]">
              Min pot
            </label>
            <input
              id="duel-min"
              type="number"
              min={2}
              value={newMinTotal}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v)) setNewMinTotal(Math.max(2, v));
              }}
              className="mt-1 w-full rounded-[5px] border border-[#252C3A] bg-[#0B0D11] px-2.5 py-1.5 font-num text-[12px] text-[#F3F5F8]"
            />
          </div>
          <div className="@[720px]:col-span-2">
            <label htmlFor="duel-lp" className="block text-[11px] text-[#8E96A4]">
              AMM LP share
            </label>
            <select
              id="duel-lp"
              value={newLpBps}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v)) setNewLpBps(v);
              }}
              className="mt-1 w-full rounded-[5px] border border-[#252C3A] bg-[#0B0D11] px-2.5 py-1.5 font-num text-[12px] text-[#F3F5F8]"
            >
              <option value={2500}>25%</option>
              <option value={5000}>50%</option>
              <option value={7500}>75%</option>
            </select>
          </div>
          <div className="flex items-end @[720px]:col-span-2">
            <button
              type="submit"
              disabled={creating || utf8Bytes > 64 || utf8Bytes === 0}
              className="flex w-full items-center justify-center gap-1 rounded-[5px] bg-[#2BD47D] py-1.5 text-[12px] font-semibold text-[#08120C] hover:bg-[#35de87] disabled:opacity-50"
            >
              {creating ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : "Deploy"}
            </button>
          </div>
        </form>
      )}

      {/* Vaults Grid */}
      {loading ? (
        <div className="px-4 py-8 text-center text-[12px] text-[#7A8394]">
          Loading BetVaults from Solana Devnet…
        </div>
      ) : (
        <div className="grid grid-cols-1 divide-y divide-[#1D222D] @[680px]:grid-cols-2 @[680px]:divide-x @[680px]:divide-y-0">
          {vaults.map((v) => {
            const pdaStr = v.pda.toBase58();
            const duelTitle = decodeOnChainName(v.account.name).replace(/^DUEL\|/i, "");
            const yesRaw = v.account.yesTotal.toNumber();
            const noRaw = v.account.noTotal.toNumber();
            const yesUsdc = yesRaw / USDC_MICRO;
            const noUsdc = noRaw / USDC_MICRO;
            const totalUsdc = yesUsdc + noUsdc;
            const yesPct = totalUsdc > 0 ? (yesUsdc / totalUsdc) * 100 : 50;
            const keptFloorUsdc =
              totalUsdc > 0
                ? betKeptCollateral(yesRaw, noRaw, v.account.lpBps) / USDC_MICRO
                : 0;
            const now = Math.floor(Date.now() / 1000);
            const commitOpen = !v.account.launched && v.account.commitEndTs.toNumber() > now;
            const canLaunch =
              !v.account.launched &&
              v.account.commitEndTs.toNumber() <= now &&
              yesRaw + noRaw >= v.account.minTotal.toNumber() &&
              yesRaw > 0 &&
              noRaw > 0 &&
              wallet.publicKey &&
              (wallet.publicKey.equals(v.account.authority) ||
                wallet.publicKey.equals(v.account.resolver));
            const userYesUsdc = v.position ? v.position.yesAmount.toNumber() / USDC_MICRO : 0;
            const userNoUsdc = v.position ? v.position.noAmount.toNumber() / USDC_MICRO : 0;
            const userStakeUsdc = userYesUsdc + userNoUsdc;
            const canRefund = Boolean(
              !v.account.launched &&
                (v.account.refunding || v.account.commitEndTs.toNumber() <= now) &&
                userStakeUsdc > 0,
            );
            const canClaim = Boolean(
              v.position &&
                ((v.account.voided && userStakeUsdc > 0) ||
                  (v.account.settled &&
                    ((v.account.winningSide === 1 && userYesUsdc > 0) ||
                      (v.account.winningSide === 2 && userNoUsdc > 0)))),
            );
            const isCusdc = wallet.cusdcMint
              ? v.account.collateralMint.equals(wallet.cusdcMint)
              : false;
            const sym = isCusdc ? "cUSDC" : "mUSDC";

            return (
              <div
                key={pdaStr}
                className={`flex flex-col justify-between border-b border-[#1D222D] p-4 ${
                  v.sharedHighlight ? "ring-1 ring-inset ring-[#4C8DFF]" : ""
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#7A8394]">
                        <span>{v.category}</span>
                        <span>{sym}</span>
                        <span>
                          {v.account.settled
                            ? "Settled"
                            : v.account.launched
                              ? "AMM live"
                              : commitOpen
                                ? "Open commits"
                                : "Commit ended"}
                        </span>
                        {keptFloorUsdc > 0 && (
                          <span className="font-num text-[#8E96A4]">
                            Floor ${keptFloorUsdc.toFixed(0)}
                          </span>
                        )}
                      </div>
                      <h3 className="mt-1 text-[13px] font-semibold text-[#F3F5F8]">
                        {duelTitle}
                      </h3>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleShare(pdaStr)}
                        aria-label={`Copy duel link for ${duelTitle}`}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-[4px] text-[#8E96A4] hover:bg-[#161A23] hover:text-[#F3F5F8]"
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
                        aria-label={`View ${duelTitle} vault on Solscan`}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-[4px] text-[#8E96A4] hover:bg-[#161A23] hover:text-[#F3F5F8]"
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
                      <span className="text-[#FF5C70]">
                        No {(100 - yesPct).toFixed(0)}% (${noUsdc.toFixed(0)})
                      </span>
                    </div>
                    <div className="mt-1 flex h-1.5 overflow-hidden rounded-full bg-[#1C2230]">
                      <div style={{ width: `${yesPct}%` }} className="bg-[#2BD47D]" />
                      <div style={{ width: `${100 - yesPct}%` }} className="bg-[#F0445A]" />
                    </div>
                  </div>
                </div>

                <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 pt-2">
                  <span className="font-num text-[11px] text-[#7A8394]">
                    {v.account.commitCount} {v.account.commitCount === 1 ? "commit" : "commits"},{" "}
                    {(v.account.lpBps / 100).toFixed(0)}% LP
                    {userStakeUsdc > 0 && (
                      <span className="ml-2 text-[#D6DBE5]">Your stake ${userStakeUsdc.toFixed(0)}</span>
                    )}
                  </span>

                  <div className="flex items-center gap-1.5">
                    {commitOpen ? (
                      <>
                        <button
                          type="button"
                          disabled={busyKey !== null}
                          onClick={() => void handleCommit(v, "yes")}
                          className="rounded-[5px] bg-[#2BD47D]/15 px-3 py-1 text-[11.5px] font-medium text-[#2BD47D] hover:bg-[#2BD47D]/24"
                        >
                          {busyKey === `${pdaStr}-yes` ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                          ) : (
                            `Yes $${commitAmount}`
                          )}
                        </button>
                        <button
                          type="button"
                          disabled={busyKey !== null}
                          onClick={() => void handleCommit(v, "no")}
                          className="rounded-[5px] bg-[#F0445A]/15 px-3 py-1 text-[11.5px] font-medium text-[#FF5C70] hover:bg-[#F0445A]/24"
                        >
                          {busyKey === `${pdaStr}-no` ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                          ) : (
                            `No $${commitAmount}`
                          )}
                        </button>
                      </>
                    ) : (
                      <>
                        {canClaim && (
                          <button
                            type="button"
                            disabled={busyKey !== null}
                            onClick={() => void handleLifecycleAction(v, "claim")}
                            className="rounded-[5px] bg-[#2BD47D] px-2.5 py-1 text-[11px] font-semibold text-[#08120C]"
                          >
                            Claim payout
                          </button>
                        )}
                        {canLaunch && (
                          <button
                            type="button"
                            disabled={busyKey !== null}
                            onClick={() => void handleLifecycleAction(v, "launch")}
                            className="rounded-[5px] bg-[#4C8DFF] px-2.5 py-1 text-[11px] font-semibold text-[#070D19]"
                          >
                            Launch AMM
                          </button>
                        )}
                        {canRefund && (
                          <button
                            type="button"
                            disabled={busyKey !== null}
                            onClick={() => void handleLifecycleAction(v, "refund")}
                            className="rounded-[5px] border border-[#252C3A] bg-[#161A23] px-2.5 py-1 text-[11px] text-[#D6DBE5]"
                          >
                            Refund stake
                          </button>
                        )}
                        <a
                          href={solscanAccount(v.account.launched ? v.account.market : v.pda)}
                          target="_blank"
                          rel="noreferrer"
                          aria-label={`Inspect pool for ${duelTitle}`}
                          className="inline-flex min-h-[24px] items-center gap-1 text-[11.5px] text-[#4C8DFF] hover:underline"
                        >
                          Inspect pool
                          <ExternalLink className="h-3 w-3" aria-hidden="true" />
                        </a>
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
