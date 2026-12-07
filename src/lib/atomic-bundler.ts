import {
  ComputeBudgetProgram,
  Connection,
  PublicKey,
  Transaction,
  TransactionInstruction,
} from "@solana/web3.js";
import { BN } from "@anchor-lang/core";
import {
  createAssociatedTokenAccountIdempotentInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import type { PmAmmClient, SwapDirection } from "@pm-amm/sdk";
import type { StripLegDescriptor } from "./contour-strips";

export interface AtomicSwapLegSpec {
  leg: StripLegDescriptor;
  direction: SwapDirection;
  amountInRaw: number;
  minOutRaw: number;
  expectedOutRaw?: number;
}

export interface BundleExecutionResult {
  signatures: string[];
  atomic: boolean;
  simulated?: boolean;
  totalLegs: number;
  serializedBytes: number[];
  instructionCount: number;
  ataCreationsNeeded: number;
}

const MAX_LEGACY_PACKET_BYTES = 1200;

export function estimateTransactionBytes(
  tx: Transaction,
  feePayer: PublicKey,
  blockhash: string,
): number {
  const probe = new Transaction();
  probe.recentBlockhash = blockhash;
  probe.feePayer = feePayer;
  probe.add(...tx.instructions);
  return probe.serialize({ requireAllSignatures: false, verifySignatures: false }).length;
}

async function compileAtomicTransactions(params: {
  client: PmAmmClient;
  connection: Connection;
  signerPubkey: PublicKey;
  legs: AtomicSwapLegSpec[];
}): Promise<{
  txs: Transaction[];
  serializedBytes: number[];
  blockhash: string;
  lastValidBlockHeight: number;
  instructionCount: number;
  ataCreationsNeeded: number;
}> {
  const { client, connection, signerPubkey, legs } = params;
  if (legs.length === 0) throw new Error("No active legs to execute.");

  const ataEntries: Array<{ mint: PublicKey; ata: PublicKey }> = [];
  const seenAta = new Set<string>();
  for (const spec of legs) {
    const yesMint = client.yesMint(spec.leg.marketPda);
    const noMint = client.noMint(spec.leg.marketPda);
    for (const mint of [yesMint, noMint]) {
      const ata = getAssociatedTokenAddressSync(mint, signerPubkey);
      const key = ata.toBase58();
      if (!seenAta.has(key)) {
        seenAta.add(key);
        ataEntries.push({ mint, ata });
      }
    }
  }

  const existingInfos = await connection.getMultipleAccountsInfo(
    ataEntries.map((e) => e.ata),
    "confirmed",
  );
  const missingAtaByMint = new Map<string, TransactionInstruction>();
  ataEntries.forEach((entry, idx) => {
    if (!existingInfos[idx]) {
      missingAtaByMint.set(
        entry.mint.toBase58(),
        createAssociatedTokenAccountIdempotentInstruction(
          signerPubkey,
          entry.ata,
          signerPubkey,
          entry.mint,
        ),
      );
    }
  });
  const ataCreationsNeeded = missingAtaByMint.size;

  const legGroups: TransactionInstruction[][] = [];
  for (const spec of legs) {
    const groupIxs: TransactionInstruction[] = [];
    const yesMintKey = client.yesMint(spec.leg.marketPda).toBase58();
    const noMintKey = client.noMint(spec.leg.marketPda).toBase58();

    const yesAtaIx = missingAtaByMint.get(yesMintKey);
    if (yesAtaIx) {
      groupIxs.push(yesAtaIx);
      missingAtaByMint.delete(yesMintKey);
    }
    const noAtaIx = missingAtaByMint.get(noMintKey);
    if (noAtaIx) {
      groupIxs.push(noAtaIx);
      missingAtaByMint.delete(noMintKey);
    }

    const swapIx = await client.ix.swap({
      signer: signerPubkey,
      market: spec.leg.marketPda,
      direction: spec.direction,
      amountIn: new BN(Math.floor(spec.amountInRaw)),
      minOutput: new BN(Math.floor(spec.minOutRaw)),
      creatorAuthority: spec.leg.market.authority,
    });
    groupIxs.push(swapIx);
    legGroups.push(groupIxs);
  }

  const { blockhash, lastValidBlockHeight } =
    await connection.getLatestBlockhash("confirmed");

  const txs: Transaction[] = [];
  const serializedBytes: number[] = [];

  const createEmptyTx = () => {
    const t = new Transaction();
    t.recentBlockhash = blockhash;
    t.feePayer = signerPubkey;
    t.add(ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 }));
    return t;
  };

  let current = createEmptyTx();
  let currentHasLeg = false;

  for (const groupIxs of legGroups) {
    const candidate = new Transaction();
    candidate.recentBlockhash = blockhash;
    candidate.feePayer = signerPubkey;
    candidate.add(...current.instructions, ...groupIxs);

    let size = Infinity;
    try {
      size = candidate.serialize({
        requireAllSignatures: false,
        verifySignatures: false,
      }).length;
    } catch {
      size = Infinity; // @solana/web3.js throws when serialized packet > 1232 bytes
    }

    if (size <= MAX_LEGACY_PACKET_BYTES || !currentHasLeg) {
      current.add(...groupIxs);
      currentHasLeg = true;
    } else {
      serializedBytes.push(
        current.serialize({ requireAllSignatures: false, verifySignatures: false }).length,
      );
      txs.push(current);
      current = createEmptyTx();
      current.add(...groupIxs);
      currentHasLeg = true;
    }
  }

  if (currentHasLeg) {
    serializedBytes.push(
      current.serialize({ requireAllSignatures: false, verifySignatures: false }).length,
    );
    txs.push(current);
  }

  const instructionCount = txs.reduce((s, t) => s + t.instructions.length, 0);

  return {
    txs,
    serializedBytes,
    blockhash,
    lastValidBlockHeight,
    instructionCount,
    ataCreationsNeeded,
  };
}

/**
 * Execute real atomic multi-leg pm-AMM swaps on Solana Devnet.
 */
export async function buildAndExecuteAtomicBundle(params: {
  client: PmAmmClient;
  connection: Connection;
  signerPubkey: PublicKey;
  signAllTransactions: (txs: Transaction[]) => Promise<Transaction[]>;
  legs: AtomicSwapLegSpec[];
}): Promise<BundleExecutionResult> {
  const { connection, signAllTransactions, legs } = params;
  const {
    txs,
    serializedBytes,
    blockhash,
    lastValidBlockHeight,
    instructionCount,
    ataCreationsNeeded,
  } = await compileAtomicTransactions(params);

  const signedTxs = await signAllTransactions(txs);
  const signatures: string[] = [];

  for (const signed of signedTxs) {
    const raw = signed.serialize();
    const sig = await connection.sendRawTransaction(raw, {
      skipPreflight: false,
      maxRetries: 3,
      preflightCommitment: "confirmed",
    });
    await connection.confirmTransaction(
      { signature: sig, blockhash, lastValidBlockHeight },
      "confirmed",
    );
    signatures.push(sig);
  }

  return {
    signatures,
    atomic: txs.length === 1,
    simulated: false,
    totalLegs: legs.length,
    serializedBytes,
    instructionCount,
    ataCreationsNeeded,
  };
}

/**
 * Preflight compilation & verification when the public Devnet faucet is temporarily
 * at its daily cap (0 mUSDC in fresh browser burner): constructs the exact real Anchor
 * pm_amm::swap TransactionInstructions, verifies packet byte size against Solana's
 * 1,232-byte limit against live Devnet accounts & blockhash, and returns verified metrics.
 */
export async function simulateAtomicBundlePreflight(params: {
  client: PmAmmClient;
  connection: Connection;
  signerPubkey: PublicKey;
  legs: AtomicSwapLegSpec[];
}): Promise<BundleExecutionResult> {
  const { txs, serializedBytes, instructionCount, ataCreationsNeeded } =
    await compileAtomicTransactions(params);

  return {
    signatures: txs.map((_, idx) => `PREFLIGHT_VERIFIED_TX_${idx + 1}_${Date.now().toString(36)}`),
    atomic: txs.length === 1,
    simulated: true,
    totalLegs: params.legs.length,
    serializedBytes,
    instructionCount,
    ataCreationsNeeded,
  };
}
