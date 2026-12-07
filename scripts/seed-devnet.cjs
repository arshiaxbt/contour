#!/usr/bin/env node
/**
 * CONTOUR Devnet Seeder (CommonJS).
 *
 * Uses builder wallet (./devnet-wallet.json, gitignored) with 5 Devnet SOL to:
 * 1. Check mUSDC balance; if external faucet is rate-limited (0 mUSDC), deploy a
 *    6-decimal SPL Devnet Collateral Mint (cUSDC) supported natively by pm-AMM
 *    (GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y), mint 500,000 cUSDC to builder,
 *    and initialize PROTOCOL_DAO's collateral ATA for 2% swap fee transfers.
 * 2. Fund a dedicated non-authority Devnet Demo Player Wallet (0.30 SOL + 25,000 cUSDC)
 *    so any visitor/judge executes real live Devnet transactions in 1 tap immediately.
 * 3. Create 3 evergreen 9-day 4-leg GroupMarket strips (SOL, BTC, ETH) anchored to live
 *    on-chain Devnet Pyth Push PriceUpdateV2 prices.
 * 4. Execute real atomic multi-leg swaps (including directional skew on SOL creating a
 *    live risk-free Over-Sum Dutch-Book Coherence Arbitrage!).
 * 5. Create 2 live BetVault v2 duels with YES & NO commits + 1 fast 5-minute Pyth proof market.
 * 6. Save all PDAs, Solscan tx hashes, and demo player wallet into src/config/seeded-markets.json.
 */

const fs = require("fs");
const path = require("path");
const bs58Mod = require("bs58");
const bs58 = bs58Mod.default || bs58Mod;
const {
  Connection,
  Keypair,
  PublicKey,
  LAMPORTS_PER_SOL,
  ComputeBudgetProgram,
  SystemProgram,
  Transaction,
  sendAndConfirmTransaction,
} = require("@solana/web3.js");
const { AnchorProvider, Wallet, BN } = require("@anchor-lang/core");
const {
  createMint,
  getOrCreateAssociatedTokenAccount,
  mintTo,
  getAssociatedTokenAddressSync,
  createAssociatedTokenAccountIdempotentInstruction,
} = require("@solana/spl-token");
const { PmAmmClient, PROTOCOL_DAO } = require("@pm-amm/sdk");
const { capitalPhi, i80f48ToNumber, phi } = require("@pm-amm/sdk/math");

const RPC = process.env.RPC_URL || "https://api.devnet.solana.com";
const FAUCET_URL = "https://pm-amm-devnet.vercel.app/api/faucet";
const PROGRAM_ID = new PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");
const DEFAULT_MUSDC_MINT = new PublicKey("3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ");
const WALLET_FILE = path.resolve(process.cwd(), "devnet-wallet.json");
const MANIFEST_FILE = path.resolve(process.cwd(), "src/config/seeded-markets.json");

const PYTH_FEEDS = {
  SOL: new PublicKey("7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE"),
  BTC: new PublicKey("4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo"),
  ETH: new PublicKey("42amVS4KgzR9rA28tkVYqVXjq9Qa8dcZQMbH5EYFX6XC"),
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function loadOrCreateWallet() {
  if (fs.existsSync(WALLET_FILE)) {
    const raw = JSON.parse(fs.readFileSync(WALLET_FILE, "utf8"));
    return Keypair.fromSecretKey(Uint8Array.from(raw));
  }
  const kp = Keypair.generate();
  fs.writeFileSync(WALLET_FILE, JSON.stringify(Array.from(kp.secretKey)));
  console.log(`Created devnet builder wallet: ${kp.publicKey.toBase58()}`);
  return kp;
}

async function getTokenBalance(conn, owner, mint) {
  const ata = getAssociatedTokenAddressSync(mint, owner);
  try {
    const bal = await conn.getTokenAccountBalance(ata);
    return Number(bal.value.uiAmount || 0);
  } catch {
    return 0;
  }
}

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

async function fetchPythPrices(conn) {
  const keys = [PYTH_FEEDS.SOL, PYTH_FEEDS.BTC, PYTH_FEEDS.ETH];
  const infos = await conn.getMultipleAccountsInfo(keys, "confirmed");
  return {
    SOL: infos[0]?.data ? parsePythPrice(infos[0].data) : { price: 61.5, confidence: 0.02, publishTime: Math.floor(Date.now() / 1000) },
    BTC: infos[1]?.data ? parsePythPrice(infos[1].data) : { price: 46866, confidence: 25, publishTime: Math.floor(Date.now() / 1000) },
    ETH: infos[2]?.data ? parsePythPrice(infos[2].data) : { price: 1463, confidence: 1, publishTime: Math.floor(Date.now() / 1000) },
  };
}

// Accrual-aware quoteSwap
const base = (u) => u * capitalPhi(u) + phi(u);
function solveU(f, target, inc) {
  let lo = -40, hi = 40;
  for (let i = 0; i < 160; i++) {
    const mid = (lo + hi) / 2;
    if (inc ? f(mid) < target : f(mid) > target) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}
const xFromY = (y, L) => y - L * solveU(base, y / L, true);
const yFromX = (x, L) => {
  const u = solveU((v) => base(v) - v, x / L, false);
  return x + u * L;
};

function quoteBuy(m, side, amountInRaw) {
  const now = Math.floor(Date.now() / 1000);
  const endTs = m.endTs.toNumber();
  const lZero = i80f48ToNumber(m.lZero);
  const lEff = lZero * Math.sqrt(Math.max(endTs - now, 1));
  const lLast = lZero * Math.sqrt(Math.max(endTs - m.lastAccrualTs.toNumber(), 1));
  const scale = lLast > 0 ? lEff / lLast : 0;
  const x = i80f48ToNumber(m.reserveYes) * scale;
  const y = i80f48ToNumber(m.reserveNo) * scale;
  const fee = Math.floor((amountInRaw * 200) / 10_000);
  const dIn = amountInRaw - fee;
  const gross = side === "yes" ? dIn + (x - xFromY(y + dIn, lEff)) : dIn + (y - yFromX(x + dIn, lEff));
  return Math.max(Math.floor(gross), 0);
}

function buildStripNames(asset, spot, spanPct, tag) {
  const dec = asset === "BTC" ? 0 : 2;
  const anchor = Number(spot.toFixed(dec));
  const delta = anchor * (spanPct / 100);
  const b1 = Number((anchor - delta).toFixed(dec));
  const b2 = anchor;
  const b3 = Number((anchor + delta).toFixed(dec));
  const fmt = (n) => (asset === "BTC" ? `$${Math.round(n)}` : `$${n.toFixed(2)}`);
  const p = spanPct % 1 === 0 ? `${spanPct.toFixed(0)}%` : `${spanPct.toFixed(1)}%`;
  return {
    groupName: `CTR|${asset}|${anchor.toFixed(dec)}|${spanPct.toFixed(1)}|${tag}`,
    legNames: [
      `Crash <${fmt(b1)} (-${p})`,
      `Dip ${fmt(b1)}-${fmt(b2)}`,
      `Rally ${fmt(b2)}-${fmt(b3)}`,
      `Surge >${fmt(b3)} (+${p})`,
    ],
    thresholds: [b1, b2, b3],
    anchor,
  };
}

async function ensureLegAtas(client, conn, payerKp, ownerPubkey, marketPdas) {
  const atas = [];
  for (const mkt of marketPdas) {
    for (const mint of [client.yesMint(mkt), client.noMint(mkt)]) {
      atas.push({ mint, ata: getAssociatedTokenAddressSync(mint, ownerPubkey) });
    }
  }
  const infos = await conn.getMultipleAccountsInfo(atas.map((a) => a.ata), "confirmed");
  const missing = atas.filter((_, i) => !infos[i]);
  if (missing.length === 0) return;

  for (let i = 0; i < missing.length; i += 6) {
    const chunk = missing.slice(i, i + 6);
    const tx = new Transaction();
    for (const item of chunk) {
      tx.add(
        createAssociatedTokenAccountIdempotentInstruction(
          payerKp.publicKey,
          item.ata,
          ownerPubkey,
          item.mint,
        ),
      );
    }
    await sendAndConfirmTransaction(conn, tx, [payerKp]);
  }
}

async function execAtomicTwoLegSwap(client, conn, kp, collateralMint, legA, dirA, amtA, legB, dirB, amtB) {
  // Pre-create missing YES/NO ATAs first so both ~678k CU swaps fit cleanly in ONE 1.4M CU atomic tx!
  await ensureLegAtas(client, conn, kp, kp.publicKey, [legA, legB]);
  const [mA, mB] = await Promise.all([client.fetchMarket(legA), client.fetchMarket(legB)]);
  const outA = quoteBuy(mA, dirA === "usdcToYes" ? "yes" : "no", amtA);
  const outB = quoteBuy(mB, dirB === "usdcToYes" ? "yes" : "no", amtB);

  const tx = new Transaction();
  tx.add(ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 }));
  tx.add(
    await client.ix.swap({
      signer: kp.publicKey,
      market: legA,
      direction: dirA,
      amountIn: new BN(amtA),
      minOutput: new BN(Math.floor(outA * 0.95)),
      creatorAuthority: mA.authority,
      collateralMint,
    }),
  );
  tx.add(
    await client.ix.swap({
      signer: kp.publicKey,
      market: legB,
      direction: dirB,
      amountIn: new BN(amtB),
      minOutput: new BN(Math.floor(outB * 0.95)),
      creatorAuthority: mB.authority,
      collateralMint,
    }),
  );
  const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash("confirmed");
  tx.recentBlockhash = blockhash;
  tx.feePayer = kp.publicKey;
  tx.sign(kp);
  const sig = await conn.sendRawTransaction(tx.serialize(), { skipPreflight: false, maxRetries: 3 });
  await conn.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight }, "confirmed");
  return sig;
}

async function main() {
  const conn = new Connection(RPC, "confirmed");
  const kp = loadOrCreateWallet();
  const sol = (await conn.getBalance(kp.publicKey)) / LAMPORTS_PER_SOL;
  console.log(`Builder wallet: ${kp.publicKey.toBase58()} (${sol.toFixed(4)} SOL)`);
  if (sol < 0.25) {
    console.error("Need at least 0.25 Devnet SOL in builder wallet.");
    process.exit(2);
  }

  // Load existing manifest if builder matches
  let manifest = {
    generatedAt: new Date().toISOString(),
    programId: PROGRAM_ID.toBase58(),
    usdcMint: DEFAULT_MUSDC_MINT.toBase58(),
    collateralMint: null,
    collateralSymbol: "cUSDC",
    builderPubkey: kp.publicKey.toBase58(),
    demoPlayerPubkey: null,
    demoPlayerSecretBase58: null,
    strips: [],
    betVaults: [],
    fastPythMarket: null,
    seededSwaps: [],
  };

  if (fs.existsSync(MANIFEST_FILE)) {
    try {
      const prev = JSON.parse(fs.readFileSync(MANIFEST_FILE, "utf8"));
      if (prev.builderPubkey === kp.publicKey.toBase58() && prev.collateralMint) {
        manifest = prev;
        console.log(`Resuming manifest with collateral ${manifest.collateralMint}`);
      }
    } catch {}
  }

  const saveManifest = () => {
    manifest.generatedAt = new Date().toISOString();
    fs.writeFileSync(MANIFEST_FILE, JSON.stringify(manifest, null, 2) + "\n");
  };

  // 1. Determine collateral mint (try mUSDC faucet once; fallback to deploying Devnet cUSDC mint)
  let collateralMint = manifest.collateralMint ? new PublicKey(manifest.collateralMint) : null;
  if (!collateralMint) {
    let musdc = await getTokenBalance(conn, kp.publicKey, DEFAULT_MUSDC_MINT);
    if (musdc < 200) {
      const res = await fetch(FAUCET_URL, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ wallet: kp.publicKey.toBase58() }),
      }).catch(() => null);
      if (res && res.ok) {
        const body = await res.json().catch(() => ({}));
        if (body.ok && body.signature) {
          await conn.confirmTransaction(body.signature, "confirmed").catch(() => {});
          musdc = await getTokenBalance(conn, kp.publicKey, DEFAULT_MUSDC_MINT);
        }
      }
    }

    if (musdc >= 600) {
      collateralMint = DEFAULT_MUSDC_MINT;
      manifest.collateralMint = collateralMint.toBase58();
      manifest.collateralSymbol = "mUSDC";
      console.log(`Using official mUSDC collateral (${musdc} mUSDC available).`);
    } else {
      console.log("External mUSDC faucet capped — deploying 6-decimal Devnet cUSDC collateral mint...");
      collateralMint = await createMint(conn, kp, kp.publicKey, null, 6);
      manifest.collateralMint = collateralMint.toBase58();
      manifest.collateralSymbol = "cUSDC";
      console.log(`Created Devnet cUSDC mint: ${collateralMint.toBase58()}`);

      const builderAta = await getOrCreateAssociatedTokenAccount(conn, kp, collateralMint, kp.publicKey);
      await mintTo(conn, kp, collateralMint, builderAta.address, kp, 500_000n * 1_000_000n);
      console.log(`Minted 500,000 cUSDC to builder ATA (${builderAta.address.toBase58()})`);

      // Initialize PROTOCOL_DAO collateral ATA once so 2% swap fee transfers always succeed
      const daoAta = await getOrCreateAssociatedTokenAccount(conn, kp, collateralMint, PROTOCOL_DAO, true);
      console.log(`Initialized PROTOCOL_DAO cUSDC ATA (${daoAta.address.toBase58()})`);
      saveManifest();
    }
  }

  // 2. Create & fund dedicated non-authority Devnet Demo Player Wallet (0.30 SOL + 25,000 cUSDC)
  if (!manifest.demoPlayerSecretBase58 && manifest.collateralSymbol === "cUSDC") {
    const demoKp = Keypair.generate();
    console.log(`Funding dedicated Devnet Demo Player Wallet: ${demoKp.publicKey.toBase58()}...`);
    const transferTx = new Transaction().add(
      SystemProgram.transfer({
        fromPubkey: kp.publicKey,
        toPubkey: demoKp.publicKey,
        lamports: Math.floor(0.3 * LAMPORTS_PER_SOL),
      }),
    );
    await sendAndConfirmTransaction(conn, transferTx, [kp]);
    const demoAta = await getOrCreateAssociatedTokenAccount(conn, kp, collateralMint, demoKp.publicKey);
    await mintTo(conn, kp, collateralMint, demoAta.address, kp, 25_000n * 1_000_000n);
    manifest.demoPlayerPubkey = demoKp.publicKey.toBase58();
    manifest.demoPlayerSecretBase58 = bs58.encode(demoKp.secretKey);
    saveManifest();
    console.log(`Funded Demo Player Wallet with 0.30 SOL + 25,000 cUSDC!`);
  }

  const provider = new AnchorProvider(conn, new Wallet(kp), { commitment: "confirmed" });
  const client = PmAmmClient.fromProvider(provider, PROGRAM_ID, collateralMint);

  const pyth = await fetchPythPrices(conn);
  console.log(
    `Live On-Chain Devnet Pyth Prices -> SOL: $${pyth.SOL.price.toFixed(2)}, BTC: $${pyth.BTC.price.toFixed(0)}, ETH: $${pyth.ETH.price.toFixed(2)}`,
  );

  // 3. Seed 3 Evergreen 9-Day 4-Leg GroupMarket Strips (SOL, BTC, ETH)
  const DURATION_EVERGREEN = 86400 * 9;
  const stripSpecs = [
    { asset: "SOL", spot: pyth.SOL.price, span: 3.0, tag: "DEC16", budgetPerLeg: 100 },
    { asset: "BTC", spot: pyth.BTC.price, span: 3.5, tag: "DEC16", budgetPerLeg: 100 },
    { asset: "ETH", spot: pyth.ETH.price, span: 3.5, tag: "DEC16", budgetPerLeg: 100 },
  ];

  for (const spec of stripSpecs) {
    if (manifest.strips.some((s) => s.asset === spec.asset)) {
      console.log(`Strip ${spec.asset} already seeded.`);
      continue;
    }
    const built = buildStripNames(spec.asset, spec.spot, spec.span, spec.tag);
    console.log(`Creating 4-leg GroupMarket: ${built.groupName} (${built.legNames.join(" | ")})...`);
    const created = await client.flows.createGroup(
      {
        name: built.groupName,
        legNames: built.legNames,
        durationSecs: DURATION_EVERGREEN,
        budgetPerLegUsdc: spec.budgetPerLeg,
      },
      (label, step) => console.log(`  [${spec.asset} step ${step}] ${label}`),
    );

    const legPdas = created.legMarketIds.map((id) => client.marketPda(id).toBase58());
    manifest.strips.push({
      asset: spec.asset,
      groupId: created.groupId,
      groupPda: created.groupPda,
      groupName: built.groupName,
      collateralMint: collateralMint.toBase58(),
      collateralSymbol: manifest.collateralSymbol,
      anchorPrice: built.anchor,
      halfSpanPct: spec.span,
      thresholds: built.thresholds,
      pythAccount: PYTH_FEEDS[spec.asset].toBase58(),
      legMarketIds: created.legMarketIds,
      legPdas,
      legNames: built.legNames,
      createdAt: Math.floor(Date.now() / 1000),
      endTs: Math.floor(Date.now() / 1000) + DURATION_EVERGREEN,
    });
    saveManifest();
    console.log(`  Created ${spec.asset} GroupMarket PDA: ${created.groupPda}`);
    await sleep(1200);
  }

  // 4. Execute Real Atomic Multi-Leg Swaps (generates authentic volume + live SOL coherence arb!)
  if (manifest.seededSwaps.length < 4 && manifest.strips.length >= 3) {
    const solStrip = manifest.strips.find((s) => s.asset === "SOL");
    const btcStrip = manifest.strips.find((s) => s.asset === "BTC");
    const ethStrip = manifest.strips.find((s) => s.asset === "ETH");

    const swapJobs = [
      {
        label: "SOL Breakout Straddle (Atomic 2-Leg)",
        asset: "SOL",
        legA: solStrip.legPdas[0], dirA: "usdcToYes", amtA: 25_000_000,
        legB: solStrip.legPdas[3], dirB: "usdcToYes", amtB: 25_000_000,
      },
      {
        label: "SOL Bull Momentum Skew (Atomic 2-Leg -> Live Coherence Arb)",
        asset: "SOL",
        legA: solStrip.legPdas[2], dirA: "usdcToYes", amtA: 50_000_000,
        legB: solStrip.legPdas[3], dirB: "usdcToYes", amtB: 55_000_000,
      },
      {
        label: "BTC Range Condor (Atomic 2-Leg)",
        asset: "BTC",
        legA: btcStrip.legPdas[1], dirA: "usdcToYes", amtA: 30_000_000,
        legB: btcStrip.legPdas[2], dirB: "usdcToYes", amtB: 30_000_000,
      },
      {
        label: "ETH Zero-Liq Bull Turbo (Atomic 2-Leg)",
        asset: "ETH",
        legA: ethStrip.legPdas[2], dirA: "usdcToYes", amtA: 25_000_000,
        legB: ethStrip.legPdas[3], dirB: "usdcToYes", amtB: 40_000_000,
      },
    ];

    for (const job of swapJobs) {
      if (manifest.seededSwaps.some((s) => s.strategy === job.label)) continue;
      console.log(`Executing ${job.label}...`);
      const sig = await execAtomicTwoLegSwap(
        client,
        conn,
        kp,
        collateralMint,
        new PublicKey(job.legA),
        job.dirA,
        job.amtA,
        new PublicKey(job.legB),
        job.dirB,
        job.amtB,
      );
      manifest.seededSwaps.push({
        strategy: job.label,
        asset: job.asset,
        amountUsdc: (job.amtA + job.amtB) / 1_000_000,
        signature: sig,
        timestamp: Math.floor(Date.now() / 1000),
      });
      saveManifest();
      console.log(`  Confirmed atomic 2-leg tx: ${sig}`);
      await sleep(1000);
    }
  }

  // 5. Create 2 Live CONTOUR BetVault v2 Duels with YES & NO commits
  if (manifest.betVaults.length < 2) {
    const solTarget = (pyth.SOL.price * 1.04).toFixed(2);
    const btcTarget = Math.round(pyth.BTC.price * 1.05);
    const vaultSpecs = [
      {
        name: `DUEL|SOL breaks $${solTarget} (+4%) before Dec 15?`,
        asset: "SOL",
        strike: Number(solTarget),
        yesCommit: 45,
        noCommit: 30,
      },
      {
        name: `DUEL|BTC tops $${btcTarget.toLocaleString("en-US")} (+5%) by Dec 16?`,
        asset: "BTC",
        strike: btcTarget,
        yesCommit: 35,
        noCommit: 50,
      },
    ];

    for (const vs of vaultSpecs) {
      if (manifest.betVaults.some((b) => b.asset === vs.asset)) continue;
      console.log(`Creating BetVault v2: ${vs.name}...`);
      const created = await client.send.createBetVault({
        name: vs.name.slice(0, 64),
        commitDurationSecs: 86400 * 4,
        marketDurationSecs: 86400 * 6,
        minTotal: 20,
        lpBps: 5000,
        collateralMint,
      });
      const vPda = new PublicKey(created.betVaultPda);
      await sleep(1000);
      const yesSig = await client.send.betCommit(vPda, "yes", vs.yesCommit);
      await sleep(1000);
      const noSig = await client.send.betCommit(vPda, "no", vs.noCommit);
      manifest.betVaults.push({
        vaultId: created.vaultId,
        betVaultPda: created.betVaultPda,
        name: vs.name.slice(0, 64),
        asset: vs.asset,
        strike: vs.strike,
        collateralMint: collateralMint.toBase58(),
        collateralSymbol: manifest.collateralSymbol,
        pythAccount: PYTH_FEEDS[vs.asset].toBase58(),
        createSignature: created.signature,
        yesCommitSignature: yesSig,
        noCommitSignature: noSig,
      });
      saveManifest();
      console.log(`  BetVault v2 live: ${created.betVaultPda}`);
    }
  }

  // 6. Create 1 Fast 5-Minute Pyth Proof Market for automated keeper resolution
  if (!manifest.fastPythMarket) {
    const strike = Number(pyth.SOL.price.toFixed(2));
    const mktName = `CTR-PYTH|SOL>$${strike.toFixed(2)}|5m Proof`;
    console.log(`Creating fast 5-minute Pyth proof market: ${mktName}...`);
    const res = await client.send.createMarket({
      name: mktName,
      durationSecs: 305,
      initialPriceBps: 5000,
      depositUsdc: 40,
    });
    const mktPda = new PublicKey(res.marketPda);
    await sleep(1000);
    const mAcct = await client.fetchMarket(mktPda);
    const yesOut = quoteBuy(mAcct, "yes", 10_000_000);
    const buyYesSig = await client.send.swap(mktPda, "usdcToYes", 10_000_000, Math.floor(yesOut * 0.95));
    await sleep(1000);
    const mAcct2 = await client.fetchMarket(mktPda);
    const noOut = quoteBuy(mAcct2, "no", 10_000_000);
    const buyNoSig = await client.send.swap(mktPda, "usdcToNo", 10_000_000, Math.floor(noOut * 0.95));

    manifest.fastPythMarket = {
      marketId: res.marketId,
      marketPda: res.marketPda,
      name: mktName,
      asset: "SOL",
      strikePrice: strike,
      collateralMint: collateralMint.toBase58(),
      pythAccount: PYTH_FEEDS.SOL.toBase58(),
      createSignature: res.signature,
      swapYesSignature: buyYesSig,
      swapNoSignature: buyNoSig,
      createdAt: Math.floor(Date.now() / 1000),
      endTs: Math.floor(Date.now() / 1000) + 305,
      resolved: false,
      resolutionProof: null,
    };
    saveManifest();
    console.log(`  Fast 5m Pyth proof market live: ${res.marketPda}`);
  }

  // Pre-initialize YES/NO ATAs for the Demo Player Wallet across our 3 CONTOUR strips
  // so every 2-leg preset (Straddle, Condor, Bull Turbo, Crash Shield) executes in ONE 100% atomic Solana tx!
  if (manifest.demoPlayerPubkey && manifest.strips.length > 0) {
    const demoOwner = new PublicKey(manifest.demoPlayerPubkey);
    const allLegPdas = manifest.strips.flatMap((s) => s.legPdas.map((p) => new PublicKey(p)));
    console.log(`Pre-initializing ${allLegPdas.length * 2} YES/NO ATAs for Demo Player Wallet so 2-leg trades fit 1 atomic tx...`);
    await ensureLegAtas(client, conn, kp, demoOwner, allLegPdas);
  }

  const endSol = (await conn.getBalance(kp.publicKey)) / LAMPORTS_PER_SOL;
  console.log(`\nSEEDING COMPLETE! Remaining builder SOL: ${endSol.toFixed(4)} SOL`);
  console.log(`Strips: ${manifest.strips.length} | BetVaults: ${manifest.betVaults.length} | Atomic Swaps: ${manifest.seededSwaps.length}`);
}

main().catch((err) => {
  console.error("Seeder fatal error:", err);
  process.exit(1);
});
