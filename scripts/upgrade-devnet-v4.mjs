#!/usr/bin/env node
/**
 * CONTOUR v4 Live Solana Devnet Pool Rebalancer & Demo Player Full-Stack Seeder.
 *
 * Security Invariants:
 * - Reads ./devnet-wallet.json (gitignored) and ./.env.local (gitignored) strictly in memory.
 * - Never logs, persists, or exposes any private key or RPC API key.
 * - Idempotent: checks live on-chain state before each liquidity deposit, rebalance swap,
 *   faucet/transfer top-up, ATA creation, LP seed, and BetVault v2 commit.
 */

import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const bs58Mod = require("bs58");
const bs58 = bs58Mod.default || bs58Mod;
const {
  ComputeBudgetProgram,
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  Transaction,
  sendAndConfirmTransaction,
} = require("@solana/web3.js");
const { AnchorProvider, BN } = require("@anchor-lang/core");
const {
  createAssociatedTokenAccountIdempotentInstruction,
  createTransferInstruction,
  getAssociatedTokenAddressSync,
  mintTo,
} = require("@solana/spl-token");
const {
  PmAmmClient,
  PROTOCOL_DAO,
  deriveBetPositionPda,
  deriveLpPosition,
} = require("@pm-amm/sdk");
const { capitalPhi, i80f48ToNumber, phi } = require("@pm-amm/sdk/math");

const PROGRAM_ID = new PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");
const MUSDC_MINT = new PublicKey("3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ");
const CUSDC_MINT = new PublicKey("Dcxozy5tAVd1assBCfunBdQba9HaxYLVy1oxBasfpFp7");
const FAUCET_URL = "https://pm-amm-devnet.vercel.app/api/faucet";
const USDC_MICRO = 1_000_000;

const SOL_BAND_LEG_PDAS = [
  "HejiTDoo8Y3oJ6X62DByrYD8QfbFLjYKwiqLGcq9vKQz",
  "BgNcWuPqfs7ntUe5971kP194zf2dmTybscor6AYLENa8",
  "GuEdeJUWiGEXyhgU4aGhuHFNfxmpxHSaxbgxiKViS4pk",
].map((s) => new PublicKey(s));

const SOL_DEC16_LEG0_PDA = new PublicKey("4ULXQ9Mg58TNanZnvvkyQtTHGcyi6diLw8pK8v3WiTqJ");
const SOL_DUEL_BET_VAULT_PDA = new PublicKey("2Fw4SKhjwkhRe7VskpbNbN4swL9C56ZsMMYdrcLx2Pdk");

const WALLET_FILE = path.resolve(process.cwd(), "devnet-wallet.json");
const MANIFEST_FILE = path.resolve(process.cwd(), "src/config/seeded-markets.json");
const ENV_LOCAL_FILE = path.resolve(process.cwd(), ".env.local");

function resolveDevnetRpcInMemory() {
  if (process.env.RPC_URL && /^https?:\/\//i.test(process.env.RPC_URL.trim())) {
    return process.env.RPC_URL.trim();
  }
  if (fs.existsSync(ENV_LOCAL_FILE)) {
    const raw = fs.readFileSync(ENV_LOCAL_FILE, "utf8");
    const heliusMatch = raw.match(/^VITE_HELIUS_API_KEY=(.+)$/m);
    if (heliusMatch) {
      const k = heliusMatch[1].trim().replace(/^["']|["']$/g, "");
      if (k) return `https://devnet.helius-rpc.com/?api-key=${encodeURIComponent(k)}`;
    }
    const orbitMatch = raw.match(/^VITE_ORBITFLARE_API_KEY=(.+)$/m);
    if (orbitMatch) {
      const k = orbitMatch[1].trim().replace(/^["']|["']$/g, "");
      if (k) return `https://devnet.rpc.orbitflare.com/?api_key=${encodeURIComponent(k)}`;
    }
  }
  return "https://api.devnet.solana.com";
}

function makeAnchorWallet(kp) {
  const sign = (tx) => {
    if (typeof tx.sign === "function" && "version" in tx) {
      tx.sign([kp]);
    } else {
      tx.partialSign(kp);
    }
    return tx;
  };
  return {
    publicKey: kp.publicKey,
    payer: kp,
    signTransaction: async (tx) => sign(tx),
    signAllTransactions: async (txs) => txs.map(sign),
  };
}

function makeClient(conn, kp, collateralMint) {
  const provider = new AnchorProvider(conn, makeAnchorWallet(kp), {
    commitment: "confirmed",
  });
  return PmAmmClient.fromProvider(provider, PROGRAM_ID, collateralMint);
}

async function getSplUiBalance(conn, owner, mint) {
  const ata = getAssociatedTokenAddressSync(mint, owner, true);
  try {
    const bal = await conn.getTokenAccountBalance(ata, "confirmed");
    return Number(bal.value.uiAmount || 0);
  } catch {
    return 0;
  }
}

// Accrual-aware pm-AMM Gaussian curve math
const pmBase = (u) => u * capitalPhi(u) + phi(u);

function solveU(f, df, target, increasing) {
  let lo = -12;
  let hi = 12;
  if (increasing) {
    while (f(lo) > target && lo > -80) lo *= 2;
    while (f(hi) < target && hi < 80) hi *= 2;
  } else {
    while (f(lo) < target && lo > -80) lo *= 2;
    while (f(hi) > target && hi < 80) hi *= 2;
  }
  let u = 0;
  for (let i = 0; i < 52; i++) {
    const err = f(u) - target;
    if (Math.abs(err) <= 1e-13 || hi - lo <= 1e-14) return u;
    if (increasing ? err < 0 : err > 0) lo = u;
    else hi = u;
    const slope = df(u);
    const newton = Math.abs(slope) > 1e-9 ? u - err / slope : (lo + hi) * 0.5;
    u = newton > lo && newton < hi ? newton : (lo + hi) * 0.5;
  }
  return (lo + hi) * 0.5;
}

const xFromY = (y, L) => y - L * solveU(pmBase, capitalPhi, y / L, true);
const yFromX = (x, L) => {
  const u = solveU(
    (v) => pmBase(v) - v,
    (v) => capitalPhi(v) - 1,
    x / L,
    false,
  );
  return x + u * L;
};

function getAccruedMarketState(m, now = Math.floor(Date.now() / 1000)) {
  const endTs = m.endTs.toNumber();
  const lZero = i80f48ToNumber(m.lZero);
  const lEff = lZero * Math.sqrt(Math.max(endTs - now, 1));
  const lLast = lZero * Math.sqrt(Math.max(endTs - m.lastAccrualTs.toNumber(), 1));
  const scale = lLast > 0 ? lEff / lLast : 0;
  const x = i80f48ToNumber(m.reserveYes) * scale;
  const y = i80f48ToNumber(m.reserveNo) * scale;
  const price = lEff > 0 ? capitalPhi((y - x) / lEff) : 0.5;
  return { x, y, lZero, lEff, price, endTs };
}

function quoteUsdcSwap(state, direction, amountInRaw) {
  const feeIn = Math.floor((amountInRaw * 200) / 10_000);
  const dIn = amountInRaw - feeIn;
  const L = state.lEff;
  if (dIn <= 0 || L <= 0) return { out: 0, priceAfter: state.price };
  if (direction === "usdcToYes") {
    const xNew = xFromY(state.y + dIn, L);
    const yNew = state.y + dIn;
    return {
      out: Math.max(0, Math.floor(dIn + (state.x - xNew))),
      priceAfter: capitalPhi((yNew - xNew) / L),
    };
  }
  // usdcToNo
  const yNew = yFromX(state.x + dIn, L);
  const xNew = state.x + dIn;
  return {
    out: Math.max(0, Math.floor(dIn + (state.y - yNew))),
    priceAfter: capitalPhi((yNew - xNew) / L),
  };
}

function solveUsdcSwapToTargetProb(state, targetProb) {
  if (Math.abs(state.price - targetProb) <= 0.015) return null;
  const direction = state.price > targetProb ? "usdcToNo" : "usdcToYes";
  let lo = 1_000_000; // $1
  let hi = 3_000_000_000; // $3,000
  for (let i = 0; i < 44; i++) {
    const mid = Math.floor((lo + hi) / 2);
    const q = quoteUsdcSwap(state, direction, mid);
    if (direction === "usdcToNo") {
      if (q.priceAfter > targetProb) lo = mid;
      else hi = mid;
    } else {
      if (q.priceAfter < targetProb) lo = mid;
      else hi = mid;
    }
  }
  const amountInRaw = Math.floor((lo + hi) / 2);
  const quote = quoteUsdcSwap(state, direction, amountInRaw);
  return { direction, amountInRaw, quote };
}

async function ensureAtasIdempotent(conn, payerKp, entries) {
  const unique = [];
  const seen = new Set();
  for (const e of entries) {
    const ata = getAssociatedTokenAddressSync(e.mint, e.owner, Boolean(e.allowOffCurve));
    const key = ata.toBase58();
    if (!seen.has(key)) {
      seen.add(key);
      unique.push({ ...e, ata });
    }
  }
  const infos = await conn.getMultipleAccountsInfo(
    unique.map((u) => u.ata),
    "confirmed",
  );
  const missing = unique.filter((_, idx) => !infos[idx]);
  const sigs = [];
  for (let i = 0; i < missing.length; i += 6) {
    const chunk = missing.slice(i, i + 6);
    const tx = new Transaction().add(
      ComputeBudgetProgram.setComputeUnitLimit({ units: 300_000 }),
      ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 2_000 }),
    );
    for (const item of chunk) {
      tx.add(
        createAssociatedTokenAccountIdempotentInstruction(
          payerKp.publicKey,
          item.ata,
          item.owner,
          item.mint,
        ),
      );
    }
    const sig = await sendAndConfirmTransaction(conn, tx, [payerKp], {
      commitment: "confirmed",
    });
    sigs.push(sig);
  }
  return { createdCount: missing.length, signatures: sigs };
}

async function requestMusdcFaucet(conn, walletBase58) {
  try {
    const res = await fetch(FAUCET_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ wallet: walletBase58, role: "player" }),
    });
    const body = await res.json().catch(() => ({}));
    if (res.ok && body.ok) {
      if (body.signature) {
        await conn.confirmTransaction(body.signature, "confirmed").catch(() => {});
      }
      return { funded: true, signature: body.signature, amount: body.amount ?? 1000 };
    }
    return { funded: false, reason: body.error || `HTTP ${res.status}` };
  } catch (err) {
    return { funded: false, reason: err instanceof Error ? err.message : String(err) };
  }
}

async function main() {
  if (!fs.existsSync(WALLET_FILE)) {
    throw new Error("Missing devnet-wallet.json builder keypair.");
  }
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_FILE, "utf8"));
  const builderKp = Keypair.fromSecretKey(
    Uint8Array.from(JSON.parse(fs.readFileSync(WALLET_FILE, "utf8"))),
  );
  const demoKp = Keypair.fromSecretKey(bs58.decode(manifest.demoPlayerSecretBase58));

  const conn = new Connection(resolveDevnetRpcInMemory(), "confirmed");
  const builderCusdcClient = makeClient(conn, builderKp, CUSDC_MINT);
  const demoCusdcClient = makeClient(conn, demoKp, CUSDC_MINT);
  const readMusdcClient = PmAmmClient.readOnly(conn, PROGRAM_ID, MUSDC_MINT);

  const txLog = [];

  const builderSol = (await conn.getBalance(builderKp.publicKey)) / LAMPORTS_PER_SOL;
  let builderCusdc = await getSplUiBalance(conn, builderKp.publicKey, CUSDC_MINT);
  console.log(
    `[Init] Builder ${builderKp.publicKey.toBase58()} | SOL=${builderSol.toFixed(4)} | cUSDC=${builderCusdc.toFixed(2)}`,
  );

  // Ensure builder holds >= 25,000 cUSDC for pool deepening + rebalancing
  if (builderCusdc < 25_000) {
    const builderCusdcAta = getAssociatedTokenAddressSync(CUSDC_MINT, builderKp.publicKey);
    await ensureAtasIdempotent(conn, builderKp, [
      { owner: builderKp.publicKey, mint: CUSDC_MINT },
    ]);
    const mintSig = await mintTo(
      conn,
      builderKp,
      CUSDC_MINT,
      builderCusdcAta,
      builderKp,
      50_000 * USDC_MICRO,
    );
    txLog.push({ step: "mint_builder_cusdc", signature: mintSig });
    builderCusdc = await getSplUiBalance(conn, builderKp.publicKey, CUSDC_MINT);
    console.log(`[Mint] Topped builder cUSDC -> ${builderCusdc.toFixed(2)} (${mintSig})`);
  }

  // -------------------------------------------------------------------------
  // 1. Deepen ($380+ cUSDC/leg) & Rebalance BTC Dec 16 and ETH Dec 16 Strips
  // -------------------------------------------------------------------------
  const targetAssets = ["BTC", "ETH"];
  for (const stripEntry of manifest.strips) {
    if (!targetAssets.includes(stripEntry.asset)) continue;
    console.log(`\n[Strip] Upgrading ${stripEntry.asset} (${stripEntry.groupName})`);

    const legPdas = stripEntry.legPdas.map((s) => new PublicKey(s));

    // Pre-create builder YES/NO/cUSDC + DAO cUSDC ATAs for all 4 legs
    const ataList = [
      { owner: builderKp.publicKey, mint: CUSDC_MINT },
      { owner: PROTOCOL_DAO, mint: CUSDC_MINT, allowOffCurve: true },
    ];
    for (const lp of legPdas) {
      ataList.push({ owner: builderKp.publicKey, mint: builderCusdcClient.yesMint(lp) });
      ataList.push({ owner: builderKp.publicKey, mint: builderCusdcClient.noMint(lp) });
    }
    await ensureAtasIdempotent(conn, builderKp, ataList);

    for (let i = 0; i < legPdas.length; i++) {
      const legPda = legPdas[i];
      const legName = stripEntry.legNames[i];
      let mkt = await builderCusdcClient.fetchMarket(legPda);
      let st = getAccruedMarketState(mkt);
      const currentDepthUsdc = st.lEff / USDC_MICRO;

      // (a) Deposit $380 cUSDC liquidity if effective depth < $420
      if (currentDepthUsdc < 420) {
        const depositAmt = 380;
        const depSig = await builderCusdcClient.send.depositLiquidity(legPda, depositAmt);
        txLog.push({
          step: `${stripEntry.asset}_leg${i}_deposit_${depositAmt}`,
          signature: depSig,
        });
        console.log(
          `  [LP] ${stripEntry.asset} Leg ${i} (${legName}): +$${depositAmt} cUSDC -> ${depSig}`,
        );
        mkt = await builderCusdcClient.fetchMarket(legPda);
        st = getAccruedMarketState(mkt);
      }

      // (b) Rebalance leg odds toward 25.2% if outside [23.0%, 27.5%]
      if (st.price > 0.275 || st.price < 0.23) {
        const plan = solveUsdcSwapToTargetProb(st, 0.252);
        if (plan) {
          if (!mkt.authority.equals(builderKp.publicKey)) {
            await ensureAtasIdempotent(conn, builderKp, [
              { owner: mkt.authority, mint: CUSDC_MINT, allowOffCurve: true },
            ]);
          }
          const swapIx = await builderCusdcClient.ix.swap({
            signer: builderKp.publicKey,
            market: legPda,
            direction: plan.direction,
            amountIn: new BN(plan.amountInRaw),
            minOutput: new BN(Math.floor(plan.quote.out * 0.95)),
            creatorAuthority: mkt.authority,
            collateralMint: CUSDC_MINT,
          });
          const tx = new Transaction().add(
            ComputeBudgetProgram.setComputeUnitLimit({ units: 950_000 }),
            ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 2_500 }),
            swapIx,
          );
          const swapSig = await sendAndConfirmTransaction(conn, tx, [builderKp], {
            commitment: "confirmed",
          });
          txLog.push({
            step: `${stripEntry.asset}_leg${i}_rebalance_${plan.direction}`,
            signature: swapSig,
          });
          const afterMkt = await builderCusdcClient.fetchMarket(legPda);
          const afterSt = getAccruedMarketState(afterMkt);
          console.log(
            `  [Rebalance] ${stripEntry.asset} Leg ${i} (${legName}): ${(st.price * 100).toFixed(2)}% -> ${(afterSt.price * 100).toFixed(2)}% via ${plan.direction} ($${(plan.amountInRaw / USDC_MICRO).toFixed(2)}) -> ${swapSig}`,
          );
        }
      } else {
        console.log(
          `  [OK] ${stripEntry.asset} Leg ${i} (${legName}): P=${(st.price * 100).toFixed(2)}%, lEff=$${(st.lEff / USDC_MICRO).toFixed(1)}`,
        );
      }
    }
  }

  // -------------------------------------------------------------------------
  // 2. Demo Player mUSDC Funding (>= 1,000 mUSDC) + SOL Band ATA Setup
  // -------------------------------------------------------------------------
  let demoMusdc = await getSplUiBalance(conn, demoKp.publicKey, MUSDC_MINT);
  console.log(`\n[Demo] Initial mUSDC balance: ${demoMusdc.toFixed(2)}`);

  if (demoMusdc < 1000) {
    // First try faucet directly for Demo Player
    const faucetDemo = await requestMusdcFaucet(conn, demoKp.publicKey.toBase58());
    if (faucetDemo.funded) {
      txLog.push({ step: "demo_musdc_faucet", signature: faucetDemo.signature });
      console.log(`  [Faucet] Funded Demo Player +${faucetDemo.amount} mUSDC -> ${faucetDemo.signature}`);
    }
    demoMusdc = await getSplUiBalance(conn, demoKp.publicKey, MUSDC_MINT);
  }

  if (demoMusdc < 1000) {
    // Secondary source: check/faucet Builder mUSDC and transfer to Demo Player
    let builderMusdc = await getSplUiBalance(conn, builderKp.publicKey, MUSDC_MINT);
    if (builderMusdc < 1000) {
      const faucetBuilder = await requestMusdcFaucet(conn, builderKp.publicKey.toBase58());
      if (faucetBuilder.funded) {
        txLog.push({ step: "builder_musdc_faucet", signature: faucetBuilder.signature });
      }
      builderMusdc = await getSplUiBalance(conn, builderKp.publicKey, MUSDC_MINT);
    }
    const needed = Math.ceil(1000 - demoMusdc);
    if (builderMusdc >= needed && needed > 0) {
      await ensureAtasIdempotent(conn, builderKp, [
        { owner: demoKp.publicKey, mint: MUSDC_MINT },
      ]);
      const srcAta = getAssociatedTokenAddressSync(MUSDC_MINT, builderKp.publicKey);
      const dstAta = getAssociatedTokenAddressSync(MUSDC_MINT, demoKp.publicKey);
      const xferTx = new Transaction().add(
        ComputeBudgetProgram.setComputeUnitLimit({ units: 120_000 }),
        ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 2_000 }),
        createTransferInstruction(srcAta, dstAta, builderKp.publicKey, needed * USDC_MICRO),
      );
      const xferSig = await sendAndConfirmTransaction(conn, xferTx, [builderKp], {
        commitment: "confirmed",
      });
      txLog.push({ step: "transfer_musdc_to_demo", signature: xferSig });
      demoMusdc = await getSplUiBalance(conn, demoKp.publicKey, MUSDC_MINT);
      console.log(`  [Transfer] Transferred ${needed} mUSDC to Demo Player -> ${xferSig}`);
    }
  }

  // Pre-initialize Demo Player YES/NO ATAs + mUSDC ATAs on all 3 legs of SOL Band
  const solBandMarkets = await Promise.all(
    SOL_BAND_LEG_PDAS.map((p) => readMusdcClient.fetchMarket(p)),
  );
  const solBandAtas = [
    { owner: demoKp.publicKey, mint: MUSDC_MINT },
    { owner: PROTOCOL_DAO, mint: MUSDC_MINT, allowOffCurve: true },
  ];
  SOL_BAND_LEG_PDAS.forEach((legPda, idx) => {
    solBandAtas.push({ owner: demoKp.publicKey, mint: readMusdcClient.yesMint(legPda) });
    solBandAtas.push({ owner: demoKp.publicKey, mint: readMusdcClient.noMint(legPda) });
    const auth = solBandMarkets[idx]?.authority;
    if (auth) {
      solBandAtas.push({ owner: auth, mint: MUSDC_MINT, allowOffCurve: true });
    }
  });
  const solBandAtaRes = await ensureAtasIdempotent(conn, builderKp, solBandAtas);
  for (const sig of solBandAtaRes.signatures) {
    txLog.push({ step: "demo_sol_band_atas", signature: sig });
  }
  console.log(
    `  [ATAs] SOL Band Demo Player ATAs verified (created ${solBandAtaRes.createdCount} new ATAs)`,
  );

  // -------------------------------------------------------------------------
  // 3. Demo Player Live LP Position ($50 cUSDC on SOL Dec 16 Leg 0)
  // -------------------------------------------------------------------------
  const demoLpPda = deriveLpPosition(PROGRAM_ID, SOL_DEC16_LEG0_PDA, demoKp.publicKey);
  let demoLpAcct = await demoCusdcClient.program.account.lpPosition.fetchNullable(demoLpPda);
  let demoLpShares = demoLpAcct
    ? i80f48ToNumber(demoLpAcct.lpShares ?? demoLpAcct.shares)
    : 0;

  if (demoLpShares <= 0) {
    const lpSig = await demoCusdcClient.send.depositLiquidity(SOL_DEC16_LEG0_PDA, 50);
    txLog.push({ step: "demo_deposit_lp_sol_leg0", signature: lpSig });
    demoLpAcct = await demoCusdcClient.program.account.lpPosition.fetchNullable(demoLpPda);
    demoLpShares = demoLpAcct
      ? i80f48ToNumber(demoLpAcct.lpShares ?? demoLpAcct.shares)
      : 0;
    console.log(
      `  [Demo LP] Deposited 50 cUSDC into SOL Dec 16 Leg 0 (shares=${demoLpShares.toFixed(4)}) -> ${lpSig}`,
    );
  } else {
    console.log(`  [Demo LP] Existing LP shares on SOL Dec 16 Leg 0: ${demoLpShares.toFixed(4)}`);
  }

  // -------------------------------------------------------------------------
  // 4. Demo Player Live Duel BetCommit ($25 cUSDC Yes on SOL Duel)
  // -------------------------------------------------------------------------
  const nowSec = Math.floor(Date.now() / 1000);
  const solDuelVault = await demoCusdcClient.program.account.betVault.fetchNullable(
    SOL_DUEL_BET_VAULT_PDA,
  );
  const demoBetPosPda = deriveBetPositionPda(
    PROGRAM_ID,
    SOL_DUEL_BET_VAULT_PDA,
    demoKp.publicKey,
  );
  let demoBetPos = await demoCusdcClient.program.account.betPosition.fetchNullable(demoBetPosPda);

  if (
    !demoBetPos &&
    solDuelVault &&
    solDuelVault.commitEndTs &&
    solDuelVault.commitEndTs.toNumber() > nowSec + 30
  ) {
    const commitSig = await demoCusdcClient.send.betCommit(SOL_DUEL_BET_VAULT_PDA, "yes", 25);
    txLog.push({ step: "demo_bet_commit_sol_duel", signature: commitSig });
    demoBetPos = await demoCusdcClient.program.account.betPosition.fetchNullable(demoBetPosPda);
    console.log(`  [Demo Duel] Committed 25 cUSDC Yes on SOL Duel -> ${commitSig}`);
  } else {
    console.log(`  [Demo Duel] BetPosition already present or window closed:`, Boolean(demoBetPos));
  }

  // Restore Demo Player liquid cUSDC balance to >= 24,980 cUSDC after LP + Duel seeding
  let demoCusdc = await getSplUiBalance(conn, demoKp.publicKey, CUSDC_MINT);
  if (demoCusdc < 24_980) {
    const topupMicro = Math.round((24_980 - demoCusdc) * USDC_MICRO);
    if (topupMicro > 0) {
      const demoCusdcAta = getAssociatedTokenAddressSync(CUSDC_MINT, demoKp.publicKey);
      const topupSig = await mintTo(
        conn,
        builderKp,
        CUSDC_MINT,
        demoCusdcAta,
        builderKp,
        topupMicro,
      );
      txLog.push({ step: "restore_demo_cusdc_24980", signature: topupSig });
      demoCusdc = await getSplUiBalance(conn, demoKp.publicKey, CUSDC_MINT);
      console.log(`  [Top-up] Restored Demo Player liquid cUSDC -> ${demoCusdc.toFixed(2)} (${topupSig})`);
    }
  }

  // -------------------------------------------------------------------------
  // 5. Final Live Verification Summary
  // -------------------------------------------------------------------------
  console.log("\n================ FINAL LIVE DEVNET VERIFICATION ================");
  const finalDemoSol = (await conn.getBalance(demoKp.publicKey)) / LAMPORTS_PER_SOL;
  const finalDemoCusdc = await getSplUiBalance(conn, demoKp.publicKey, CUSDC_MINT);
  const finalDemoMusdc = await getSplUiBalance(conn, demoKp.publicKey, MUSDC_MINT);
  console.log(
    `Demo Player (${demoKp.publicKey.toBase58()}): SOL=${finalDemoSol.toFixed(4)} | cUSDC=${finalDemoCusdc.toFixed(2)} | mUSDC=${finalDemoMusdc.toFixed(2)} | LP_shares=${demoLpShares.toFixed(4)} | DuelCommitted=${Boolean(demoBetPos)}`,
  );

  for (const stripEntry of manifest.strips) {
    const pdas = stripEntry.legPdas.map((s) => new PublicKey(s));
    const mkts = await Promise.all(pdas.map((p) => builderCusdcClient.fetchMarket(p)));
    const probs = mkts.map((m) => getAccruedMarketState(m).price * 100);
    const depths = mkts.map((m) => getAccruedMarketState(m).lEff / USDC_MICRO);
    const sumP = probs.reduce((a, b) => a + b, 0);
    console.log(
      `${stripEntry.asset} Dec 16 (${stripEntry.groupPda}): legs=[${probs.map((p) => `${p.toFixed(2)}%`).join(", ")}] | SumP=${sumP.toFixed(2)}% | depths=[${depths.map((d) => `$${d.toFixed(0)}`).join(", ")}]`,
    );
  }

  console.log("\nExecuted On-Chain Transactions:");
  for (const item of txLog) {
    console.log(`  - ${item.step}: ${item.signature}`);
  }
  process.exit(0);
}

main().catch((err) => {
  console.error("Upgrade failed:", err instanceof Error ? err.message : String(err));
  process.exit(1);
});
