import { metric } from "@vercel/functions";

const PUBLIC_DEVNET_HTTP = "https://api.devnet.solana.com";
const ORBITFLARE_DEVNET_HTTP = "https://devnet.rpc.orbitflare.com/";
const HELIUS_DEVNET_HTTP = "https://devnet.helius-rpc.com/";
const HELIUS_ENHANCED_REST_BASE = "https://api-devnet.helius-rpc.com";
const MAX_BODY_BYTES = 262_144;

const ALLOWED_RPC_METHODS = new Set<string>([
  "getSlot",
  "getBlockHeight",
  "getBlockTime",
  "getHealth",
  "getVersion",
  "getEpochInfo",
  "getLatestBlockhash",
  "getRecentBlockhash",
  "isBlockhashValid",
  "getFeeForMessage",
  "getRecentPrioritizationFees",
  "getAccountInfo",
  "getMultipleAccounts",
  "getProgramAccounts",
  "getBalance",
  "getMinimumBalanceForRentExemption",
  "getTokenAccountBalance",
  "getTokenAccountsByOwner",
  "getTokenSupply",
  "getSignaturesForAddress",
  "getSignatureStatuses",
  "getTransaction",
  "simulateTransaction",
  "sendTransaction",
  "requestAirdrop",
]);

const BASE58_PUBKEY_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

function scrubText(raw: string): string {
  return raw
    .replace(/([?&](?:api_key|api-key|apikey|token|key)=)([^&#\s"']+)/gi, "$1[REDACTED]")
    .replace(/\bORBIT-[A-Za-z0-9]{4,}(?:-[A-Za-z0-9]{3,})+\b/g, "ORBIT-[REDACTED]");
}

interface UpstreamTarget {
  id: "orbitflare" | "helius" | "public";
  url: string;
  headers: Record<string, string>;
}

function buildUpstreamChain(preferred: "orbitflare" | "helius"): UpstreamTarget[] {
  const heliusKey = (process.env.HELIUS_API_KEY || process.env.VITE_HELIUS_API_KEY || "").trim();
  const orbitKey = (
    process.env.ORBITFLARE_API_KEY ||
    process.env.VITE_ORBITFLARE_API_KEY ||
    ""
  ).trim();

  const orbitTarget: UpstreamTarget | null = orbitKey
    ? {
        id: "orbitflare",
        url: ORBITFLARE_DEVNET_HTTP,
        headers: {
          "content-type": "application/json",
          "x-api-key": orbitKey,
        },
      }
    : null;

  const heliusTarget: UpstreamTarget | null = heliusKey
    ? {
        id: "helius",
        url: `${HELIUS_DEVNET_HTTP}?api-key=${encodeURIComponent(heliusKey)}`,
        headers: {
          "content-type": "application/json",
        },
      }
    : null;

  const publicTarget: UpstreamTarget = {
    id: "public",
    url: PUBLIC_DEVNET_HTTP,
    headers: {
      "content-type": "application/json",
    },
  };

  const ordered: UpstreamTarget[] = [];
  if (preferred === "orbitflare") {
    if (orbitTarget) ordered.push(orbitTarget);
    if (heliusTarget) ordered.push(heliusTarget);
  } else {
    if (heliusTarget) ordered.push(heliusTarget);
    if (orbitTarget) ordered.push(orbitTarget);
  }
  ordered.push(publicTarget);
  return ordered;
}

export async function OPTIONS(): Promise<Response> {
  return new Response(null, {
    status: 204,
    headers: {
      "access-control-allow-methods": "GET, POST, OPTIONS",
      "access-control-allow-headers": "content-type",
      "cache-control": "public, max-age=86400",
    },
  });
}

export async function GET(request: Request): Promise<Response> {
  const startedAt = performance.now();
  const url = new URL(request.url);
  const enhanced = url.searchParams.get("enhanced");

  if (enhanced === "transactions") {
    const address = (url.searchParams.get("address") || "").trim();
    if (!BASE58_PUBKEY_RE.test(address)) {
      return Response.json({ error: "Invalid Solana address" }, { status: 400 });
    }
    const heliusKey = (process.env.HELIUS_API_KEY || process.env.VITE_HELIUS_API_KEY || "").trim();
    if (!heliusKey) {
      return Response.json([], {
        status: 200,
        headers: { "cache-control": "public, s-maxage=4, stale-while-revalidate=12" },
      });
    }

    const rawLimit = Number(url.searchParams.get("limit") || "24");
    const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(50, Math.round(rawLimit))) : 24;
    const beforeSig = (url.searchParams.get("before-signature") || "").trim();
    const qs = new URLSearchParams({
      "api-key": heliusKey,
      limit: String(limit),
    });
    if (beforeSig && /^[1-9A-HJ-NP-Za-km-z]{64,96}$/.test(beforeSig)) {
      qs.set("before-signature", beforeSig);
    }

    try {
      const upstream = await fetch(
        `${HELIUS_ENHANCED_REST_BASE}/v0/addresses/${address}/transactions?${qs.toString()}`,
        { signal: AbortSignal.timeout(6_000) },
      );
      const bodyText = await upstream.text();
      const outcome = upstream.ok ? "success" : "upstream_error";
      metric("rpc.enhanced_tape_calls", 1, { outcome });
      metric("rpc.enhanced_tape_duration_ms", Math.round(performance.now() - startedAt), {
        outcome,
      });

      if (!upstream.ok) {
        console.error("[api/rpc] Helius enhanced tape upstream status:", upstream.status);
        return Response.json([], { status: 200 });
      }

      return new Response(bodyText, {
        status: 200,
        headers: {
          "content-type": "application/json; charset=utf-8",
          "cache-control": "public, s-maxage=4, stale-while-revalidate=12",
        },
      });
    } catch (err) {
      const msg = err instanceof Error ? scrubText(err.message) : "enhanced_fetch_failed";
      console.error("[api/rpc] Helius enhanced tape error:", msg);
      metric("rpc.enhanced_tape_calls", 1, { outcome: "error" });
      return Response.json([], { status: 200 });
    }
  }

  return Response.json(
    {
      status: "ok",
      runtime: "vercel-fluid-nodejs",
      providers: {
        orbitflare: Boolean(
          (process.env.ORBITFLARE_API_KEY || process.env.VITE_ORBITFLARE_API_KEY || "").trim(),
        ),
        helius: Boolean(
          (process.env.HELIUS_API_KEY || process.env.VITE_HELIUS_API_KEY || "").trim(),
        ),
      },
    },
    {
      status: 200,
      headers: {
        "cache-control": "public, s-maxage=15, stale-while-revalidate=60",
      },
    },
  );
}

export async function POST(request: Request): Promise<Response> {
  const startedAt = performance.now();
  const url = new URL(request.url);
  const preferred: "orbitflare" | "helius" =
    url.searchParams.get("provider") === "orbitflare" ? "orbitflare" : "helius";

  let rawBody = "";
  try {
    rawBody = await request.text();
  } catch {
    return Response.json({ error: "Invalid request body" }, { status: 400 });
  }

  if (!rawBody || rawBody.length > MAX_BODY_BYTES) {
    return Response.json({ error: "RPC payload empty or exceeds 256KB limit" }, { status: 413 });
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    return Response.json({ error: "Invalid JSON-RPC payload" }, { status: 400 });
  }

  const items = Array.isArray(parsed) ? parsed : [parsed];
  if (items.length === 0 || items.length > 50) {
    return Response.json({ error: "JSON-RPC batch size out of bounds" }, { status: 400 });
  }

  for (const item of items) {
    if (!item || typeof item !== "object") {
      return Response.json({ error: "Malformed JSON-RPC envelope" }, { status: 400 });
    }
    const method = (item as { method?: unknown }).method;
    if (typeof method !== "string" || !ALLOWED_RPC_METHODS.has(method)) {
      return Response.json({ error: `Disallowed RPC method` }, { status: 403 });
    }
  }

  const chain = buildUpstreamChain(preferred);
  let lastStatus = 502;
  let lastBody = JSON.stringify({
    jsonrpc: "2.0",
    id: null,
    error: { code: -32603, message: "All Solana Devnet RPC upstreams unavailable" },
  });

  for (const target of chain) {
    try {
      const res = await fetch(target.url, {
        method: "POST",
        headers: target.headers,
        body: rawBody,
        signal: AbortSignal.timeout(7_500),
      });

      const text = await res.text();
      if (res.status === 429 || res.status >= 500) {
        lastStatus = res.status;
        lastBody = scrubText(text);
        console.error(`[api/rpc] Upstream ${target.id} HTTP ${res.status}; failing over`);
        continue;
      }

      const durationMs = Math.round(performance.now() - startedAt);
      metric("rpc.proxy_calls", 1, { provider: target.id, outcome: "success" });
      metric("rpc.proxy_duration_ms", durationMs, { provider: target.id, outcome: "success" });

      return new Response(scrubText(text), {
        status: res.status,
        headers: {
          "content-type": "application/json; charset=utf-8",
          "cache-control": "no-store",
          "x-contour-rpc-provider": target.id,
        },
      });
    } catch (err) {
      const msg = err instanceof Error ? scrubText(err.message) : "upstream_network_error";
      console.error(`[api/rpc] Upstream ${target.id} exception:`, msg);
    }
  }

  const durationMs = Math.round(performance.now() - startedAt);
  metric("rpc.proxy_calls", 1, { provider: preferred, outcome: "error" });
  metric("rpc.proxy_duration_ms", durationMs, { provider: preferred, outcome: "error" });

  return new Response(lastBody, {
    status: lastStatus,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}
