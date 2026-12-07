#!/usr/bin/env node
/**
 * CONTOUR — Headless Chromium Visual QA, Core Web Vitals & WCAG 2.1 AA Benchmark Suite
 *
 * Measures:
 *   1. Real Core Web Vitals (TTFB, FCP, LCP, session-windowed CLS) + JS/CSS transfer & decoded KB
 *   2. Accessibility (lang/title/viewport/main, missing ARIA names, orphaned inputs,
 *      canvas-composited WCAG 2.1 AA contrast ratios, 0px horizontal overflow, tap targets)
 *   3. Full 11-view interactive E2E matrix:
 *      01-workbench-desktop, 02-payoff-hover, 03-cmdk-palette, 04-payoff-heatmap,
 *      05-preflight-xray, 06-arbitrage-desktop, 07-duels-desktop, 08-liquidity-lvr-desktop,
 *      09-create-strip-modal, 10-mobile-workbench, 11-mobile-order-drawer
 */
import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";

const URL_TARGET = process.env.QA_URL || "http://127.0.0.1:4173/";
const OUT_DIR = process.env.QA_OUT_DIR || path.resolve(process.cwd(), "test-results/visual-qa");
const STRICT = process.env.QA_STRICT === "1" || process.argv.includes("--strict");

const CWV_BUDGETS = {
  ttfbMs: 800,
  fcpMs: 1800,
  lcpMs: 2500,
  cls: 0.1,
  maxJsTransferKb: 1400,
  maxJsDecodedKb: 1600,
};

fs.mkdirSync(OUT_DIR, { recursive: true });

const CWV_INIT_SCRIPT = () => {
  window.__CONTOUR_CWV__ = {
    fcpMs: null,
    lcpMs: null,
    lcpElement: null,
    cls: 0,
    clsEntries: [],
  };

  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (entry.name === "first-contentful-paint" && window.__CONTOUR_CWV__.fcpMs === null) {
          window.__CONTOUR_CWV__.fcpMs = entry.startTime;
        }
      }
    }).observe({ type: "paint", buffered: true });
  } catch {}

  try {
    new PerformanceObserver((list) => {
      const entries = list.getEntries();
      const last = entries[entries.length - 1];
      if (last) {
        window.__CONTOUR_CWV__.lcpMs = last.startTime;
        const el = last.element;
        window.__CONTOUR_CWV__.lcpElement = el
          ? `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}`
          : "canvas-or-text";
      }
    }).observe({ type: "largest-contentful-paint", buffered: true });
  } catch {}

  try {
    let sessionValue = 0;
    let sessionEntries = [];
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (entry.hadRecentInput) continue;
        const first = sessionEntries[0];
        const prev = sessionEntries[sessionEntries.length - 1];
        if (
          sessionValue &&
          prev &&
          first &&
          entry.startTime - prev.startTime < 1000 &&
          entry.startTime - first.startTime < 5000
        ) {
          sessionValue += entry.value;
          sessionEntries.push(entry);
        } else {
          sessionValue = entry.value;
          sessionEntries = [entry];
        }
        if (sessionValue > window.__CONTOUR_CWV__.cls) {
          window.__CONTOUR_CWV__.cls = sessionValue;
          window.__CONTOUR_CWV__.clsEntries = sessionEntries.map((e) => ({
            value: Number(e.value.toFixed(4)),
            startTimeMs: Math.round(e.startTime),
          }));
        }
      }
    }).observe({ type: "layout-shift", buffered: true });
  } catch {}
};

async function runA11yAudit(page, surfaceName, isMobile = false) {
  return page.evaluate(
    ({ surface, mobile }) => {
      const isVisible = (el) => {
        if (!el || el.closest('[aria-hidden="true"]')) return false;
        const st = window.getComputedStyle(el);
        if (st.display === "none" || st.visibility === "hidden" || Number(st.opacity) === 0) {
          return false;
        }
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      };

      const describeEl = (el) => {
        const tag = el.tagName.toLowerCase();
        const id = el.id ? `#${el.id}` : "";
        const testId = el.getAttribute("data-testid")
          ? `[data-testid="${el.getAttribute("data-testid")}"]`
          : "";
        const txt = (el.innerText || el.textContent || "").trim().replace(/\s+/g, " ").slice(0, 36);
        return `${tag}${id}${testId}${txt ? `("${txt}")` : ""}`;
      };

      const canvas = document.createElement("canvas");
      canvas.width = 1;
      canvas.height = 1;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      const parseColor = (cssColor) => {
        if (!cssColor || cssColor === "transparent") return [0, 0, 0, 0];
        ctx.clearRect(0, 0, 1, 1);
        ctx.fillStyle = "#00000000";
        ctx.fillStyle = cssColor;
        ctx.fillRect(0, 0, 1, 1);
        const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
        return [r, g, b, a / 255];
      };

      const compositeOver = (fg, bg) => {
        const a = fg[3] + bg[3] * (1 - fg[3]);
        if (a <= 0) return [11, 13, 17, 1];
        return [
          Math.round((fg[0] * fg[3] + bg[0] * bg[3] * (1 - fg[3])) / a),
          Math.round((fg[1] * fg[3] + bg[1] * bg[3] * (1 - fg[3])) / a),
          Math.round((fg[2] * fg[3] + bg[2] * bg[3] * (1 - fg[3])) / a),
          a,
        ];
      };

      const resolveEffectiveBg = (el) => {
        const layers = [];
        let cur = el;
        while (cur && cur.nodeType === 1) {
          const rgba = parseColor(window.getComputedStyle(cur).backgroundColor);
          if (rgba[3] > 0) layers.push(rgba);
          if (rgba[3] >= 0.999) break;
          cur = cur.parentElement;
        }
        let acc = [11, 13, 17, 1];
        for (let i = layers.length - 1; i >= 0; i--) {
          acc = compositeOver(layers[i], acc);
        }
        return acc;
      };

      const luminance = ([r, g, b]) => {
        const lin = [r, g, b].map((v) => {
          const s = v / 255;
          return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
        });
        return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
      };

      const contrastRatio = (c1, c2) => {
        const l1 = luminance(c1);
        const l2 = luminance(c2);
        return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
      };

      const viewportMeta = document.querySelector('meta[name="viewport"]')?.getAttribute("content") || "";
      const globalIssues = [];
      if (!document.documentElement.lang) globalIssues.push("Missing <html lang>");
      if (!document.title.trim()) globalIssues.push("Missing <title>");
      if (/user-scalable\s*=\s*no/i.test(viewportMeta)) {
        globalIssues.push("Viewport disables pinch-zoom");
      }
      if (!document.querySelector("main")) globalIssues.push("Missing <main> landmark");

      const getAccessibleName = (el) => {
        const ariaLabel = el.getAttribute("aria-label")?.trim();
        if (ariaLabel) return ariaLabel;
        const labelledBy = el.getAttribute("aria-labelledby");
        if (labelledBy) {
          const joined = labelledBy
            .split(/\s+/)
            .map((id) => document.getElementById(id)?.textContent?.trim() || "")
            .join(" ")
            .trim();
          if (joined) return joined;
        }
        const text = (el.innerText || el.textContent || "").trim();
        if (text) return text;
        const title = el.getAttribute("title")?.trim() || el.querySelector("title")?.textContent?.trim();
        if (title) return title;
        const imgAlt = el.querySelector("img[alt]")?.getAttribute("alt")?.trim();
        return imgAlt || "";
      };

      const missingAria = [];
      for (const el of document.querySelectorAll(
        'button, a[href], [role="button"], [role="tab"], [role="switch"], svg[role="img"]',
      )) {
        if (!isVisible(el)) continue;
        if (!getAccessibleName(el)) {
          missingAria.push(describeEl(el));
        }
      }

      const orphanedInputs = [];
      for (const input of document.querySelectorAll('input:not([type="hidden"]), select, textarea')) {
        if (!isVisible(input)) continue;
        const hasFor = input.id && document.querySelector(`label[for="${CSS.escape(input.id)}"]`);
        const hasWrap = Boolean(input.closest("label"));
        const hasAria = Boolean(
          input.getAttribute("aria-label")?.trim() || input.getAttribute("aria-labelledby")?.trim(),
        );
        if (!hasFor && !hasWrap && !hasAria) {
          orphanedInputs.push({
            tag: input.tagName.toLowerCase(),
            id: input.id || "",
            placeholder: input.getAttribute("placeholder") || "",
          });
        }
      }

      const lowContrast = [];
      const candidates = document.querySelectorAll("button, a, label, th, td, h1, h2, h3, span, p");
      for (const el of candidates) {
        if (!isVisible(el) || el.hasAttribute("disabled") || el.closest(".sr-only")) continue;
        const hasDirectText = Array.from(el.childNodes).some(
          (n) => n.nodeType === Node.TEXT_NODE && n.textContent.trim().length > 0,
        );
        if (!hasDirectText) continue;

        const st = window.getComputedStyle(el);
        const fontSize = parseFloat(st.fontSize) || 12;
        const fontWeight = parseInt(st.fontWeight, 10) || 400;
        const isLarge = fontSize >= 24 || (fontSize >= 18.66 && fontWeight >= 700);
        const minRatio = isLarge ? 3.0 : 4.5;

        const bg = resolveEffectiveBg(el);
        const fgRaw = parseColor(st.color);
        const fg = fgRaw[3] < 1 ? compositeOver(fgRaw, bg) : fgRaw;
        const ratio = contrastRatio(fg, bg);

        if (ratio < minRatio && lowContrast.length < 25) {
          lowContrast.push({
            element: describeEl(el),
            ratio: Number(ratio.toFixed(2)),
            required: minRatio,
            fontSizePx: fontSize,
          });
        }
      }

      const undersizedTargets = [];
      const minEdge = mobile ? 24 : 20;
      for (const el of document.querySelectorAll('button, a[href], input, select, [role="tab"]')) {
        if (!isVisible(el) || el.closest(".sr-only")) continue;
        if (el.tagName === "A" && window.getComputedStyle(el).display === "inline") continue;
        const r = el.getBoundingClientRect();
        if ((r.width < minEdge || r.height < minEdge) && undersizedTargets.length < 25) {
          undersizedTargets.push({
            element: describeEl(el),
            width: Math.round(r.width),
            height: Math.round(r.height),
          });
        }
      }

      return {
        surface,
        horizontalOverflowPx: Math.max(
          0,
          Math.round(document.documentElement.scrollWidth - window.innerWidth),
        ),
        globalIssues,
        missingAriaCount: missingAria.length,
        missingAria,
        orphanedInputsCount: orphanedInputs.length,
        orphanedInputs,
        lowContrastCount: lowContrast.length,
        lowContrast,
        undersizedTargetsCount: undersizedTargets.length,
        undersizedTargets,
      };
    },
    { surface: surfaceName, mobile: isMobile },
  );
}

async function firstVisible(page, locators) {
  for (const loc of locators) {
    try {
      if ((await loc.count()) > 0 && (await loc.first().isVisible())) {
        return loc.first();
      }
    } catch {}
  }
  return null;
}

const report = {
  timestamp: new Date().toISOString(),
  url: URL_TARGET,
  strict: STRICT,
  coreWebVitals: null,
  bundles: null,
  features: {},
  a11y: [],
  screenshots: [],
  pageErrors: [],
  consoleErrors: [],
  failedSameOriginAssets: [],
};

const browser = await chromium.launch({ headless: true });

try {
  // PHASE 1: DESKTOP (1440x900 @ 2x DPR)
  const desktopCtx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 2,
  });
  await desktopCtx.addInitScript(CWV_INIT_SCRIPT);
  const page = await desktopCtx.newPage();

  const originHost = new URL(URL_TARGET).origin;
  const networkAssets = [];

  page.on("pageerror", (err) => report.pageErrors.push(`DESKTOP: ${err.message}`));
  page.on("console", (msg) => {
    if (msg.type() === "error") {
      const txt = msg.text();
      if (!/429|Too Many Requests|faucet|WebSocket/i.test(txt)) {
        report.consoleErrors.push(txt);
      }
    }
  });
  page.on("response", async (res) => {
    const url = res.url();
    const status = res.status();
    if (url.startsWith(originHost) && status >= 400) {
      report.failedSameOriginAssets.push({ url, status });
    }
    if (url.startsWith(originHost) && /\.(m?js|css)(\?|$)/i.test(url)) {
      let bodyBytes = 0;
      try {
        bodyBytes = (await res.body()).byteLength;
      } catch {}
      networkAssets.push({
        file: url.replace(originHost, ""),
        type: /\.css(\?|$)/i.test(url) ? "css" : "js",
        status,
        decodedBytes: bodyBytes,
      });
    }
  });

  await page.goto(URL_TARGET, { waitUntil: "domcontentloaded", timeout: 30_000 });
  await page.waitForSelector("canvas", { timeout: 15_000 });
  await page
    .waitForFunction(() => document.querySelectorAll("nav button").length >= 2, { timeout: 12_000 })
    .catch(() => {});
  await page.waitForTimeout(2200);

  const perfSnapshot = await page.evaluate(() => {
    const nav = performance.getEntriesByType("navigation")[0];
    const resources = performance.getEntriesByType("resource");
    const jsRes = resources.filter((r) => r.initiatorType === "script" || /\.m?js(\?|$)/i.test(r.name));
    const cssRes = resources.filter((r) => r.initiatorType === "link" && /\.css(\?|$)/i.test(r.name));
    const sum = (arr, key) => arr.reduce((acc, item) => acc + (item[key] || 0), 0);
    return {
      ttfbMs: nav ? Math.round(nav.responseStart - nav.startTime) : null,
      fcpMs: window.__CONTOUR_CWV__?.fcpMs != null ? Math.round(window.__CONTOUR_CWV__.fcpMs) : null,
      lcpMs: window.__CONTOUR_CWV__?.lcpMs != null ? Math.round(window.__CONTOUR_CWV__.lcpMs) : null,
      lcpElement: window.__CONTOUR_CWV__?.lcpElement || null,
      cls: Number((window.__CONTOUR_CWV__?.cls ?? 0).toFixed(4)),
      jsTransferBytes: sum(jsRes, "transferSize"),
      jsEncodedBytes: sum(jsRes, "encodedBodySize"),
      jsDecodedBytes: sum(jsRes, "decodedBodySize"),
      cssTransferBytes: sum(cssRes, "transferSize"),
      cssDecodedBytes: sum(cssRes, "decodedBodySize"),
    };
  });

  const fallbackJsDecoded = networkAssets
    .filter((a) => a.type === "js")
    .reduce((s, a) => s + a.decodedBytes, 0);
  const effectiveJsDecodedBytes = perfSnapshot.jsDecodedBytes || fallbackJsDecoded;
  const effectiveJsTransferBytes =
    perfSnapshot.jsTransferBytes || perfSnapshot.jsEncodedBytes || effectiveJsDecodedBytes;

  report.coreWebVitals = {
    ttfbMs: perfSnapshot.ttfbMs,
    fcpMs: perfSnapshot.fcpMs,
    lcpMs: perfSnapshot.lcpMs,
    lcpElement: perfSnapshot.lcpElement,
    cls: perfSnapshot.cls,
    withinBudgets: {
      ttfb: (perfSnapshot.ttfbMs ?? 0) <= CWV_BUDGETS.ttfbMs,
      fcp: (perfSnapshot.fcpMs ?? 0) <= CWV_BUDGETS.fcpMs,
      lcp: (perfSnapshot.lcpMs ?? 0) <= CWV_BUDGETS.lcpMs,
      cls: perfSnapshot.cls <= CWV_BUDGETS.cls,
    },
  };

  report.bundles = {
    jsTransferKb: Number((effectiveJsTransferBytes / 1024).toFixed(1)),
    jsDecodedKb: Number((effectiveJsDecodedBytes / 1024).toFixed(1)),
    cssTransferKb: Number(((perfSnapshot.cssTransferBytes || perfSnapshot.cssDecodedBytes) / 1024).toFixed(1)),
    assets: networkAssets,
  };

  const snap = async (filename) => {
    const full = path.join(OUT_DIR, filename);
    await page.screenshot({ path: full, fullPage: false });
    report.screenshots.push(full);
  };

  // 1. Desktop Workbench
  await snap("01-workbench-desktop.png");
  report.a11y.push(await runA11yAudit(page, "desktop-workbench", false));

  // 2. Payoff Scrub + Hotkeys
  await page.keyboard.press("2");
  await page.waitForTimeout(150);
  await page.keyboard.press("1");
  await page.waitForTimeout(150);
  const payoffSvg = page.locator('svg[role="img"]').first();
  const svgBox = await payoffSvg.boundingBox();
  if (svgBox) {
    await page.mouse.move(svgBox.x + svgBox.width * 0.78, svgBox.y + svgBox.height * 0.48);
    await page.waitForTimeout(250);
    await snap("02-payoff-hover.png");
    report.features.payoffScrub = { status: "passed" };
  } else {
    report.features.payoffScrub = { status: "failed", reason: "Payoff SVG not found" };
  }

  // 3. Cmd+K Command Palette
  await page.keyboard.press("Control+k");
  await page.waitForTimeout(250);
  let cmdPalette = await firstVisible(page, [page.getByTestId("command-palette")]);
  if (!cmdPalette) {
    await page.keyboard.press("Meta+k");
    await page.waitForTimeout(250);
    cmdPalette = await firstVisible(page, [page.getByTestId("command-palette")]);
  }
  if (cmdPalette) {
    const searchInput = cmdPalette.locator("input").first();
    if ((await searchInput.count()) > 0) {
      await searchInput.fill("BTC");
      await page.waitForTimeout(200);
    }
    await snap("03-cmdk-palette.png");
    report.a11y.push(await runA11yAudit(page, "desktop-cmdk-palette", false));
    await page.keyboard.press("Escape");
    await page.waitForTimeout(200);
    report.features.cmdKPalette = { status: "passed" };
  } else {
    report.features.cmdKPalette = { status: "missing", reason: "Command palette did not open" };
  }

  // 4. 2D Price x Time Heatmap
  const heatmapToggle = await firstVisible(page, [page.getByTestId("toggle-heatmap")]);
  if (heatmapToggle) {
    await heatmapToggle.click();
    await page.waitForTimeout(350);
    const heatmapSurface = await firstVisible(page, [page.getByTestId("payoff-heatmap")]);
    if (heatmapSurface) {
      const hmBox = await heatmapSurface.boundingBox();
      if (hmBox) {
        await page.mouse.move(hmBox.x + hmBox.width * 0.65, hmBox.y + hmBox.height * 0.35);
        await page.waitForTimeout(200);
      }
      await snap("04-payoff-heatmap.png");
      report.features.payoffHeatmap = { status: "passed" };
    } else {
      report.features.payoffHeatmap = { status: "failed", reason: "Heatmap surface not rendered" };
    }
    const curveToggle = await firstVisible(page, [page.getByTestId("toggle-curve")]);
    if (curveToggle) await curveToggle.click();
    await page.waitForTimeout(150);
  } else {
    report.features.payoffHeatmap = { status: "missing", reason: "Heatmap toggle missing" };
  }

  // 5. Live Devnet Transaction X-Ray Preflight
  const xrayTrigger = await firstVisible(page, [page.getByTestId("preflight-xray-trigger")]);
  if (xrayTrigger) {
    await xrayTrigger.click();
    await page.waitForTimeout(1600);
    const xrayPanel = await firstVisible(page, [page.getByTestId("preflight-xray")]);
    await snap("05-preflight-xray.png");
    report.features.preflightXRay = {
      status: xrayPanel ? "passed" : "failed",
    };
    await xrayTrigger.click();
    await page.waitForTimeout(150);
  } else {
    report.features.preflightXRay = { status: "missing", reason: "X-Ray trigger missing" };
  }

  // 6. Arbitrage Scanner + SOL Band Dutch-Book Ticket
  const solBandBtn = await firstVisible(page, [page.getByRole("button", { name: /SOL Band/i })]);
  if (solBandBtn) {
    await solBandBtn.click();
    await page.waitForTimeout(900);
  }
  const arbTabs = page.getByRole("tab", { name: /^Arbitrage/i });
  const arbCount = await arbTabs.count();
  for (let i = 0; i < arbCount; i++) {
    if (await arbTabs.nth(i).isVisible()) {
      await arbTabs.nth(i).click();
      await page.waitForTimeout(250);
    }
  }
  await snap("06-arbitrage-desktop.png");
  report.features.arbitrageScanner = { status: arbCount > 0 ? "passed" : "failed" };

  // 7. Duels (BetVault v2)
  const duelsTab = await firstVisible(page, [page.getByRole("tab", { name: /^Duels$/i })]);
  if (duelsTab) {
    await duelsTab.click();
    await page.waitForTimeout(1500);
    const full = path.join(OUT_DIR, "07-duels-desktop.png");
    await page.screenshot({ path: full, fullPage: true });
    report.screenshots.push(full);
    report.features.duels = { status: "passed" };
  }

  // 8. Liquidity & LVR (QuantLabPanel)
  const quantTab = await firstVisible(page, [page.getByRole("tab", { name: /Liquidity & LVR/i })]);
  if (quantTab) {
    await quantTab.click();
    await page.waitForTimeout(700);
    const full = path.join(OUT_DIR, "08-liquidity-lvr-desktop.png");
    await page.screenshot({ path: full, fullPage: true });
    report.screenshots.push(full);
    report.a11y.push(await runA11yAudit(page, "desktop-liquidity-lvr", false));
    report.features.liquidityLvr = { status: "passed" };
  }

  // 9. Create Strip Modal
  const newStripBtn = await firstVisible(page, [
    page.getByRole("button", { name: /create new strip|new strip/i }),
  ]);
  if (newStripBtn) {
    await newStripBtn.click();
    await page.waitForTimeout(300);
    await snap("09-create-strip-modal.png");
    report.a11y.push(await runA11yAudit(page, "desktop-create-strip-modal", false));
    await page.keyboard.press("Escape");
    await page.waitForTimeout(200);
    report.features.createStripModal = { status: "passed" };
  }

  report.coreWebVitals.postInteractionCls = await page.evaluate(() =>
    Number((window.__CONTOUR_CWV__?.cls ?? 0).toFixed(4)),
  );
  await desktopCtx.close();

  // PHASE 2: MOBILE (390x844 @ 2x DPR)
  const mobileCtx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  });
  const mPage = await mobileCtx.newPage();
  mPage.on("pageerror", (err) => report.pageErrors.push(`MOBILE: ${err.message}`));

  await mPage.goto(URL_TARGET, { waitUntil: "domcontentloaded", timeout: 30_000 });
  await mPage.waitForSelector("canvas", { timeout: 15_000 });
  await mPage.waitForTimeout(1800);

  const mobileSnap1 = path.join(OUT_DIR, "10-mobile-workbench.png");
  await mPage.screenshot({ path: mobileSnap1, fullPage: false });
  report.screenshots.push(mobileSnap1);
  report.a11y.push(await runA11yAudit(mPage, "mobile-workbench", true));

  const mobileDrawerTrigger = await firstVisible(mPage, [
    mPage.getByTestId("mobile-order-trigger"),
  ]);
  if (mobileDrawerTrigger) {
    await mobileDrawerTrigger.click();
    await mPage.waitForTimeout(350);
    const mobileSnap2 = path.join(OUT_DIR, "11-mobile-order-drawer.png");
    await mPage.screenshot({ path: mobileSnap2, fullPage: false });
    report.screenshots.push(mobileSnap2);
    report.a11y.push(await runA11yAudit(mPage, "mobile-order-drawer", true));

    const closeDrawerBtn = await firstVisible(mPage, [mPage.getByTestId("mobile-order-close")]);
    if (closeDrawerBtn) await closeDrawerBtn.click();
    else await mPage.keyboard.press("Escape");
    report.features.mobileOrderDrawer = { status: "passed" };
  } else {
    report.features.mobileOrderDrawer = { status: "missing", reason: "Mobile drawer trigger missing" };
  }

  await mobileCtx.close();

  const reportPath = path.join(OUT_DIR, "qa-report.json");
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));

  console.log("\n=== CONTOUR v2 QA, CORE WEB VITALS & WCAG BENCHMARK ===");
  console.table({
    "TTFB (ms)": { value: report.coreWebVitals.ttfbMs, budget: `<= ${CWV_BUDGETS.ttfbMs}` },
    "FCP (ms)": { value: report.coreWebVitals.fcpMs, budget: `<= ${CWV_BUDGETS.fcpMs}` },
    "LCP (ms)": { value: report.coreWebVitals.lcpMs, budget: `<= ${CWV_BUDGETS.lcpMs}` },
    "CLS (load)": { value: report.coreWebVitals.cls, budget: `<= ${CWV_BUDGETS.cls}` },
    "CLS (post-nav)": { value: report.coreWebVitals.postInteractionCls, budget: `<= ${CWV_BUDGETS.cls}` },
    "JS Transfer (KB)": { value: report.bundles.jsTransferKb, budget: `<= ${CWV_BUDGETS.maxJsTransferKb}` },
    "JS Decoded (KB)": { value: report.bundles.jsDecodedKb, budget: `<= ${CWV_BUDGETS.maxJsDecodedKb}` },
  });

  console.log("\nFeature Matrix:", report.features);
  console.log(
    "A11y Summary:",
    report.a11y.map((a) => ({
      surface: a.surface,
      overflowPx: a.horizontalOverflowPx,
      missingAria: a.missingAriaCount,
      orphanedInputs: a.orphanedInputsCount,
      lowContrast: a.lowContrastCount,
    })),
  );
  for (const a of report.a11y) {
    if (a.lowContrastCount > 0) {
      console.log(`Low contrast on ${a.surface}:`, a.lowContrast);
    }
  }
  console.log(`Screenshots (${report.screenshots.length}) & JSON report -> ${OUT_DIR}`);

  const fatalReasons = [];
  if (report.pageErrors.length > 0) fatalReasons.push(`Page errors: ${report.pageErrors.join("; ")}`);
  if (report.failedSameOriginAssets.length > 0) {
    fatalReasons.push(`404/failed assets: ${JSON.stringify(report.failedSameOriginAssets)}`);
  }
  if (STRICT) {
    for (const [feat, res] of Object.entries(report.features)) {
      if (res.status !== "passed") fatalReasons.push(`Feature "${feat}" status=${res.status}`);
    }
    for (const audit of report.a11y) {
      if (audit.horizontalOverflowPx > 0) {
        fatalReasons.push(`${audit.surface} horizontal overflow ${audit.horizontalOverflowPx}px`);
      }
      if (audit.missingAriaCount > 0) {
        fatalReasons.push(`${audit.surface} missing ARIA names: ${audit.missingAria.join(", ")}`);
      }
      if (audit.orphanedInputsCount > 0) {
        fatalReasons.push(`${audit.surface} orphaned inputs: ${audit.orphanedInputsCount}`);
      }
      if (audit.lowContrastCount > 0) {
        fatalReasons.push(`${audit.surface} low WCAG AA contrast elements: ${audit.lowContrastCount}`);
      }
    }
    if (!report.coreWebVitals.withinBudgets.lcp || !report.coreWebVitals.withinBudgets.cls) {
      fatalReasons.push("Core Web Vitals exceeded LCP or CLS budget");
    }
  }

  if (fatalReasons.length > 0) {
    console.error("\nQA Gate Failed:\n - " + fatalReasons.join("\n - "));
    process.exit(1);
  }
} finally {
  await browser.close();
}
