import React, { useCallback, useEffect, useRef, useState } from "react";
import { PublicKey } from "@solana/web3.js";
import { Check, Copy, ExternalLink, Loader2, Plus } from "lucide-react";
import { CryptoLogo, inferCryptoAsset, type CryptoTokenSymbol } from "./CryptoLogo";
import { toast } from "sonner";
import type { BetPositionAccount, BetVaultAccount } from "@pm-amm/sdk";
import { useUnifiedWallet } from "../context/WalletContext";
import { CURATED_BET_VAULTS } from "../config/curated-devnet-strips";
import seededManifestRaw from "../config/seeded-markets.json";
import {
  DEVNET_USDC_MINT,
  USDC_MICRO,
  solscanAccount,
  solscanTx,
} from "../lib/constants";
import { fmtUsd } from "../lib/number-format";
import { decodeOnChainName } from "../lib/pm-amm-helpers";

const seededBetVaults =
  (seededManifestRaw as { betVaults?: Array<{ betVaultPda: string; asset: string }> }).betVaults ||
  [];

const POT_CHIPS = [10, 25, 50] as const;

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
  const [commitAmount, setCommitAmount] = useState(25);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [copiedPda, setCopiedPda] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  const [showCreate, setShowCreate] = useState(false);
  const [newName, setNewName] = useState("Will Solana finish above $68 this week?");
  const [newMinTotal, setNewMinTotal] = useState(20);
  const [creating, setCreating] = useState(false);

  const utf8Bytes = new TextEncoder().encode(newName).length;

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const loadVaults = useCallback(async () => {
    setLoading(true);
    try {
      const combined: Array<{ pda: string; category: string; shared?: boolean }> = [];
      const seen = new Set<string>();

      if (typeof window !== "undefined") {
        const sharedVault = new URLSearchParams(window.location.search).get("vault");
        if (sharedVault) {
          try {
            const pk = new PublicKey(sharedVault);
            const s = pk.toBase58();
            seen.add(s);
            combined.push({ pda: s, category: "Invited 1v1", shared: true });
          } catch {
            // ignore invalid base58 query param
          }
        }
      }

      for (const v of seededBetVaults) {
        if (!seen.has(v.betVaultPda)) {
          seen.add(v.betVaultPda);
          combined.push({ pda: v.betVaultPda, category: `${v.asset} 1v1` });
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
  }, [wallet.publicKey, wallet.readClient]);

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
      if (avail < commitAmount) {
        toast.error(`Needs $${commitAmount} available balance (wallet has $${avail.toFixed(2)}).`);
        return;
      }
      const sig = await mintClient.send.betCommit(v.pda, side, commitAmount);
      toast.success(`Locked in $${commitAmount} on ${side === "yes" ? "Yes" : "No"}`, {
        action: {
          label: "View receipt",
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
          ? "1v1 market is now live"
          : action === "claim"
            ? "Winnings claimed"
            : "Stake refunded",
        {
          action: {
            label: "View receipt",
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
      toast.error("Keep your question under 64 characters.");
      return;
    }
    const targetMint = wallet.cusdcMint ?? DEVNET_USDC_MINT;
    const mintClient = wallet.clientForMint(targetMint);
    if (!mintClient) return;
    setCreating(true);
    try {
      if ((wallet.balances?.sol ?? 0) < 0.015) {
        toast.error("Needs ~0.015 test SOL for network rent.");
        return;
      }
      const res = await mintClient.send.createBetVault({
        name: newName.trim(),
        commitDurationSecs: 86400 * 2,
        marketDurationSecs: 86400 * 5,
        minTotal: newMinTotal,
        lpBps: 5000,
        collateralMint: targetMint,
      });
      const pda = new PublicKey(res.betVaultPda);
      const acct = await wallet.readClient.fetchBetVault(pda);
      if (acct) {
        setVaults((prev) => [{ pda, account: acct, position: null, category: "Your 1v1" }, ...prev]);
      }
      toast.success("1v1 challenge created on Solana", {
        action: {
          label: "View receipt",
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
    toast.success("Invite link copied");
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      copyTimerRef.current = null;
      setCopiedPda(null);
    }, 1800);
  };

  return (
    <div className="@container w-full min-w-0 space-y-5">
      {/* Header + Pot Chips + New Challenge Pill */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-[26px] font-extrabold tracking-[-0.025em] text-[#163300]">
            Challenge a friend 1v1
          </h2>
          <p className="mt-0.5 text-[15px] font-medium text-[#454745]">
            Pick a side and share an invite link.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* $10 / $25 / $50 Pot Chips */}
          <div
            role="group"
            aria-label="Challenge stake amount"
            className="flex items-center gap-1 rounded-full border border-[#D5D8D2] bg-[#FFFFFF] p-1"
          >
            {POT_CHIPS.map((amt) => {
              const active = commitAmount === amt;
              return (
                <button
                  key={amt}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setCommitAmount(amt)}
                  className={`min-h-[36px] rounded-full px-3.5 font-num text-[14px] font-bold transition-colors ${
                    active
                      ? "bg-[#9FE870] text-[#163300]"
                      : "text-[#454745] hover:bg-[#F3F5F1] hover:text-[#163300]"
                  }`}
                >
                  ${amt}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            aria-expanded={showCreate}
            onClick={() => setShowCreate((v) => !v)}
            className="surface-pill inline-flex min-h-[42px] items-center gap-1.5 rounded-full bg-[#FFFFFF] px-4 text-[14px] font-bold text-[#163300]"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>New challenge</span>
          </button>
        </div>
      </div>

      {/* Inline Create Challenge Sheet */}
      {showCreate && (
        <form
          onSubmit={handleCreateDuel}
          className="wise-card grid grid-cols-1 gap-4 p-5 @[720px]:grid-cols-12"
        >
          <div className="@[720px]:col-span-7">
            <div className="flex items-center justify-between text-[14px]">
              <label htmlFor="duel-thesis" className="font-semibold text-[#163300]">
                Yes / No question
              </label>
              <span
                className={`font-num text-[14px] ${
                  utf8Bytes > 64 ? "font-bold text-[#A72027]" : "text-[#555953]"
                }`}
              >
                {utf8Bytes}/64
              </span>
            </div>
            <input
              id="duel-thesis"
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              className="mt-1.5 min-h-[44px] w-full rounded-[14px] border border-[#B9BDB5] bg-[#F3F5F1] px-3.5 text-[15px] font-medium text-[#0E0F0C] focus:border-[#163300] focus:bg-[#FFFFFF] focus:outline-none"
            />
          </div>

          <div className="@[720px]:col-span-2">
            <label htmlFor="duel-min" className="block text-[14px] font-semibold text-[#163300]">
              Minimum pot ($)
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
              className="mt-1.5 min-h-[44px] w-full rounded-[14px] border border-[#B9BDB5] bg-[#F3F5F1] px-3.5 font-num text-[15px] font-semibold text-[#0E0F0C] focus:border-[#163300] focus:bg-[#FFFFFF] focus:outline-none"
            />
          </div>

          <div className="flex items-end @[720px]:col-span-3">
            <button
              type="submit"
              disabled={creating || utf8Bytes > 64 || utf8Bytes === 0}
              className="wise-cta flex min-h-[44px] w-full items-center justify-center gap-2 px-5 text-[15px] disabled:opacity-50"
            >
              {creating ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>Creating…</span>
                </>
              ) : (
                <span>Create challenge</span>
              )}
            </button>
          </div>
        </form>
      )}

      {/* 2-Column 1v1 Cards Grid */}
      {loading ? (
        <div className="wise-card p-8 text-center text-[15px] font-medium text-[#454745]">
          Loading live 1v1 challenges…
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 @[680px]:grid-cols-2">
          {vaults.map((v) => {
            const pdaStr = v.pda.toBase58();
            const duelTitle = decodeOnChainName(v.account.name).replace(/^DUEL\|/i, "");
            const yesRaw = v.account.yesTotal.toNumber();
            const noRaw = v.account.noTotal.toNumber();
            const yesUsdc = yesRaw / USDC_MICRO;
            const noUsdc = noRaw / USDC_MICRO;
            const totalUsdc = yesUsdc + noUsdc;
            const yesPct = totalUsdc > 0 ? (yesUsdc / totalUsdc) * 100 : 50;
            const noPct = 100 - yesPct;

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

            const statusText = v.account.settled
              ? "Finished"
              : v.account.launched
                ? "Live market"
                : commitOpen
                  ? `Open (${fmtUsd(totalUsdc, 0)} pot)`
                  : "Locked";

            return (
              <article
                key={pdaStr}
                className={`wise-card flex flex-col justify-between gap-4 p-5 ${
                  v.sharedHighlight ? "ring-2 ring-inset ring-[#163300] bg-[#E2F6D5]/40" : ""
                }`}
              >
                <div className="space-y-3.5">
                  {/* Top Pill Row + Copy Invite Link */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-2 rounded-full bg-[#F3F5F1] px-3 py-1 font-num text-[14px] font-semibold text-[#163300]">
                        <CryptoLogo
                          asset={
                            (`${v.category} ${duelTitle}`.toUpperCase().includes("HYPE")
                              ? "HYPE"
                              : inferCryptoAsset(`${v.category} ${duelTitle}`)) as CryptoTokenSymbol
                          }
                          size={20}
                        />
                        <span>{statusText}</span>
                      </span>
                      {userStakeUsdc > 0 && (
                        <span className="rounded-full bg-[#DCF5E4] px-3 py-1 font-num text-[14px] font-bold text-[#054D28]">
                          Your pick: {fmtUsd(userStakeUsdc, 0)}{" "}
                          {userYesUsdc >= userNoUsdc ? "Yes" : "No"}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleShare(pdaStr)}
                        aria-label={`Copy invite link (${duelTitle})`}
                        className="surface-pill inline-flex min-h-[36px] items-center gap-1.5 rounded-full px-3 text-[14px] font-semibold text-[#163300]"
                      >
                        {copiedPda === pdaStr ? (
                          <>
                            <Check className="h-4 w-4 text-[#054D28]" aria-hidden="true" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Copy invite link</span>
                          </>
                        )}
                      </button>

                      <a
                        href={solscanAccount(v.account.launched ? v.account.market : v.pda)}
                        target="_blank"
                        rel="noreferrer"
                        aria-label={`View ${duelTitle} on Solana explorer`}
                        className="surface-pill inline-flex h-9 w-9 items-center justify-center rounded-full text-[#454745] hover:text-[#163300]"
                      >
                        <ExternalLink className="h-4 w-4" aria-hidden="true" />
                      </a>
                    </div>
                  </div>

                  {/* Plain Question Title */}
                  <h3 className="font-display text-[21px] font-extrabold leading-snug tracking-[-0.02em] text-[#163300]">
                    {duelTitle}
                  </h3>

                  {/* Visual Yes vs No Tug-of-War Bar */}
                  <div className="rounded-[16px] bg-[#F3F5F1] p-3.5">
                    <div className="flex items-center justify-between font-num text-[14px] font-bold">
                      <span className="text-[#054D28]">
                        Yes {yesPct.toFixed(0)}% ({fmtUsd(yesUsdc, 0)})
                      </span>
                      <span className="text-[#454745]">
                        No {noPct.toFixed(0)}% ({fmtUsd(noUsdc, 0)})
                      </span>
                    </div>

                    <div className="mt-2 flex h-3 overflow-hidden rounded-full bg-[#E8EBE6]">
                      <div
                        className="h-full bg-[#9FE870] transition-[width] duration-200"
                        style={{ width: `${Math.max(6, Math.min(94, yesPct))}%` }}
                      />
                      <div
                        className="h-full bg-[#B9BDB5] transition-[width] duration-200"
                        style={{ width: `${Math.max(6, Math.min(94, noPct))}%` }}
                      />
                    </div>
                  </div>
                </div>

                {/* Action Row */}
                {commitOpen ? (
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      disabled={busyKey !== null}
                      aria-label={`Pick Yes $${commitAmount} (${duelTitle})`}
                      onClick={() => void handleCommit(v, "yes")}
                      className="wise-cta inline-flex min-h-[44px] items-center justify-center gap-1.5 px-4 text-[15px] disabled:opacity-50"
                    >
                      {busyKey === `${pdaStr}-yes` ? (
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      ) : (
                        <span>Pick Yes (${commitAmount})</span>
                      )}
                    </button>

                    <button
                      type="button"
                      disabled={busyKey !== null}
                      aria-label={`Pick No $${commitAmount} (${duelTitle})`}
                      onClick={() => void handleCommit(v, "no")}
                      className="surface-pill inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full bg-[#F3F5F1] px-4 text-[15px] font-extrabold text-[#163300] disabled:opacity-50"
                    >
                      {busyKey === `${pdaStr}-no` ? (
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      ) : (
                        <span>Pick No (${commitAmount})</span>
                      )}
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <span className="font-num text-[14px] font-medium text-[#555953]">
                      {v.account.commitCount}{" "}
                      {v.account.commitCount === 1 ? "player joined" : "players joined"}
                    </span>

                    <div className="flex flex-wrap items-center gap-2">
                      {canClaim && (
                        <button
                          type="button"
                          disabled={busyKey !== null}
                          onClick={() => void handleLifecycleAction(v, "claim")}
                          className="wise-cta inline-flex min-h-[40px] items-center justify-center px-4 text-[14px]"
                        >
                          Claim winnings
                        </button>
                      )}
                      {canLaunch && (
                        <button
                          type="button"
                          disabled={busyKey !== null}
                          onClick={() => void handleLifecycleAction(v, "launch")}
                          className="wise-cta inline-flex min-h-[40px] items-center justify-center px-4 text-[14px]"
                        >
                          Start market
                        </button>
                      )}
                      {canRefund && (
                        <button
                          type="button"
                          disabled={busyKey !== null}
                          onClick={() => void handleLifecycleAction(v, "refund")}
                          className="surface-pill inline-flex min-h-[40px] items-center justify-center rounded-full px-4 text-[14px] font-semibold"
                        >
                          Refund stake
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default DuelVaultsPanel;
