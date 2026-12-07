#!/usr/bin/env node
/**
 * CONTOUR v4 — Headless Chromium Visual QA, Core Web Vitals & WCAG 2.1 AA Benchmark Suite
 *
 * Measures:
 *   1. Real Core Web Vitals (TTFB, FCP, LCP, session-windowed CLS) + JS/CSS transfer & decoded KB
 *   2. Accessibility & Invariants (lang/title/viewport/main, missing ARIA names, orphaned inputs,
 *      canvas-composited WCAG 2.1 AA contrast ratios, 0px horizontal overflow, tap targets,
 *      zero -0.00/NaN formatting bugs, zero DM Sans requests, zero leaked API keys in DOM)
 *   3. Full 15-feature / 16-view interactive E2E matrix:
 *      01-workbench-desktop, 02-payoff-hover (payoffScrub), 16-payoff-optimizers (payoffOptimizers),
 *      03-cmdk-palette (cmdKPalette), 04-payoff-heatmap (payoffHeatmap),
 *      05-preflight-xray (preflightXRay), 12-express-mode (expressMode),
 *      14-share-card-modal (shareCardModal), 15-network-telemetry (networkTelemetry + OrbitFlare ms),
 *      06-arbitrage-desktop (arbitrageScanner + non-zero mUSDC + alphaScanner),
 *      13-wick-backtester (wickBacktester + real 300-bar feed, zero stuck loading badge),
 *      07-duels-desktop (duels), 08-liquidity-lvr-desktop (liquidityLvr on SOL Dec 16),
 *      09-create-strip-modal (createStripModal), 10-mobile-workbench,
 *      11-mobile-order-drawer (mobileOrderDrawer)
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

const REQUIRED_FEATURES = [
  "payoffScrub",
  "payoffOptimizers",
  "rovingTabsAndFocusTrap",
  "cmdKPalette",
  "payoffHeatmap",
  "preflightXRay",
  "arbitrageScanner",
  "alphaScanner",
  "duels",
  "liquidityLvr",
  "createStripModal",
  "mobileOrderDrawer",
  "expressMode",
  "wickBacktester",
  "shareCardModal",
  "networkTelemetry",
];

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
        let cur = el;
        while (cur && cur.nodeType === 1) {
          const st = window.getComputedStyle(cur);
          if (st.display === "none" || st.visibility === "hidden" || Number(st.opacity) === 0) {
            return false;
          }
          cur = cur.parentElement;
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

      const htmlDump = document.documentElement.innerHTML || "";
      if (/[?&]api[-_]key=[A-Za-z0-9_-]{6,}|\bORBIT-[A-Z0-9]{6,}\b/i.test(htmlDump)) {
        globalIssues.push("Leaked API key or api_key query param detected in DOM");
      }

      // Heading hierarchy check (h1 -> h2 -> h3, no skipped levels, >=1 page h1 when background is not inert behind a portal modal)
      const hasPortalModalHidingBackground =
        Array.from(document.querySelectorAll("h1")).some((h) =>
          Boolean(h.closest('[aria-hidden="true"], [inert]')),
        ) &&
        Array.from(
          document.querySelectorAll('dialog[open], [role="dialog"], [role="alertdialog"]'),
        ).some((dlg) => isVisible(dlg));

      const pageHeadings = Array.from(document.querySelectorAll("h1, h2, h3, h4, h5, h6")).filter(
        (h) => isVisible(h) && !h.closest('dialog, [role="dialog"], [role="alertdialog"]'),
      );
      const h1Count = pageHeadings.filter((h) => h.tagName === "H1").length;
      if (!hasPortalModalHidingBackground) {
        if (h1Count === 0) {
          globalIssues.push("Missing visible page <h1>");
        } else if (h1Count > 1) {
          globalIssues.push(`Multiple visible page <h1> elements (${h1Count})`);
        }
      }
      let prevHeadingLevel = 0;
      for (const h of pageHeadings) {
        const lvl = Number(h.tagName.slice(1));
        if (prevHeadingLevel > 0 && lvl > prevHeadingLevel + 1) {
          globalIssues.push(
            `Skipped heading level h${prevHeadingLevel} -> h${lvl} at ${describeEl(h)}`,
          );
          break;
        }
        prevHeadingLevel = lvl;
      }

      // Lighthouse ARIA & tabindex integrity checks
      for (const tl of document.querySelectorAll('[role="tablist"]')) {
        if (!isVisible(tl)) continue;
        for (const child of tl.querySelectorAll("button, a[href], input, select")) {
          if (!isVisible(child)) continue;
          if (child.getAttribute("role") !== "tab" && !child.closest('[role="tab"]')) {
            globalIssues.push(
              `Non-tab interactive element inside [role="tablist"]: ${describeEl(child)}`,
            );
            break;
          }
        }
      }

      for (const refEl of document.querySelectorAll("[aria-controls], [aria-labelledby]")) {
        if (!isVisible(refEl)) continue;
        for (const attr of ["aria-controls", "aria-labelledby"]) {
          const val = refEl.getAttribute(attr)?.trim();
          if (!val) continue;
          for (const id of val.split(/\s+/)) {
            if (id && !document.getElementById(id)) {
              globalIssues.push(
                `Broken ${attr}="${id}" (target ID not in DOM) on ${describeEl(refEl)}`,
              );
              break;
            }
          }
        }
      }

      for (const posTab of document.querySelectorAll("[tabindex]")) {
        const ti = parseInt(posTab.getAttribute("tabindex") || "0", 10);
        if (ti > 0 && isVisible(posTab)) {
          globalIssues.push(`Positive tabindex="${ti}" on ${describeEl(posTab)}`);
          break;
        }
      }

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
        'button, a[href], [role="button"], [role="tab"], [role="switch"], [role="slider"], svg[role="img"]',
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
      const badNumbers = [];
      const candidates = document.querySelectorAll("button, a, label, th, td, h1, h2, h3, span, p, div");
      for (const el of candidates) {
        if (
          !isVisible(el) ||
          el.hasAttribute("disabled") ||
          Boolean(el.closest('[disabled], [aria-disabled="true"]')) ||
          el.closest(".sr-only")
        ) {
          continue;
        }
        const directTexts = Array.from(el.childNodes)
          .filter((n) => n.nodeType === Node.TEXT_NODE)
          .map((n) => n.textContent.trim())
          .filter((t) => t.length > 0);
        if (directTexts.length === 0) continue;

        const joinedDirect = directTexts.join(" ");
        if (
          (/\bNaN\b/.test(joinedDirect) ||
            /(?:^|[\s($])-0\.00(?![0-9])|-\$0\.00(?![0-9])/.test(joinedDirect)) &&
          badNumbers.length < 15
        ) {
          badNumbers.push({ element: describeEl(el), text: joinedDirect.slice(0, 48) });
        }

        // Contrast check matches text-bearing semantic elements
        if (el.tagName === "DIV" && el.children.length > 0) continue;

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
      for (const el of document.querySelectorAll(
        'button, a[href], input, select, [role="tab"], [role="switch"], [role="slider"]',
      )) {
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
        badNumbersCount: badNumbers.length,
        badNumbers,
      };
    },
    { surface: surfaceName, mobile: isMobile },
  );
}

async function firstVisible(page, locators) {
  for (const loc of locators) {
    try {
      const count = await loc.count();
      for (let i = 0; i < count; i++) {
        if (await loc.nth(i).isVisible()) {
          return loc.nth(i);
        }
      }
    } catch {}
  }
  return null;
}

const report = {
  timestamp: new Date().toISOString(),
  url: URL_TARGET,
  strict: STRICT,
  requiredFeatures: REQUIRED_FEATURES,
  coreWebVitals: null,
  bundles: null,
  features: {},
  a11y: [],
  screenshots: [],
  pageErrors: [],
  consoleErrors: [],
  failedSameOriginAssets: [],
  forbiddenExternalAssets: [],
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

  const attachDiagnostics = (targetPage, label) => {
    targetPage.on("pageerror", (err) => report.pageErrors.push(`${label}: ${err.message}`));
    targetPage.on("console", (msg) => {
      if (msg.type() === "error") {
        const txt = msg.text();
        const locUrl = msg.location()?.url || "";
        const isExternalRpcNetNoise =
          /Failed to load resource/i.test(txt) &&
          locUrl &&
          !locUrl.startsWith(originHost) &&
          !/hermes\.pyth\.network/i.test(locUrl) &&
          !/fonts\.googleapis\.com/i.test(locUrl);
        if (!isExternalRpcNetNoise && !/429|Too Many Requests|faucet|WebSocket/i.test(txt)) {
          report.consoleErrors.push(`${label}: ${txt}`);
        }
      }
    });
    targetPage.on("request", (req) => {
      const url = req.url();
      if (/DM\+Sans|DM%20Sans/i.test(url)) {
        report.forbiddenExternalAssets.push({ label, reason: "Forbidden DM Sans font request", url });
      }
      if (/hermes\.pyth\.network/i.test(url)) {
        report.forbiddenExternalAssets.push({ label, reason: "Forbidden hermes.pyth.network HTTP call", url });
      }
    });
  };

  attachDiagnostics(page, "DESKTOP");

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

  const coldLoadAssets = [...networkAssets];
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

  const fallbackJsDecoded = coldLoadAssets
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
      ttfb: perfSnapshot.ttfbMs != null && perfSnapshot.ttfbMs <= CWV_BUDGETS.ttfbMs,
      fcp: perfSnapshot.fcpMs != null && perfSnapshot.fcpMs <= CWV_BUDGETS.fcpMs,
      lcp: perfSnapshot.lcpMs != null && perfSnapshot.lcpMs <= CWV_BUDGETS.lcpMs,
      cls: perfSnapshot.cls <= CWV_BUDGETS.cls,
    },
  };

  report.bundles = {
    jsTransferKb: Number((effectiveJsTransferBytes / 1024).toFixed(1)),
    jsDecodedKb: Number((effectiveJsDecodedBytes / 1024).toFixed(1)),
    cssTransferKb: Number(((perfSnapshot.cssTransferBytes || perfSnapshot.cssDecodedBytes) / 1024).toFixed(1)),
    withinBudgets: {
      jsTransfer: effectiveJsTransferBytes / 1024 <= CWV_BUDGETS.maxJsTransferKb,
      jsDecoded: effectiveJsDecodedBytes / 1024 <= CWV_BUDGETS.maxJsDecodedKb,
    },
    coldLoadAssets,
    allSessionAssets: networkAssets,
  };

  const snap = async (filename) => {
    const full = path.join(OUT_DIR, filename);
    await page.screenshot({ path: full, fullPage: false });
    report.screenshots.push(full);
  };

  // 1. Desktop Workbench (Pro Default)
  await snap("01-workbench-desktop.png");
  report.a11y.push(await runA11yAudit(page, "desktop-workbench", false));

  // 2. Payoff Scrub + Hotkeys (scoped to payoff-svg + scrollIntoViewIfNeeded)
  await page.keyboard.press("2");
  await page.waitForTimeout(150);
  await page.keyboard.press("1");
  await page.waitForTimeout(150);
  const payoffSvg = await firstVisible(page, [
    page.getByTestId("payoff-svg"),
    page.locator('svg[role="img"]'),
  ]);
  if (payoffSvg) {
    await payoffSvg.scrollIntoViewIfNeeded();
    const svgBox = await payoffSvg.boundingBox();
    if (svgBox && svgBox.width > 0 && svgBox.height > 0) {
      await page.mouse.move(svgBox.x + svgBox.width * 0.78, svgBox.y + svgBox.height * 0.48);
      await page.waitForTimeout(250);
      await snap("02-payoff-hover.png");
      report.features.payoffScrub = { status: "passed" };
    } else {
      report.features.payoffScrub = { status: "failed", reason: "Payoff SVG bounding box is empty" };
    }
  } else {
    report.features.payoffScrub = { status: "failed", reason: "Payoff SVG not found" };
  }

  // 2b. Closed-Form Payoff Optimizers (optimize-equalize & optimize-kelly)
  const equalizeBtn = await firstVisible(page, [page.getByTestId("optimize-equalize")]);
  const kellyBtn = await firstVisible(page, [page.getByTestId("optimize-kelly")]);
  if (equalizeBtn && kellyBtn) {
    try {
      await equalizeBtn.scrollIntoViewIfNeeded();
      await equalizeBtn.click();
      await page.waitForTimeout(200);
      report.a11y.push(await runA11yAudit(page, "desktop-payoff-equalize", false));

      await kellyBtn.scrollIntoViewIfNeeded();
      await kellyBtn.click();
      await page.waitForTimeout(200);
      await snap("16-payoff-optimizers.png");
      report.a11y.push(await runA11yAudit(page, "desktop-payoff-kelly", false));

      // Restore clean Straddle preset for subsequent deterministic views
      await page.keyboard.press("1");
      await page.waitForTimeout(150);
      report.features.payoffOptimizers = { status: "passed" };
    } catch (err) {
      report.features.payoffOptimizers = {
        status: "failed",
        reason: `Payoff optimizer click failed: ${err.message}`,
      };
    }
  } else {
    report.features.payoffOptimizers = {
      status: "missing",
      reason: `Missing optimizer button(s): equalize=${Boolean(equalizeBtn)}, kelly=${Boolean(kellyBtn)}`,
    };
  }

  // 2c. WAI-ARIA Keyboard Roving Tab Navigation (ArrowRight / Home) & Modal Focus Trap + Return-Focus
  try {
    const blotterTablist = page.locator('[role="tablist"][aria-label*="blotter" i]').first();
    if ((await blotterTablist.count()) === 0) {
      throw new Error('Blotter [role="tablist"] not found');
    }
    const initialTab = blotterTablist.locator('[role="tab"][aria-selected="true"]').first();
    await initialTab.scrollIntoViewIfNeeded();
    await initialTab.focus();
    const initialTabText = ((await initialTab.innerText()) || "").trim();

    await page.keyboard.press("ArrowRight");
    await page.waitForTimeout(200);
    const afterRight = await page.evaluate(() => {
      const ae = document.activeElement;
      return {
        role: ae?.getAttribute("role") || "",
        ariaSelected: ae?.getAttribute("aria-selected") || "",
        text: (ae?.textContent || "").trim(),
        inBlotter: Boolean(ae?.closest('[role="tablist"]')),
      };
    });

    // Return to first blotter tab (Positions) via Home key
    await page.keyboard.press("Home");
    await page.waitForTimeout(200);

    if (!afterRight.inBlotter || afterRight.role !== "tab" || afterRight.text === initialTabText) {
      throw new Error(
        `Blotter ArrowRight roving focus failed (before="${initialTabText}", after=${JSON.stringify(afterRight)})`,
      );
    }

    // Verify modal Tab focus-trap & Escape focus restoration on HeadlessWalletModal
    const walletTrigger = await firstVisible(page, [page.getByTestId("wallet-collateral-trigger")]);
    if (!walletTrigger) {
      throw new Error('[data-testid="wallet-collateral-trigger"] not found for focus-trap check');
    }
    await walletTrigger.focus();
    await walletTrigger.click();
    const walletDialog = page
      .locator('[data-testid="headless-wallet-modal"], dialog[open], [role="dialog"]')
      .first();
    await walletDialog.waitFor({ state: "visible", timeout: 5_000 });
    await page.waitForTimeout(200);
    report.a11y.push(await runA11yAudit(page, "desktop-wallet-modal", false));

    let escapedTrap = false;
    for (let step = 0; step < 10; step++) {
      await page.keyboard.press("Tab");
      const inside = await walletDialog.evaluate((dlg) =>
        Boolean(document.activeElement && dlg.contains(document.activeElement)),
      );
      if (!inside) {
        escapedTrap = true;
        break;
      }
    }
    if (escapedTrap) {
      await page.keyboard.press("Escape").catch(() => {});
      throw new Error("Tab focus escaped HeadlessWalletModal focus trap");
    }

    await page.keyboard.press("Escape");
    await walletDialog.waitFor({ state: "hidden", timeout: 5_000 });
    await page.waitForTimeout(100);
    const restoredTestId = await page.evaluate(
      () => document.activeElement?.getAttribute("data-testid") || "",
    );
    if (restoredTestId !== "wallet-collateral-trigger") {
      throw new Error(
        `Focus did not restore to wallet-collateral-trigger on Escape (active testid="${restoredTestId}")`,
      );
    }

    report.features.rovingTabsAndFocusTrap = { status: "passed" };
  } catch (err) {
    report.features.rovingTabsAndFocusTrap = {
      status: "failed",
      reason: err.message,
    };
    await page.keyboard.press("Escape").catch(() => {});
  }

  // 3. Cmd+K Command Palette (wait for lazy chunk hydration before fallback; Escape + wait hidden)
  await page.keyboard.press("Control+k");
  let cmdPalette = null;
  try {
    await page.getByTestId("command-palette").first().waitFor({ state: "visible", timeout: 3_500 });
    cmdPalette = await firstVisible(page, [page.getByTestId("command-palette")]);
  } catch {
    await page.keyboard.press("Meta+k");
    await page
      .getByTestId("command-palette")
      .first()
      .waitFor({ state: "visible", timeout: 3_500 })
      .catch(() => {});
    cmdPalette = await firstVisible(page, [page.getByTestId("command-palette")]);
  }
  if (cmdPalette) {
    try {
      await page.waitForTimeout(150);
      const searchInput = cmdPalette.locator("input").first();
      if ((await searchInput.count()) > 0) {
        await searchInput.fill("BTC");
        await page.waitForTimeout(200);
      }
      await snap("03-cmdk-palette.png");
      report.a11y.push(await runA11yAudit(page, "desktop-cmdk-palette", false));
      await page.keyboard.press("Escape");
      await page.getByTestId("command-palette").first().waitFor({ state: "hidden", timeout: 5_000 });
      report.features.cmdKPalette = { status: "passed" };
    } catch (err) {
      report.features.cmdKPalette = { status: "failed", reason: `Command palette close failed: ${err.message}` };
    }
  } else {
    report.features.cmdKPalette = { status: "missing", reason: "Command palette did not open" };
  }

  // 4. 2D Price x Time Heatmap
  const heatmapToggle = await firstVisible(page, [page.getByTestId("toggle-heatmap")]);
  if (heatmapToggle) {
    await heatmapToggle.scrollIntoViewIfNeeded();
    await heatmapToggle.click();
    await page.waitForTimeout(350);
    const heatmapSurface = await firstVisible(page, [page.getByTestId("payoff-heatmap")]);
    if (heatmapSurface) {
      await heatmapSurface.scrollIntoViewIfNeeded();
      const hmBox = await heatmapSurface.boundingBox();
      if (hmBox && hmBox.width > 0 && hmBox.height > 0) {
        await page.mouse.move(hmBox.x + hmBox.width * 0.65, hmBox.y + hmBox.height * 0.35);
        await page.waitForTimeout(200);
        await snap("04-payoff-heatmap.png");
        report.a11y.push(await runA11yAudit(page, "desktop-payoff-heatmap", false));
        report.features.payoffHeatmap = { status: "passed" };
      } else {
        report.features.payoffHeatmap = { status: "failed", reason: "Heatmap surface has empty bounding box" };
      }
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
    await xrayTrigger.scrollIntoViewIfNeeded();
    await xrayTrigger.click();
    await page.waitForTimeout(1600);
    const xrayPanel = await firstVisible(page, [page.getByTestId("preflight-xray")]);
    if (xrayPanel) {
      await xrayPanel.scrollIntoViewIfNeeded();
      await page.waitForTimeout(100);
    }
    await snap("05-preflight-xray.png");
    report.a11y.push(await runA11yAudit(page, "desktop-preflight-xray", false));
    report.features.preflightXRay = xrayPanel
      ? { status: "passed" }
      : { status: "failed", reason: "Preflight X-Ray panel did not render" };
    await xrayTrigger.scrollIntoViewIfNeeded();
    await xrayTrigger.click();
    await page.waitForTimeout(150);
  } else {
    report.features.preflightXRay = { status: "missing", reason: "X-Ray trigger missing" };
  }

  // 6. Express Mode Toggle (Pro -> Express -> audit/snap -> toggle back to Pro)
  const expressToggle = await firstVisible(page, [page.getByTestId("toggle-express-mode")]);
  if (expressToggle) {
    await expressToggle.click();
    const expressPanel = page.getByTestId("express-mode-panel").first();
    try {
      await expressPanel.waitFor({ state: "visible", timeout: 5_000 });
      await page.waitForTimeout(250);
      const panelText = ((await expressPanel.innerText()) || "").trim();
      const ctaCount = await expressPanel.locator("button").count();
      await snap("12-express-mode.png");
      report.a11y.push(await runA11yAudit(page, "desktop-express-mode", false));

      const expressToggleBack = await firstVisible(page, [page.getByTestId("toggle-express-mode")]);
      if (expressToggleBack) {
        await expressToggleBack.click();
      }
      let toggledBackCleanly = false;
      try {
        await expressPanel.waitFor({ state: "hidden", timeout: 2_500 });
        toggledBackCleanly = true;
      } catch {
        const proFallback = await firstVisible(page, [
          page.getByTestId("toggle-pro-mode"),
          page.getByRole("button", { name: /^pro(\s+desk)?$/i }),
        ]);
        if (proFallback) {
          await proFallback.click();
          await expressPanel.waitFor({ state: "hidden", timeout: 3_000 }).catch(() => {});
        }
      }
      await page.waitForTimeout(200);
      const proRestored = Boolean(
        await firstVisible(page, [page.getByTestId("payoff-svg"), page.locator('svg[role="img"]')]),
      );

      if (!panelText || ctaCount < 2) {
        report.features.expressMode = {
          status: "failed",
          reason: `Express panel missing thesis cards/CTAs (buttons=${ctaCount})`,
        };
      } else if (!toggledBackCleanly) {
        report.features.expressMode = {
          status: "failed",
          reason: 'Clicking [data-testid="toggle-express-mode"] a second time did not return to Pro mode',
        };
      } else if (!proRestored) {
        report.features.expressMode = {
          status: "failed",
          reason: "Pro workbench panes did not restore after exiting Express mode",
        };
      } else {
        report.features.expressMode = { status: "passed" };
      }
    } catch (err) {
      report.features.expressMode = {
        status: "failed",
        reason: `Express mode test failed: ${err.message}`,
      };
    }
  } else {
    report.features.expressMode = {
      status: "missing",
      reason: '[data-testid="toggle-express-mode"] not found',
    };
  }

  // 7. Share Card Modal (open-share-card -> share-card-modal & share-card-preview non-zero box -> Escape + wait hidden)
  const openShareBtn = await firstVisible(page, [page.getByTestId("open-share-card")]);
  if (openShareBtn) {
    await openShareBtn.scrollIntoViewIfNeeded();
    await openShareBtn.click();
    const shareModal = page.getByTestId("share-card-modal").first();
    try {
      await shareModal.waitFor({ state: "visible", timeout: 8_000 });
      await page.waitForTimeout(250);
      const sharePreview = page.getByTestId("share-card-preview").first();
      await sharePreview.waitFor({ state: "visible", timeout: 4_000 });
      const previewBox = await sharePreview.boundingBox();
      await snap("14-share-card-modal.png");
      report.a11y.push(await runA11yAudit(page, "desktop-share-card-modal", false));
      await page.keyboard.press("Escape");
      await shareModal.waitFor({ state: "hidden", timeout: 5_000 });
      if (previewBox && previewBox.width > 0 && previewBox.height > 0) {
        report.features.shareCardModal = {
          status: "passed",
          previewSize: {
            width: Math.round(previewBox.width),
            height: Math.round(previewBox.height),
          },
        };
      } else {
        report.features.shareCardModal = {
          status: "failed",
          reason: '[data-testid="share-card-preview"] has zero bounding box',
        };
      }
    } catch (err) {
      report.features.shareCardModal = {
        status: "failed",
        reason: `Share card modal failed: ${err.message}`,
      };
      await page.keyboard.press("Escape").catch(() => {});
    }
  } else {
    report.features.shareCardModal = {
      status: "missing",
      reason: '[data-testid="open-share-card"] not found',
    };
  }

  // 8. Network Telemetry Popover (asserts OrbitFlare shows numeric ms latency + Escape + wait hidden)
  const telemetryTrigger = await firstVisible(page, [page.getByTestId("network-telemetry-trigger")]);
  if (telemetryTrigger) {
    await telemetryTrigger.click();
    const telemetryPopover = page.getByTestId("network-telemetry-popover").first();
    try {
      await telemetryPopover.waitFor({ state: "visible", timeout: 5_000 });
      // Wait up to 4.5s for OrbitFlare WSS slotSubscribe probe to report numeric ms latency
      await page
        .waitForFunction(
          () => {
            const el = document.querySelector('[data-testid="network-telemetry-popover"]');
            if (!el) return false;
            const txt = el.innerText || "";
            const oIdx = txt.search(/OrbitFlare/i);
            const hIdx = txt.search(/Helius/i);
            if (oIdx < 0) return false;
            const slice = txt.slice(oIdx, hIdx > oIdx ? hIdx : oIdx + 220);
            return /\b\d+\s*ms\b/i.test(slice);
          },
          { timeout: 4_500 },
        )
        .catch(() => {});
      await page.waitForTimeout(200);

      const orbitDiag = await telemetryPopover.evaluate((popEl) => {
        const fullText = (popEl.innerText || "").trim();
        const oIdx = fullText.search(/OrbitFlare/i);
        const hIdx = fullText.search(/Helius/i);
        const orbitSlice =
          oIdx >= 0 ? fullText.slice(oIdx, hIdx > oIdx ? hIdx : oIdx + 220) : "";
        const msMatch = orbitSlice.match(/\b(\d+)\s*ms\b/i);
        return {
          fullText,
          orbitSlice: orbitSlice.replace(/\s+/g, " ").trim(),
          orbitLatencyMs: msMatch ? Number(msMatch[1]) : null,
        };
      });

      await snap("15-network-telemetry.png");
      report.a11y.push(await runA11yAudit(page, "desktop-network-telemetry", false));
      await page.keyboard.press("Escape");
      await telemetryPopover.waitFor({ state: "hidden", timeout: 5_000 });

      const hasRpcInfo = /orbitflare|helius|devnet|rpc/i.test(orbitDiag.fullText);
      const hasPythOrWs = /pyth|oracle|websocket|ws|slot/i.test(orbitDiag.fullText);
      if (orbitDiag.fullText.length <= 20 || !hasRpcInfo || !hasPythOrWs) {
        report.features.networkTelemetry = {
          status: "failed",
          reason: "Network telemetry popover missing RPC / WebSocket / Pyth readout",
        };
      } else if (orbitDiag.orbitLatencyMs === null) {
        report.features.networkTelemetry = {
          status: "failed",
          reason: `OrbitFlare did not display numeric ms latency (card="${orbitDiag.orbitSlice}")`,
        };
      } else {
        report.features.networkTelemetry = {
          status: "passed",
          orbitflareLatencyMs: orbitDiag.orbitLatencyMs,
        };
      }
    } catch (err) {
      report.features.networkTelemetry = {
        status: "failed",
        reason: `Network telemetry popover failed: ${err.message}`,
      };
      await page.keyboard.press("Escape").catch(() => {});
    }
  } else {
    report.features.networkTelemetry = {
      status: "missing",
      reason: '[data-testid="network-telemetry-trigger"] not found',
    };
  }

  // 9. SOL Band Funded mUSDC Check + Arbitrage Scanner + Cross-Asset Pyth Alpha Scanner
  const solBandBtn = await firstVisible(page, [page.getByRole("button", { name: /SOL Band/i })]);
  if (solBandBtn) {
    await solBandBtn.click();
    // Wait for Devnet mUSDC balance refresh on SOL Band
    await page
      .waitForFunction(
        () => {
          const pill = document.querySelector('[data-testid="wallet-collateral-trigger"]');
          const txt = (pill?.textContent || "").trim();
          if (!/mUSDC/i.test(txt)) return false;
          const m = txt.replace(/,/g, "").match(/([0-9]+(?:\.[0-9]+)?)\s*mUSDC/i);
          return Boolean(m && Number(m[1]) > 0);
        },
        { timeout: 6_500 },
      )
      .catch(() => {});
    await page.waitForTimeout(300);
  }

  const mUsdcCheck = await page.evaluate(() => {
    const pill = document.querySelector('[data-testid="wallet-collateral-trigger"]');
    const pillText = (pill?.textContent || "").replace(/\s+/g, " ").trim();
    const numMatch = pillText.replace(/,/g, "").match(/([0-9]+(?:\.[0-9]+)?)\s*mUSDC/i);
    const balance = numMatch ? Number(numMatch[1]) : null;
    const bodyText = document.body.innerText || "";
    const showsZeroHoldingWarning = /Wallet holds 0(?:\.00)?\s*mUSDC/i.test(bodyText);
    return { pillText, balance, showsZeroHoldingWarning };
  });

  const arbTabs = page.getByRole("tab", { name: /^Arbitrage/i });
  const arbCount = await arbTabs.count();
  let clickedArbTabs = 0;
  for (let i = 0; i < arbCount; i++) {
    if (await arbTabs.nth(i).isVisible()) {
      await arbTabs.nth(i).click();
      clickedArbTabs += 1;
      await page.waitForTimeout(250);
    }
  }

  const alphaPanel = page.getByTestId("alpha-scanner-panel").first();
  let alphaVisible = false;
  try {
    await alphaPanel.waitFor({ state: "visible", timeout: 6_000 });
    alphaVisible = true;
    await page.waitForTimeout(250);
  } catch {
    alphaVisible = false;
  }

  await snap("06-arbitrage-desktop.png");
  report.a11y.push(await runA11yAudit(page, "desktop-arbitrage", false));

  if (clickedArbTabs === 0) {
    report.features.arbitrageScanner = { status: "missing", reason: "Arbitrage tab not found" };
  } else if (
    mUsdcCheck.balance === null ||
    mUsdcCheck.balance <= 0 ||
    mUsdcCheck.showsZeroHoldingWarning
  ) {
    report.features.arbitrageScanner = {
      status: "failed",
      reason: `Demo wallet still shows 0 mUSDC on SOL Band (pill="${mUsdcCheck.pillText}", zeroWarning=${mUsdcCheck.showsZeroHoldingWarning})`,
    };
  } else {
    report.features.arbitrageScanner = {
      status: "passed",
      tabsOpened: clickedArbTabs,
      mUsdcBalance: mUsdcCheck.balance,
    };
  }

  if (alphaVisible) {
    const alphaBox = await alphaPanel.boundingBox();
    const alphaText = ((await alphaPanel.innerText()) || "").trim();
    const hasAlphaMetrics = /pyth|edge|iv/i.test(alphaText) && /sol/i.test(alphaText);
    if (alphaBox && alphaBox.width > 0 && alphaBox.height > 0 && hasAlphaMetrics) {
      report.features.alphaScanner = { status: "passed" };
    } else {
      report.features.alphaScanner = {
        status: "failed",
        reason: "Alpha scanner panel rendered empty or missing IV / Pyth edge metrics",
      };
    }
  } else {
    report.features.alphaScanner = {
      status: "missing",
      reason: '[data-testid="alpha-scanner-panel"] not found inside Arbitrage blotter',
    };
  }

  // Switch back to SOL Dec 16 so Wick Backtester & Liquidity/LVR showcase flagship cUSDC strip & seeded LP position
  const solDec16Btn = await firstVisible(page, [page.getByRole("button", { name: /SOL Dec 16/i })]);
  if (solDec16Btn) {
    await solDec16Btn.click();
    await page.waitForTimeout(700);
  }

  // 10. 72h Historical Wick Liquidation Backtester (assert "Loading 72h feed" NOT visible + real candle stats)
  const wickTab = await firstVisible(page, [page.getByTestId("tab-wick-backtester")]);
  if (wickTab) {
    await wickTab.click();
    const wickPanel = page.getByTestId("wick-backtester").first();
    try {
      await wickPanel.waitFor({ state: "visible", timeout: 8_000 });
      await page
        .waitForFunction(
          () => {
            const el = document.querySelector('[data-testid="wick-backtester"]');
            if (!el) return false;
            const txt = el.innerText || "";
            return !/Loading 72h feed/i.test(txt) && txt.trim().length > 40;
          },
          { timeout: 8_000 },
        )
        .catch(() => {});

      const autoPresetBtn = page.getByTestId("wick-preset-auto").first();
      await autoPresetBtn.waitFor({ state: "visible", timeout: 5_000 });
      await autoPresetBtn.click();
      await page.waitForTimeout(450);
      await wickPanel.scrollIntoViewIfNeeded();

      const wickText = ((await wickPanel.innerText()) || "").trim();
      const wickSvg = wickPanel.locator("svg").first();
      const wickSvgBox = (await wickSvg.count()) > 0 ? await wickSvg.boundingBox() : null;

      await snap("13-wick-backtester.png");
      report.a11y.push(await runA11yAudit(page, "desktop-wick-backtester", false));

      const stillLoading = /Loading 72h feed/i.test(wickText);
      const hasComparison = /perp/i.test(wickText) && /contour/i.test(wickText);
      const hasWindowStats = Boolean(
        wickSvgBox &&
          wickSvgBox.width > 0 &&
          wickSvgBox.height > 0 &&
          (/\b\d+h\b|\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b/i.test(wickText) ||
            /%/.test(wickText)),
      );

      if (stillLoading) {
        report.features.wickBacktester = {
          status: "failed",
          reason: '"Loading 72h feed" badge is still visible in Wick Backtester',
        };
      } else if (!hasComparison || !hasWindowStats) {
        report.features.wickBacktester = {
          status: "failed",
          reason: "Wick backtester missing real candle window stats or Perp vs Contour readout",
        };
      } else {
        report.features.wickBacktester = { status: "passed" };
      }
    } catch (err) {
      report.features.wickBacktester = {
        status: "failed",
        reason: `Wick backtester failed: ${err.message}`,
      };
    }
  } else {
    report.features.wickBacktester = {
      status: "missing",
      reason: '[data-testid="tab-wick-backtester"] not found',
    };
  }

  // 11. Duels (BetVault v2)
  const duelsTab = await firstVisible(page, [page.getByRole("tab", { name: /^Duels$/i })]);
  if (duelsTab) {
    await duelsTab.click();
    await page.waitForTimeout(1500);
    const full = path.join(OUT_DIR, "07-duels-desktop.png");
    await page.screenshot({ path: full, fullPage: true });
    report.screenshots.push(full);
    report.a11y.push(await runA11yAudit(page, "desktop-duels", false));
    report.features.duels = { status: "passed" };
  } else {
    report.features.duels = { status: "missing", reason: "Duels tab not found" };
  }

  // 12. Liquidity & LVR (QuantLabPanel on SOL Dec 16 with live seeded LP position)
  const quantTab = await firstVisible(page, [page.getByRole("tab", { name: /Liquidity & LVR/i })]);
  if (quantTab) {
    await quantTab.click();
    await page.waitForTimeout(1000);
    const full = path.join(OUT_DIR, "08-liquidity-lvr-desktop.png");
    await page.screenshot({ path: full, fullPage: true });
    report.screenshots.push(full);
    report.a11y.push(await runA11yAudit(page, "desktop-liquidity-lvr", false));
    report.features.liquidityLvr = { status: "passed" };
  } else {
    report.features.liquidityLvr = { status: "missing", reason: "Liquidity & LVR tab not found" };
  }

  // 13. Create Strip Modal (wait visible + Escape + wait hidden)
  const newStripBtn = await firstVisible(page, [
    page.getByTestId("create-strip-trigger"),
    page.getByRole("button", { name: /create new strip|new strip/i }),
  ]);
  if (newStripBtn) {
    await newStripBtn.click();
    const createDialog = page
      .locator('[data-testid="create-strip-modal"], [role="dialog"]')
      .first();
    try {
      await createDialog.waitFor({ state: "visible", timeout: 8_000 });
      await page.waitForTimeout(250);
      await snap("09-create-strip-modal.png");
      report.a11y.push(await runA11yAudit(page, "desktop-create-strip-modal", false));
      await page.keyboard.press("Escape");
      await createDialog.waitFor({ state: "hidden", timeout: 5_000 });
      report.features.createStripModal = { status: "passed" };
    } catch (err) {
      report.features.createStripModal = {
        status: "failed",
        reason: `Create strip modal failed: ${err.message}`,
      };
      await page.keyboard.press("Escape").catch(() => {});
    }
  } else {
    report.features.createStripModal = { status: "missing", reason: "Create strip button not found" };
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
  attachDiagnostics(mPage, "MOBILE");
  mPage.on("response", (res) => {
    const url = res.url();
    const status = res.status();
    if (url.startsWith(originHost) && status >= 400) {
      report.failedSameOriginAssets.push({ url, status, mobile: true });
    }
  });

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
    const mobileDrawer = mPage.getByTestId("mobile-order-drawer").first();
    try {
      await mobileDrawer.waitFor({ state: "visible", timeout: 5_000 });
      await mPage.waitForTimeout(550);
      const mobileSnap2 = path.join(OUT_DIR, "11-mobile-order-drawer.png");
      await mPage.screenshot({ path: mobileSnap2, fullPage: false });
      report.screenshots.push(mobileSnap2);
      report.a11y.push(await runA11yAudit(mPage, "mobile-order-drawer", true));

      const closeDrawerBtn = await firstVisible(mPage, [mPage.getByTestId("mobile-order-close")]);
      if (closeDrawerBtn) await closeDrawerBtn.click();
      else await mPage.keyboard.press("Escape");
      await mobileDrawer.waitFor({ state: "hidden", timeout: 5_000 }).catch(() => {});
      report.features.mobileOrderDrawer = { status: "passed" };
    } catch (err) {
      report.features.mobileOrderDrawer = {
        status: "failed",
        reason: `Mobile order drawer failed: ${err.message}`,
      };
    }
  } else {
    report.features.mobileOrderDrawer = { status: "missing", reason: "Mobile drawer trigger missing" };
  }

  await mobileCtx.close();

  const reportPath = path.join(OUT_DIR, "qa-report.json");
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));

  console.log("\n=== CONTOUR v5 QA, CORE WEB VITALS & WCAG 2.1 AA BENCHMARK ===");
  console.table({
    "TTFB (ms)": { value: report.coreWebVitals.ttfbMs, budget: `<= ${CWV_BUDGETS.ttfbMs}` },
    "FCP (ms)": { value: report.coreWebVitals.fcpMs, budget: `<= ${CWV_BUDGETS.fcpMs}` },
    "LCP (ms)": { value: report.coreWebVitals.lcpMs, budget: `<= ${CWV_BUDGETS.lcpMs}` },
    "CLS (load)": { value: report.coreWebVitals.cls, budget: `<= ${CWV_BUDGETS.cls}` },
    "CLS (post-nav)": { value: report.coreWebVitals.postInteractionCls, budget: `<= ${CWV_BUDGETS.cls}` },
    "JS Transfer (KB)": { value: report.bundles.jsTransferKb, budget: `<= ${CWV_BUDGETS.maxJsTransferKb}` },
    "JS Decoded (KB)": { value: report.bundles.jsDecodedKb, budget: `<= ${CWV_BUDGETS.maxJsDecodedKb}` },
    "CSS Transfer (KB)": { value: report.bundles.cssTransferKb, budget: "info" },
  });

  const passedCount = REQUIRED_FEATURES.filter((f) => report.features[f]?.status === "passed").length;
  console.log(`\nFeature Matrix (${passedCount}/${REQUIRED_FEATURES.length} required passed):`, report.features);
  console.log(
    "A11y Summary:",
    report.a11y.map((a) => ({
      surface: a.surface,
      overflowPx: a.horizontalOverflowPx,
      missingAria: a.missingAriaCount,
      orphanedInputs: a.orphanedInputsCount,
      lowContrast: a.lowContrastCount,
      undersized: a.undersizedTargetsCount,
      badNums: a.badNumbersCount,
    })),
  );
  for (const a of report.a11y) {
    if (a.lowContrastCount > 0) {
      console.log(`Low contrast on ${a.surface}:`, a.lowContrast);
    }
    if (a.undersizedTargetsCount > 0) {
      console.log(`Undersized targets on ${a.surface}:`, a.undersizedTargets);
    }
    if (a.badNumbersCount > 0) {
      console.log(`Bad number formatting on ${a.surface}:`, a.badNumbers);
    }
  }
  console.log(`Screenshots (${report.screenshots.length}) & JSON report -> ${OUT_DIR}`);

  const fatalReasons = [];
  if (report.pageErrors.length > 0) {
    fatalReasons.push(`Page errors (${report.pageErrors.length}): ${report.pageErrors.join("; ")}`);
  }
  if (report.failedSameOriginAssets.length > 0) {
    fatalReasons.push(`404/failed assets: ${JSON.stringify(report.failedSameOriginAssets)}`);
  }
  if (STRICT) {
    if (report.consoleErrors.length > 0) {
      fatalReasons.push(
        `Console errors (${report.consoleErrors.length}): ${report.consoleErrors.slice(0, 5).join(" | ")}`,
      );
    }
    if (report.forbiddenExternalAssets.length > 0) {
      fatalReasons.push(`Forbidden external requests: ${JSON.stringify(report.forbiddenExternalAssets)}`);
    }
    for (const feat of REQUIRED_FEATURES) {
      const res = report.features[feat];
      if (!res || res.status !== "passed") {
        fatalReasons.push(
          `Feature "${feat}" status=${res?.status ?? "not_run"}${res?.reason ? ` (${res.reason})` : ""}`,
        );
      }
    }
    for (const audit of report.a11y) {
      if (audit.globalIssues.length > 0) {
        fatalReasons.push(`${audit.surface} global issues: ${audit.globalIssues.join(", ")}`);
      }
      if (audit.horizontalOverflowPx > 0) {
        fatalReasons.push(`${audit.surface} horizontal overflow ${audit.horizontalOverflowPx}px`);
      }
      if (audit.missingAriaCount > 0) {
        fatalReasons.push(`${audit.surface} missing ARIA names: ${audit.missingAria.join(", ")}`);
      }
      if (audit.orphanedInputsCount > 0) {
        fatalReasons.push(`${audit.surface} orphaned inputs: ${JSON.stringify(audit.orphanedInputs)}`);
      }
      if (audit.lowContrastCount > 0) {
        fatalReasons.push(
          `${audit.surface} low WCAG AA contrast (${audit.lowContrastCount}): ${JSON.stringify(audit.lowContrast.slice(0, 5))}`,
        );
      }
      if (audit.undersizedTargetsCount > 0) {
        fatalReasons.push(
          `${audit.surface} undersized targets (${audit.undersizedTargetsCount}): ${JSON.stringify(audit.undersizedTargets.slice(0, 5))}`,
        );
      }
      if (audit.badNumbersCount > 0) {
        fatalReasons.push(
          `${audit.surface} forbidden -0.00/NaN text (${audit.badNumbersCount}): ${JSON.stringify(audit.badNumbers)}`,
        );
      }
    }
    if (!report.coreWebVitals.withinBudgets.lcp) {
      fatalReasons.push(
        `LCP ${report.coreWebVitals.lcpMs}ms exceeded budget <= ${CWV_BUDGETS.lcpMs}ms`,
      );
    }
    if (!report.coreWebVitals.withinBudgets.cls) {
      fatalReasons.push(`CLS ${report.coreWebVitals.cls} exceeded budget <= ${CWV_BUDGETS.cls}`);
    }
    if (!report.bundles.withinBudgets.jsTransfer) {
      fatalReasons.push(
        `JS transfer ${report.bundles.jsTransferKb} KB exceeded budget <= ${CWV_BUDGETS.maxJsTransferKb} KB`,
      );
    }
    if (!report.bundles.withinBudgets.jsDecoded) {
      fatalReasons.push(
        `JS decoded ${report.bundles.jsDecodedKb} KB exceeded budget <= ${CWV_BUDGETS.maxJsDecodedKb} KB`,
      );
    }
  }

  if (fatalReasons.length > 0) {
    console.error("\nQA Gate Failed:\n - " + fatalReasons.join("\n - "));
    process.exit(1);
  }
} finally {
  await browser.close();
}
