import type { Connection } from "@solana/web3.js";
import { PYTH_DEVNET_FEEDS, type SupportedAsset } from "./constants";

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

/**
 * Decode a 134-byte on-chain Solana Pyth Push PriceUpdateV2 account.
 * Verified on Devnet: offset 73 = price(i64), 81 = conf(u64), 89 = exponent(i32), 93 = publish_time(i64).
 */
export function parsePythPriceUpdateV2(
  data: Uint8Array,
  asset: SupportedAsset,
  account: string,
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

/**
 * Fetch recent OHLC candles (Binance US -> Kraken fallback -> Pyth-anchored synthetic fallback)
 * and pin the latest candle close to the authoritative on-chain Pyth spot price.
 */
export async function fetchAssetCandles(
  asset: SupportedAsset,
  interval: "1m" | "5m" | "15m",
  liveSpotPrice?: number,
): Promise<{ candles: OhlcCandle[]; source: "binance" | "kraken" | "pyth-anchored" }> {
  const cfg = PYTH_DEVNET_FEEDS[asset];

  // 1. Primary: Binance US public klines (CORS-open, zero API key)
  try {
    const url = `https://api.binance.us/api/v3/klines?symbol=${cfg.binanceSymbol}&interval=${interval}&limit=72`;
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
    const krakenInterval = interval === "1m" ? 1 : interval === "5m" ? 5 : 15;
    const url = `https://api.kraken.com/0/public/OHLC?pair=${cfg.krakenPair}&interval=${krakenInterval}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (res.ok) {
      const body = (await res.json()) as {
        result?: Record<string, Array<Array<string | number>>>;
      };
      const key = Object.keys(body.result ?? {}).find((k) => k !== "last");
      const rows = key ? body.result?.[key] : undefined;
      if (Array.isArray(rows) && rows.length > 5) {
        const sliced = rows.slice(-72);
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
  const basePrice = liveSpotPrice ?? (asset === "SOL" ? 61.5 : asset === "BTC" ? 47000 : 1460);
  const stepSecs = interval === "1m" ? 60 : interval === "5m" ? 300 : 900;
  const now = Math.floor(Date.now() / 1000);
  const candles: OhlcCandle[] = [];
  let cursor = basePrice * 0.992;
  for (let i = 60; i >= 0; i--) {
    const t = now - i * stepSecs;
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

function pinLatestToSpot(candles: OhlcCandle[], spot?: number) {
  if (!spot || !Number.isFinite(spot) || candles.length === 0) return;
  const last = candles[candles.length - 1];
  // Only pin if live Pyth price is reasonably near CEX close (within 10%)
  if (Math.abs(spot - last.close) / Math.max(last.close, 1e-6) < 0.1) {
    last.close = spot;
    last.high = Math.max(last.high, spot);
    last.low = Math.min(last.low, spot);
  }
}
