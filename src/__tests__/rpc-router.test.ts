import { describe, expect, it, vi, beforeEach } from "vitest";
import { PublicKey, type Connection, type FetchFn } from "@solana/web3.js";
import bs58 from "bs58";
import {
  clearPriorityFeeCache,
  computeClampedPriorityFeeFromSamples,
  createHedgedRpcRouter,
  decodeEnhancedPmAmmTransactions,
  estimatePriorityFeeMicroLamports,
  redactRpcSecrets,
  RPC_OVERRIDES_STORAGE_KEY,
  VIRTUAL_HEDGED_ENDPOINT,
  type HeliusEnhancedTransaction,
} from "../lib/rpc-router";
import { PYTH_DEVNET_FEEDS, sanitizePublicRpcUrl } from "../lib/constants";
import { subscribeOnChainPythPrices } from "../lib/pyth-onchain";

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
  };
}

function encodeSplCpi(tag: number, amountRaw: bigint): string {
  const buf = new Uint8Array(9);
  buf[0] = tag;
  new DataView(buf.buffer).setBigUint64(1, amountRaw, true);
  return bs58.encode(buf);
}

function encodeAnchorSwapIx(
  directionIdx: number,
  amountInRaw: bigint,
  minOutRaw: bigint,
): string {
  const disc = [248, 198, 158, 145, 225, 117, 135, 200];
  const buf = new Uint8Array(25);
  buf.set(disc, 0);
  buf[8] = directionIdx;
  const view = new DataView(buf.buffer);
  view.setBigUint64(9, amountInRaw, true);
  view.setBigUint64(17, minOutRaw, true);
  return bs58.encode(buf);
}

describe("redactRpcSecrets & credential isolation", () => {
  it("redacts query-string keys, license keys, and registered runtime secrets from URLs and errors", () => {
    const synthHelius = "SYNTH_HELIUS_SECRET_987654321";
    const synthOrbit = "ORBIT-TESTXX-112233-445566";

    const rawError = `Request failed for https://devnet.helius-rpc.com/?api-key=${synthHelius} and https://devnet.rpc.orbitflare.com?api_key=${synthOrbit} (header token=${synthHelius})`;
    const scrubbed = redactRpcSecrets(rawError, [synthHelius, synthOrbit]);

    expect(scrubbed).not.toContain(synthHelius);
    expect(scrubbed).not.toContain("112233");
    expect(scrubbed).not.toContain("445566");
    expect(scrubbed).toContain("••••");
  });

  it("keeps env keys strictly out of localStorage and RpcRouterSnapshot while reporting keySource", async () => {
    const storage = createMemoryStorage();
    const envOrbit = "SYNTH_ENV_ORBIT_KEY_ALPHA";
    const envHelius = "SYNTH_ENV_HELIUS_KEY_BETA";

    const mockFetch: FetchFn = vi.fn(async () => {
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: 530_524_200 }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    });

    const router = createHedgedRpcRouter({
      envOrbitflareKey: envOrbit,
      envHeliusKey: envHelius,
      fetchImpl: mockFetch,
      storage,
    });

    const snap = await router.probeAllProviders();
    const serializedSnap = JSON.stringify(snap);

    expect(serializedSnap).not.toContain(envOrbit);
    expect(serializedSnap).not.toContain(envHelius);
    expect(snap.providers.orbitflare.keySource).toBe("env");
    expect(snap.providers.helius.keySource).toBe("env");
    expect(snap.providers.public.keySource).toBe("none");
    expect(storage.getItem(RPC_OVERRIDES_STORAGE_KEY)).toBeNull();

    // Apply user override for Helius only; env OrbitFlare must still NOT be written to storage
    const userOverrideHelius = "USER_RUNTIME_HELIUS_OVERRIDE_777";
    const updated = await router.setRuntimeOverrides({
      heliusApiKey: userOverrideHelius,
      preferredProvider: "helius",
    });

    const storedRaw = storage.getItem(RPC_OVERRIDES_STORAGE_KEY) ?? "";
    expect(storedRaw).toContain(userOverrideHelius);
    expect(storedRaw).not.toContain(envOrbit);
    expect(storedRaw).not.toContain(envHelius);
    expect(JSON.stringify(updated)).not.toContain(userOverrideHelius);
    expect(updated.providers.helius.keySource).toBe("override");
    expect(updated.providers.orbitflare.keySource).toBe("env");
  });

  it("trims and validates VITE_SOLANA_RPC_URL candidates via sanitizePublicRpcUrl", () => {
    expect(sanitizePublicRpcUrl("  https://my-rpc.example.com/v1 \n")).toBe(
      "https://my-rpc.example.com/v1",
    );
    expect(sanitizePublicRpcUrl("   \n")).toBeNull();
    expect(sanitizePublicRpcUrl("wss://bad-scheme.example.com")).toBeNull();
    expect(
      sanitizePublicRpcUrl("https://devnet.helius-rpc.com/?api-key=DO_NOT_LEAK_ME"),
    ).toBe("https://api.devnet.solana.com");
  });
});

describe("Anchor pm-AMM discriminator + inner SPL Token CPI decoding", () => {
  const PROGRAM_ID = "GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y";
  const TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";

  it("decodes live Devnet yesToUsdc swap bytes + inner SPL Burn/Transfer CPIs accurately", () => {
    const liveDevnetTx: HeliusEnhancedTransaction = {
      signature:
        "2DZsQUwSPFkyZKo9fnAv7qTBSUqEkML91QcVkvw5kMBbrLdZyEjh7tnDeFZdL3LczPcoSwGAKKoL2G9AnG6H1EDT",
      slot: 530524123,
      timestamp: 1796661340,
      feePayer: "DenDv9473DimiQojN8WMc86QiBDXsKPMj7p9Mu9Xmmny",
      transactionError: null,
      instructions: [
        {
          accounts: [
            "DenDv9473DimiQojN8WMc86QiBDXsKPMj7p9Mu9Xmmny", // [0] signer
            "Earj3ksEXidnoehR3mNQwXGpUfCgJdanZznt3uhJHjJ8", // [1] market
            "3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ", // [2] collateralMint (mUSDC)
            "EPXVz7wsE8eJmdtSeovtF52jkzTiPJdf2a4Jq9FeyJ1k", // [3] yesMint
            "7tjABxDkNYzQzWuzdEnUACuB72ht9nVyHES9ayNfRLKk", // [4] noMint
            "7HugQeJJywrAuEpMMuPgBfqKnaFEkB3G56PdGufjC9sd", // [5] vault
            "6rPLdKJbs6fe871Xiu6xXPrB9ZQ84XjiKcYk5YgwPE4A", // [6] userCollateral
            "JBMYxouZzpTt6ABwfQJZ8pJg55DibBR1nenYQu3yf73p", // [7] userYes
            "7DN5pmizHzHqa5ndBAQJGdQUpfMLcRduFXrEXGV52sZm", // [8] userNo
            "8b3zL2mXyVC33xuobCRcDhSGxzFHm61HJvZWDEyYm7Dp", // [9] daoUsdc
            "6rPLdKJbs6fe871Xiu6xXPrB9ZQ84XjiKcYk5YgwPE4A", // [10] creatorUsdc
            TOKEN_PROGRAM,
          ],
          data: "2j6vnwYDURn91NJFPovGhPAssGa9xPfrExo",
          programId: PROGRAM_ID,
          innerInstructions: [
            {
              accounts: [
                "JBMYxouZzpTt6ABwfQJZ8pJg55DibBR1nenYQu3yf73p",
                "EPXVz7wsE8eJmdtSeovtF52jkzTiPJdf2a4Jq9FeyJ1k",
                "DenDv9473DimiQojN8WMc86QiBDXsKPMj7p9Mu9Xmmny",
              ],
              data: "7PRUCznZ5vPH", // Burn 26,516,390
              programId: TOKEN_PROGRAM,
            },
            {
              accounts: [
                "7HugQeJJywrAuEpMMuPgBfqKnaFEkB3G56PdGufjC9sd",
                "6rPLdKJbs6fe871Xiu6xXPrB9ZQ84XjiKcYk5YgwPE4A",
                "Earj3ksEXidnoehR3mNQwXGpUfCgJdanZznt3uhJHjJ8",
              ],
              data: "3XKFgoB7PCVD", // Transfer 19,776,106 to userCollateral
              programId: TOKEN_PROGRAM,
            },
            {
              accounts: [
                "7HugQeJJywrAuEpMMuPgBfqKnaFEkB3G56PdGufjC9sd",
                "8b3zL2mXyVC33xuobCRcDhSGxzFHm61HJvZWDEyYm7Dp",
                "Earj3ksEXidnoehR3mNQwXGpUfCgJdanZznt3uhJHjJ8",
              ],
              data: "3SWiU312RtmD", // Transfer 199,758 fee to daoUsdc
              programId: TOKEN_PROGRAM,
            },
          ],
        },
      ],
    };

    const items = decodeEnhancedPmAmmTransactions([liveDevnetTx]);
    expect(items).toHaveLength(1);
    const entry = items[0];
    expect(entry.kind).toBe("swap");
    expect(entry.direction).toBe("yesToUsdc");
    expect(entry.side).toBe("yes");
    expect(entry.collateralSymbol).toBe("mUSDC");
    expect(entry.amountIn).toBeCloseTo(26.51639, 6);
    expect(entry.amountOut).toBeCloseTo(19.776106, 6);
    expect(entry.amountUsdc).toBeCloseTo(19.776106, 6);
    expect(entry.feeUsdc).toBeCloseTo(0.199758, 6);
    expect(entry.isAtomicBundle).toBe(false);
  });

  it("decodes 2-leg atomic CONTOUR bundles and filters out accrue keeper cranks", () => {
    const accrueBytes = new Uint8Array([23, 76, 128, 149, 229, 247, 72, 228]);
    const seededSolCrashPda = "4ULXQ9Mg58TNanZnvvkyQtTHGcyi6diLw8pK8v3WiTqJ";
    const seededSolSurgePda = "DzqxeDP6nDtMGfQ9UKtVKjQR659oa9bc4TAZFnuV6tUv";
    const cusdcMint = "Dcxozy5tAVd1assBCfunBdQba9HaxYLVy1oxBasfpFp7";

    const crankTx: HeliusEnhancedTransaction = {
      signature: "CRANK_SIG_111",
      slot: 530524200,
      timestamp: 1796661400,
      feePayer: "Keeper1111111111111111111111111111111111111",
      instructions: [
        {
          programId: PROGRAM_ID,
          accounts: [seededSolCrashPda],
          data: bs58.encode(accrueBytes),
          innerInstructions: [],
        },
      ],
    };

    const bundleTx: HeliusEnhancedTransaction = {
      signature: "ATOMIC_STRADDLE_SIG_222",
      slot: 530524205,
      timestamp: 1796661405,
      feePayer: "Trader1111111111111111111111111111111111111",
      instructions: [
        {
          programId: PROGRAM_ID,
          accounts: [
            "Trader1111111111111111111111111111111111111",
            seededSolCrashPda,
            cusdcMint,
            "YesMint1",
            "NoMint1",
            "Vault1",
            "UserCusdc",
            "UserYes1",
            "UserNo1",
            "DaoCusdc",
            "CreatorCusdc",
            TOKEN_PROGRAM,
          ],
          data: encodeAnchorSwapIx(0, 12_500_000n, 38_000_000n), // usdcToYes
          innerInstructions: [
            {
              programId: TOKEN_PROGRAM,
              accounts: ["YesMint1", "UserYes1"],
              data: encodeSplCpi(7, 41_250_000n), // MintTo 41.25 YES
            },
            {
              programId: TOKEN_PROGRAM,
              accounts: ["UserCusdc", "DaoCusdc", "Trader1111111111111111111111111111111111111"],
              data: encodeSplCpi(3, 125_000n),
            },
            {
              programId: TOKEN_PROGRAM,
              accounts: [
                "UserCusdc",
                "CreatorCusdc",
                "Trader1111111111111111111111111111111111111",
              ],
              data: encodeSplCpi(3, 125_000n),
            },
          ],
        },
        {
          programId: PROGRAM_ID,
          accounts: [
            "Trader1111111111111111111111111111111111111",
            seededSolSurgePda,
            cusdcMint,
            "YesMint2",
            "NoMint2",
            "Vault2",
            "UserCusdc",
            "UserYes2",
            "UserNo2",
            "DaoCusdc",
            "CreatorCusdc",
            TOKEN_PROGRAM,
          ],
          data: encodeAnchorSwapIx(0, 12_500_000n, 35_000_000n), // usdcToYes
          innerInstructions: [
            {
              programId: TOKEN_PROGRAM,
              accounts: ["YesMint2", "UserYes2"],
              data: encodeSplCpi(7, 39_500_000n), // MintTo 39.50 YES
            },
          ],
        },
      ],
    };

    const decoded = decodeEnhancedPmAmmTransactions([crankTx, bundleTx]);
    expect(decoded).toHaveLength(2);
    expect(decoded[0].isAtomicBundle).toBe(true);
    expect(decoded[0].bundleLegCount).toBe(2);
    expect(decoded[0].bundleLegIndex).toBe(0);
    expect(decoded[0].asset).toBe("SOL");
    expect(decoded[0].collateralSymbol).toBe("cUSDC");
    expect(decoded[0].amountIn).toBe(12.5);
    expect(decoded[0].amountOut).toBe(41.25);
    expect(decoded[0].feeUsdc).toBe(0.25);
    expect(decoded[1].bundleLegIndex).toBe(1);
    expect(decoded[1].amountOut).toBe(39.5);
  });
});

describe("Dynamic priority fee estimation & clamping", () => {
  beforeEach(() => {
    clearPriorityFeeCache();
  });

  it("clamps 0-fee Devnet baseline up to 1,000 micro-lamports/CU and extreme spikes down to 250,000", () => {
    const zeroSamples = Array.from({ length: 80 }, (_, i) => ({
      slot: 530_000_000 + i,
      prioritizationFee: 0,
    }));
    const baseline = computeClampedPriorityFeeFromSamples(zeroSamples, "high");
    expect(baseline.microLamports).toBe(1_000);

    const spikeSamples = Array.from({ length: 20 }, (_, i) => ({
      slot: 530_000_100 + i,
      prioritizationFee: 900_000,
    }));
    const capped = computeClampedPriorityFeeFromSamples(spikeSamples, "turbo");
    expect(capped.microLamports).toBe(250_000);

    const moderateSamples = [
      { slot: 1, prioritizationFee: 0 },
      { slot: 2, prioritizationFee: 4_000 },
      { slot: 3, prioritizationFee: 6_000 },
      { slot: 4, prioritizationFee: 8_000 },
      { slot: 5, prioritizationFee: 10_000 },
    ];
    const highEst = computeClampedPriorityFeeFromSamples(moderateSamples, "high");
    // p75 of [4000, 6000, 8000, 10000] = 8000; 8000 * 1.15 = 9200
    expect(highEst.microLamports).toBe(9_200);
  });

  it("caches getRecentPrioritizationFees within the 4s window", async () => {
    const getRecentPrioritizationFees = vi.fn(async () => [
      { slot: 10, prioritizationFee: 5_000 },
      { slot: 11, prioritizationFee: 5_000 },
      { slot: 12, prioritizationFee: 5_000 },
      { slot: 13, prioritizationFee: 5_000 },
    ]);
    const mockConn = { getRecentPrioritizationFees } as unknown as Pick<
      Connection,
      "getRecentPrioritizationFees"
    >;
    const mkt = new PublicKey("4ULXQ9Mg58TNanZnvvkyQtTHGcyi6diLw8pK8v3WiTqJ");

    const first = await estimatePriorityFeeMicroLamports(mockConn, [mkt], "high");
    const second = await estimatePriorityFeeMicroLamports(mockConn, [mkt], "high");

    expect(first).toBe(5_750);
    expect(second).toBe(5_750);
    expect(getRecentPrioritizationFees).toHaveBeenCalledTimes(1);
  });
});

describe("Hedged RPC failover & simultaneous dual-broadcast", () => {
  it("fails over immediately to Helius when OrbitFlare returns HTTP 429 and scrubs errors", async () => {
    const storage = createMemoryStorage();
    const synthOrbit = "ORBIT-FAILOV-999888-777666";
    const synthHelius = "SYNTH_HELIUS_BACKUP_KEY_321";

    const calls: string[] = [];
    const mockFetch: FetchFn = vi.fn(async (input) => {
      const url = String(input);
      calls.push(url);
      if (url.includes("orbitflare.com")) {
        return new Response("Too Many Requests for " + synthOrbit, { status: 429 });
      }
      return new Response(
        JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          result: { context: { slot: 530_525_000 }, value: 2500000000 },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    });

    const router = createHedgedRpcRouter({
      envOrbitflareKey: synthOrbit,
      envHeliusKey: synthHelius,
      fetchImpl: mockFetch,
      storage,
    });

    const res = await router.hedgedFetch(VIRTUAL_HEDGED_ENDPOINT, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "getBalance",
        params: ["HqaBodJpCgBEAUAZngpsZiBHfa3q5ZfXfL5HypdHmMfR"],
      }),
    });

    const body = (await res.json()) as { result: { value: number } };
    expect(body.result.value).toBe(2500000000);
    expect(calls.some((u) => u.includes("orbitflare.com"))).toBe(true);
    expect(calls.some((u) => u.includes("helius-rpc.com"))).toBe(true);

    const snap = router.getSnapshot();
    expect(snap.providers.orbitflare.health).toBe("rate_limited");
    expect(snap.providers.helius.health).toBe("healthy");
    expect(snap.activePrimaryId).toBe("helius");
    expect(JSON.stringify(snap)).not.toContain(synthOrbit);
    expect(JSON.stringify(snap)).not.toContain(synthHelius);
  });

  it("hedges stalled primary reads after hedgeDelayMs and dual-broadcasts sendRawTransaction", async () => {
    const storage = createMemoryStorage();
    const broadcastHits: string[] = [];

    const mockFetch: FetchFn = vi.fn(async (input, init) => {
      const url = String(input);
      const payload = JSON.parse(String(init?.body ?? "{}")) as { method?: string };

      if (payload.method === "sendRawTransaction") {
        broadcastHits.push(url);
        return new Response(
          JSON.stringify({ jsonrpc: "2.0", id: 1, result: "5DualBroadcastSig111" }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }

      if (url.includes("orbitflare.com")) {
        // Simulate slow primary stalling past hedgeDelayMs until aborted
        await new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new Error("Aborted")), {
            once: true,
          });
        });
      }

      return new Response(
        JSON.stringify({ jsonrpc: "2.0", id: 1, result: 530_526_111 }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    });

    const router = createHedgedRpcRouter({
      envOrbitflareKey: "ORBIT-HEDGE1-111111-222222",
      envHeliusKey: "SYNTH_HELIUS_HEDGE_KEY_222",
      fetchImpl: mockFetch,
      storage,
    });

    // 1. Stalled primary read seamlessly resolves via hedged Helius leg
    const slotRes = await router.hedgedFetch(VIRTUAL_HEDGED_ENDPOINT, {
      method: "POST",
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getSlot", params: [] }),
    });
    const slotJson = (await slotRes.json()) as { result: number };
    expect(slotJson.result).toBe(530_526_111);

    // 2. sendRawTransaction fans out simultaneously across both healthy providers
    const sendRes = await router.hedgedFetch(VIRTUAL_HEDGED_ENDPOINT, {
      method: "POST",
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 2,
        method: "sendRawTransaction",
        params: ["AQ=="],
      }),
    });
    const sendJson = (await sendRes.json()) as { result: string };
    expect(sendJson.result).toBe("5DualBroadcastSig111");
    expect(broadcastHits.length).toBe(2);
  });
});

describe("subscribeOnChainPythPrices disposal & health callback guard", () => {
  it("reports health and blocks late post-unsubscribe frames from invoking callbacks", () => {
    const callbacks = new Map<string, (info: { data: Uint8Array }, ctx: { slot: number }) => void>();
    let nextSubId = 1;

    const mockConn = {
      onAccountChange: vi.fn(
        (
          pubkey: PublicKey,
          cb: (info: { data: Uint8Array }, ctx: { slot: number }) => void,
        ) => {
          callbacks.set(pubkey.toBase58(), cb);
          return nextSubId++;
        },
      ),
      removeAccountChangeListener: vi.fn(async () => {}),
    } as unknown as Connection;

    const onTick = vi.fn();
    const onHealth = vi.fn();
    const unsubscribe = subscribeOnChainPythPrices(mockConn, onTick, {
      onHealthChange: onHealth,
    });

    const solCb = callbacks.get(PYTH_DEVNET_FEEDS.SOL.account.toBase58())!;
    const buf = new Uint8Array(134);
    const view = new DataView(buf.buffer);
    view.setBigInt64(73, 6150000000n, true);
    view.setBigUint64(81, 1500000n, true);
    view.setInt32(89, -8, true);
    view.setBigInt64(93, 1796662000n, true);

    solCb({ data: buf }, { slot: 100 });
    expect(onHealth).toHaveBeenCalledTimes(1);
    expect(onHealth).toHaveBeenCalledWith(true);
    expect(onTick).toHaveBeenCalledTimes(1);

    // Tear down subscription, then fire a late in-flight frame at a higher slot
    unsubscribe();
    solCb({ data: buf }, { slot: 105 });

    expect(onTick).toHaveBeenCalledTimes(1);
    expect(onHealth).toHaveBeenCalledTimes(1);
  });
});
