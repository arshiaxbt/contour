import { PublicKey } from "@solana/web3.js";

export const DEVNET_PROGRAM_ID = new PublicKey(
  "GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y",
);

export const DEVNET_USDC_MINT = new PublicKey(
  "3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ",
);

export const FAUCET_URL = "https://pm-amm-devnet.vercel.app/api/faucet";
export const DEFAULT_DEVNET_RPC =
  (typeof import.meta !== "undefined" &&
    (import.meta as unknown as { env?: Record<string, string | undefined> }).env
      ?.VITE_SOLANA_RPC_URL) ||
  "https://api.devnet.solana.com";

export const RPC_STORAGE_KEY = "contour-rpc-url";
export const BURNER_STORAGE_KEY = "contour-burner-v1";

export type SupportedAsset = "SOL" | "BTC" | "ETH";

export interface PythFeedConfig {
  asset: SupportedAsset;
  symbol: string;
  account: PublicKey;
  binanceSymbol: string;
  krakenPair: string;
  decimals: number;
}

/**
 * Live on-chain Solana Devnet Pyth Push PriceUpdateV2 accounts.
 * Read directly via Solana RPC getMultipleAccountsInfo (zero API keys, zero 401s).
 */
export const PYTH_DEVNET_FEEDS: Record<SupportedAsset, PythFeedConfig> = {
  SOL: {
    asset: "SOL",
    symbol: "SOL/USD",
    account: new PublicKey("7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE"),
    binanceSymbol: "SOLUSD",
    krakenPair: "SOLUSD",
    decimals: 2,
  },
  BTC: {
    asset: "BTC",
    symbol: "BTC/USD",
    account: new PublicKey("4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo"),
    binanceSymbol: "BTCUSD",
    krakenPair: "XBTUSD",
    decimals: 0,
  },
  ETH: {
    asset: "ETH",
    symbol: "ETH/USD",
    account: new PublicKey("42amVS4KgzR9rA28tkVYqVXjq9Qa8dcZQMbH5EYFX6XC"),
    binanceSymbol: "ETHUSD",
    krakenPair: "ETHUSD",
    decimals: 2,
  },
};

export const SWAP_FEE_BPS = 200; // 2.00% on USDC leg
export const USDC_DECIMALS = 6;
export const USDC_MICRO = 1_000_000;

export function getActiveRpcUrl(): string {
  if (typeof window === "undefined") return DEFAULT_DEVNET_RPC;
  const saved = window.localStorage.getItem(RPC_STORAGE_KEY)?.trim();
  if (saved && (saved.startsWith("https://") || saved.startsWith("http://"))) {
    return saved;
  }
  return DEFAULT_DEVNET_RPC;
}

export function setActiveRpcUrl(url: string | null): void {
  if (typeof window === "undefined") return;
  if (!url || !url.trim()) {
    window.localStorage.removeItem(RPC_STORAGE_KEY);
  } else {
    window.localStorage.setItem(RPC_STORAGE_KEY, url.trim());
  }
}

export function solscanTx(signature: string): string {
  return `https://solscan.io/tx/${signature}?cluster=devnet`;
}

export function solscanAccount(address: string | PublicKey): string {
  const addr = typeof address === "string" ? address : address.toBase58();
  return `https://solscan.io/account/${addr}?cluster=devnet`;
}

export function shortenAddr(address: string, chars = 4): string {
  if (!address || address.length <= chars * 2 + 2) return address;
  return `${address.slice(0, chars)}…${address.slice(-chars)}`;
}
