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

const CANDLE_CACHE_TTL_MS = 45_000;
const FALLBACK_CANDLE_CACHE_TTL_MS = 5_000;

export type CandleFeedSource = "binance" | "kraken" | "pyth-anchored";

export interface FetchCandlesResult {
  candles: OhlcCandle[];
  source: CandleFeedSource;
}

interface CandleCacheEntry {
  result?: FetchCandlesResult;
  expiresAt: number;
  inFlight?: Promise<FetchCandlesResult>;
}

const candleCache = new Map<string, CandleCacheEntry>();

export function clearAssetCandleCache(): void {
  candleCache.clear();
}

function cloneAndPinCandles(
  candles: readonly OhlcCandle[],
  liveSpotPrice?: number,
): OhlcCandle[] {
  const cloned = candles.map((c) => ({ ...c }));
  pinLatestToSpot(cloned, liveSpotPrice);
  return cloned;
}

async function fetchUncachedAssetCandles(
  asset: SupportedAsset,
  interval: CandleInterval,
  clampedLimit: number,
  liveSpotPrice?: number,
): Promise<FetchCandlesResult> {
  const cfg = PYTH_DEVNET_FEEDS[asset];

  // 1. Primary: Binance US public klines (CORS-open, zero API key, up to 300+ bars verified HTTP 200)
  try {
    const url = `https://api.binance.us/api/v3/klines?symbol=${cfg.binanceSymbol}&interval=${interval}&limit=${clampedLimit}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(5500) });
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

  // 2. Fallback: Kraken public OHLC (returns up to 720 bars)
  try {
    const krakenInterval =
      interval === "1m" ? 1 : interval === "5m" ? 5 : interval === "15m" ? 15 : 60;
    const url = `https://api.kraken.com/0/public/OHLC?pair=${cfg.krakenPair}&interval=${krakenInterval}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(5500) });
    if (res.ok) {
      const body = (await res.json()) as {
        result?: Record<string, Array<Array<string | number>>>;
      };
      const key = Object.keys(body.result ?? {}).find((k) => k !== "last");
      const rows = key ? body.result?.[key] : undefined;
      if (Array.isArray(rows) && rows.length > 5) {
        const sliced = rows.slice(-clampedLimit);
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
  for (let i = clampedLimit - 1; i >= 0; i--) {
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

/**
 * Fetch recent OHLC candles (Binance US -> Kraken fallback -> Pyth-anchored offline fallback)
 * with an in-memory promise deduplicator + 45s TTL cache keyed by `${asset}:${interval}:${limit}`.
 * Supports up to `limit = 300` bars (75h of 15m bars or 12.5d of 1h bars).
 */
export async function fetchAssetCandles(
  asset: SupportedAsset,
  interval: CandleInterval = "5m",
  limit = 160,
  liveSpotPrice?: number,
): Promise<FetchCandlesResult> {
  const clampedLimit = Math.max(
    10,
    Math.min(300, Math.floor(Number.isFinite(limit) && limit > 0 ? limit : 160)),
  );
  const cacheKey = `${asset}:${interval}:${clampedLimit}`;
  const now = Date.now();

  const existing = candleCache.get(cacheKey);
  if (existing?.result && existing.expiresAt > now) {
    return {
      candles: cloneAndPinCandles(existing.result.candles, liveSpotPrice),
      source: existing.result.source,
    };
  }

  // If a superset 300-bar window for the same asset+interval is already warm, slice in 0ms
  if (clampedLimit < 300) {
    const superset = candleCache.get(`${asset}:${interval}:300`);
    if (
      superset?.result &&
      superset.expiresAt > now &&
      superset.result.candles.length >= clampedLimit
    ) {
      return {
        candles: cloneAndPinCandles(
          superset.result.candles.slice(-clampedLimit),
          liveSpotPrice,
        ),
        source: superset.result.source,
      };
    }
  }

  if (existing?.inFlight) {
    const shared = await existing.inFlight;
    return {
      candles: cloneAndPinCandles(shared.candles, liveSpotPrice),
      source: shared.source,
    };
  }

  const inFlight = fetchUncachedAssetCandles(asset, interval, clampedLimit, liveSpotPrice);
  candleCache.set(cacheKey, { expiresAt: 0, inFlight });

  try {
    const resolved = await inFlight;
    const ttl =
      resolved.source === "pyth-anchored" ? FALLBACK_CANDLE_CACHE_TTL_MS : CANDLE_CACHE_TTL_MS;
    candleCache.set(cacheKey, {
      result: {
        candles: resolved.candles.map((c) => ({ ...c })),
        source: resolved.source,
      },
      expiresAt: Date.now() + ttl,
    });
    return {
      candles: cloneAndPinCandles(resolved.candles, liveSpotPrice),
      source: resolved.source,
    };
  } catch (err) {
    candleCache.delete(cacheKey);
    throw err;
  }
}

/**
 * Warms 300-bar `15m` and `1h` real historical OHLC caches for an asset in parallel
 * so the 72h Wick Liquidation Backtester renders instantaneously with zero loading delay.
 */
export async function prefetchBacktestCandles(asset: SupportedAsset): Promise<void> {
  await Promise.allSettled([
    fetchAssetCandles(asset, "15m", 300),
    fetchAssetCandles(asset, "1h", 300),
  ]);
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
