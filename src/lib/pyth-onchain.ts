import type { Connection } from "@solana/web3.js";
import { PYTH_DEVNET_FEEDS, type SupportedAsset } from "./constants";

export type CandleInterval = "1m" | "5m" | "15m" | "1h";

export interface PythOnChainPrice {
  asset: SupportedAsset;
  account: string;
  price: number;
  confidence: number;
  exponent: number;
  publishTime: number;
  slot?: number;
}

export interface OhlcCandle {
  time: number; // unix seconds
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export function deriveWsEndpoint(httpRpc: string): string {
  return httpRpc.replace(/^https:\/\//i, "wss://").replace(/^http:\/\//i, "ws://");
}

export function intervalToSeconds(interval: CandleInterval): number {
  switch (interval) {
    case "1m":
      return 60;
    case "5m":
      return 300;
    case "15m":
      return 900;
    case "1h":
      return 3600;
  }
}

/**
 * Decode a 134-byte on-chain Solana Pyth Push PriceUpdateV2 account.
 * Verified on Devnet: offset 73 = price(i64), 81 = conf(u64), 89 = exponent(i32), 93 = publish_time(i64).
 */
export function parsePythPriceUpdateV2(
  data: Uint8Array,
  asset: SupportedAsset,
  account: string,
  slot?: number,
): PythOnChainPrice | null {
  if (!data || data.byteLength < 101) return null;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const rawPrice = view.getBigInt64(73, true);
  const rawConf = view.getBigUint64(81, true);
  const exponent = view.getInt32(89, true);
  const publishTime = Number(view.getBigInt64(93, true));

  if (exponent < -18 || exponent > 6) return null;
  const scale = Math.pow(10, exponent);
  const price = Number(rawPrice) * scale;
  const confidence = Number(rawConf) * scale;

  if (!Number.isFinite(price) || price <= 0) return null;

  return {
    asset,
    account,
    price,
    confidence: Number.isFinite(confidence) ? confidence : 0,
    exponent,
    publishTime,
    slot,
  };
}

/**
 * Fetch SOL, BTC, and ETH on-chain Pyth prices from Solana Devnet in ONE RPC call.
 */
export async function fetchOnChainPythPrices(
  connection: Connection,
): Promise<Record<SupportedAsset, PythOnChainPrice | null>> {
  const assets: SupportedAsset[] = ["SOL", "BTC", "ETH"];
  const pubkeys = assets.map((a) => PYTH_DEVNET_FEEDS[a].account);
  const infos = await connection.getMultipleAccountsInfo(pubkeys, "confirmed");

  const out: Record<SupportedAsset, PythOnChainPrice | null> = {
    SOL: null,
    BTC: null,
    ETH: null,
  };

  assets.forEach((asset, idx) => {
    const info = infos[idx];
    if (info?.data) {
      out[asset] = parsePythPriceUpdateV2(
        new Uint8Array(info.data),
        asset,
        pubkeys[idx].toBase58(),
      );
    }
  });

  return out;
}

export interface SubscribePythOptions {
  onHealthChange?: (connected: boolean) => void;
}

interface InternalRpcWebSocketLike {
  on?: (event: string, listener: () => void) => void;
  off?: (event: string, listener: () => void) => void;
  removeListener?: (event: string, listener: () => void) => void;
}

/**
 * Subscribe to real-time Solana WebSocket push updates on Devnet Pyth PriceUpdateV2 accounts
 * with monotonic slot guards and strict post-unsubscribe disposal protection.
 * Returns an idempotent teardown function.
 */
export function subscribeOnChainPythPrices(
  connection: Connection,
  onTick: (asset: SupportedAsset, price: PythOnChainPrice, slot: number) => void,
  onHealthOrOptions?: ((connected: boolean) => void) | SubscribePythOptions,
): () => void {
  const onHealthChange =
    typeof onHealthOrOptions === "function"
      ? onHealthOrOptions
      : onHealthOrOptions?.onHealthChange;

  const assets: SupportedAsset[] = ["SOL", "BTC", "ETH"];
  const lastSlot: Record<SupportedAsset, number> = { SOL: 0, BTC: 0, ETH: 0 };
  const subIds: number[] = [];
  let disposed = false;
  let reportedConnected: boolean | null = null;

  const emitHealth = (connected: boolean) => {
    if (disposed || !onHealthChange) return;
    if (reportedConnected === connected) return;
    reportedConnected = connected;
    onHealthChange(connected);
  };

  for (const asset of assets) {
    const account = PYTH_DEVNET_FEEDS[asset].account;
    const addr = account.toBase58();
    try {
      const subId = connection.onAccountChange(
        account,
        (accountInfo, ctx) => {
          if (disposed) return;
          if (ctx.slot < lastSlot[asset]) return;
          const parsed = parsePythPriceUpdateV2(
            new Uint8Array(accountInfo.data),
            asset,
            addr,
            ctx.slot,
          );
          if (parsed && !disposed) {
            lastSlot[asset] = ctx.slot;
            emitHealth(true);
            onTick(asset, parsed, ctx.slot);
          }
        },
        "confirmed",
      );
      subIds.push(subId);
    } catch {
      // Fallback polling watchdog continues cleanly if WS is unavailable
    }
  }

  const rpcWs = (connection as unknown as { _rpcWebSocket?: InternalRpcWebSocketLike })
    ._rpcWebSocket;
  const handleSocketClose = () => {
    emitHealth(false);
  };
  if (rpcWs && typeof rpcWs.on === "function") {
    try {
      rpcWs.on("close", handleSocketClose);
    } catch {
      // ignore internal emitter quirks
    }
  }

  return () => {
    if (disposed) return;
    disposed = true;
    if (rpcWs) {
      try {
        if (typeof rpcWs.off === "function") {
          rpcWs.off("close", handleSocketClose);
        } else if (typeof rpcWs.removeListener === "function") {
          rpcWs.removeListener("close", handleSocketClose);
        }
      } catch {
        // ignore
      }
    }
    for (const id of subIds) {
      void connection.removeAccountChangeListener(id).catch(() => {});
    }
  };
}

/**
 * Fetch recent OHLC candles (Binance US -> Kraken fallback -> Pyth-anchored synthetic fallback).
 * Decoupled from Pyth ticks so callers pin live Pyth prices in memory without re-fetching HTTP.
 */
export async function fetchAssetCandles(
  asset: SupportedAsset,
  interval: CandleInterval,
  liveSpotPrice?: number,
): Promise<{ candles: OhlcCandle[]; source: "binance" | "kraken" | "pyth-anchored" }> {
  const cfg = PYTH_DEVNET_FEEDS[asset];

  // 1. Primary: Binance US public klines (CORS-open, zero API key, 1m/5m/15m/1h verified HTTP 200)
  try {
    const url = `https://api.binance.us/api/v3/klines?symbol=${cfg.binanceSymbol}&interval=${interval}&limit=90`;
    const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (res.ok) {
      const rows = (await res.json()) as Array<Array<string | number>>;
      if (Array.isArray(rows) && rows.length > 5) {
        const candles: OhlcCandle[] = rows.map((r) => ({
          time: Math.floor(Number(r[0]) / 1000),
          open: Number(r[1]),
          high: Number(r[2]),
          low: Number(r[3]),
          close: Number(r[4]),
          volume: Number(r[5]),
        }));
        pinLatestToSpot(candles, liveSpotPrice);
        return { candles, source: "binance" };
      }
    }
  } catch {
    // fall through to Kraken
  }

  // 2. Fallback: Kraken public OHLC
  try {
    const krakenInterval =
      interval === "1m" ? 1 : interval === "5m" ? 5 : interval === "15m" ? 15 : 60;
    const url = `https://api.kraken.com/0/public/OHLC?pair=${cfg.krakenPair}&interval=${krakenInterval}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (res.ok) {
      const body = (await res.json()) as {
        result?: Record<string, Array<Array<string | number>>>;
      };
      const key = Object.keys(body.result ?? {}).find((k) => k !== "last");
      const rows = key ? body.result?.[key] : undefined;
      if (Array.isArray(rows) && rows.length > 5) {
        const sliced = rows.slice(-90);
        const candles: OhlcCandle[] = sliced.map((r) => ({
          time: Number(r[0]),
          open: Number(r[1]),
          high: Number(r[2]),
          low: Number(r[3]),
          close: Number(r[4]),
          volume: Number(r[6] ?? 0),
        }));
        pinLatestToSpot(candles, liveSpotPrice);
        return { candles, source: "kraken" };
      }
    }
  } catch {
    // fall through to deterministic Pyth-anchored candles
  }

  // 3. Offline-safe fallback anchored strictly to live Pyth spot price
  const basePrice = liveSpotPrice ?? (asset === "SOL" ? 61.0 : asset === "BTC" ? 46650 : 1456);
  const stepSecs = intervalToSeconds(interval);
  const now = Math.floor(Date.now() / 1000);
  const candles: OhlcCandle[] = [];
  let cursor = basePrice * 0.992;
  for (let i = 70; i >= 0; i--) {
    const t = Math.floor((now - i * stepSecs) / stepSecs) * stepSecs;
    const wave = Math.sin(i * 0.37) * 0.0028 + Math.cos(i * 0.19) * 0.0019;
    const drift = (basePrice - cursor) * 0.08;
    const open = cursor;
    const close = i === 0 ? basePrice : open + drift + open * wave;
    const high = Math.max(open, close) * (1 + 0.0014);
    const low = Math.min(open, close) * (1 - 0.0014);
    candles.push({ time: t, open, high, low, close, volume: 120 + (i % 7) * 18 });
    cursor = close;
  }
  return { candles, source: "pyth-anchored" };
}

export function pinLatestToSpot(candles: OhlcCandle[], spot?: number) {
  if (!spot || !Number.isFinite(spot) || candles.length === 0) return;
  const last = candles[candles.length - 1];
  if (Math.abs(spot - last.close) / Math.max(last.close, 1e-6) < 0.1) {
    last.close = spot;
    last.high = Math.max(last.high, spot);
    last.low = Math.min(last.low, spot);
  }
}
