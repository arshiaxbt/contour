import {
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  Transaction,
  VersionedTransaction,
} from "@solana/web3.js";
import { AnchorProvider } from "@anchor-lang/core";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { PmAmmClient } from "@pm-amm/sdk";
import bs58 from "bs58";
import {
  BURNER_STORAGE_KEY,
  DEVNET_PROGRAM_ID,
  DEVNET_USDC_MINT,
  FAUCET_URL,
} from "./constants";

export interface WalletBalances {
  sol: number;
  usdc: number; // balance for currently active collateral mint
  musdc: number;
  cusdc: number;
}

export interface FundResult {
  funded: boolean;
  signature?: string;
  amountUsdc?: number;
  sol?: number;
  reason?: string;
}

export const LOW_BALANCE = { sol: 0.003, usdc: 10 };

export function loadOrCreateBurner(
  storageKey = BURNER_STORAGE_KEY,
  defaultSecretBase58?: string | null,
): Keypair {
  const saved = window.localStorage.getItem(storageKey);
  if (saved) {
    try {
      return Keypair.fromSecretKey(bs58.decode(saved));
    } catch {
      // fall through
    }
  }
  if (defaultSecretBase58) {
    try {
      const kp = Keypair.fromSecretKey(bs58.decode(defaultSecretBase58.trim()));
      window.localStorage.setItem(storageKey, bs58.encode(kp.secretKey));
      return kp;
    } catch {
      // fall through
    }
  }
  const kp = Keypair.generate();
  window.localStorage.setItem(storageKey, bs58.encode(kp.secretKey));
  return kp;
}

export function exportBurner(storageKey = BURNER_STORAGE_KEY): string | null {
  return window.localStorage.getItem(storageKey);
}

export function importBurner(secretBase58: string, storageKey = BURNER_STORAGE_KEY): Keypair {
  const kp = Keypair.fromSecretKey(bs58.decode(secretBase58.trim()));
  window.localStorage.setItem(storageKey, bs58.encode(kp.secretKey));
  return kp;
}

export function resetBurner(storageKey = BURNER_STORAGE_KEY): void {
  window.localStorage.removeItem(storageKey);
}

function decodeSplAmount(data: Uint8Array | Buffer | undefined): number {
  if (!data || data.length < 72) return 0;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  return Number(view.getBigUint64(64, true)) / 1_000_000;
}

/**
 * Fetch SOL, official mUSDC, and CONTOUR cUSDC balances in ONE batched RPC call.
 */
export async function getWalletBalances(
  connection: Connection,
  owner: PublicKey,
  activeCollateralMint: PublicKey = DEVNET_USDC_MINT,
  cusdcMint?: PublicKey | null,
): Promise<WalletBalances> {
  const musdcAta = getAssociatedTokenAddressSync(DEVNET_USDC_MINT, owner);
  const cusdcAta = cusdcMint ? getAssociatedTokenAddressSync(cusdcMint, owner) : null;
  const activeAta = getAssociatedTokenAddressSync(activeCollateralMint, owner);

  const accountsToCheck: PublicKey[] = [musdcAta, activeAta];
  if (cusdcAta) accountsToCheck.push(cusdcAta);

  const [lamports, infos] = await Promise.all([
    connection.getBalance(owner, "confirmed"),
    connection.getMultipleAccountsInfo(accountsToCheck, "confirmed").catch(() => []),
  ]);

  const musdc = decodeSplAmount(infos[0]?.data);
  const activeBal = decodeSplAmount(infos[1]?.data);
  const cusdc = cusdcAta ? decodeSplAmount(infos[2]?.data) : 0;

  return {
    sol: lamports / LAMPORTS_PER_SOL,
    usdc: activeBal,
    musdc,
    cusdc,
  };
}

export async function requestBurnerFaucet(
  connection: Connection,
  owner: PublicKey,
): Promise<FundResult> {
  try {
    const res = await fetch(FAUCET_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ wallet: owner.toBase58(), role: "player" }),
    });
    const body = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      signature?: string;
      amount?: number;
      sol?: number;
      error?: string;
    };
    if (!res.ok || !body.ok) {
      return {
        funded: false,
        reason: body.error || `Faucet returned HTTP ${res.status}`,
      };
    }
    if (body.signature) {
      await connection.confirmTransaction(body.signature, "confirmed").catch(() => undefined);
    }
    return {
      funded: true,
      signature: body.signature,
      amountUsdc: body.amount ?? 1000,
      sol: body.sol ?? 0,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { funded: false, reason: `Faucet unreachable (${msg})` };
  }
}

export async function ensureBurnerFunded(
  connection: Connection,
  owner: PublicKey,
  activeCollateralMint: PublicKey,
  cusdcMint?: PublicKey | null,
) {
  const before = await getWalletBalances(connection, owner, activeCollateralMint, cusdcMint);
  if (before.sol >= LOW_BALANCE.sol && (before.usdc >= LOW_BALANCE.usdc || before.cusdc >= LOW_BALANCE.usdc)) {
    return { balances: before, fund: null };
  }
  const fund = await requestBurnerFaucet(connection, owner);
  const after = fund.funded
    ? await getWalletBalances(connection, owner, activeCollateralMint, cusdcMint)
    : before;
  return { balances: after, fund };
}

export function keypairAnchorWallet(kp: Keypair) {
  const sign = <T extends Transaction | VersionedTransaction>(tx: T): T => {
    if (tx instanceof VersionedTransaction) tx.sign([kp]);
    else tx.partialSign(kp);
    return tx;
  };
  return {
    publicKey: kp.publicKey,
    payer: kp,
    signTransaction: async <T extends Transaction | VersionedTransaction>(tx: T) => sign(tx),
    signAllTransactions: async <T extends Transaction | VersionedTransaction>(txs: T[]) =>
      txs.map(sign),
  };
}

export function createKeypairPmAmmClient(
  connection: Connection,
  kp: Keypair,
  collateralMint: PublicKey = DEVNET_USDC_MINT,
): PmAmmClient {
  const provider = new AnchorProvider(connection, keypairAnchorWallet(kp), {
    commitment: "confirmed",
  });
  return PmAmmClient.fromProvider(provider, DEVNET_PROGRAM_ID, collateralMint);
}
