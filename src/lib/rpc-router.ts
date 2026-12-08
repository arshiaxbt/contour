import {
  Connection,
  PublicKey,
  type Commitment,
  type FetchFn,
  type VersionedTransactionResponse,
} from "@solana/web3.js";
import bs58 from "bs58";
import type { SwapDirection } from "@pm-amm/sdk";
import seededManifestRaw from "../config/seeded-markets.json";
import { CURATED_DEVNET_STRIPS } from "../config/curated-devnet-strips";
import {
  DEFAULT_DEVNET_RPC,
  DEVNET_PROGRAM_ID,
  DEVNET_USDC_MINT,
  USDC_MICRO,
  type SupportedAsset,
} from "./constants";
import { clampNegZero } from "./number-format";

export const RPC_OVERRIDES_STORAGE_KEY = "contour-rpc-overrides-v1";
export const VIRTUAL_HEDGED_ENDPOINT = "https://hedged.contour.local";

const PUBLIC_DEVNET_HTTP = "https://api.devnet.solana.com";
const PUBLIC_DEVNET_WS = "wss://api.devnet.solana.com";
const ORBITFLARE_DEVNET_HTTP = "https://devnet.rpc.orbitflare.com";
const ORBITFLARE_DEVNET_WS = "wss://devnet.rpc.orbitflare.com";
const HELIUS_DEVNET_HTTP = "https://devnet.helius-rpc.com";
const HELIUS_DEVNET_WS = "wss://devnet.helius-rpc.com";
const HELIUS_ENHANCED_REST_BASE = "https://api-devnet.helius-rpc.com";
const SPL_TOKEN_PROGRAM_ID = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const CUSDC_MINT_ADDRESS = "Dcxozy5tAVd1assBCfunBdQba9HaxYLVy1oxBasfpFp7";

export type RpcProviderId = "orbitflare" | "helius" | "custom" | "public";
export type RpcRoutingMode = "hedged-auto" | RpcProviderId;
export type RpcKeySource = "env" | "override" | "none";
export type RpcProviderHealth =
  | "healthy"
  | "lagging"
  | "rate_limited"
  | "down"
  | "unconfigured";

/**
 * Explicit user runtime overrides persisted in localStorage["contour-rpc-overrides-v1"].
 * NEVER contains import.meta.env.VITE_* values.
 */
export interface RpcOverrides {
  preferredProvider?: RpcRoutingMode;
  /** Alias for preferredProvider */
  mode?: RpcRoutingMode;
  orbitflareApiKey?: string;
  heliusApiKey?: string;
  customRpcUrl?: string;
}

export type RpcRuntimeOverrides = RpcOverrides;

export interface RpcProviderSnapshot {
  id: RpcProviderId;
  label: string;
  /** Sanitized hostname (zero query tokens) */
  host: string;
  /** Key-scrubbed display endpoint, e.g. "https://devnet.rpc.orbitflare.com?api_key=••••" */
  maskedEndpoint: string;
  configured: boolean;
  keySource: RpcKeySource;
  health: RpcProviderHealth;
  lastLatencyMs: number | null;
  ewmaLatencyMs: number | null;
  lastSlot: number | null;
  slotLag: number;
  consecutiveFailures: number;
  hedgedWins: number;
  totalRequests: number;
  errorCount: number;
  supportsEnhancedTxRest: boolean;
  supportsEnhancedTxWs: boolean;
  lastCheckedAt: number | null;
  /** Redacted error summary if degraded or down */
  lastError: string | null;
}

export interface RpcRouterSnapshot {
  mode: RpcRoutingMode;
  preferredProvider: RpcRoutingMode;
  activePrimaryId: RpcProviderId;
  activePrimaryLabel: string;
  activeLatencyMs: number | null;
  activeSecondaryId: RpcProviderId | null;
  activeWsProviderId: RpcProviderId;
  bestSlot: number | null;
  hedgeDelayMs: number;
  lastProbeAt: number | null;
  isProbing: boolean;
  providers: Record<RpcProviderId, RpcProviderSnapshot>;
}

export type PriorityFeeUrgency = "normal" | "high" | "turbo";

export interface PriorityFeeEstimate {
  microLamports: number;
  estimatedSolForCu: (cuLimit: number) => number;
  providerId: RpcProviderId;
  sampleSlots: number;
  nonZeroSlots: number;
  p75MicroLamports: number;
  maxMicroLamports: number;
  fetchedAt: number;
}

export type PmAmmActivityKind =
  | "swap"
  | "redeem_pair"
  | "bet_commit"
  | "deposit_liquidity"
  | "withdraw_liquidity"
  | "claim_winnings"
  | "initialize_market"
  | "resolve_market"
  | "accrue";

export interface PmAmmTapeEntry {
  /** `${signature}:${ixIndex}` — unique across multi-leg atomic bundles */
  id: string;
  signature: string;
  slot: number;
  timestamp: number;
  feePayer: string;
  signer: string;
  kind: PmAmmActivityKind;
  /** Sentence-case action label for UI tape badges */
  action: string;
  /** Concise human-readable fill summary */
  summary: string;
  /** Exact 6-dp UI USDC notional (never NaN or -0.00) */
  amountUsdc: number;
  usdcNotional: number;
  marketPda?: string;
  asset: SupportedAsset | null;
  legLabel: string | null;
  collateralMint: string | null;
  collateralSymbol: "cUSDC" | "mUSDC" | "USDC";
  direction: SwapDirection | null;
  side: "yes" | "no" | null;
  amountIn: number;
  amountOut: number;
  feeUsdc: number;
  impliedProb: number | null;
  isAtomicBundle: boolean;
  bundleLegIndex: number;
  bundleLegCount: number;
  source: "helius-enhanced-rest" | "rpc-fallback";
}

export type PmAmmActivityItem = PmAmmTapeEntry;

export interface FetchPmAmmTapeOptions {
  limit?: number;
  programId?: PublicKey;
  marketPdas?: ReadonlySet<string>;
  /** Defaults to false (filters out 0-volume `accrue` keeper cranks) */
  includeCranks?: boolean;
  beforeSignature?: string;
  connection?: Connection;
  signal?: AbortSignal;
}

export interface HeliusEnhancedInnerInstruction {
  accounts: string[];
  data: string;
  programId: string;
}

export interface HeliusEnhancedInstruction {
  accounts: string[];
  data: string;
  programId: string;
  innerInstructions?: HeliusEnhancedInnerInstruction[];
}

export interface HeliusEnhancedTransaction {
  signature: string;
  slot: number;
  timestamp?: number | null;
  feePayer?: string;
  transactionError?: unknown;
  instructions?: HeliusEnhancedInstruction[];
}

// ---------------------------------------------------------------------------
// Private Closure Secrets (NEVER exported, logged, or persisted to storage)
// ---------------------------------------------------------------------------
const readPrivateEnv = (key: string): string => {
  if (typeof import.meta === "undefined") return "";
  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
  const val = env?.[key];
  return typeof val === "string" ? val.trim() : "";
};

declare const __CONTOUR_VERCEL_RPC_PROXY__: boolean | undefined;

const PRIVATE_ENV_ORBITFLARE_KEY = readPrivateEnv("VITE_ORBITFLARE_API_KEY");
const PRIVATE_ENV_HELIUS_KEY = readPrivateEnv("VITE_HELIUS_API_KEY");
const PRIVATE_VERCEL_RPC_PROXY =
  (typeof __CONTOUR_VERCEL_RPC_PROXY__ !== "undefined" && __CONTOUR_VERCEL_RPC_PROXY__ === true) ||
  readPrivateEnv("VITE_VERCEL_RPC_PROXY") === "1";

// Track any runtime override secrets registered across router instances for global redaction
const dynamicRegisteredSecrets = new Set<string>();
if (PRIVATE_ENV_ORBITFLARE_KEY.length >= 4) {
  dynamicRegisteredSecrets.add(PRIVATE_ENV_ORBITFLARE_KEY);
}
if (PRIVATE_ENV_HELIUS_KEY.length >= 4) {
  dynamicRegisteredSecrets.add(PRIVATE_ENV_HELIUS_KEY);
}

function registerSecretForRedaction(secret: string | undefined | null): void {
  if (!secret) return;
  const trimmed = secret.trim();
  if (trimmed.length >= 4) {
    dynamicRegisteredSecrets.add(trimmed);
  }
}

function replaceLiteralAll(haystack: string, needle: string, replacement: string): string {
  if (!needle || !haystack.includes(needle)) return haystack;
  return haystack.split(needle).join(replacement);
}

/**
 * Scrubs any configured env or runtime API keys, query-string tokens, and license tokens
 * from URLs, logs, and Error strings.
 */
export function redactRpcSecrets(
  input: string,
  extraSecrets?: readonly (string | undefined | null)[],
): string {
  if (!input) return "";
  let out = String(input);

  if (extraSecrets) {
    for (const s of extraSecrets) {
      const clean = s?.trim();
      if (clean && clean.length >= 4) {
        out = replaceLiteralAll(out, clean, "••••");
        const encoded = encodeURIComponent(clean);
        if (encoded !== clean) {
          out = replaceLiteralAll(out, encoded, "••••");
        }
      }
    }
  }

  for (const secret of dynamicRegisteredSecrets) {
    out = replaceLiteralAll(out, secret, "••••");
    const encoded = encodeURIComponent(secret);
    if (encoded !== secret) {
      out = replaceLiteralAll(out, encoded, "••••");
    }
  }

  // Scrub URL query parameters (?api_key=..., ?api-key=..., ?apikey=..., ?token=..., ?key=...)
  out = out.replace(
    /([?&](?:api_key|api-key|apikey|access_token|x-api-key|token|key)=)([^&#\s"']+)/gi,
    "$1••••",
  );

  // Scrub OrbitFlare license-formatted strings (ORBIT-XXXXXX-...)
  out = out.replace(/\bORBIT-[A-Za-z0-9]{4,}(?:-[A-Za-z0-9]{3,})+\b/g, "ORBIT-••••");

  return out;
}

// ---------------------------------------------------------------------------
// Market Metadata Enrichment Index (from seeded-markets.json + curated strips)
// ---------------------------------------------------------------------------
interface KnownMarketMeta {
  asset: SupportedAsset;
  legLabel: string;
  collateralSymbol?: "cUSDC" | "mUSDC";
}

const KNOWN_MARKET_META = new Map<string, KnownMarketMeta>();

(() => {
  const seeded = seededManifestRaw as {
    strips?: Array<{
      asset?: string;
      collateralSymbol?: string;
      legPdas?: string[];
      legNames?: string[];
    }>;
  };
  for (const strip of seeded.strips ?? []) {
    const asset =
      strip.asset === "SOL" || strip.asset === "BTC" || strip.asset === "ETH"
        ? strip.asset
        : null;
    if (!asset) continue;
    const colSym =
      strip.collateralSymbol === "cUSDC" || strip.collateralSymbol === "mUSDC"
        ? strip.collateralSymbol
        : undefined;
    const pdas = strip.legPdas ?? [];
    const names = strip.legNames ?? [];
    for (let i = 0; i < pdas.length; i++) {
      if (pdas[i]) {
        KNOWN_MARKET_META.set(pdas[i], {
          asset,
          legLabel: names[i] || `${asset} Leg ${i + 1}`,
          collateralSymbol: colSym,
        });
      }
    }
  }
  for (const strip of CURATED_DEVNET_STRIPS) {
    for (const leg of strip.legs) {
      if (!KNOWN_MARKET_META.has(leg.marketPda)) {
        KNOWN_MARKET_META.set(leg.marketPda, {
          asset: strip.asset,
          legLabel: leg.shortLabel,
          collateralSymbol: "mUSDC",
        });
      }
    }
  }
})();

// ---------------------------------------------------------------------------
// Anchor 8-Byte Instruction Discriminators & SPL Inner-CPI Decoder
// ---------------------------------------------------------------------------
const DISC_SWAP = [248, 198, 158, 145, 225, 117, 135, 200] as const;
const DISC_REDEEM_PAIR = [157, 102, 125, 192, 31, 48, 165, 114] as const;
const DISC_BET_COMMIT = [235, 172, 63, 85, 225, 13, 148, 42] as const;
const DISC_DEPOSIT_LIQUIDITY = [245, 99, 59, 25, 151, 71, 233, 249] as const;
const DISC_WITHDRAW_LIQUIDITY = [149, 158, 33, 185, 47, 243, 253, 31] as const;
const DISC_CLAIM_WINNINGS = [161, 215, 24, 59, 14, 236, 242, 221] as const;
const DISC_CLAIM_BET = [60, 61, 185, 215, 180, 119, 174, 126] as const;
const DISC_CLAIM_LP_RESIDUALS = [245, 137, 197, 230, 204, 93, 183, 28] as const;
const DISC_RESOLVE_MARKET = [155, 23, 80, 173, 46, 74, 23, 239] as const;
const DISC_RESOLVE_GROUP = [61, 207, 24, 75, 145, 186, 16, 118] as const;
const DISC_RESOLVE_BET_VAULT = [87, 30, 92, 24, 68, 181, 99, 230] as const;
const DISC_INITIALIZE_MARKET = [35, 35, 189, 193, 155, 48, 170, 203] as const;
const DISC_INITIALIZE_GROUP = [117, 158, 140, 184, 36, 187, 244, 215] as const;
const DISC_ACCRUE = [23, 76, 128, 149, 229, 247, 72, 228] as const;

const SWAP_DIRECTIONS: readonly SwapDirection[] = [
  "usdcToYes",
  "usdcToNo",
  "yesToUsdc",
  "noToUsdc",
  "yesToNo",
  "noToYes",
];

function matchesDisc(bytes: Uint8Array, disc: readonly number[]): boolean {
  if (bytes.byteLength < 8) return false;
  for (let i = 0; i < 8; i++) {
    if (bytes[i] !== disc[i]) return false;
  }
  return true;
}

function readU64MicroAsUi(bytes: Uint8Array, offset: number): number {
  if (bytes.byteLength < offset + 8) return 0;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const raw = view.getBigUint64(offset, true);
  const val = Number(raw) / USDC_MICRO;
  if (!Number.isFinite(val)) return 0;
  const clean = clampNegZero(val);
  return Number.isFinite(clean) ? Math.max(0, clean) : 0;
}

function readU64Raw(bytes: Uint8Array, offset: number): bigint {
  if (bytes.byteLength < offset + 8) return 0n;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return view.getBigUint64(offset, true);
}

function safeBase58Decode(encoded: string | Uint8Array | undefined | null): Uint8Array | null {
  if (!encoded) return null;
  if (encoded instanceof Uint8Array) return encoded;
  if (typeof encoded !== "string" || encoded.length === 0) return null;
  try {
    return bs58.decode(encoded);
  } catch {
    return null;
  }
}

interface NormalizedInnerIx {
  programId: string;
  accounts: string[];
  data: Uint8Array;
}

interface NormalizedTopIx {
  programId: string;
  accounts: string[];
  data: Uint8Array;
  innerInstructions: NormalizedInnerIx[];
}

interface NormalizedTxEnvelope {
  signature: string;
  slot: number;
  timestamp: number;
  feePayer: string;
  instructions: NormalizedTopIx[];
}

interface DecodedSplCpiOp {
  kind: "transfer" | "mintTo" | "burn";
  amountRaw: bigint;
  source?: string;
  destination?: string;
}

function decodeSplTokenInnerOps(innerIxs: readonly NormalizedInnerIx[]): DecodedSplCpiOp[] {
  const ops: DecodedSplCpiOp[] = [];
  for (const inner of innerIxs) {
    if (inner.programId !== SPL_TOKEN_PROGRAM_ID) continue;
    if (inner.data.byteLength < 9) continue;
    const tag = inner.data[0];
    const amountRaw = readU64Raw(inner.data, 1);
    if (tag === 3) {
      // SPL Token Transfer: [0]=source, [1]=destination, [2]=authority
      ops.push({
        kind: "transfer",
        amountRaw,
        source: inner.accounts[0],
        destination: inner.accounts[1],
      });
    } else if (tag === 12) {
      // SPL Token TransferChecked: [0]=source, [1]=mint, [2]=destination, [3]=authority
      ops.push({
        kind: "transfer",
        amountRaw,
        source: inner.accounts[0],
        destination: inner.accounts[2],
      });
    } else if (tag === 7 || tag === 14) {
      // SPL Token MintTo / MintToChecked: [0]=mint, [1]=destination
      ops.push({
        kind: "mintTo",
        amountRaw,
        destination: inner.accounts[1],
      });
    } else if (tag === 8 || tag === 15) {
      // SPL Token Burn / BurnChecked: [0]=account, [1]=mint
      ops.push({
        kind: "burn",
        amountRaw,
        source: inner.accounts[0],
      });
    }
  }
  return ops;
}

function resolveCollateralSymbol(
  collateralMint: string | null,
  meta?: KnownMarketMeta,
): "cUSDC" | "mUSDC" | "USDC" {
  if (collateralMint === CUSDC_MINT_ADDRESS) return "cUSDC";
  if (collateralMint === DEVNET_USDC_MINT.toBase58()) return "mUSDC";
  return meta?.collateralSymbol ?? "USDC";
}

function cleanNum(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const c = clampNegZero(value);
  return Number.isFinite(c) ? c : 0;
}

function fmtTapeQty(value: number): string {
  const c = cleanNum(value);
  return c.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function decodeNormalizedTxEnvelope(
  tx: NormalizedTxEnvelope,
  programIdStr: string,
  source: "helius-enhanced-rest" | "rpc-fallback",
  includeCranks: boolean,
): PmAmmTapeEntry[] {
  const rawEntries: Array<Omit<PmAmmTapeEntry, "isAtomicBundle" | "bundleLegIndex" | "bundleLegCount">> = [];

  for (let ixIdx = 0; ixIdx < tx.instructions.length; ixIdx++) {
    const ix = tx.instructions[ixIdx];
    if (ix.programId !== programIdStr) continue;
    const data = ix.data;
    if (data.byteLength < 8) continue;

    if (matchesDisc(data, DISC_ACCRUE)) {
      if (!includeCranks) continue;
      const marketPda = ix.accounts[0];
      const meta = marketPda ? KNOWN_MARKET_META.get(marketPda) : undefined;
      rawEntries.push({
        id: `${tx.signature}:${ixIdx}`,
        signature: tx.signature,
        slot: tx.slot,
        timestamp: tx.timestamp,
        feePayer: tx.feePayer,
        signer: tx.feePayer,
        kind: "accrue",
        action: "Accrue",
        summary: meta ? `${meta.asset} ${meta.legLabel} decay crank` : "Liquidity decay crank",
        amountUsdc: 0,
        usdcNotional: 0,
        ...(marketPda ? { marketPda } : {}),
        asset: meta?.asset ?? null,
        legLabel: meta?.legLabel ?? null,
        collateralMint: null,
        collateralSymbol: resolveCollateralSymbol(null, meta),
        direction: null,
        side: null,
        amountIn: 0,
        amountOut: 0,
        feeUsdc: 0,
        impliedProb: null,
        source,
      });
      continue;
    }

    const splOps = decodeSplTokenInnerOps(ix.innerInstructions);

    if (matchesDisc(data, DISC_SWAP) && data.byteLength >= 25) {
      // swap accounts: [0]signer [1]market [2]collateralMint [3]yesMint [4]noMint
      //                [5]vault [6]userCollateral [7]userYes [8]userNo [9]daoUsdc [10]creatorUsdc
      const dirIndex = data[8];
      const direction: SwapDirection = SWAP_DIRECTIONS[dirIndex] ?? "usdcToYes";
      const amountIn = readU64MicroAsUi(data, 9);
      const minOut = readU64MicroAsUi(data, 17);

      const signer = ix.accounts[0] || tx.feePayer;
      const marketPda = ix.accounts[1];
      const collateralMint = ix.accounts[2] || null;
      const vault = ix.accounts[5];
      const userCollateral = ix.accounts[6];
      const userYes = ix.accounts[7];
      const userNo = ix.accounts[8];
      const daoUsdc = ix.accounts[9];
      const creatorUsdc = ix.accounts[10];

      const meta = marketPda ? KNOWN_MARKET_META.get(marketPda) : undefined;
      const collateralSymbol = resolveCollateralSymbol(collateralMint, meta);

      let amountOut = minOut;
      let feeUsdc = 0;

      if (direction === "usdcToYes" || direction === "usdcToNo") {
        const targetTokenAcct = direction === "usdcToYes" ? userYes : userNo;
        const mintOp =
          splOps.find((op) => op.kind === "mintTo" && (!targetTokenAcct || op.destination === targetTokenAcct)) ??
          splOps.find((op) => op.kind === "mintTo");
        if (mintOp) {
          amountOut = cleanNum(Number(mintOp.amountRaw) / USDC_MICRO);
        }
        const feeTransfers = splOps.filter(
          (op) =>
            op.kind === "transfer" &&
            op.destination !== vault &&
            (op.destination === daoUsdc || op.destination === creatorUsdc),
        );
        if (feeTransfers.length > 0) {
          const sumFee = feeTransfers.reduce((acc, op) => acc + Number(op.amountRaw), 0);
          feeUsdc = cleanNum(sumFee / USDC_MICRO);
        } else {
          feeUsdc = cleanNum(amountIn * 0.02);
        }
      } else if (direction === "yesToUsdc" || direction === "noToUsdc") {
        const userTransfers = splOps
          .filter((op) => op.kind === "transfer" && userCollateral && op.destination === userCollateral)
          .map((op) => Number(op.amountRaw))
          .sort((a, b) => b - a);

        if (userTransfers.length > 0) {
          amountOut = cleanNum(userTransfers[0] / USDC_MICRO);
          const selfCreatorFees = userTransfers.slice(1).reduce((a, b) => a + b, 0);
          const externalFees = splOps
            .filter(
              (op) =>
                op.kind === "transfer" &&
                op.destination !== userCollateral &&
                (op.destination === daoUsdc || op.destination === creatorUsdc),
            )
            .reduce((acc, op) => acc + Number(op.amountRaw), 0);
          feeUsdc = cleanNum((selfCreatorFees + externalFees) / USDC_MICRO);
        } else {
          const vaultTransfers = splOps
            .filter((op) => op.kind === "transfer" && (!vault || op.source === vault))
            .map((op) => Number(op.amountRaw))
            .sort((a, b) => b - a);
          if (vaultTransfers.length > 0) {
            amountOut = cleanNum(vaultTransfers[0] / USDC_MICRO);
            const rest = vaultTransfers.slice(1).reduce((a, b) => a + b, 0);
            feeUsdc = cleanNum(rest / USDC_MICRO);
          } else {
            feeUsdc = cleanNum((minOut / 0.98) * 0.02);
          }
        }
      } else {
        // yesToNo / noToYes (0% fee share-to-share swap)
        const mintOp = splOps.find((op) => op.kind === "mintTo");
        if (mintOp) {
          amountOut = cleanNum(Number(mintOp.amountRaw) / USDC_MICRO);
        }
        feeUsdc = 0;
      }

      const side: "yes" | "no" =
        direction === "usdcToYes" || direction === "yesToUsdc" || direction === "noToYes"
          ? "yes"
          : "no";

      const usdcNotional =
        direction === "usdcToYes" || direction === "usdcToNo"
          ? amountIn
          : direction === "yesToUsdc" || direction === "noToUsdc"
            ? amountOut
            : cleanNum(Math.max(amountIn, amountOut) * 0.5);

      let impliedProb: number | null = null;
      if ((direction === "usdcToYes" || direction === "usdcToNo") && amountOut > 0) {
        const p = cleanNum((amountIn - feeUsdc) / amountOut);
        if (p > 0 && p <= 1) impliedProb = p;
      } else if ((direction === "yesToUsdc" || direction === "noToUsdc") && amountIn > 0) {
        const p = cleanNum((amountOut + feeUsdc) / amountIn);
        if (p > 0 && p <= 1) impliedProb = p;
      }

      const sideLabel = side === "yes" ? "Yes" : "No";
      const prefix = meta ? `${meta.asset} ${meta.legLabel}` : "pm-AMM pool";
      let summary: string;
      if (direction === "usdcToYes" || direction === "usdcToNo") {
        summary = `${prefix}: ${fmtTapeQty(amountIn)} ${collateralSymbol} → ${fmtTapeQty(amountOut)} ${sideLabel}`;
      } else if (direction === "yesToUsdc" || direction === "noToUsdc") {
        summary = `${prefix}: ${fmtTapeQty(amountIn)} ${sideLabel} → ${fmtTapeQty(amountOut)} ${collateralSymbol}`;
      } else {
        const fromSide = direction === "yesToNo" ? "Yes" : "No";
        summary = `${prefix}: ${fmtTapeQty(amountIn)} ${fromSide} → ${fmtTapeQty(amountOut)} ${sideLabel}`;
      }

      rawEntries.push({
        id: `${tx.signature}:${ixIdx}`,
        signature: tx.signature,
        slot: tx.slot,
        timestamp: tx.timestamp,
        feePayer: tx.feePayer,
        signer,
        kind: "swap",
        action: "Swap",
        summary,
        amountUsdc: usdcNotional,
        usdcNotional,
        ...(marketPda ? { marketPda } : {}),
        asset: meta?.asset ?? null,
        legLabel: meta?.legLabel ?? null,
        collateralMint,
        collateralSymbol,
        direction,
        side,
        amountIn,
        amountOut,
        feeUsdc,
        impliedProb,
        source,
      });
      continue;
    }

    if (matchesDisc(data, DISC_REDEEM_PAIR)) {
      // redeemPair accounts: [0]signer [1]market [2]collateralMint
      const amount = readU64MicroAsUi(data, 8);
      const signer = ix.accounts[0] || tx.feePayer;
      const marketPda = ix.accounts[1];
      const collateralMint = ix.accounts[2] || null;
      const meta = marketPda ? KNOWN_MARKET_META.get(marketPda) : undefined;
      const collateralSymbol = resolveCollateralSymbol(collateralMint, meta);
      const prefix = meta ? `${meta.asset} ${meta.legLabel}` : "Matched pair";

      rawEntries.push({
        id: `${tx.signature}:${ixIdx}`,
        signature: tx.signature,
        slot: tx.slot,
        timestamp: tx.timestamp,
        feePayer: tx.feePayer,
        signer,
        kind: "redeem_pair",
        action: "Redeem pair",
        summary: `${prefix}: Redeemed ${fmtTapeQty(amount)} ${collateralSymbol}`,
        amountUsdc: amount,
        usdcNotional: amount,
        ...(marketPda ? { marketPda } : {}),
        asset: meta?.asset ?? null,
        legLabel: meta?.legLabel ?? null,
        collateralMint,
        collateralSymbol,
        direction: null,
        side: null,
        amountIn: amount,
        amountOut: amount,
        feeUsdc: 0,
        impliedProb: 1,
        source,
      });
      continue;
    }

    if (matchesDisc(data, DISC_BET_COMMIT) && data.byteLength >= 17) {
      // betCommit accounts: [0]signer [1]betVault
      const side: "yes" | "no" = data[8] === 0 ? "yes" : "no";
      const amount = readU64MicroAsUi(data, 9);
      const signer = ix.accounts[0] || tx.feePayer;
      const betVaultPda = ix.accounts[1];
      rawEntries.push({
        id: `${tx.signature}:${ixIdx}`,
        signature: tx.signature,
        slot: tx.slot,
        timestamp: tx.timestamp,
        feePayer: tx.feePayer,
        signer,
        kind: "bet_commit",
        action: "Duel commit",
        summary: `Committed ${fmtTapeQty(amount)} USDC on ${side === "yes" ? "Yes" : "No"}`,
        amountUsdc: amount,
        usdcNotional: amount,
        ...(betVaultPda ? { marketPda: betVaultPda } : {}),
        asset: null,
        legLabel: null,
        collateralMint: null,
        collateralSymbol: "USDC",
        direction: null,
        side,
        amountIn: amount,
        amountOut: amount,
        feeUsdc: 0,
        impliedProb: null,
        source,
      });
      continue;
    }

    if (matchesDisc(data, DISC_DEPOSIT_LIQUIDITY)) {
      const amount = readU64MicroAsUi(data, 8);
      const signer = ix.accounts[0] || tx.feePayer;
      const marketPda = ix.accounts[1];
      const collateralMint = ix.accounts[2] || null;
      const meta = marketPda ? KNOWN_MARKET_META.get(marketPda) : undefined;
      const collateralSymbol = resolveCollateralSymbol(collateralMint, meta);
      const prefix = meta ? `${meta.asset} ${meta.legLabel}` : "pm-AMM pool";
      rawEntries.push({
        id: `${tx.signature}:${ixIdx}`,
        signature: tx.signature,
        slot: tx.slot,
        timestamp: tx.timestamp,
        feePayer: tx.feePayer,
        signer,
        kind: "deposit_liquidity",
        action: "Add liquidity",
        summary: `${prefix}: Added ${fmtTapeQty(amount)} ${collateralSymbol}`,
        amountUsdc: amount,
        usdcNotional: amount,
        ...(marketPda ? { marketPda } : {}),
        asset: meta?.asset ?? null,
        legLabel: meta?.legLabel ?? null,
        collateralMint,
        collateralSymbol,
        direction: null,
        side: null,
        amountIn: amount,
        amountOut: amount,
        feeUsdc: 0,
        impliedProb: null,
        source,
      });
      continue;
    }

    if (matchesDisc(data, DISC_WITHDRAW_LIQUIDITY)) {
      const signer = ix.accounts[0] || tx.feePayer;
      const marketPda = ix.accounts[1];
      const collateralMint = ix.accounts[2] || null;
      const meta = marketPda ? KNOWN_MARKET_META.get(marketPda) : undefined;
      const collateralSymbol = resolveCollateralSymbol(collateralMint, meta);
      const transferSum = splOps
        .filter((op) => op.kind === "transfer")
        .reduce((acc, op) => acc + Number(op.amountRaw), 0);
      const realizedUsdc = cleanNum(transferSum / USDC_MICRO);
      const prefix = meta ? `${meta.asset} ${meta.legLabel}` : "pm-AMM pool";
      rawEntries.push({
        id: `${tx.signature}:${ixIdx}`,
        signature: tx.signature,
        slot: tx.slot,
        timestamp: tx.timestamp,
        feePayer: tx.feePayer,
        signer,
        kind: "withdraw_liquidity",
        action: "Remove liquidity",
        summary:
          realizedUsdc > 0
            ? `${prefix}: Withdrew ${fmtTapeQty(realizedUsdc)} ${collateralSymbol}`
            : `${prefix}: Withdrew LP shares`,
        amountUsdc: realizedUsdc,
        usdcNotional: realizedUsdc,
        ...(marketPda ? { marketPda } : {}),
        asset: meta?.asset ?? null,
        legLabel: meta?.legLabel ?? null,
        collateralMint,
        collateralSymbol,
        direction: null,
        side: null,
        amountIn: realizedUsdc,
        amountOut: realizedUsdc,
        feeUsdc: 0,
        impliedProb: null,
        source,
      });
      continue;
    }

    if (
      matchesDisc(data, DISC_CLAIM_WINNINGS) ||
      matchesDisc(data, DISC_CLAIM_BET) ||
      matchesDisc(data, DISC_CLAIM_LP_RESIDUALS)
    ) {
      const signer = ix.accounts[0] || tx.feePayer;
      const marketPda = ix.accounts[1];
      const collateralMint = matchesDisc(data, DISC_CLAIM_WINNINGS) ? ix.accounts[2] || null : null;
      const meta = marketPda ? KNOWN_MARKET_META.get(marketPda) : undefined;
      const collateralSymbol = resolveCollateralSymbol(collateralMint, meta);
      const transferSum = splOps
        .filter((op) => op.kind === "transfer")
        .reduce((acc, op) => acc + Number(op.amountRaw), 0);
      const argAmount = matchesDisc(data, DISC_CLAIM_WINNINGS) ? readU64MicroAsUi(data, 8) : 0;
      const claimedUsdc = transferSum > 0 ? cleanNum(transferSum / USDC_MICRO) : argAmount;
      const prefix = meta ? `${meta.asset} ${meta.legLabel}` : "Settled market";
      rawEntries.push({
        id: `${tx.signature}:${ixIdx}`,
        signature: tx.signature,
        slot: tx.slot,
        timestamp: tx.timestamp,
        feePayer: tx.feePayer,
        signer,
        kind: "claim_winnings",
        action: "Claim",
        summary:
          claimedUsdc > 0
            ? `${prefix}: Claimed ${fmtTapeQty(claimedUsdc)} ${collateralSymbol}`
            : `${prefix}: Claimed settlement payout`,
        amountUsdc: claimedUsdc,
        usdcNotional: claimedUsdc,
        ...(marketPda ? { marketPda } : {}),
        asset: meta?.asset ?? null,
        legLabel: meta?.legLabel ?? null,
        collateralMint,
        collateralSymbol,
        direction: null,
        side: null,
        amountIn: claimedUsdc,
        amountOut: claimedUsdc,
        feeUsdc: 0,
        impliedProb: null,
        source,
      });
      continue;
    }

    if (
      matchesDisc(data, DISC_RESOLVE_MARKET) ||
      matchesDisc(data, DISC_RESOLVE_GROUP) ||
      matchesDisc(data, DISC_RESOLVE_BET_VAULT)
    ) {
      const signer = ix.accounts[0] || tx.feePayer;
      const marketPda = ix.accounts[1];
      const meta = marketPda ? KNOWN_MARKET_META.get(marketPda) : undefined;
      const side: "yes" | "no" | null =
        matchesDisc(data, DISC_RESOLVE_MARKET) && data.byteLength >= 9
          ? data[8] === 0
            ? "yes"
            : "no"
          : null;
      const prefix = meta ? `${meta.asset} ${meta.legLabel}` : "On-chain market";
      rawEntries.push({
        id: `${tx.signature}:${ixIdx}`,
        signature: tx.signature,
        slot: tx.slot,
        timestamp: tx.timestamp,
        feePayer: tx.feePayer,
        signer,
        kind: "resolve_market",
        action: "Resolve",
        summary: side ? `${prefix}: Resolved ${side === "yes" ? "Yes" : "No"}` : `${prefix}: Resolved on-chain`,
        amountUsdc: 0,
        usdcNotional: 0,
        ...(marketPda ? { marketPda } : {}),
        asset: meta?.asset ?? null,
        legLabel: meta?.legLabel ?? null,
        collateralMint: null,
        collateralSymbol: resolveCollateralSymbol(null, meta),
        direction: null,
        side,
        amountIn: 0,
        amountOut: 0,
        feeUsdc: 0,
        impliedProb: null,
        source,
      });
      continue;
    }

    if (matchesDisc(data, DISC_INITIALIZE_MARKET) || matchesDisc(data, DISC_INITIALIZE_GROUP)) {
      const signer = ix.accounts[0] || tx.feePayer;
      const marketPda = ix.accounts[1];
      const collateralMint = matchesDisc(data, DISC_INITIALIZE_MARKET)
        ? ix.accounts[2] || null
        : null;
      const meta = marketPda ? KNOWN_MARKET_META.get(marketPda) : undefined;
      rawEntries.push({
        id: `${tx.signature}:${ixIdx}`,
        signature: tx.signature,
        slot: tx.slot,
        timestamp: tx.timestamp,
        feePayer: tx.feePayer,
        signer,
        kind: "initialize_market",
        action: matchesDisc(data, DISC_INITIALIZE_GROUP) ? "Create strip" : "Create market",
        summary: matchesDisc(data, DISC_INITIALIZE_GROUP)
          ? "Initialized new GroupMarket strip"
          : "Initialized new pm-AMM pool",
        amountUsdc: 0,
        usdcNotional: 0,
        ...(marketPda ? { marketPda } : {}),
        asset: meta?.asset ?? null,
        legLabel: meta?.legLabel ?? null,
        collateralMint,
        collateralSymbol: resolveCollateralSymbol(collateralMint, meta),
        direction: null,
        side: null,
        amountIn: 0,
        amountOut: 0,
        feeUsdc: 0,
        impliedProb: null,
        source,
      });
    }
  }

  const swapCount = rawEntries.filter((e) => e.kind === "swap").length;
  const isAtomicBundle = swapCount >= 2;
  let swapSeen = 0;

  return rawEntries.map((entry) => {
    if (entry.kind === "swap") {
      const idx = swapSeen;
      swapSeen += 1;
      return {
        ...entry,
        action: isAtomicBundle ? `Atomic swap (${idx + 1}/${swapCount})` : entry.action,
        isAtomicBundle,
        bundleLegIndex: idx,
        bundleLegCount: swapCount,
      };
    }
    return {
      ...entry,
      isAtomicBundle: false,
      bundleLegIndex: 0,
      bundleLegCount: 1,
    };
  });
}

/**
 * Decodes Helius Enhanced Transactions REST payloads using binary 8-byte Anchor discriminators
 * and 9-byte inner SPL Token CPI transfers/mints/burns.
 */
export function decodeEnhancedPmAmmTransactions(
  txs: readonly HeliusEnhancedTransaction[],
  options?: {
    programId?: PublicKey;
    includeCranks?: boolean;
    marketPdas?: ReadonlySet<string>;
  },
): PmAmmTapeEntry[] {
  const programIdStr = (options?.programId ?? DEVNET_PROGRAM_ID).toBase58();
  const includeCranks = Boolean(options?.includeCranks);
  const out: PmAmmTapeEntry[] = [];

  for (const tx of txs) {
    if (!tx || !tx.signature || tx.transactionError) continue;
    const instructions: NormalizedTopIx[] = [];
    for (const ix of tx.instructions ?? []) {
      const data = safeBase58Decode(ix.data);
      if (!data) continue;
      const innerInstructions: NormalizedInnerIx[] = [];
      for (const inner of ix.innerInstructions ?? []) {
        const innerBytes = safeBase58Decode(inner.data);
        if (!innerBytes) continue;
        innerInstructions.push({
          programId: inner.programId,
          accounts: inner.accounts ?? [],
          data: innerBytes,
        });
      }
      instructions.push({
        programId: ix.programId,
        accounts: ix.accounts ?? [],
        data,
        innerInstructions,
      });
    }

    const decoded = decodeNormalizedTxEnvelope(
      {
        signature: tx.signature,
        slot: tx.slot ?? 0,
        timestamp:
          typeof tx.timestamp === "number" && tx.timestamp > 0
            ? tx.timestamp
            : Math.floor(Date.now() / 1000),
        feePayer: tx.feePayer ?? "",
        instructions,
      },
      programIdStr,
      "helius-enhanced-rest",
      includeCranks,
    );

    for (const item of decoded) {
      if (options?.marketPdas && (!item.marketPda || !options.marketPdas.has(item.marketPda))) {
        continue;
      }
      out.push(item);
    }
  }

  return out;
}

/**
 * Decodes standard Solana RPC `VersionedTransactionResponse` objects into the identical
 * `PmAmmTapeEntry` schema when Helius Enhanced REST is unconfigured or unavailable.
 */
export function decodeRpcVersionedTransactions(
  txs: readonly (VersionedTransactionResponse | null)[],
  options?: {
    programId?: PublicKey;
    includeCranks?: boolean;
    marketPdas?: ReadonlySet<string>;
  },
): PmAmmTapeEntry[] {
  const programIdStr = (options?.programId ?? DEVNET_PROGRAM_ID).toBase58();
  const includeCranks = Boolean(options?.includeCranks);
  const out: PmAmmTapeEntry[] = [];

  for (const tx of txs) {
    if (!tx || tx.meta?.err) continue;
    const signature = tx.transaction.signatures[0];
    if (!signature) continue;

    const msg = tx.transaction.message;
    let keyStrings: string[] = [];
    try {
      const accountKeys = msg.getAccountKeys({
        accountKeysFromLookups: tx.meta?.loadedAddresses ?? undefined,
      });
      for (let i = 0; i < accountKeys.length; i++) {
        const pk = accountKeys.get(i);
        keyStrings.push(pk ? pk.toBase58() : "");
      }
    } catch {
      keyStrings = msg.staticAccountKeys.map((k) => k.toBase58());
    }

    const innerByTopIndex = new Map<number, NormalizedInnerIx[]>();
    for (const group of tx.meta?.innerInstructions ?? []) {
      const list: NormalizedInnerIx[] = [];
      for (const cix of group.instructions) {
        const bytes = safeBase58Decode(cix.data);
        if (!bytes) continue;
        list.push({
          programId: keyStrings[cix.programIdIndex] ?? "",
          accounts: (cix.accounts ?? []).map((idx) => keyStrings[idx] ?? ""),
          data: bytes,
        });
      }
      innerByTopIndex.set(group.index, list);
    }

    const instructions: NormalizedTopIx[] = msg.compiledInstructions.map((cix, idx) => ({
      programId: keyStrings[cix.programIdIndex] ?? "",
      accounts: cix.accountKeyIndexes.map((kIdx) => keyStrings[kIdx] ?? ""),
      data: cix.data,
      innerInstructions: innerByTopIndex.get(idx) ?? [],
    }));

    const decoded = decodeNormalizedTxEnvelope(
      {
        signature,
        slot: tx.slot,
        timestamp:
          typeof tx.blockTime === "number" && tx.blockTime > 0
            ? tx.blockTime
            : Math.floor(Date.now() / 1000),
        feePayer: keyStrings[0] ?? "",
        instructions,
      },
      programIdStr,
      "rpc-fallback",
      includeCranks,
    );

    for (const item of decoded) {
      if (options?.marketPdas && (!item.marketPda || !options.marketPdas.has(item.marketPda))) {
        continue;
      }
      out.push(item);
    }
  }

  return out;
}

// ---------------------------------------------------------------------------
// Priority Fee Estimator ([1_000, 250_000] micro-lamports/CU, 4s slot cache)
// ---------------------------------------------------------------------------
const MIN_PRIORITY_FEE_MICRO_LAMPORTS = 1_000;
const MAX_PRIORITY_FEE_MICRO_LAMPORTS = 250_000;
const PRIORITY_FEE_CACHE_TTL_MS = 4_000;

interface PriorityFeeCacheRecord {
  estimate: PriorityFeeEstimate;
  expiresAt: number;
}

const priorityFeeCache = new Map<string, PriorityFeeCacheRecord>();

export function clearPriorityFeeCache(): void {
  priorityFeeCache.clear();
}

function percentileSorted(sortedAsc: readonly number[], q: number): number {
  if (sortedAsc.length === 0) return 0;
  const clampedQ = Math.max(0, Math.min(1, q));
  const idx = Math.min(
    sortedAsc.length - 1,
    Math.max(0, Math.ceil(clampedQ * sortedAsc.length) - 1),
  );
  return sortedAsc[idx];
}

export function computeClampedPriorityFeeFromSamples(
  samples: ReadonlyArray<{ slot: number; prioritizationFee: number }>,
  urgency: PriorityFeeUrgency = "high",
  minMicroLamports = MIN_PRIORITY_FEE_MICRO_LAMPORTS,
  maxMicroLamports = MAX_PRIORITY_FEE_MICRO_LAMPORTS,
): {
  microLamports: number;
  sampleSlots: number;
  nonZeroSlots: number;
  p75MicroLamports: number;
  maxSampleMicroLamports: number;
} {
  const valid = samples
    .filter((s) => s && Number.isFinite(s.prioritizationFee) && s.prioritizationFee >= 0)
    .slice()
    .sort((a, b) => a.slot - b.slot);
  const recent64 = valid.slice(-64);
  const allFeesSorted = recent64.map((s) => s.prioritizationFee).sort((a, b) => a - b);
  const nonZeroSorted = allFeesSorted.filter((v) => v > 0);

  const p75All = percentileSorted(allFeesSorted, 0.75);
  const maxSample = allFeesSorted.length > 0 ? allFeesSorted[allFeesSorted.length - 1] : 0;

  let raw: number;
  if (nonZeroSorted.length >= 4) {
    const q = urgency === "turbo" ? 0.9 : urgency === "high" ? 0.75 : 0.6;
    const mult = urgency === "normal" ? 1.0 : 1.15;
    raw = Math.ceil(percentileSorted(nonZeroSorted, q) * mult);
  } else if (nonZeroSorted.length > 0) {
    raw = Math.max(p75All, percentileSorted(nonZeroSorted, 0.5));
  } else {
    raw = minMicroLamports;
  }

  if (!Number.isFinite(raw)) raw = minMicroLamports;
  const clamped = Math.min(maxMicroLamports, Math.max(minMicroLamports, Math.round(raw)));

  return {
    microLamports: clamped,
    sampleSlots: recent64.length,
    nonZeroSlots: nonZeroSorted.length,
    p75MicroLamports: Math.round(p75All),
    maxSampleMicroLamports: Math.round(maxSample),
  };
}

/**
 * Estimates dynamic micro-lamports/CU via `getRecentPrioritizationFees` across
 * `[DEVNET_PROGRAM_ID, ...marketPdas]`, clamped strictly to `[1_000, 250_000]` with a 4s cache.
 */
export async function estimatePriorityFeeMicroLamports(
  connection: Pick<Connection, "getRecentPrioritizationFees"> | null | undefined,
  marketPdas: readonly (PublicKey | string)[] = [],
  urgency: PriorityFeeUrgency = "high",
  options?: {
    forceRefresh?: boolean;
    minMicroLamports?: number;
    maxMicroLamports?: number;
  },
): Promise<number> {
  const est = await estimatePriorityFeeDetails(connection, marketPdas, urgency, options);
  return est.microLamports;
}

export async function estimatePriorityFeeDetails(
  connection: Pick<Connection, "getRecentPrioritizationFees"> | null | undefined,
  marketPdas: readonly (PublicKey | string)[] = [],
  urgency: PriorityFeeUrgency = "high",
  options?: {
    forceRefresh?: boolean;
    minMicroLamports?: number;
    maxMicroLamports?: number;
    providerId?: RpcProviderId;
  },
): Promise<PriorityFeeEstimate> {
  const minMicro = options?.minMicroLamports ?? MIN_PRIORITY_FEE_MICRO_LAMPORTS;
  const maxMicro = options?.maxMicroLamports ?? MAX_PRIORITY_FEE_MICRO_LAMPORTS;

  const uniqueKeys = new Map<string, PublicKey>();
  uniqueKeys.set(DEVNET_PROGRAM_ID.toBase58(), DEVNET_PROGRAM_ID);
  for (const item of marketPdas) {
    try {
      const pk = typeof item === "string" ? new PublicKey(item) : item;
      if (uniqueKeys.size < 128) {
        uniqueKeys.set(pk.toBase58(), pk);
      }
    } catch {
      // ignore invalid pubkey strings
    }
  }

  const cacheKey = `${urgency}:${minMicro}:${maxMicro}:${Array.from(uniqueKeys.keys()).sort().join(",")}`;
  const now = Date.now();
  if (!options?.forceRefresh) {
    const hit = priorityFeeCache.get(cacheKey);
    if (hit && hit.expiresAt > now) {
      return hit.estimate;
    }
  }

  let samples: Array<{ slot: number; prioritizationFee: number }> = [];
  if (connection && typeof connection.getRecentPrioritizationFees === "function") {
    try {
      samples = await connection.getRecentPrioritizationFees({
        lockedWritableAccounts: Array.from(uniqueKeys.values()),
      });
    } catch {
      samples = [];
    }
  }

  const stats = computeClampedPriorityFeeFromSamples(samples, urgency, minMicro, maxMicro);
  const estimate: PriorityFeeEstimate = {
    microLamports: stats.microLamports,
    estimatedSolForCu: (cuLimit: number) => (stats.microLamports * cuLimit) / 1e15,
    providerId: options?.providerId ?? rpcRouter.getSnapshot().activePrimaryId,
    sampleSlots: stats.sampleSlots,
    nonZeroSlots: stats.nonZeroSlots,
    p75MicroLamports: stats.p75MicroLamports,
    maxMicroLamports: stats.maxSampleMicroLamports,
    fetchedAt: now,
  };

  priorityFeeCache.set(cacheKey, {
    estimate,
    expiresAt: now + PRIORITY_FEE_CACHE_TTL_MS,
  });

  return estimate;
}

// ---------------------------------------------------------------------------
// Hedged Dual-Provider RPC Router Engine
// ---------------------------------------------------------------------------
export interface HedgedRpcRouterConfig {
  envOrbitflareKey?: string;
  envHeliusKey?: string;
  envCustomRpcUrl?: string;
  fetchImpl?: FetchFn;
  storage?: Pick<Storage, "getItem" | "setItem" | "removeItem"> | null;
}

export interface HedgedRpcRouter {
  getSnapshot(): RpcRouterSnapshot;
  subscribe(listener: () => void): () => void;
  readonly hedgedFetch: FetchFn;
  createConnection(commitment?: Commitment): Connection;
  probeAllProviders(signal?: AbortSignal): Promise<RpcRouterSnapshot>;
  startAutoProbe(intervalMs?: number): () => void;
  getRuntimeOverrides(): RpcOverrides;
  setRuntimeOverrides(patch: Partial<RpcOverrides>): Promise<RpcRouterSnapshot>;
  updateRpcOverrides(patch: Partial<RpcOverrides>): void;
  clearRuntimeOverrides(): Promise<RpcRouterSnapshot>;
  estimateDynamicPriorityFee(
    writableAccounts?: readonly (PublicKey | string)[],
    options?: {
      urgency?: PriorityFeeUrgency;
      minMicroLamports?: number;
      maxMicroLamports?: number;
      forceRefresh?: boolean;
      connection?: Pick<Connection, "getRecentPrioritizationFees">;
    },
  ): Promise<PriorityFeeEstimate>;
  fetchRecentPmAmmActivity(options?: FetchPmAmmTapeOptions): Promise<PmAmmTapeEntry[]>;
  fetchGlobalPmAmmTape(limit?: number, options?: FetchPmAmmTapeOptions): Promise<PmAmmTapeEntry[]>;
}

interface InternalProviderState {
  id: RpcProviderId;
  label: string;
  lastLatencyMs: number | null;
  ewmaLatencyMs: number | null;
  lastSlot: number | null;
  lastSlotAt: number | null;
  slotLag: number;
  consecutiveFailures: number;
  hedgedWins: number;
  totalRequests: number;
  errorCount: number;
  lastCheckedAt: number | null;
  lastError: string | null;
  rateLimitedUntil: number;
  markedDown: boolean;
}

interface ResolvedProviderEndpoints {
  configured: boolean;
  keySource: RpcKeySource;
  httpUrl: string;
  wsUrl: string;
  host: string;
  maskedEndpoint: string;
  heliusRestKey: string | null;
}

function safeParseHostname(urlStr: string, fallback: string): string {
  try {
    return new URL(urlStr).hostname || fallback;
  } catch {
    return fallback;
  }
}

function deriveWsUrl(httpUrl: string): string {
  return httpUrl.replace(/^https:\/\//i, "wss://").replace(/^http:\/\//i, "ws://");
}

function isValidHttpUrl(value: string | undefined | null): value is string {
  if (!value) return false;
  return /^https?:\/\/[^\s]+$/i.test(value.trim());
}

function normalizeProviderKeyOrUrl(
  raw: string,
  defaultHttpBase: string,
  defaultWsBase: string,
  queryParamName: "api_key" | "api-key",
): { httpUrl: string; wsUrl: string; extractedKey: string; host: string; maskedEndpoint: string } {
  const trimmed = raw.trim();
  if (/^https?:\/\//i.test(trimmed)) {
    let extractedKey = "";
    try {
      const parsed = new URL(trimmed);
      extractedKey =
        parsed.searchParams.get("api_key") ||
        parsed.searchParams.get("api-key") ||
        parsed.searchParams.get("apikey") ||
        "";
    } catch {
      extractedKey = "";
    }
    if (extractedKey) registerSecretForRedaction(extractedKey);
    const host = safeParseHostname(trimmed, safeParseHostname(defaultHttpBase, "rpc.local"));
    return {
      httpUrl: trimmed,
      wsUrl: deriveWsUrl(trimmed),
      extractedKey,
      host,
      maskedEndpoint: redactRpcSecrets(trimmed, [extractedKey]),
    };
  }

  registerSecretForRedaction(trimmed);
  const sep = defaultHttpBase.endsWith("/") ? "" : queryParamName === "api-key" ? "/" : "";
  const httpUrl = `${defaultHttpBase}${sep}?${queryParamName}=${encodeURIComponent(trimmed)}`;
  const wsUrl = `${defaultWsBase}${sep}?${queryParamName}=${encodeURIComponent(trimmed)}`;
  const host = safeParseHostname(defaultHttpBase, "rpc.local");
  const maskedEndpoint = `${defaultHttpBase}${sep}?${queryParamName}=••••`;
  return { httpUrl, wsUrl, extractedKey: trimmed, host, maskedEndpoint };
}

class RetriableProviderError extends Error {
  readonly providerId: RpcProviderId;
  readonly isRateLimit: boolean;
  readonly isDeterministicRpcError: boolean;
  readonly rpcResponseText?: string;

  constructor(params: {
    providerId: RpcProviderId;
    message: string;
    isRateLimit?: boolean;
    isDeterministicRpcError?: boolean;
    rpcResponseText?: string;
  }) {
    super(params.message);
    this.name = "RetriableProviderError";
    this.providerId = params.providerId;
    this.isRateLimit = Boolean(params.isRateLimit);
    this.isDeterministicRpcError = Boolean(params.isDeterministicRpcError);
    this.rpcResponseText = params.rpcResponseText;
  }
}

function isTransportOrLagJsonRpcError(errObj: { code?: number; message?: string }): {
  retriable: boolean;
  rateLimited: boolean;
} {
  const code = typeof errObj.code === "number" ? errObj.code : 0;
  const msg = String(errObj.message ?? "").toLowerCase();

  if (
    code === 429 ||
    code === -32429 ||
    msg.includes("rate limit") ||
    msg.includes("too many requests")
  ) {
    return { retriable: true, rateLimited: true };
  }

  if (
    code === -32005 || // Node is behind
    code === -32004 ||
    code === -32009 ||
    code === -32014 ||
    code === -32015 ||
    code === -32016 ||
    code === -32404 || // OrbitFlare IP / region whitelist error
    code === -32601 || // Method not found on this provider
    code === -32603 || // Internal RPC error
    msg.includes("node is behind") ||
    msg.includes("node is unhealthy") ||
    msg.includes("blockhash not found") ||
    msg.includes("not whitelisted") ||
    msg.includes("timed out") ||
    msg.includes("service unavailable")
  ) {
    return { retriable: true, rateLimited: false };
  }

  return { retriable: false, rateLimited: false };
}

export function createHedgedRpcRouter(config?: HedgedRpcRouterConfig): HedgedRpcRouter {
  const envOrbitKey = (config?.envOrbitflareKey ?? PRIVATE_ENV_ORBITFLARE_KEY).trim();
  const envHeliusKey = (config?.envHeliusKey ?? PRIVATE_ENV_HELIUS_KEY).trim();
  const envCustomUrlRaw = (config?.envCustomRpcUrl ?? DEFAULT_DEVNET_RPC).trim();
  const hasDedicatedEnvCustomUrl =
    isValidHttpUrl(envCustomUrlRaw) &&
    envCustomUrlRaw !== PUBLIC_DEVNET_HTTP &&
    !envCustomUrlRaw.includes("orbitflare.com") &&
    !envCustomUrlRaw.includes("helius-rpc.com");

  // OrbitFlare's Devnet HTTP RPC rejects browser CORS OPTIONS preflights (400 without ACAO),
  // whereas OrbitFlare's WebSocket (wss://devnet.rpc.orbitflare.com) connects cross-origin with 0 preflight.
  const isRealBrowserCors =
    typeof window !== "undefined" &&
    typeof window.document !== "undefined" &&
    !config?.fetchImpl;

  registerSecretForRedaction(envOrbitKey);
  registerSecretForRedaction(envHeliusKey);

  const getStorage = (): Pick<Storage, "getItem" | "setItem" | "removeItem"> | null => {
    if (config && "storage" in config) return config.storage ?? null;
    if (typeof window !== "undefined" && window.localStorage) return window.localStorage;
    return null;
  };

  const getFetch = (): FetchFn => {
    if (config?.fetchImpl) return config.fetchImpl;
    return globalThis.fetch.bind(globalThis) as unknown as FetchFn;
  };

  const loadOverridesFromStorage = (): RpcOverrides => {
    const storage = getStorage();
    if (!storage) return { preferredProvider: "hedged-auto", mode: "hedged-auto" };
    try {
      const raw = storage.getItem(RPC_OVERRIDES_STORAGE_KEY);
      if (!raw) return { preferredProvider: "hedged-auto", mode: "hedged-auto" };
      const parsed = JSON.parse(raw) as Partial<RpcOverrides>;
      const validModes: RpcRoutingMode[] = [
        "hedged-auto",
        "orbitflare",
        "helius",
        "custom",
        "public",
      ];
      const candidateMode = parsed.preferredProvider ?? parsed.mode;
      const resolvedMode: RpcRoutingMode =
        candidateMode && validModes.includes(candidateMode) ? candidateMode : "hedged-auto";

      const orbitKey =
        typeof parsed.orbitflareApiKey === "string" && parsed.orbitflareApiKey.trim()
          ? parsed.orbitflareApiKey.trim()
          : undefined;
      const heliusKey =
        typeof parsed.heliusApiKey === "string" && parsed.heliusApiKey.trim()
          ? parsed.heliusApiKey.trim()
          : undefined;
      const customUrl =
        typeof parsed.customRpcUrl === "string" && isValidHttpUrl(parsed.customRpcUrl)
          ? parsed.customRpcUrl.trim()
          : undefined;

      if (orbitKey) registerSecretForRedaction(orbitKey);
      if (heliusKey) registerSecretForRedaction(heliusKey);

      return {
        preferredProvider: resolvedMode,
        mode: resolvedMode,
        ...(orbitKey ? { orbitflareApiKey: orbitKey } : {}),
        ...(heliusKey ? { heliusApiKey: heliusKey } : {}),
        ...(customUrl ? { customRpcUrl: customUrl } : {}),
      };
    } catch {
      return { preferredProvider: "hedged-auto", mode: "hedged-auto" };
    }
  };

  const saveOverridesToStorage = (next: RpcOverrides): void => {
    const storage = getStorage();
    if (!storage) return;
    try {
      const modeVal: RpcRoutingMode = next.preferredProvider ?? next.mode ?? "hedged-auto";
      const payload: Record<string, string> = {
        preferredProvider: modeVal,
      };
      // Strictly persist ONLY user-entered overrides; never write env keys
      if (next.orbitflareApiKey && next.orbitflareApiKey.trim()) {
        payload.orbitflareApiKey = next.orbitflareApiKey.trim();
      }
      if (next.heliusApiKey && next.heliusApiKey.trim()) {
        payload.heliusApiKey = next.heliusApiKey.trim();
      }
      if (next.customRpcUrl && isValidHttpUrl(next.customRpcUrl)) {
        payload.customRpcUrl = next.customRpcUrl.trim();
      }
      const hasAnyCustom =
        modeVal !== "hedged-auto" ||
        Boolean(payload.orbitflareApiKey) ||
        Boolean(payload.heliusApiKey) ||
        Boolean(payload.customRpcUrl);

      if (!hasAnyCustom) {
        storage.removeItem(RPC_OVERRIDES_STORAGE_KEY);
      } else {
        storage.setItem(RPC_OVERRIDES_STORAGE_KEY, JSON.stringify(payload));
      }
    } catch {
      // ignore storage quota errors
    }
  };

  let overrides: RpcOverrides = loadOverridesFromStorage();
  let bestSlot: number | null = null;
  let lastProbeAt: number | null = null;
  let isProbing = false;
  let inFlightProbe: Promise<RpcRouterSnapshot> | null = null;
  let orbitflareWsDirectAvailable = true;

  const states: Record<RpcProviderId, InternalProviderState> = {
    orbitflare: {
      id: "orbitflare",
      label: "OrbitFlare Developer",
      lastLatencyMs: null,
      ewmaLatencyMs: null,
      lastSlot: null,
      lastSlotAt: null,
      slotLag: 0,
      consecutiveFailures: 0,
      hedgedWins: 0,
      totalRequests: 0,
      errorCount: 0,
      lastCheckedAt: null,
      lastError: null,
      rateLimitedUntil: 0,
      markedDown: false,
    },
    helius: {
      id: "helius",
      label: "Helius Developer",
      lastLatencyMs: null,
      ewmaLatencyMs: null,
      lastSlot: null,
      lastSlotAt: null,
      slotLag: 0,
      consecutiveFailures: 0,
      hedgedWins: 0,
      totalRequests: 0,
      errorCount: 0,
      lastCheckedAt: null,
      lastError: null,
      rateLimitedUntil: 0,
      markedDown: false,
    },
    custom: {
      id: "custom",
      label: "Custom RPC",
      lastLatencyMs: null,
      ewmaLatencyMs: null,
      lastSlot: null,
      lastSlotAt: null,
      slotLag: 0,
      consecutiveFailures: 0,
      hedgedWins: 0,
      totalRequests: 0,
      errorCount: 0,
      lastCheckedAt: null,
      lastError: null,
      rateLimitedUntil: 0,
      markedDown: false,
    },
    public: {
      id: "public",
      label: "Public Devnet",
      lastLatencyMs: null,
      ewmaLatencyMs: null,
      lastSlot: null,
      lastSlotAt: null,
      slotLag: 0,
      consecutiveFailures: 0,
      hedgedWins: 0,
      totalRequests: 0,
      errorCount: 0,
      lastCheckedAt: null,
      lastError: null,
      rateLimitedUntil: 0,
      markedDown: false,
    },
  };

  const getSameOriginProxyBase = (): string | null => {
    if (!PRIVATE_VERCEL_RPC_PROXY || !isRealBrowserCors || typeof window === "undefined") {
      return null;
    }
    const origin = window.location?.origin;
    return origin && origin.startsWith("http") ? origin : null;
  };

  const resolveEndpoints = (id: RpcProviderId): ResolvedProviderEndpoints => {
    if (id === "orbitflare") {
      const overrideKey = overrides.orbitflareApiKey?.trim() || "";
      if (overrideKey) {
        const norm = normalizeProviderKeyOrUrl(
          overrideKey,
          ORBITFLARE_DEVNET_HTTP,
          ORBITFLARE_DEVNET_WS,
          "api_key",
        );
        return {
          configured: true,
          keySource: "override",
          httpUrl: norm.httpUrl,
          wsUrl: norm.wsUrl,
          host: norm.host,
          maskedEndpoint: norm.maskedEndpoint,
          heliusRestKey: null,
        };
      }
      if (envOrbitKey) {
        const norm = normalizeProviderKeyOrUrl(
          envOrbitKey,
          ORBITFLARE_DEVNET_HTTP,
          ORBITFLARE_DEVNET_WS,
          "api_key",
        );
        return {
          configured: true,
          keySource: "env",
          httpUrl: norm.httpUrl,
          wsUrl: norm.wsUrl,
          host: norm.host,
          maskedEndpoint: norm.maskedEndpoint,
          heliusRestKey: null,
        };
      }
      const proxyOrigin = getSameOriginProxyBase();
      if (proxyOrigin) {
        const proxyUrl = `${proxyOrigin}/api/rpc?provider=orbitflare`;
        return {
          configured: true,
          keySource: "env",
          httpUrl: proxyUrl,
          wsUrl: PUBLIC_DEVNET_WS,
          host: "devnet.rpc.orbitflare.com",
          maskedEndpoint: proxyUrl,
          heliusRestKey: null,
        };
      }
      return {
        configured: false,
        keySource: "none",
        httpUrl: ORBITFLARE_DEVNET_HTTP,
        wsUrl: ORBITFLARE_DEVNET_WS,
        host: "devnet.rpc.orbitflare.com",
        maskedEndpoint: ORBITFLARE_DEVNET_HTTP,
        heliusRestKey: null,
      };
    }

    if (id === "helius") {
      const overrideKey = overrides.heliusApiKey?.trim() || "";
      if (overrideKey) {
        const norm = normalizeProviderKeyOrUrl(
          overrideKey,
          HELIUS_DEVNET_HTTP,
          HELIUS_DEVNET_WS,
          "api-key",
        );
        return {
          configured: true,
          keySource: "override",
          httpUrl: norm.httpUrl,
          wsUrl: norm.wsUrl,
          host: norm.host,
          maskedEndpoint: norm.maskedEndpoint,
          heliusRestKey: norm.extractedKey || null,
        };
      }
      if (envHeliusKey) {
        const norm = normalizeProviderKeyOrUrl(
          envHeliusKey,
          HELIUS_DEVNET_HTTP,
          HELIUS_DEVNET_WS,
          "api-key",
        );
        return {
          configured: true,
          keySource: "env",
          httpUrl: norm.httpUrl,
          wsUrl: norm.wsUrl,
          host: norm.host,
          maskedEndpoint: norm.maskedEndpoint,
          heliusRestKey: norm.extractedKey || null,
        };
      }
      const proxyOrigin = getSameOriginProxyBase();
      if (proxyOrigin) {
        const proxyUrl = `${proxyOrigin}/api/rpc?provider=helius`;
        return {
          configured: true,
          keySource: "env",
          httpUrl: proxyUrl,
          wsUrl: PUBLIC_DEVNET_WS,
          host: "devnet.helius-rpc.com",
          maskedEndpoint: proxyUrl,
          heliusRestKey: null,
        };
      }
      return {
        configured: false,
        keySource: "none",
        httpUrl: HELIUS_DEVNET_HTTP,
        wsUrl: HELIUS_DEVNET_WS,
        host: "devnet.helius-rpc.com",
        maskedEndpoint: HELIUS_DEVNET_HTTP,
        heliusRestKey: null,
      };
    }

    if (id === "custom") {
      const overrideUrl = overrides.customRpcUrl?.trim() || "";
      if (isValidHttpUrl(overrideUrl)) {
        return {
          configured: true,
          keySource: "override",
          httpUrl: overrideUrl,
          wsUrl: deriveWsUrl(overrideUrl),
          host: safeParseHostname(overrideUrl, "custom-rpc"),
          maskedEndpoint: redactRpcSecrets(overrideUrl),
          heliusRestKey: null,
        };
      }
      if (hasDedicatedEnvCustomUrl) {
        return {
          configured: true,
          keySource: "env",
          httpUrl: envCustomUrlRaw,
          wsUrl: deriveWsUrl(envCustomUrlRaw),
          host: safeParseHostname(envCustomUrlRaw, "custom-rpc"),
          maskedEndpoint: redactRpcSecrets(envCustomUrlRaw),
          heliusRestKey: null,
        };
      }
      return {
        configured: false,
        keySource: "none",
        httpUrl: "",
        wsUrl: "",
        host: "custom",
        maskedEndpoint: "",
        heliusRestKey: null,
      };
    }

    return {
      configured: true,
      keySource: "none",
      httpUrl: PUBLIC_DEVNET_HTTP,
      wsUrl: PUBLIC_DEVNET_WS,
      host: "api.devnet.solana.com",
      maskedEndpoint: PUBLIC_DEVNET_HTTP,
      heliusRestKey: null,
    };
  };

  const computeProviderHealth = (
    st: InternalProviderState,
    ep: ResolvedProviderEndpoints,
    now: number,
  ): RpcProviderHealth => {
    if (!ep.configured) return "unconfigured";
    if (st.rateLimitedUntil > now) return "rate_limited";
    if (st.markedDown || st.consecutiveFailures >= 2) return "down";
    if (st.slotLag > 15) return "lagging";
    return "healthy";
  };

  const scoreProvider = (
    id: RpcProviderId,
    mode: RpcRoutingMode,
    now: number,
  ): number => {
    const st = states[id];
    const ep = resolveEndpoints(id);
    if (!ep.configured) return Number.POSITIVE_INFINITY;

    const defaultBase =
      id === "orbitflare" ? 28 : id === "helius" ? 82 : id === "custom" ? 90 : 210;
    let score = st.ewmaLatencyMs ?? defaultBase;
    score += st.slotLag * 25;
    score += st.consecutiveFailures * 500;

    const health = computeProviderHealth(st, ep, now);
    if (health === "lagging") score += 800;
    if (health === "rate_limited") score += 15_000;
    if (health === "down") score += 25_000;

    if (mode !== "hedged-auto" && mode === id && health !== "down" && health !== "rate_limited") {
      score -= 10_000;
    }

    return score;
  };

  const isCrossOriginBrowserHttpBlocked = (
    id: RpcProviderId,
    ep: ResolvedProviderEndpoints,
  ): boolean => {
    if (!isRealBrowserCors || id !== "orbitflare" || !ep.configured || !ep.httpUrl) {
      return false;
    }
    try {
      const pageOrigin = window.location?.origin;
      if (!pageOrigin || pageOrigin === "null") return true;
      return new URL(ep.httpUrl).origin !== pageOrigin;
    } catch {
      return true;
    }
  };

  const getOrderedConfiguredProviders = (now = Date.now()): RpcProviderId[] => {
    const mode: RpcRoutingMode = overrides.preferredProvider ?? overrides.mode ?? "hedged-auto";
    const allIds: RpcProviderId[] = ["orbitflare", "helius", "custom", "public"];
    return allIds
      .filter((id) => resolveEndpoints(id).configured)
      .sort((a, b) => scoreProvider(a, mode, now) - scoreProvider(b, mode, now));
  };

  const getOrderedHttpProviders = (now = Date.now()): RpcProviderId[] => {
    return getOrderedConfiguredProviders(now).filter(
      (id) => !isCrossOriginBrowserHttpBlocked(id, resolveEndpoints(id)),
    );
  };

  const recomputeSlotLags = (): void => {
    const configuredIds = (["orbitflare", "helius", "custom", "public"] as const).filter(
      (id) => resolveEndpoints(id).configured,
    );
    let maxSlot: number | null = null;
    let maxSlotCheckedAt = 0;
    for (const id of configuredIds) {
      const s = states[id].lastSlot;
      if (typeof s === "number" && s > 0 && (maxSlot === null || s > maxSlot)) {
        maxSlot = s;
        maxSlotCheckedAt = states[id].lastSlotAt ?? states[id].lastCheckedAt ?? Date.now();
      }
    }
    bestSlot = maxSlot;
    for (const id of ["orbitflare", "helius", "custom", "public"] as const) {
      const s = states[id].lastSlot;
      if (maxSlot !== null && typeof s === "number" && s > 0) {
        const providerSlotAt = states[id].lastSlotAt ?? states[id].lastCheckedAt ?? maxSlotCheckedAt;
        // Discount wall-clock elapsed slots (~360-400ms/slot) between HTTP reads and 25s probes
        const elapsedSlots = Math.max(0, Math.floor((maxSlotCheckedAt - providerSlotAt) / 360));
        states[id].slotLag = Math.max(0, maxSlot - s - elapsedSlots);
      } else {
        states[id].slotLag = 0;
      }
    }
  };

  const buildSnapshot = (): RpcRouterSnapshot => {
    const now = Date.now();
    const mode: RpcRoutingMode = overrides.preferredProvider ?? overrides.mode ?? "hedged-auto";
    const ordered = getOrderedConfiguredProviders(now);
    const primaryId: RpcProviderId = ordered[0] ?? "public";
    const secondaryId: RpcProviderId | null = ordered[1] ?? null;

    // In browser environments, route @solana/web3.js's persistent accountSubscribe WebSocket to
    // multi-socket-friendly Helius/Custom/Public (unless mode === "orbitflare") so it never collides
    // with probeProviderViaWebSocket("orbitflare") under OrbitFlare's concurrent WS connection cap.
    const wsCandidates =
      isRealBrowserCors && mode !== "orbitflare"
        ? ordered.filter((id) => id !== "orbitflare")
        : ordered;
    const wsPool = wsCandidates.length > 0 ? wsCandidates : ordered;
    const wsId: RpcProviderId =
      wsPool.find((id) => {
        if (id === "orbitflare" && isRealBrowserCors && !orbitflareWsDirectAvailable) {
          return false;
        }
        const h = computeProviderHealth(states[id], resolveEndpoints(id), now);
        return h === "healthy" || h === "lagging";
      }) ??
      wsPool[0] ??
      primaryId;

    const primaryEwma = states[primaryId].ewmaLatencyMs ?? states[primaryId].lastLatencyMs;
    const hedgeDelayMs = Math.max(
      55,
      Math.min(180, Math.round((primaryEwma ?? 70) * 1.6)),
    );

    const buildProviderSnap = (id: RpcProviderId): RpcProviderSnapshot => {
      const st = states[id];
      const ep = resolveEndpoints(id);
      return {
        id,
        label: st.label,
        host: ep.host,
        maskedEndpoint: ep.maskedEndpoint,
        configured: ep.configured,
        keySource: ep.keySource,
        health: computeProviderHealth(st, ep, now),
        lastLatencyMs: ep.configured ? st.lastLatencyMs : null,
        ewmaLatencyMs: ep.configured && st.ewmaLatencyMs !== null ? Math.round(st.ewmaLatencyMs) : null,
        lastSlot: ep.configured ? st.lastSlot : null,
        slotLag: ep.configured ? st.slotLag : 0,
        consecutiveFailures: ep.configured ? st.consecutiveFailures : 0,
        hedgedWins: st.hedgedWins,
        totalRequests: st.totalRequests,
        errorCount: st.errorCount,
        supportsEnhancedTxRest: id === "helius" && ep.configured,
        supportsEnhancedTxWs: id === "helius" && ep.configured,
        lastCheckedAt: st.lastCheckedAt,
        lastError: st.lastError ? redactRpcSecrets(st.lastError) : null,
      };
    };

    const primarySnap = buildProviderSnap(primaryId);

    return {
      mode,
      preferredProvider: mode,
      activePrimaryId: primaryId,
      activePrimaryLabel: primarySnap.label,
      activeLatencyMs: primarySnap.ewmaLatencyMs ?? primarySnap.lastLatencyMs,
      activeSecondaryId: secondaryId,
      activeWsProviderId: wsId,
      bestSlot,
      hedgeDelayMs,
      lastProbeAt,
      isProbing,
      providers: {
        orbitflare: buildProviderSnap("orbitflare"),
        helius: buildProviderSnap("helius"),
        custom: buildProviderSnap("custom"),
        public: buildProviderSnap("public"),
      },
    };
  };

  let currentSnapshot: RpcRouterSnapshot = buildSnapshot();
  const listeners = new Set<() => void>();
  let coalesceTimer: ReturnType<typeof setTimeout> | null = null;

  const emitSnapshot = (immediate = true): void => {
    if (immediate) {
      if (coalesceTimer !== null) {
        clearTimeout(coalesceTimer);
        coalesceTimer = null;
      }
      currentSnapshot = buildSnapshot();
      for (const listener of listeners) {
        listener();
      }
      return;
    }

    currentSnapshot = buildSnapshot();
    if (coalesceTimer === null) {
      coalesceTimer = setTimeout(() => {
        coalesceTimer = null;
        currentSnapshot = buildSnapshot();
        for (const listener of listeners) {
          listener();
        }
      }, 750);
    }
  };

  const recordProviderSuccess = (
    id: RpcProviderId,
    rttMs: number,
    observedSlot?: number | null,
    countWin = true,
  ): void => {
    const st = states[id];
    const firstMeasurement = st.lastLatencyMs === null;
    const wasDegraded = st.markedDown || st.consecutiveFailures > 0 || st.rateLimitedUntil > 0;
    const prevPrimary = currentSnapshot.activePrimaryId;

    st.lastLatencyMs = Math.max(1, Math.round(rttMs));
    st.ewmaLatencyMs =
      st.ewmaLatencyMs === null ? st.lastLatencyMs : st.ewmaLatencyMs * 0.65 + st.lastLatencyMs * 0.35;
    st.consecutiveFailures = 0;
    st.markedDown = false;
    st.rateLimitedUntil = 0;
    st.lastError = null;
    st.lastCheckedAt = Date.now();
    if (countWin) st.hedgedWins += 1;

    if (typeof observedSlot === "number" && Number.isFinite(observedSlot) && observedSlot > 0) {
      if (st.lastSlot === null || observedSlot >= st.lastSlot) {
        st.lastSlot = observedSlot;
        st.lastSlotAt = st.lastCheckedAt;
      }
      recomputeSlotLags();
    }

    const nextOrdered = getOrderedConfiguredProviders();
    const primaryChanged = nextOrdered[0] !== prevPrimary;
    emitSnapshot(firstMeasurement || wasDegraded || primaryChanged);
  };

  const recordProviderFailure = (
    id: RpcProviderId,
    rawError: string,
    isRateLimit = false,
  ): void => {
    const st = states[id];
    const now = Date.now();
    st.errorCount += 1;
    st.consecutiveFailures += 1;
    st.lastCheckedAt = now;
    st.lastError = redactRpcSecrets(rawError);
    if (isRateLimit) {
      st.rateLimitedUntil = now + 8_000;
    } else if (st.consecutiveFailures >= 2) {
      st.markedDown = true;
    }
    emitSnapshot(true);
  };

  const extractSlotFromRpcJson = (
    method: string | null,
    parsed: unknown,
  ): number | null => {
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const obj = parsed as { result?: unknown };
    if (method === "getSlot" && typeof obj.result === "number" && obj.result > 0) {
      return obj.result;
    }
    if (obj.result && typeof obj.result === "object") {
      const ctx = (obj.result as { context?: { slot?: unknown } }).context;
      if (ctx && typeof ctx.slot === "number" && ctx.slot > 0) {
        return ctx.slot;
      }
    }
    return null;
  };

  const scrubRpcErrorJsonText = (rawText: string, parsed: unknown): string => {
    if (!parsed || typeof parsed !== "object") return redactRpcSecrets(rawText);
    const hasErr = Array.isArray(parsed)
      ? parsed.some((item) => item && typeof item === "object" && "error" in item)
      : "error" in parsed && Boolean((parsed as { error?: unknown }).error);
    return hasErr ? redactRpcSecrets(rawText) : rawText;
  };

  const executeSingleProviderRpc = async (
    id: RpcProviderId,
    method: string | null,
    init: Parameters<FetchFn>[1],
    callerSignal: AbortSignal | undefined,
    isBroadcast: boolean,
  ): Promise<{ providerId: RpcProviderId; responseText: string; status: number }> => {
    const ep = resolveEndpoints(id);
    if (!ep.configured || !ep.httpUrl) {
      throw new RetriableProviderError({
        providerId: id,
        message: `${id} RPC is not configured`,
      });
    }

    states[id].totalRequests += 1;
    const controller = new AbortController();
    const timeoutMs = isBroadcast ? 9_000 : 6_500;
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    const onCallerAbort = () => controller.abort();
    if (callerSignal) {
      if (callerSignal.aborted) {
        clearTimeout(timer);
        throw new DOMException("Aborted", "AbortError");
      }
      callerSignal.addEventListener("abort", onCallerAbort, { once: true });
    }

    const t0 = performance.now();
    try {
      const fetchFn = getFetch();
      const res = await fetchFn(ep.httpUrl, {
        ...init,
        signal: controller.signal,
      });
      const rtt = performance.now() - t0;

      if (res.status === 429) {
        recordProviderFailure(id, `${states[id].label} HTTP 429 rate limited`, true);
        throw new RetriableProviderError({
          providerId: id,
          message: `${states[id].label} HTTP 429 rate limited`,
          isRateLimit: true,
        });
      }

      if (!res.ok) {
        const errSnippet = await res.text().catch(() => "");
        const msg = redactRpcSecrets(
          `${states[id].label} HTTP ${res.status}${errSnippet ? `: ${errSnippet.slice(0, 140)}` : ""}`,
        );
        recordProviderFailure(id, msg, false);
        throw new RetriableProviderError({
          providerId: id,
          message: msg,
        });
      }

      const text = await res.text();
      let parsed: unknown = null;
      try {
        parsed = JSON.parse(text);
      } catch {
        const msg = `${states[id].label} returned invalid JSON`;
        recordProviderFailure(id, msg, false);
        throw new RetriableProviderError({ providerId: id, message: msg });
      }

      const singleErr =
        parsed && !Array.isArray(parsed) && typeof parsed === "object"
          ? (parsed as { error?: { code?: number; message?: string } }).error
          : undefined;

      if (singleErr) {
        const errMsg = String(singleErr.message ?? "RPC error");
        const classification = isTransportOrLagJsonRpcError(singleErr);
        if (classification.retriable) {
          const cleanErr = redactRpcSecrets(`${states[id].label}: ${errMsg}`);
          recordProviderFailure(id, cleanErr, classification.rateLimited);
          throw new RetriableProviderError({
            providerId: id,
            message: cleanErr,
            isRateLimit: classification.rateLimited,
          });
        }

        // On dual-broadcasts, let deterministic program errors defer to any sibling leg that succeeds,
        // while preserving the exact JSON-RPC error payload if all broadcast legs agree it failed.
        if (isBroadcast) {
          recordProviderSuccess(id, rtt, null, false);
          throw new RetriableProviderError({
            providerId: id,
            message: redactRpcSecrets(errMsg),
            isDeterministicRpcError: true,
            rpcResponseText: scrubRpcErrorJsonText(text, parsed),
          });
        }

        // Deterministic read/simulation response (e.g. simulateTransaction returning logs):
        recordProviderSuccess(id, rtt, extractSlotFromRpcJson(method, parsed), true);
        return {
          providerId: id,
          responseText: scrubRpcErrorJsonText(text, parsed),
          status: 200,
        };
      }

      const slot = extractSlotFromRpcJson(method, parsed);
      recordProviderSuccess(id, rtt, slot, true);
      return {
        providerId: id,
        responseText: text,
        status: 200,
      };
    } catch (err) {
      if (callerSignal?.aborted) {
        throw err;
      }
      if (err instanceof RetriableProviderError) {
        throw err;
      }
      const rawMsg = err instanceof Error ? err.message : String(err);
      const cleanMsg = redactRpcSecrets(`${states[id].label} network failure: ${rawMsg}`);
      recordProviderFailure(id, cleanMsg, false);
      throw new RetriableProviderError({
        providerId: id,
        message: cleanMsg,
      });
    } finally {
      clearTimeout(timer);
      if (callerSignal) {
        callerSignal.removeEventListener("abort", onCallerAbort);
      }
    }
  };

  const hedgedFetch: FetchFn = async (input, init) => {
    const rawUrl = typeof input === "string" ? input : input instanceof URL ? input.toString() : "";
    // Pass through non-RPC external requests if hedgedFetch is ever invoked directly
    if (
      rawUrl &&
      !rawUrl.startsWith(VIRTUAL_HEDGED_ENDPOINT) &&
      !rawUrl.includes("api.devnet.solana.com") &&
      !rawUrl.includes("orbitflare.com") &&
      !rawUrl.includes("helius-rpc.com") &&
      !rawUrl.includes("/api/rpc")
    ) {
      return getFetch()(input, init);
    }

    let method: string | null = null;
    if (typeof init?.body === "string") {
      try {
        const parsedBody = JSON.parse(init.body) as { method?: string } | Array<{ method?: string }>;
        if (!Array.isArray(parsedBody) && typeof parsedBody.method === "string") {
          method = parsedBody.method;
        }
      } catch {
        method = null;
      }
    }

    const isBroadcast = method === "sendTransaction" || method === "sendRawTransaction";
    const callerSignal = init?.signal ?? undefined;
    const ordered = getOrderedHttpProviders();
    if (ordered.length === 0) {
      ordered.push("public");
    }

    // 1. Simultaneous Dual-Broadcast for sendTransaction / sendRawTransaction
    if (isBroadcast) {
      const now = Date.now();
      const healthyTargets = ordered.filter((id) => {
        const h = computeProviderHealth(states[id], resolveEndpoints(id), now);
        return h === "healthy" || h === "lagging";
      });
      const fanout = (healthyTargets.length > 0 ? healthyTargets : ordered).slice(0, 2);
      const remaining = ordered.filter((id) => !fanout.includes(id));

      let deterministicRpcErrorText: string | null = null;
      let lastErrMessage = "All Solana RPC providers failed during transaction broadcast.";

      try {
        const winner = await Promise.any(
          fanout.map((id) =>
            executeSingleProviderRpc(id, method, init, callerSignal, true).catch((err) => {
              if (err instanceof RetriableProviderError) {
                if (err.isDeterministicRpcError && err.rpcResponseText && !deterministicRpcErrorText) {
                  deterministicRpcErrorText = err.rpcResponseText;
                }
                lastErrMessage = err.message;
              }
              throw err;
            }),
          ),
        );
        return new Response(winner.responseText, {
          status: winner.status,
          headers: { "content-type": "application/json" },
        });
      } catch {
        if (deterministicRpcErrorText) {
          return new Response(deterministicRpcErrorText, {
            status: 200,
            headers: { "content-type": "application/json" },
          });
        }
        for (const fallbackId of remaining) {
          try {
            const res = await executeSingleProviderRpc(fallbackId, method, init, callerSignal, true);
            return new Response(res.responseText, {
              status: res.status,
              headers: { "content-type": "application/json" },
            });
          } catch (err) {
            if (err instanceof RetriableProviderError) {
              if (err.isDeterministicRpcError && err.rpcResponseText) {
                return new Response(err.rpcResponseText, {
                  status: 200,
                  headers: { "content-type": "application/json" },
                });
              }
              lastErrMessage = err.message;
            }
          }
        }
        throw new Error(redactRpcSecrets(lastErrMessage));
      }
    }

    // 2. Staggered Hedged Race for Reads & Preflight Simulations
    const hedgeDelayMs = currentSnapshot.hedgeDelayMs;
    const perLegControllers: AbortController[] = [];

    const abortAllPendingLegs = (winnerIndex: number) => {
      perLegControllers.forEach((ctrl, idx) => {
        if (idx !== winnerIndex) {
          ctrl.abort();
        }
      });
    };

    return new Promise<Response>((resolve, reject) => {
      let settled = false;
      let launchedCount = 0;
      let failedCount = 0;
      let lastErrorMsg = "All hedged Solana RPC providers failed.";
      let hedgeTimer: ReturnType<typeof setTimeout> | null = null;

      const clearHedgeTimer = () => {
        if (hedgeTimer !== null) {
          clearTimeout(hedgeTimer);
          hedgeTimer = null;
        }
      };

      const launchNextLeg = () => {
        if (settled || launchedCount >= ordered.length) return;
        const legIdx = launchedCount;
        const providerId = ordered[legIdx];
        launchedCount += 1;

        const legCtrl = new AbortController();
        perLegControllers.push(legCtrl);
        if (callerSignal) {
          if (callerSignal.aborted) {
            settled = true;
            clearHedgeTimer();
            reject(new DOMException("Aborted", "AbortError"));
            return;
          }
          callerSignal.addEventListener("abort", () => legCtrl.abort(), { once: true });
        }

        // Schedule staggered hedge to next healthy provider if this leg doesn't return within hedgeDelayMs
        if (launchedCount < ordered.length) {
          const delay = legIdx === 0 ? hedgeDelayMs : 180;
          clearHedgeTimer();
          hedgeTimer = setTimeout(() => {
            launchNextLeg();
          }, delay);
        }

        executeSingleProviderRpc(providerId, method, init, legCtrl.signal, false)
          .then((win) => {
            if (settled) return;
            settled = true;
            clearHedgeTimer();
            abortAllPendingLegs(legIdx);
            resolve(
              new Response(win.responseText, {
                status: win.status,
                headers: { "content-type": "application/json" },
              }),
            );
          })
          .catch((err) => {
            if (settled) return;
            if (callerSignal?.aborted) {
              settled = true;
              clearHedgeTimer();
              reject(err);
              return;
            }
            if (err instanceof Error && err.message) {
              lastErrorMsg = redactRpcSecrets(err.message);
            }
            failedCount += 1;

            // Immediate 0ms failover on HTTP 429 / 5xx / node error before hedge timer expires
            if (launchedCount < ordered.length) {
              clearHedgeTimer();
              launchNextLeg();
              return;
            }

            if (failedCount >= launchedCount) {
              settled = true;
              clearHedgeTimer();
              reject(new Error(redactRpcSecrets(lastErrorMsg)));
            }
          });
      };

      launchNextLeg();
    });
  };

  const getInternalActiveWsEndpoint = (): string => {
    const snap = buildSnapshot();
    const ep = resolveEndpoints(snap.activeWsProviderId);
    return ep.configured && ep.wsUrl ? ep.wsUrl : PUBLIC_DEVNET_WS;
  };

  const createConnection = (commitment: Commitment = "confirmed"): Connection => {
    return new Connection(VIRTUAL_HEDGED_ENDPOINT, {
      commitment,
      wsEndpoint: getInternalActiveWsEndpoint(),
      fetch: hedgedFetch,
      disableRetryOnRateLimit: true,
    });
  };

  const safeCloseBrowserWebSocket = (ws: WebSocket): void => {
    if (ws.readyState === WebSocket.OPEN) {
      try {
        ws.close(1000);
      } catch {
        // ignore
      }
    } else if (ws.readyState === WebSocket.CONNECTING) {
      ws.addEventListener(
        "open",
        () => {
          try {
            ws.close(1000);
          } catch {
            // ignore
          }
        },
        { once: true },
      );
    }
  };

  const measureNoCorsEdgeRttMs = async (
    httpUrl: string,
    signal?: AbortSignal,
  ): Promise<number | null> => {
    let originUrl: string;
    try {
      originUrl = `${new URL(httpUrl).origin}/`;
    } catch {
      return null;
    }
    const fetchFn = getFetch();
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 3_000);
    const onAbort = () => ctrl.abort();
    if (signal) {
      if (signal.aborted) {
        clearTimeout(timer);
        return null;
      }
      signal.addEventListener("abort", onAbort, { once: true });
    }
    try {
      // Warm TLS session if cold, then measure pure edge RTT with zero API key in URL
      const t0 = performance.now();
      await fetchFn(originUrl, {
        method: "HEAD",
        mode: "no-cors",
        cache: "no-store",
        signal: ctrl.signal,
      });
      const firstRtt = Math.max(1, Math.round(performance.now() - t0));
      if (ctrl.signal.aborted) return firstRtt;
      const t1 = performance.now();
      await fetchFn(originUrl, {
        method: "HEAD",
        mode: "no-cors",
        cache: "no-store",
        signal: ctrl.signal,
      });
      const warmRtt = Math.max(1, Math.round(performance.now() - t1));
      return Math.min(firstRtt, warmRtt);
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
      if (signal) signal.removeEventListener("abort", onAbort);
    }
  };

  const probeProviderViaWebSocket = async (
    id: RpcProviderId,
    ep: ResolvedProviderEndpoints,
    signal?: AbortSignal,
  ): Promise<void> => {
    if (typeof WebSocket === "undefined" || !ep.wsUrl) return;
    if (signal?.aborted) return;

    states[id].totalRequests += 1;

    const wsOutcome = await new Promise<{
      ok: boolean;
      rttMs: number | null;
      slot: number | null;
      errText?: string;
    }>((resolve) => {
      let settled = false;
      let subId: number | null = null;
      let measuredRttMs: number | null = null;
      let tSend = performance.now();
      let postAckTimer: ReturnType<typeof setTimeout> | null = null;

      let ws: WebSocket;
      try {
        ws = new WebSocket(ep.wsUrl);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        resolve({
          ok: false,
          rttMs: null,
          slot: null,
          errText: `${states[id].label} WS error: ${msg}`,
        });
        return;
      }

      const finish = (ok: boolean, slotVal: number | null, errText?: string) => {
        if (settled) return;
        settled = true;
        clearTimeout(hardTimer);
        if (postAckTimer !== null) clearTimeout(postAckTimer);
        if (signal) signal.removeEventListener("abort", onAbort);

        if (subId !== null && ws.readyState === WebSocket.OPEN) {
          try {
            ws.send(
              JSON.stringify({
                jsonrpc: "2.0",
                id: 2,
                method: "slotUnsubscribe",
                params: [subId],
              }),
            );
          } catch {
            // ignore
          }
        }
        safeCloseBrowserWebSocket(ws);
        resolve({ ok, rttMs: measuredRttMs, slot: slotVal, errText });
      };

      const onAbort = () => finish(false, null);
      if (signal) {
        signal.addEventListener("abort", onAbort, { once: true });
      }

      const hardTimer = setTimeout(() => {
        if (measuredRttMs !== null) {
          finish(true, states[id].lastSlot ?? bestSlot);
        } else {
          finish(false, null, `${states[id].label} WS probe timeout`);
        }
      }, 3_500);

      ws.addEventListener(
        "open",
        () => {
          if (settled) {
            safeCloseBrowserWebSocket(ws);
            return;
          }
          tSend = performance.now();
          try {
            ws.send(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "slotSubscribe" }));
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            finish(false, null, `${states[id].label} WS send failed: ${msg}`);
          }
        },
        { once: true },
      );

      ws.addEventListener("message", (ev) => {
        if (settled) return;
        try {
          const msg = JSON.parse(String(ev.data)) as {
            id?: number;
            result?: unknown;
            error?: { message?: string };
            method?: string;
            params?: { result?: { slot?: number } };
          };
          if (msg.id === 1) {
            if (msg.error) {
              finish(false, null, `${states[id].label}: ${msg.error.message ?? "WS RPC error"}`);
              return;
            }
            measuredRttMs = Math.max(1, Math.round(performance.now() - tSend));
            if (typeof msg.result === "number") {
              subId = msg.result;
            }
            postAckTimer = setTimeout(() => {
              finish(true, states[id].lastSlot ?? bestSlot);
            }, 900);
            return;
          }
          if (msg.method === "slotNotification") {
            const slot = msg.params?.result?.slot;
            if (typeof slot === "number" && slot > 0) {
              if (measuredRttMs === null) {
                measuredRttMs = Math.max(1, Math.round(performance.now() - tSend));
              }
              finish(true, slot);
            }
          }
        } catch {
          // ignore malformed non-JSON frames
        }
      });

      ws.addEventListener(
        "error",
        () => {
          finish(false, null, `${states[id].label} WebSocket connection limit or handshake error`);
        },
        { once: true },
      );

      ws.addEventListener(
        "close",
        () => {
          if (!settled) {
            if (measuredRttMs !== null) {
              finish(true, states[id].lastSlot ?? bestSlot);
            } else {
              finish(false, null, `${states[id].label} WebSocket closed during probe`);
            }
          }
        },
        { once: true },
      );
    });

    if (wsOutcome.ok && wsOutcome.rttMs !== null) {
      if (id === "orbitflare") orbitflareWsDirectAvailable = true;
      recordProviderSuccess(id, wsOutcome.rttMs, wsOutcome.slot, false);
      return;
    }

    // If OrbitFlare's concurrent WS connection slot is already occupied by an open session,
    // measure live key-free TLS/HTTP edge RTT so telemetry always displays real measured ms.
    if (signal?.aborted) return;
    if (id === "orbitflare") orbitflareWsDirectAvailable = false;
    const edgeRttMs = await measureNoCorsEdgeRttMs(ep.httpUrl, signal);
    if (edgeRttMs !== null) {
      recordProviderSuccess(id, edgeRttMs, states[id].lastSlot ?? bestSlot, false);
      return;
    }

    if (wsOutcome.errText) {
      recordProviderFailure(id, redactRpcSecrets(wsOutcome.errText), false);
    }
  };

  const runProbeAllProviders = async (signal?: AbortSignal): Promise<RpcRouterSnapshot> => {
    isProbing = true;
    emitSnapshot(true);

    const probeTargets = (["orbitflare", "helius", "custom", "public"] as const).filter(
      (id) => resolveEndpoints(id).configured,
    );

    const fetchFn = getFetch();
    const probePayload = JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "getSlot",
      params: [{ commitment: "confirmed" }],
    });

    await Promise.all(
      probeTargets.map(async (id) => {
        const ep = resolveEndpoints(id);
        if (isCrossOriginBrowserHttpBlocked(id, ep)) {
          await probeProviderViaWebSocket(id, ep, signal);
          return;
        }
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 4_500);
        const onAbort = () => ctrl.abort();
        if (signal) {
          if (signal.aborted) {
            clearTimeout(timer);
            return;
          }
          signal.addEventListener("abort", onAbort, { once: true });
        }

        states[id].totalRequests += 1;
        const t0 = performance.now();
        try {
          const res = await fetchFn(ep.httpUrl, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: probePayload,
            signal: ctrl.signal,
          });
          const rtt = performance.now() - t0;

          if (res.status === 429) {
            recordProviderFailure(id, `${states[id].label} HTTP 429 rate limited`, true);
            return;
          }
          if (!res.ok) {
            recordProviderFailure(id, `${states[id].label} HTTP ${res.status}`, false);
            return;
          }

          const body = (await res.json()) as {
            result?: number;
            error?: { code?: number; message?: string };
          };
          if (body.error) {
            const cls = isTransportOrLagJsonRpcError(body.error);
            recordProviderFailure(
              id,
              redactRpcSecrets(body.error.message || "RPC probe error"),
              cls.rateLimited,
            );
            return;
          }

          if (typeof body.result === "number" && body.result > 0) {
            const st = states[id];
            const checkedNow = Date.now();
            st.lastLatencyMs = Math.max(1, Math.round(rtt));
            st.ewmaLatencyMs =
              st.ewmaLatencyMs === null
                ? st.lastLatencyMs
                : st.ewmaLatencyMs * 0.65 + st.lastLatencyMs * 0.35;
            st.lastSlot = body.result;
            st.lastSlotAt = checkedNow;
            st.consecutiveFailures = 0;
            st.markedDown = false;
            st.rateLimitedUntil = 0;
            st.lastError = null;
            st.lastCheckedAt = checkedNow;
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          recordProviderFailure(id, redactRpcSecrets(`${states[id].label}: ${msg}`), false);
        } finally {
          clearTimeout(timer);
          if (signal) signal.removeEventListener("abort", onAbort);
        }
      }),
    );

    recomputeSlotLags();
    // Propagate confirmed cluster slot to edge-probed WS provider when its WS slot wasn't directly sampled
    if (
      bestSlot !== null &&
      states.orbitflare.lastLatencyMs !== null &&
      (states.orbitflare.lastSlot === null || !orbitflareWsDirectAvailable)
    ) {
      states.orbitflare.lastSlot = bestSlot;
      states.orbitflare.lastSlotAt = Date.now();
      states.orbitflare.slotLag = 0;
    }
    lastProbeAt = Date.now();
    isProbing = false;
    emitSnapshot(true);
    return currentSnapshot;
  };

  const probeAllProviders = async (signal?: AbortSignal): Promise<RpcRouterSnapshot> => {
    if (inFlightProbe && !signal) {
      return inFlightProbe;
    }
    const p = runProbeAllProviders(signal).finally(() => {
      if (inFlightProbe === p) {
        inFlightProbe = null;
      }
    });
    if (!signal) {
      inFlightProbe = p;
    }
    return p;
  };

  const startAutoProbe = (intervalMs = 20_000): (() => void) => {
    void probeAllProviders();
    const handle = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") {
        return;
      }
      void probeAllProviders();
    }, intervalMs);
    return () => clearInterval(handle);
  };

  const getRuntimeOverrides = (): RpcOverrides => ({ ...overrides });

  const applyOverridesPatch = (patch: Partial<RpcOverrides>): void => {
    const nextMode: RpcRoutingMode =
      patch.preferredProvider ??
      patch.mode ??
      overrides.preferredProvider ??
      overrides.mode ??
      "hedged-auto";

    const nextOrbit =
      "orbitflareApiKey" in patch
        ? patch.orbitflareApiKey?.trim() || undefined
        : overrides.orbitflareApiKey;
    const nextHelius =
      "heliusApiKey" in patch
        ? patch.heliusApiKey?.trim() || undefined
        : overrides.heliusApiKey;

    let nextCustom = overrides.customRpcUrl;
    if ("customRpcUrl" in patch) {
      const candidate = patch.customRpcUrl?.trim() || "";
      nextCustom = isValidHttpUrl(candidate) ? candidate : undefined;
    }

    if (nextOrbit) registerSecretForRedaction(nextOrbit);
    if (nextHelius) registerSecretForRedaction(nextHelius);

    overrides = {
      preferredProvider: nextMode,
      mode: nextMode,
      ...(nextOrbit ? { orbitflareApiKey: nextOrbit } : {}),
      ...(nextHelius ? { heliusApiKey: nextHelius } : {}),
      ...(nextCustom ? { customRpcUrl: nextCustom } : {}),
    };

    // Reset transient error counters when credentials change so fresh probe evaluates cleanly
    for (const id of ["orbitflare", "helius", "custom", "public"] as const) {
      states[id].consecutiveFailures = 0;
      states[id].markedDown = false;
      states[id].rateLimitedUntil = 0;
      states[id].lastError = null;
    }

    saveOverridesToStorage(overrides);
    emitSnapshot(true);
  };

  const setRuntimeOverrides = async (patch: Partial<RpcOverrides>): Promise<RpcRouterSnapshot> => {
    applyOverridesPatch(patch);
    return probeAllProviders();
  };

  const updateRpcOverrides = (patch: Partial<RpcOverrides>): void => {
    applyOverridesPatch(patch);
    void probeAllProviders();
  };

  const clearRuntimeOverrides = async (): Promise<RpcRouterSnapshot> => {
    overrides = { preferredProvider: "hedged-auto", mode: "hedged-auto" };
    saveOverridesToStorage(overrides);
    for (const id of ["orbitflare", "helius", "custom", "public"] as const) {
      states[id].consecutiveFailures = 0;
      states[id].markedDown = false;
      states[id].rateLimitedUntil = 0;
      states[id].lastError = null;
    }
    emitSnapshot(true);
    return probeAllProviders();
  };

  const estimateDynamicPriorityFee = async (
    writableAccounts: readonly (PublicKey | string)[] = [],
    options?: {
      urgency?: PriorityFeeUrgency;
      minMicroLamports?: number;
      maxMicroLamports?: number;
      forceRefresh?: boolean;
      connection?: Pick<Connection, "getRecentPrioritizationFees">;
    },
  ): Promise<PriorityFeeEstimate> => {
    const conn = options?.connection ?? createConnection("confirmed");
    return estimatePriorityFeeDetails(conn, writableAccounts, options?.urgency ?? "high", {
      forceRefresh: options?.forceRefresh,
      minMicroLamports: options?.minMicroLamports,
      maxMicroLamports: options?.maxMicroLamports,
      providerId: currentSnapshot.activePrimaryId,
    });
  };

  const fetchRecentPmAmmActivity = async (
    options?: FetchPmAmmTapeOptions,
  ): Promise<PmAmmTapeEntry[]> => {
    const limit = Math.max(1, Math.min(40, options?.limit ?? 14));
    const programId = options?.programId ?? DEVNET_PROGRAM_ID;
    const includeCranks = Boolean(options?.includeCranks);
    const heliusEp = resolveEndpoints("helius");

    // 1. Primary: Helius Enhanced Transactions REST Indexer (direct key or same-origin /api/rpc proxy)
    const isProxiedHelius = heliusEp.configured && heliusEp.httpUrl.includes("/api/rpc");
    if (heliusEp.configured && (heliusEp.heliusRestKey || isProxiedHelius)) {
      try {
        const fetchLimit = Math.min(50, Math.max(limit * 2, 16));
        let url: string;
        if (heliusEp.heliusRestKey) {
          const params = new URLSearchParams({
            "api-key": heliusEp.heliusRestKey,
            limit: String(fetchLimit),
          });
          if (options?.beforeSignature) {
            params.set("before-signature", options.beforeSignature);
          }
          url = `${HELIUS_ENHANCED_REST_BASE}/v0/addresses/${programId.toBase58()}/transactions?${params.toString()}`;
        } else {
          const proxyOrigin = new URL(heliusEp.httpUrl).origin;
          const params = new URLSearchParams({
            enhanced: "transactions",
            address: programId.toBase58(),
            limit: String(fetchLimit),
          });
          if (options?.beforeSignature) {
            params.set("before-signature", options.beforeSignature);
          }
          url = `${proxyOrigin}/api/rpc?${params.toString()}`;
        }

        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 6_500);
        if (options?.signal) {
          options.signal.addEventListener("abort", () => ctrl.abort(), { once: true });
        }

        try {
          const res = await getFetch()(url, { signal: ctrl.signal });
          if (res.ok) {
            const payload = (await res.json()) as HeliusEnhancedTransaction[];
            if (Array.isArray(payload)) {
              const decoded = decodeEnhancedPmAmmTransactions(payload, {
                programId,
                includeCranks,
                marketPdas: options?.marketPdas,
              });
              return decoded.slice(0, limit);
            }
          }
        } finally {
          clearTimeout(timer);
        }
      } catch {
        // Fall through seamlessly to hedged standard RPC getSignaturesForAddress + getTransactions
      }
    }

    // 2. Fallback: Hedged standard RPC getSignaturesForAddress + getTransactions
    try {
      const conn = options?.connection ?? createConnection("confirmed");
      const sigInfos = await conn.getSignaturesForAddress(
        programId,
        {
          limit: Math.min(20, Math.max(limit + 4, 10)),
          ...(options?.beforeSignature ? { before: options.beforeSignature } : {}),
        },
        "confirmed",
      );
      const validSigs = sigInfos.filter((s) => s.err === null).map((s) => s.signature);
      if (validSigs.length === 0) return [];

      const txs = await conn.getTransactions(validSigs.slice(0, 12), {
        commitment: "confirmed",
        maxSupportedTransactionVersion: 0,
      });
      const decoded = decodeRpcVersionedTransactions(txs, {
        programId,
        includeCranks,
        marketPdas: options?.marketPdas,
      });
      return decoded.slice(0, limit);
    } catch {
      return [];
    }
  };

  const fetchGlobalPmAmmTape = async (
    limit = 14,
    options?: FetchPmAmmTapeOptions,
  ): Promise<PmAmmTapeEntry[]> => {
    return fetchRecentPmAmmActivity({ ...options, limit });
  };

  return {
    getSnapshot: () => currentSnapshot,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    hedgedFetch,
    createConnection,
    probeAllProviders,
    startAutoProbe,
    getRuntimeOverrides,
    setRuntimeOverrides,
    updateRpcOverrides,
    clearRuntimeOverrides,
    estimateDynamicPriorityFee,
    fetchRecentPmAmmActivity,
    fetchGlobalPmAmmTape,
  };
}

/** Singleton dual-provider hedged RPC router shared across CONTOUR. */
export const rpcRouter: HedgedRpcRouter = createHedgedRpcRouter();

// Kick off an immediate non-blocking startup telemetry probe in browser environments
// so OrbitFlare + Helius latency and slot heights are warm before the telemetry popover opens.
if (typeof window !== "undefined" && typeof window.document !== "undefined") {
  queueMicrotask(() => {
    void rpcRouter.probeAllProviders();
  });
}

export const hedgedFetch: FetchFn = rpcRouter.hedgedFetch;

export function createHedgedConnection(commitment: Commitment = "confirmed"): Connection {
  return rpcRouter.createConnection(commitment);
}

export function probeAllProviders(signal?: AbortSignal): Promise<RpcRouterSnapshot> {
  return rpcRouter.probeAllProviders(signal);
}

export function getRpcSnapshot(): RpcRouterSnapshot {
  return rpcRouter.getSnapshot();
}

export function subscribeRpcRouter(listener: () => void): () => void {
  return rpcRouter.subscribe(listener);
}

export function getRpcOverrides(): RpcOverrides {
  return rpcRouter.getRuntimeOverrides();
}

export function updateRpcOverrides(patch: Partial<RpcOverrides>): void {
  rpcRouter.updateRpcOverrides(patch);
}

export function resetRpcOverrides(): Promise<RpcRouterSnapshot> {
  return rpcRouter.clearRuntimeOverrides();
}

export function fetchGlobalPmAmmTape(
  limit = 14,
  options?: FetchPmAmmTapeOptions,
): Promise<PmAmmTapeEntry[]> {
  return rpcRouter.fetchGlobalPmAmmTape(limit, options);
}
