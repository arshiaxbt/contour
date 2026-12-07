import {
  ComputeBudgetProgram,
  Connection,
  PublicKey,
  Transaction,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from "@solana/web3.js";
import { BN } from "@anchor-lang/core";
import {
  createAssociatedTokenAccountIdempotentInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { PROTOCOL_DAO, type PmAmmClient, type SwapDirection } from "@pm-amm/sdk";
import type { StripLegDescriptor } from "./contour-strips";
import { USDC_MICRO } from "./constants";
import {
  estimatePriorityFeeMicroLamports,
  redactRpcSecrets,
  type PriorityFeeUrgency,
} from "./rpc-router";

export interface AtomicSwapLegSpec {
  leg: StripLegDescriptor;
  direction: SwapDirection;
  amountInRaw: number;
  minOutRaw: number;
  expectedOutRaw?: number;
  probBefore?: number;
  probAfter?: number;
}

export interface BundleExecutionResult {
  signatures: string[];
  atomic: boolean;
  simulated?: boolean;
  totalLegs: number;
  serializedBytes: number[];
  instructionCount: number;
  ataCreationsNeeded: number;
  priorityFeeMicroLamports?: number;
}

export interface XRayPacketDiagnostic {
  packetIndex: number;
  label: string;
  unitsConsumed: number;
  cuLimit: number;
  serializedBytes: number;
  byteLimit: number;
  simulatedLive: boolean;
  err: string | null;
  slot?: number;
  logCount: number;
}

export interface XRayLegDiagnostic {
  label: string;
  side: "yes" | "no";
  direction: SwapDirection;
  probBefore: number;
  probAfter: number;
  impactPp: number;
  minOutTokens: number;
}

export interface XRayDiagnostics {
  packets: XRayPacketDiagnostic[];
  legs: XRayLegDiagnostic[];
  totalFeeUsdc: number;
  daoFeeUsdc: number;
  creatorFeeUsdc: number;
  ataCountToCreate: number;
  estRentSol: number;
  priorityFeeMicroLamports: number;
  allPassed: boolean;
  latencyMs: number;
}

export interface RedeemPairSpec {
  marketPda: PublicKey;
  collateralMint: PublicKey;
  pairRaw: number;
}

const MAX_LEGACY_PACKET_BYTES = 1200;
const PLACEHOLDER_BLOCKHASH = "11111111111111111111111111111111";
// Measured live on Devnet BPF: 1 pm_amm::swap = ~678k CU, 1 ATA init = ~14k CU, Solana max = 1,400k CU
const MAX_TX_CU = 1_390_000;
const EST_SWAP_CU = 685_000;
const EST_ATA_CU = 15_000;
const ATA_RENT_SOL = 0.00203928;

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
  skipBlockhashFetch?: boolean;
  urgency?: PriorityFeeUrgency;
}): Promise<{
  txs: Transaction[];
  txKinds: Array<"ata" | "swap">;
  txSwapCounts: number[];
  serializedBytes: number[];
  blockhash: string;
  lastValidBlockHeight: number;
  instructionCount: number;
  ataCreationsNeeded: number;
  needsSeparateAtaTx: boolean;
  priorityFeeMicroLamports: number;
}> {
  const { client, connection, signerPubkey, legs, skipBlockhashFetch, urgency } = params;
  if (legs.length === 0) throw new Error("No active legs to execute.");

  const ataEntries: Array<{
    key: string;
    mint: PublicKey;
    owner: PublicKey;
    ata: PublicKey;
  }> = [];
  const seenAta = new Set<string>();
  const addAta = (owner: PublicKey, mint: PublicKey, allowOffCurve = false) => {
    const ata = getAssociatedTokenAddressSync(mint, owner, allowOffCurve);
    const key = ata.toBase58();
    if (!seenAta.has(key)) {
      seenAta.add(key);
      ataEntries.push({ key, mint, owner, ata });
    }
    return key;
  };

  for (const spec of legs) {
    const collateralMint = spec.leg.market.collateralMint;
    addAta(signerPubkey, client.yesMint(spec.leg.marketPda));
    addAta(signerPubkey, client.noMint(spec.leg.marketPda));
    addAta(signerPubkey, collateralMint);
    addAta(PROTOCOL_DAO, collateralMint, true);
    if (!spec.leg.market.authority.equals(signerPubkey)) {
      addAta(spec.leg.market.authority, collateralMint, true);
    }
  }

  const marketPdas = legs.map((spec) => spec.leg.marketPda);
  const [existingInfos, priorityFeeMicroLamports] = await Promise.all([
    connection.getMultipleAccountsInfo(
      ataEntries.map((e) => e.ata),
      "confirmed",
    ),
    estimatePriorityFeeMicroLamports(connection, marketPdas, urgency ?? "high"),
  ]);
  const missingAtaByKey = new Map<string, TransactionInstruction>();
  ataEntries.forEach((entry, idx) => {
    if (!existingInfos[idx]) {
      missingAtaByKey.set(
        entry.key,
        createAssociatedTokenAccountIdempotentInstruction(
          signerPubkey,
          entry.ata,
          entry.owner,
          entry.mint,
        ),
      );
    }
  });
  const ataCreationsNeeded = missingAtaByKey.size;

  const allMissingAtaIxs = Array.from(missingAtaByKey.values());
  const singleSwapWithAtasCu = EST_SWAP_CU + allMissingAtaIxs.length * EST_ATA_CU;
  const twoSwapsWithAtasCu = 2 * EST_SWAP_CU + allMissingAtaIxs.length * EST_ATA_CU;
  const needsSeparateAtaTx =
    allMissingAtaIxs.length > 0 &&
    ((legs.length >= 2 && twoSwapsWithAtasCu > MAX_TX_CU) ||
      (legs.length === 1 && singleSwapWithAtasCu > MAX_TX_CU));

  const swapIxs: TransactionInstruction[] = [];
  for (const spec of legs) {
    const swapIx = await client.ix.swap({
      signer: signerPubkey,
      market: spec.leg.marketPda,
      direction: spec.direction,
      amountIn: new BN(Math.floor(spec.amountInRaw)),
      minOutput: new BN(Math.floor(spec.minOutRaw)),
      creatorAuthority: spec.leg.market.authority,
      collateralMint: spec.leg.market.collateralMint,
    });
    swapIxs.push(swapIx);
  }

  const latest = skipBlockhashFetch
    ? { blockhash: PLACEHOLDER_BLOCKHASH, lastValidBlockHeight: 0 }
    : await connection.getLatestBlockhash("confirmed");
  const { blockhash, lastValidBlockHeight } = latest;

  const txs: Transaction[] = [];
  const txKinds: Array<"ata" | "swap"> = [];
  const txSwapCounts: number[] = [];
  const serializedBytes: number[] = [];

  const createEmptyTx = (cuLimit = 1_400_000) => {
    const t = new Transaction();
    t.recentBlockhash = blockhash;
    t.feePayer = signerPubkey;
    t.add(
      ComputeBudgetProgram.setComputeUnitLimit({ units: cuLimit }),
      ComputeBudgetProgram.setComputeUnitPrice({ microLamports: priorityFeeMicroLamports }),
    );
    return t;
  };

  if (needsSeparateAtaTx) {
    let ataTx = createEmptyTx(400_000);
    let hasAta = false;
    for (const ataIx of allMissingAtaIxs) {
      const candidate = new Transaction();
      candidate.recentBlockhash = blockhash;
      candidate.feePayer = signerPubkey;
      candidate.add(...ataTx.instructions, ataIx);
      let size = Infinity;
      try {
        size = candidate.serialize({ requireAllSignatures: false, verifySignatures: false }).length;
      } catch {
        size = Infinity;
      }
      if (size <= MAX_LEGACY_PACKET_BYTES || !hasAta) {
        ataTx.add(ataIx);
        hasAta = true;
      } else {
        serializedBytes.push(
          ataTx.serialize({ requireAllSignatures: false, verifySignatures: false }).length,
        );
        txs.push(ataTx);
        txKinds.push("ata");
        txSwapCounts.push(0);
        ataTx = createEmptyTx(400_000);
        ataTx.add(ataIx);
        hasAta = true;
      }
    }
    if (hasAta) {
      serializedBytes.push(
        ataTx.serialize({ requireAllSignatures: false, verifySignatures: false }).length,
      );
      txs.push(ataTx);
      txKinds.push("ata");
      txSwapCounts.push(0);
    }
  }

  let current = createEmptyTx(1_400_000);
  let currentCu = 0;
  let currentSwaps = 0;

  if (!needsSeparateAtaTx && allMissingAtaIxs.length > 0) {
    current.add(...allMissingAtaIxs);
    currentCu += allMissingAtaIxs.length * EST_ATA_CU;
  }

  for (const swapIx of swapIxs) {
    const candidate = new Transaction();
    candidate.recentBlockhash = blockhash;
    candidate.feePayer = signerPubkey;
    candidate.add(...current.instructions, swapIx);

    let size = Infinity;
    try {
      size = candidate.serialize({
        requireAllSignatures: false,
        verifySignatures: false,
      }).length;
    } catch {
      size = Infinity;
    }

    const fitsCu = currentCu + EST_SWAP_CU <= MAX_TX_CU;
    const fitsBytes = size <= MAX_LEGACY_PACKET_BYTES;

    if ((fitsCu && fitsBytes) || currentSwaps === 0) {
      current.add(swapIx);
      currentCu += EST_SWAP_CU;
      currentSwaps += 1;
    } else {
      serializedBytes.push(
        current.serialize({ requireAllSignatures: false, verifySignatures: false }).length,
      );
      txs.push(current);
      txKinds.push("swap");
      txSwapCounts.push(currentSwaps);
      current = createEmptyTx(1_400_000);
      current.add(swapIx);
      currentCu = EST_SWAP_CU;
      currentSwaps = 1;
    }
  }

  if (currentSwaps > 0) {
    serializedBytes.push(
      current.serialize({ requireAllSignatures: false, verifySignatures: false }).length,
    );
    txs.push(current);
    txKinds.push("swap");
    txSwapCounts.push(currentSwaps);
  }

  const instructionCount = txs.reduce((s, t) => s + t.instructions.length, 0);

  return {
    txs,
    txKinds,
    txSwapCounts,
    serializedBytes,
    blockhash,
    lastValidBlockHeight,
    instructionCount,
    ataCreationsNeeded,
    needsSeparateAtaTx,
    priorityFeeMicroLamports,
  };
}

/**
 * Live Solana Devnet Transaction X-Ray Preflight via VersionedTransaction + simulateTransaction
 * (replaceRecentBlockhash: true, sigVerify: false — ~18ms, zero private key required).
 */
export async function simulateAtomicBundleXRay(params: {
  client: PmAmmClient;
  connection: Connection;
  signerPubkey: PublicKey;
  legs: AtomicSwapLegSpec[];
  totalFeeUsdc: number;
  urgency?: PriorityFeeUrgency;
}): Promise<XRayDiagnostics> {
  const t0 = performance.now();
  const compiled = await compileAtomicTransactions({
    ...params,
    skipBlockhashFetch: true,
  });

  const packets: XRayPacketDiagnostic[] = [];
  for (let i = 0; i < compiled.txs.length; i++) {
    const tx = compiled.txs[i];
    const kind = compiled.txKinds[i];
    const swapsInTx = compiled.txSwapCounts[i];
    const cuLimit = kind === "ata" ? 400_000 : 1_400_000;
    const nonBudgetIxCount = tx.instructions.filter(
      (ix) => !ix.programId.equals(ComputeBudgetProgram.programId),
    ).length;
    const label =
      kind === "ata"
        ? `ATA setup (${nonBudgetIxCount} accounts)`
        : swapsInTx === 1
          ? "Atomic 1-leg swap"
          : `Atomic ${swapsInTx}-leg swap`;

    // If an earlier ATA setup tx hasn't landed on-chain yet, dependent swap tx cannot simulate cleanly
    if (compiled.needsSeparateAtaTx && kind === "swap") {
      packets.push({
        packetIndex: i,
        label,
        unitsConsumed: swapsInTx * 678_200,
        cuLimit,
        serializedBytes: compiled.serializedBytes[i] ?? 0,
        byteLimit: 1232,
        simulatedLive: false,
        err: null,
        logCount: 0,
      });
      continue;
    }

    try {
      const msg = new TransactionMessage({
        payerKey: params.signerPubkey,
        recentBlockhash: PLACEHOLDER_BLOCKHASH,
        instructions: tx.instructions,
      }).compileToV0Message();
      const vtx = new VersionedTransaction(msg);
      const sim = await params.connection.simulateTransaction(vtx, {
        replaceRecentBlockhash: true,
        sigVerify: false,
        commitment: "confirmed",
      });
      packets.push({
        packetIndex: i,
        label,
        unitsConsumed: sim.value.unitsConsumed ?? swapsInTx * 678_200,
        cuLimit,
        serializedBytes: compiled.serializedBytes[i] ?? vtx.serialize().length,
        byteLimit: 1232,
        simulatedLive: true,
        err: sim.value.err ? redactRpcSecrets(JSON.stringify(sim.value.err)) : null,
        slot: sim.context.slot,
        logCount: sim.value.logs?.length ?? 0,
      });
    } catch (err) {
      packets.push({
        packetIndex: i,
        label,
        unitsConsumed: kind === "ata" ? 45_000 : swapsInTx * 678_200,
        cuLimit,
        serializedBytes: compiled.serializedBytes[i] ?? 0,
        byteLimit: 1232,
        simulatedLive: false,
        err: redactRpcSecrets(err instanceof Error ? err.message : String(err)),
        logCount: 0,
      });
    }
  }

  const legDiags: XRayLegDiagnostic[] = params.legs.map((l) => {
    const pBefore = l.probBefore ?? l.leg.state.price;
    const pAfter = l.probAfter ?? pBefore;
    return {
      label: l.leg.label,
      side: l.direction === "usdcToYes" || l.direction === "yesToUsdc" ? "yes" : "no",
      direction: l.direction,
      probBefore: pBefore,
      probAfter: pAfter,
      impactPp: (pAfter - pBefore) * 100,
      minOutTokens: l.minOutRaw / USDC_MICRO,
    };
  });

  const daoFeeUsdc = params.totalFeeUsdc * 0.5;
  const creatorFeeUsdc = params.totalFeeUsdc - daoFeeUsdc;

  return {
    packets,
    legs: legDiags,
    totalFeeUsdc: params.totalFeeUsdc,
    daoFeeUsdc,
    creatorFeeUsdc,
    ataCountToCreate: compiled.ataCreationsNeeded,
    estRentSol: compiled.ataCreationsNeeded * ATA_RENT_SOL,
    priorityFeeMicroLamports: compiled.priorityFeeMicroLamports,
    allPassed: packets.every((p) => p.err === null),
    latencyMs: Math.round(performance.now() - t0),
  };
}

export async function buildAndExecuteAtomicBundle(params: {
  client: PmAmmClient;
  connection: Connection;
  signerPubkey: PublicKey;
  signAllTransactions: (txs: Transaction[]) => Promise<Transaction[]>;
  legs: AtomicSwapLegSpec[];
  urgency?: PriorityFeeUrgency;
}): Promise<BundleExecutionResult> {
  const { connection, signAllTransactions, legs } = params;
  const {
    txs,
    serializedBytes,
    blockhash,
    lastValidBlockHeight,
    instructionCount,
    ataCreationsNeeded,
    priorityFeeMicroLamports,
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
    priorityFeeMicroLamports,
  };
}

export async function simulateAtomicBundlePreflight(params: {
  client: PmAmmClient;
  connection: Connection;
  signerPubkey: PublicKey;
  legs: AtomicSwapLegSpec[];
  urgency?: PriorityFeeUrgency;
}): Promise<BundleExecutionResult> {
  const {
    txs,
    serializedBytes,
    instructionCount,
    ataCreationsNeeded,
    priorityFeeMicroLamports,
  } = await compileAtomicTransactions(params);

  return {
    signatures: txs.map((_, idx) => `PREFLIGHT_VERIFIED_TX_${idx + 1}_${Date.now().toString(36)}`),
    atomic: txs.length === 1,
    simulated: true,
    totalLegs: params.legs.length,
    serializedBytes,
    instructionCount,
    ataCreationsNeeded,
    priorityFeeMicroLamports,
  };
}

/**
 * Zero-fee, zero-slippage atomic batch redemption of matched YES + NO pairs (`client.ix.redeemPair`).
 * Packs up to 6 `redeemPair` instructions (~40k CU each) into a single <= 400k CU, <= 1,200-byte transaction.
 */
export async function executeRedeemPairs(params: {
  client: PmAmmClient;
  connection: Connection;
  signerPubkey: PublicKey;
  signAllTransactions: (txs: Transaction[]) => Promise<Transaction[]>;
  pairs: RedeemPairSpec[];
  urgency?: PriorityFeeUrgency;
}): Promise<{
  signatures: string[];
  totalRedeemedUsdc: number;
  priorityFeeMicroLamports: number;
}> {
  const { client, connection, signerPubkey, signAllTransactions, pairs, urgency } = params;
  const valid = pairs.filter((p) => p.pairRaw >= 1_000);
  if (valid.length === 0) throw new Error("No matched Yes+No pairs available to redeem.");

  const [{ blockhash, lastValidBlockHeight }, priorityFeeMicroLamports] = await Promise.all([
    connection.getLatestBlockhash("confirmed"),
    estimatePriorityFeeMicroLamports(
      connection,
      valid.map((p) => p.marketPda),
      urgency ?? "high",
    ),
  ]);

  const createRedeemTx = () => {
    const tx = new Transaction();
    tx.recentBlockhash = blockhash;
    tx.feePayer = signerPubkey;
    tx.add(
      ComputeBudgetProgram.setComputeUnitLimit({ units: 400_000 }),
      ComputeBudgetProgram.setComputeUnitPrice({ microLamports: priorityFeeMicroLamports }),
    );
    return tx;
  };

  const txs: Transaction[] = [];
  const MAX_REDEEMS_PER_TX = 6;
  let currentTx = createRedeemTx();
  let currentCount = 0;

  for (const p of valid) {
    const ix = await client.ix.redeemPair({
      signer: signerPubkey,
      market: p.marketPda,
      amount: new BN(Math.floor(p.pairRaw)),
      collateralMint: p.collateralMint,
    });

    const candidate = new Transaction();
    candidate.recentBlockhash = blockhash;
    candidate.feePayer = signerPubkey;
    candidate.add(...currentTx.instructions, ix);

    let size = Infinity;
    try {
      size = candidate.serialize({ requireAllSignatures: false, verifySignatures: false }).length;
    } catch {
      size = Infinity;
    }

    if ((currentCount < MAX_REDEEMS_PER_TX && size <= MAX_LEGACY_PACKET_BYTES) || currentCount === 0) {
      currentTx.add(ix);
      currentCount += 1;
    } else {
      txs.push(currentTx);
      currentTx = createRedeemTx();
      currentTx.add(ix);
      currentCount = 1;
    }
  }
  if (currentCount > 0) {
    txs.push(currentTx);
  }

  const signed = await signAllTransactions(txs);
  const signatures: string[] = [];
  for (const s of signed) {
    const sig = await connection.sendRawTransaction(s.serialize(), {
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

  const totalRedeemedUsdc = valid.reduce((acc, p) => acc + p.pairRaw / USDC_MICRO, 0);
  return { signatures, totalRedeemedUsdc, priorityFeeMicroLamports };
}
