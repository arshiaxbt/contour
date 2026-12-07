#!/usr/bin/env node
/**
 * CONTOUR On-Chain Pyth Oracle Resolution Keeper (CommonJS).
 *
 * Reads live on-chain Solana Devnet Pyth Push PriceUpdateV2 accounts,
 * resolves any matured markets/groups authored by ./devnet-wallet.json,
 * claims winnings on the fast proof market, and records verifiable Solscan
 * resolution proofs into src/config/seeded-markets.json.
 */

const fs = require("fs");
const path = require("path");
const { Connection, Keypair, PublicKey } = require("@solana/web3.js");
const { AnchorProvider, Wallet } = require("@anchor-lang/core");
const { PmAmmClient } = require("@pm-amm/sdk");

const RPC = process.env.RPC_URL || "https://api.devnet.solana.com";
const PROGRAM_ID = new PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");
const USDC_MINT = new PublicKey("3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ");
const WALLET_FILE = path.resolve(process.cwd(), "devnet-wallet.json");
const MANIFEST_FILE = path.resolve(process.cwd(), "src/config/seeded-markets.json");

const PYTH_FEEDS = {
  SOL: new PublicKey("7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE"),
  BTC: new PublicKey("4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo"),
  ETH: new PublicKey("42amVS4KgzR9rA28tkVYqVXjq9Qa8dcZQMbH5EYFX6XC"),
};

function parsePythPrice(buf) {
  if (!buf || buf.length < 101) return null;
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const price = Number(view.getBigInt64(73, true));
  const conf = Number(view.getBigUint64(81, true));
  const expo = view.getInt32(89, true);
  const publishTime = Number(view.getBigInt64(93, true));
  return {
    price: price * Math.pow(10, expo),
    confidence: conf * Math.pow(10, expo),
    exponent: expo,
    publishTime,
  };
}

async function main() {
  if (!fs.existsSync(WALLET_FILE) || !fs.existsSync(MANIFEST_FILE)) {
    console.error("Missing devnet-wallet.json or src/config/seeded-markets.json. Run seed-devnet.cjs first.");
    process.exit(1);
  }

  const kp = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(WALLET_FILE, "utf8"))));
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_FILE, "utf8"));
  const conn = new Connection(RPC, "confirmed");
  const provider = new AnchorProvider(conn, new Wallet(kp), { commitment: "confirmed" });
  const client = PmAmmClient.fromProvider(provider, PROGRAM_ID, USDC_MINT);

  const now = Math.floor(Date.now() / 1000);
  const pythInfos = await conn.getMultipleAccountsInfo(
    [PYTH_FEEDS.SOL, PYTH_FEEDS.BTC, PYTH_FEEDS.ETH],
    "confirmed",
  );
  const pyth = {
    SOL: parsePythPrice(pythInfos[0]?.data),
    BTC: parsePythPrice(pythInfos[1]?.data),
    ETH: parsePythPrice(pythInfos[2]?.data),
  };

  console.log(
    `Pyth On-Chain Devnet Oracle Snapshot -> SOL: $${pyth.SOL?.price.toFixed(4)} (±${pyth.SOL?.confidence.toFixed(4)}) ts=${pyth.SOL?.publishTime}`,
  );

  // 1. Resolve fast 5-minute Pyth proof market if expired and unresolved
  const fm = manifest.fastPythMarket;
  if (fm && !fm.resolved) {
    const mktPda = new PublicKey(fm.marketPda);
    const mAcct = await client.fetchMarket(mktPda);
    const endTs = mAcct.endTs.toNumber();
    if (mAcct.resolved) {
      fm.resolved = true;
      console.log(`Fast market ${fm.marketPda} already resolved on-chain.`);
    } else if (now <= endTs) {
      console.log(`Fast market ${fm.marketPda} expires in ${endTs - now}s — wait before resolving.`);
    } else {
      const feed = pyth[fm.asset];
      if (!feed) throw new Error(`Pyth price unavailable for ${fm.asset}`);
      const winningSide = feed.price > fm.strikePrice ? "yes" : "no";
      console.log(
        `Resolving ${fm.name}: Pyth ${fm.asset} = $${feed.price.toFixed(4)} vs Strike $${fm.strikePrice.toFixed(2)} -> ${winningSide.toUpperCase()}`,
      );
      const resolveSig = await client.send.resolveMarket(mktPda, winningSide);
      console.log(`  Resolved on-chain! Tx: ${resolveSig}`);

      // Claim winning payout as end-to-end settlement proof!
      const claimSig = await client.send.claimWinnings(mktPda);
      console.log(`  Winnings claimed on-chain! Tx: ${claimSig}`);

      fm.resolved = true;
      fm.resolutionProof = {
        settledPrice: Number(feed.price.toFixed(4)),
        confidence: Number(feed.confidence.toFixed(4)),
        pythPublishTime: feed.publishTime,
        pythAccount: PYTH_FEEDS[fm.asset].toBase58(),
        winningSide,
        resolveSignature: resolveSig,
        claimSignature: claimSig,
        resolvedAt: now,
      };
      fs.writeFileSync(MANIFEST_FILE, JSON.stringify(manifest, null, 2) + "\n");
      console.log("Saved verifiable Pyth settlement proof to src/config/seeded-markets.json.");
    }
  }

  // 2. Check any matured Contour GroupMarket strips owned by builder
  for (const strip of manifest.strips || []) {
    const gPda = new PublicKey(strip.groupPda);
    const gAcct = await client.fetchGroup(gPda);
    if (!gAcct || gAcct.resolved) continue;
    if (now <= gAcct.endTs.toNumber()) {
      console.log(`Strip ${strip.groupName} active for ${Math.round((gAcct.endTs.toNumber() - now) / 3600)}h more.`);
      continue;
    }
    const feed = pyth[strip.asset];
    if (!feed) continue;
    const [b1, b2, b3] = strip.thresholds;
    const winningLeg = feed.price < b1 ? 0 : feed.price < b2 ? 1 : feed.price < b3 ? 2 : 3;
    console.log(`Resolving matured strip ${strip.groupName}: Pyth=${feed.price} -> leg ${winningLeg}`);
    await client.flows.resolveGroup({
      group: gPda,
      legMarkets: strip.legPdas.map((p) => new PublicKey(p)),
      winningLeg,
    });
    strip.resolved = true;
    strip.winningLeg = winningLeg;
    strip.settledPrice = feed.price;
    fs.writeFileSync(MANIFEST_FILE, JSON.stringify(manifest, null, 2) + "\n");
  }
}

main().catch((err) => {
  console.error("Keeper error:", err);
  process.exit(1);
});
