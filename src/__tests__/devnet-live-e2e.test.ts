import { describe, it, expect } from "vitest";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { PmAmmClient } from "@pm-amm/sdk";
import {
  CURATED_BET_VAULTS,
  CURATED_DEVNET_STRIPS,
  VERIFIED_RESOLVED_DEVNET_MARKETS,
  collectAllCuratedMarketPdas,
} from "../config/curated-devnet-strips";
import { DEVNET_PROGRAM_ID, DEVNET_USDC_MINT } from "../lib/constants";
import { fetchMarkets } from "../lib/pm-amm-helpers";
import { fetchOnChainPythPrices } from "../lib/pyth-onchain";
import { buildContourStripFromCurated } from "../lib/contour-strips";
import {
  analyzeCoherenceArb,
  getPresetAllocations,
  solveContourStrategy,
} from "../lib/payoff-solver";
import { simulateAtomicBundlePreflight } from "../lib/atomic-bundler";

describe("Live Solana Devnet E2E integration (Pyth + pm-AMM + Atomic Bundler)", () => {
  it(
    "fetches live Devnet Pyth prices, all 4 curated strips, BetVaults, and compiles valid atomic Anchor tx bundles <= 1200B",
    async () => {
      const metaEnv = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
      const heliusKey = (
        metaEnv?.VITE_HELIUS_API_KEY ||
        process.env.VITE_HELIUS_API_KEY ||
        ""
      ).trim();
      const rpcUrl = heliusKey
        ? `https://devnet.helius-rpc.com/?api-key=${heliusKey}`
        : "https://api.devnet.solana.com";
      const conn = new Connection(rpcUrl, "confirmed");
      const client = PmAmmClient.readOnly(conn, DEVNET_PROGRAM_ID, DEVNET_USDC_MINT);
      const pdas = collectAllCuratedMarketPdas();

      const [pyth, markets] = await Promise.all([
        fetchOnChainPythPrices(conn),
        fetchMarkets(client, pdas),
      ]);

      // 1. Live on-chain Pyth Devnet prices
      expect(pyth.SOL).not.toBeNull();
      expect(pyth.BTC).not.toBeNull();
      expect(pyth.ETH).not.toBeNull();
      expect(pyth.SOL!.price).toBeGreaterThan(1);
      expect(pyth.BTC!.price).toBeGreaterThan(1000);
      expect(pyth.ETH!.price).toBeGreaterThan(100);

      const mMap = new Map();
      pdas.forEach((pk, idx) => {
        if (markets[idx]) mMap.set(pk.toBase58(), markets[idx]);
      });

      // 2. All 4 curated strips deserialize, solve strategies, and compile valid atomic Solana txs
      const dummySigner = Keypair.generate().publicKey;
      let detectedRiskFreeArbs = 0;

      for (const spec of CURATED_DEVNET_STRIPS) {
        const strip = buildContourStripFromCurated(spec, mMap);
        expect(strip).not.toBeNull();
        expect(strip!.legs.length).toBe(spec.legs.length);

        const spot = pyth[strip!.asset]?.price ?? strip!.anchorPrice;
        const allocs = getPresetAllocations(strip!, "straddle");
        const sol = solveContourStrategy(strip!, allocs, 25, 100, spot);
        expect(sol.orders.length).toBeGreaterThanOrEqual(2);
        expect(sol.maxPayoutUsdc).toBeGreaterThan(25);

        const preflight = await simulateAtomicBundlePreflight({
          client,
          connection: conn,
          signerPubkey: dummySigner,
          legs: sol.orders.map((o) => ({
            leg: o.leg,
            direction: o.direction,
            amountInRaw: o.spendRaw,
            minOutRaw: o.minOutRaw,
          })),
        });

        for (const bytes of preflight.serializedBytes) {
          expect(bytes).toBeLessThanOrEqual(1200);
        }
        expect(preflight.instructionCount).toBeGreaterThanOrEqual(sol.orders.length + 1);

        const arb = analyzeCoherenceArb(strip!, 25, spot, 100);
        if (arb.isRiskFreeDutchBook) {
          detectedRiskFreeArbs++;
          // Also verify the multi-leg Dutch-Book Arb compiles cleanly within packet limits!
          const arbPreflight = await simulateAtomicBundlePreflight({
            client,
            connection: conn,
            signerPubkey: dummySigner,
            legs: arb.legs.map((lp) => ({
              leg: lp.leg,
              direction: lp.direction,
              amountInRaw: lp.spendRaw,
              minOutRaw: lp.minOutRaw,
            })),
          });
          for (const bytes of arbPreflight.serializedBytes) {
            expect(bytes).toBeLessThanOrEqual(1200);
          }
        }
      }

      // Live Devnet groups (SOL Band Dec 19 & Crypto Outperformance Dec 25) currently exhibit live risk-free arbs
      expect(detectedRiskFreeArbs).toBeGreaterThanOrEqual(1);

      // 3. Verified resolved Devnet markets & BetVault v2 accounts deserialize cleanly
      for (const rm of VERIFIED_RESOLVED_DEVNET_MARKETS) {
        const m = mMap.get(rm.pda);
        expect(m).toBeDefined();
        expect(m.resolved).toBe(true);
      }

      const bvResults = await Promise.all(
        CURATED_BET_VAULTS.map((bv) => client.fetchBetVault(new PublicKey(bv.pda))),
      );
      expect(bvResults.filter(Boolean).length).toBe(CURATED_BET_VAULTS.length);

      // 4. Verify our seeded CTR|SOL GroupMarket compiles to 1 single atomic tx for pre-funded Demo Player!
      const seededGroupPda = new PublicKey("6WfmuvZ347C45x9gP2Nt4a7KCwvUNPVtXwjfA5YyfLtJ");
      const seededGroup = await client.fetchGroup(seededGroupPda);
      expect(seededGroup).not.toBeNull();
      const legPdas = seededGroup!.legs.slice(0, seededGroup!.legCount);
      const legMkts = await fetchMarkets(client, legPdas);
      const { buildContourStripFromAccounts } = await import("../lib/contour-strips");
      const seededStrip = buildContourStripFromAccounts(seededGroupPda, seededGroup!, legPdas, legMkts);
      expect(seededStrip).not.toBeNull();
      const demoSigner = new PublicKey("HqaBodJpCgBEAUAZngpsZiBHfa3q5ZfXfL5HypdHmMfR");
      const seededSol = solveContourStrategy(
        seededStrip!,
        getPresetAllocations(seededStrip!, "straddle"),
        25,
        100,
        pyth.SOL!.price,
      );
      const demoPreflight = await simulateAtomicBundlePreflight({
        client,
        connection: conn,
        signerPubkey: demoSigner,
        legs: seededSol.orders.map((o) => ({
          leg: o.leg,
          direction: o.direction,
          amountInRaw: o.spendRaw,
          minOutRaw: o.minOutRaw,
        })),
      });
      expect(demoPreflight.atomic).toBe(true);
      expect(demoPreflight.ataCreationsNeeded).toBe(0);
      expect(demoPreflight.serializedBytes[0]).toBeLessThanOrEqual(1200);
    },
    30_000,
  );
});
