#!/usr/bin/env node
/**
 * Headless Chromium Visual & Functional QA Script (Playwright).
 * Captures real 1440x900 desktop & 390x844 mobile PNG screenshots into the scratch
 * artifact directory so we can visually audit every pixel via read_file.
 */
import { chromium } from "playwright";
import fs from "fs";
import path from "path";

const URL = process.env.QA_URL || "http://127.0.0.1:4173/";
const OUT_DIR =
  process.env.QA_OUT_DIR ||
  "/root/.gemini/antigravity/brain/5c09b1b4-b26d-47ea-b457-8c4efa892b51/scratch";

fs.mkdirSync(OUT_DIR, { recursive: true });

const pageErrors = [];
const consoleErrors = [];

const browser = await chromium.launch({ headless: true });
try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();

  page.on("pageerror", (err) => pageErrors.push(err.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") {
      const txt = msg.text();
      if (!txt.includes("429") && !txt.includes("faucet")) {
        consoleErrors.push(txt);
      }
    }
  });

  await page.goto(URL, { waitUntil: "networkidle", timeout: 30_000 });
  // Wait for live Solana Devnet data + TradingView canvas render
  await page.waitForSelector("canvas", { timeout: 15_000 });
  await page.waitForTimeout(3500);

  // 1. Desktop Main Above-the-Fold Workbench
  await page.screenshot({ path: path.join(OUT_DIR, "01-workbench-desktop.png"), fullPage: false });

  // Hover on Payoff SVG to verify live scrub readout
  const svgBox = await page.locator('svg[role="img"]').boundingBox();
  if (svgBox) {
    await page.mouse.move(svgBox.x + svgBox.width * 0.78, svgBox.y + svgBox.height * 0.5);
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(OUT_DIR, "02-payoff-hover.png"), fullPage: false });
  }

  // 2. Arbitrage tab + SOL Dec 19 strip (live +8% Dutch-Book arb!)
  const solDec19Btn = page.getByRole("button", { name: /SOL BAND/i }).first();
  if (await solDec19Btn.isVisible()) {
    await solDec19Btn.click();
    await page.waitForTimeout(1500);
  }
  await page.getByRole("button", { name: /^Arbitrage/i }).first().click();
  await page.waitForTimeout(400);
  await page.getByRole("button", { name: /^Arbitrage/i }).last().click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(OUT_DIR, "03-arbitrage-desktop.png"), fullPage: false });

  // 3. Duels & Liquidity tabs
  await page.getByRole("button", { name: /^Duels$/i }).click();
  await page.waitForTimeout(1800);
  await page.screenshot({ path: path.join(OUT_DIR, "04-duels.png"), fullPage: true });

  await page.getByRole("button", { name: /Liquidity & LVR/i }).click();
  await page.waitForTimeout(600);
  await page.screenshot({ path: path.join(OUT_DIR, "05-liquidity-lvr.png"), fullPage: true });

  // 4. Mobile 390x844 check
  const mobileCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const mPage = await mobileCtx.newPage();
  mPage.on("pageerror", (err) => pageErrors.push("MOBILE: " + err.message));
  await mPage.goto(URL, { waitUntil: "networkidle", timeout: 30_000 });
  await mPage.waitForTimeout(3000);
  await mPage.screenshot({ path: path.join(OUT_DIR, "06-mobile.png"), fullPage: false });
  await mobileCtx.close();

  console.log("Screenshots captured to:", OUT_DIR);
  console.log("Page errors:", pageErrors.length, pageErrors);
  console.log("Console errors:", consoleErrors.length, consoleErrors);
  if (pageErrors.length > 0) process.exit(1);
} finally {
  await browser.close();
}
