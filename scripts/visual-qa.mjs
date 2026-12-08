#!/usr/bin/env node
/**
 * CONTOUR v6 (Wise Neo-Consumer Edition) — Headless Chromium Visual QA,
 * Core Web Vitals, Motion Graphics & WCAG 2.1 AA Benchmark Suite
 *
 * Measures:
 *   1. Real Core Web Vitals (TTFB, FCP, LCP, session-windowed CLS) + JS/CSS transfer & decoded KB
 *   2. Accessibility & Wise Neo-Consumer Invariants:
 *      - lang/title/viewport/main, unskipped h1 -> h2 -> h3 outline, ARIA tablist/controls/labelledby integrity,
 *        zero positive tabindex, missing ARIA names, orphaned inputs
 *      - Light-canvas-composited WCAG 2.1 AA contrast ratios (>= 4.5:1 normal, >= 3.0:1 large)
 *      - 0px horizontal overflow, touch/click target sizing, >= 13px anti-micro-text floor
 *      - Zero raw monospace or banned options jargon on default Beginner Pick view
 *      - Zero -0.00/NaN formatting bugs, zero DM Sans requests, zero hermes.pyth.network HTTP calls,
 *        zero leaked API keys in DOM
 *   3. Full 19-feature CONTOUR v6 E2E & Multimodal Screenshot Matrix:
 *      - Beginner Pick stage (01-pick-beginner-desktop.png): 4 starter chips, 2x2 tappable zone cards, Wise ticket
 *      - LiveWinMapMotion (02-live-win-map-scrub.png): interactive price-to-payout scrub + WCAG 2.2.2 Pause/Play
 *      - Pro Mode Switch + Payoff Curve scrub (03-pro-payoff-curve.png)
 *      - Closed-form Equalize & Best Edge optimizers (04-pro-payoff-optimizers.png)
 *      - 2D Price x Time Heatmap (05-pro-payoff-heatmap.png)
 *      - Solana BPF CU Preflight X-Ray (06-pro-preflight-xray.png)
 *      - Create Custom Market Modal (07-create-strip-modal.png)
 *      - Deals / Alpha & Full-Set Scanner + All 27 Markets (08-deals-desktop.png)
 *      - Safety / 300-bar Dual-Track Replay Motion + WCAG 2.2.2 Pause/Replay (09-safety-replay-desktop.png)
 *      - 1v1 Friend Challenges / BetVault v2 (10-duels-1v1-desktop.png)
 *      - My Picks & Earn Pool Fees / Live LP Position (11-my-picks-lp-desktop.png)
 *      - Cmd+K Command Palette (12-cmdk-palette.png)
 *      - Wise 2x Retina Share Card Modal (13-share-card-modal.png)
 *      - Network Telemetry Popover + Live OrbitFlare WSS ms latency (14-network-telemetry.png)
 *      - Headless Wallet Modal + Roving Tabs & Cyclic Focus Trap (15-wallet-modal.png)
 *      - Mobile 390x844 Beginner Pick & Vaul Checkout Drawer (16-mobile-pick.png, 17-mobile-order-drawer.png)
 */
import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";

const URL_TARGET = process.env.QA_URL || "http://127.0.0.1:4173/";
const OUT_DIR = process.env.QA_OUT_DIR || path.resolve(process.cwd(), "test-results/visual-qa");
const SHOWCASE_DIR = process.env.QA_SHOWCASE_DIR || "";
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
  "welcomeOnboardingModal",
  "darkModeAndThemePicker",
  "beginnerPickCards",
  "liveWinMapMotion",
  "proModeSwitch",
  "payoffScrub",
  "payoffOptimizers",
  "payoffHeatmap",
  "preflightXRay",
  "createStripModal",
  "alphaScanner",
  "arbitrageScanner",
  "wickBacktester",
  "duels",
  "portfolioMyPicks",
  "liquidityLvr",
  "rovingTabsAndFocusTrap",
  "cmdKPalette",
  "shareCardModal",
  "networkTelemetry",
  "mobileOrderDrawer",
  "guideAndWeb3Footer",
];

fs.mkdirSync(OUT_DIR, { recursive: true });
if (SHOWCASE_DIR) {
  fs.mkdirSync(SHOWCASE_DIR, { recursive: true });
}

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

      // Wise Neo-Consumer Sage Mist (#E8EBE6) light-canvas root fallback
      const rootBg = (() => {
        for (const rootEl of [document.body, document.documentElement]) {
          if (!rootEl) continue;
          const c = parseColor(window.getComputedStyle(rootEl).backgroundColor);
          if (c[3] > 0) return [c[0], c[1], c[2], 1];
        }
        return [232, 235, 230, 1];
      })();

      const compositeOver = (fg, bg) => {
        const a = fg[3] + bg[3] * (1 - fg[3]);
        if (a <= 0) return rootBg;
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
        let acc = rootBg;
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

      const activeTheme = document.documentElement.dataset.theme || "light";
      if (activeTheme === "dark") {
        if (luminance(rootBg) > 0.06) {
          globalIssues.push(`Root canvas is not Forest-Obsidian Dark (#0F1410 expected, got rgb(${rootBg.slice(0, 3).join(",")}))`);
        }
      } else if (luminance(rootBg) < 0.65) {
        globalIssues.push(`Root canvas is not Wise Light (#E8EBE6 expected, got rgb(${rootBg.slice(0, 3).join(",")}))`);
      }

      const htmlDump = document.documentElement.innerHTML || "";
      if (/[?&]api[-_]key=[A-Za-z0-9_-]{6,}|\bORBIT-[A-Z0-9]{6,}\b/i.test(htmlDump)) {
        globalIssues.push("Leaked API key or api_key query param detected in DOM");
      }

      // Heading hierarchy check (h1 -> h2 -> h3, no skipped levels, exactly 1 visible page h1 unless hidden behind modal portal)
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
      const tinyText = [];
      let minFontSizePx = Infinity;

      const activeModal = Array.from(
        document.querySelectorAll('[role="dialog"][aria-modal="true"], dialog[open]'),
      ).find((dlg) => isVisible(dlg));

      const candidates = (activeModal || document).querySelectorAll(
        "button, a, label, th, td, h1, h2, h3, span, p, div",
      );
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

        if (el.tagName === "DIV" && el.children.length > 0) continue;

        const st = window.getComputedStyle(el);
        const fontSize = parseFloat(st.fontSize) || 12;
        const fontWeight = parseInt(st.fontWeight, 10) || 400;
        if (fontSize < minFontSizePx) minFontSizePx = fontSize;
        if (fontSize < 12.5 && tinyText.length < 15) {
          tinyText.push({ element: describeEl(el), fontSizePx: fontSize });
        }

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
            fg: `rgb(${fg.slice(0, 3).join(",")})`,
            bg: `rgb(${bg.slice(0, 3).join(",")})`,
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
        minFontSizePx: minFontSizePx === Infinity ? null : Number(minFontSizePx.toFixed(1)),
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
        tinyTextCount: tinyText.length,
        tinyText,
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
        if (
          !isExternalRpcNetNoise &&
          !/429|Too Many Requests|faucet|WebSocket|^ws error:\s*undefined$/i.test(txt)
        ) {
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
  await page.waitForSelector('main h2, [data-testid="zone-card-0"], [data-testid="live-win-map"]', {
    timeout: 15_000,
  });
  await page
    .waitForFunction(() => document.querySelectorAll("nav button").length >= 3, { timeout: 12_000 })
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

  const snap = async (filename, fullPage = false, showcaseName = "", showcaseFullPage = false) => {
    const full = path.join(OUT_DIR, filename);
    await page.screenshot({ path: full, fullPage });
    report.screenshots.push(full);
    if (SHOWCASE_DIR && showcaseName) {
      await page.screenshot({ path: path.join(SHOWCASE_DIR, showcaseName), fullPage: showcaseFullPage });
    }
  };

  // 0. First-Time Welcome & Simple/Pro Mode Picker Modal (`welcomeOnboardingModal`)
  try {
    const welcomeModal = page.getByTestId("welcome-onboarding-modal").first();
    await welcomeModal.waitFor({ state: "visible", timeout: 5_000 });
    await snap("00-welcome-modal.png", false, "v6-00-welcome-modal.png");
    report.a11y.push(await runA11yAudit(page, "desktop-welcome-modal", false));

    const pickProCard = page.getByTestId("welcome-pick-pro").first();
    const pickSimpleCard = page.getByTestId("welcome-pick-simple").first();
    const acctWalletCard = page.getByTestId("welcome-account-wallet").first();
    const acctDemoCard = page.getByTestId("welcome-account-demo").first();
    const themeDarkBtn = page.getByTestId("welcome-theme-dark").first();
    const themeLightBtn = page.getByTestId("welcome-theme-light").first();
    const themeSystemBtn = page.getByTestId("welcome-theme-system").first();
    const startBtn = page.getByTestId("welcome-start-btn").first();

    // Test Theme Picker inside Welcome Modal (Dark -> Light -> System)
    await themeDarkBtn.click();
    await page.waitForTimeout(260);
    if ((await page.evaluate(() => document.documentElement.dataset.theme)) !== "dark") {
      throw new Error("Clicking welcome-theme-dark did not switch data-theme to dark");
    }
    report.a11y.push(await runA11yAudit(page, "desktop-welcome-modal-dark", false));

    await themeLightBtn.click();
    await page.waitForTimeout(260);
    if ((await page.evaluate(() => document.documentElement.dataset.theme)) !== "light") {
      throw new Error("Clicking welcome-theme-light did not switch data-theme to light");
    }
    await themeSystemBtn.click();
    await page.waitForTimeout(100);

    // Test Account Picker inside Welcome Modal (Wallet -> Demo)
    await acctWalletCard.click();
    await page.waitForTimeout(100);
    if ((await acctWalletCard.getAttribute("aria-pressed")) !== "true") {
      throw new Error("Clicking welcome-account-wallet did not set aria-pressed=true");
    }
    await acctDemoCard.click();
    await page.waitForTimeout(100);
    if ((await acctDemoCard.getAttribute("aria-pressed")) !== "true") {
      throw new Error("Clicking welcome-account-demo did not set aria-pressed=true");
    }

    await pickProCard.click();
    await page.waitForTimeout(120);
    if ((await pickProCard.getAttribute("aria-pressed")) !== "true") {
      throw new Error("Clicking welcome-pick-pro did not set aria-pressed=true");
    }

    await pickSimpleCard.click();
    await page.waitForTimeout(120);
    if ((await pickSimpleCard.getAttribute("aria-pressed")) !== "true") {
      throw new Error("Clicking welcome-pick-simple did not set aria-pressed=true");
    }

    await startBtn.click();
    await welcomeModal.waitFor({ state: "hidden", timeout: 4_000 });
    await page.waitForTimeout(200);

    const welcomePersisted = await page.evaluate(() => ({
      seen: window.localStorage.getItem("contour.welcomeSeen.v1"),
      hasReopenBtn: Boolean(document.querySelector('[data-testid="reopen-welcome-btn"]')),
    }));
    if (welcomePersisted.seen !== "1") {
      throw new Error(`Expected contour.welcomeSeen.v1="1", got "${welcomePersisted.seen}"`);
    }
    if (!welcomePersisted.hasReopenBtn) {
      throw new Error('Missing header [data-testid="reopen-welcome-btn"] button');
    }

    report.features.welcomeOnboardingModal = { status: "passed" };
  } catch (err) {
    report.features.welcomeOnboardingModal = { status: "failed", reason: err.message };
    await page.keyboard.press("Escape").catch(() => {});
  }

  // 1. Default Beginner `Pick` Stage (Wise Neo-Consumer Light, 2x2 Zone Cards, Wise Conversion Ticket, Zero Jargon/Monospace)
  await snap("01-pick-beginner-desktop.png", false, "v6-01-pick-beginner.png");
  report.a11y.push(await runA11yAudit(page, "desktop-pick-beginner", false));

  const pickLogoAndFooterDiag = await page.evaluate(() => {
    const hasVisibleLogo = (sym) =>
      Array.from(document.querySelectorAll(`[data-crypto-logo="${sym}"]`)).some((el) => {
        const r = el.getBoundingClientRect();
        return r.width >= 16 && r.height >= 16;
      });
    const footer = document.querySelector('[data-testid="app-footer"]');
    const xEl = document.querySelector('[data-testid="footer-link-x"]');
    const creatorEl = document.querySelector('[data-testid="footer-link-creator"]');
    const ghEl = document.querySelector('[data-testid="footer-link-github"]');
    const docsEl = document.querySelector('[data-testid="footer-link-docs"]');
      const solEl = document.querySelector('[data-testid="footer-link-solscan"]');
      const footerText = (footer?.innerText || "").trim();
      const hasSolscanLogo = Boolean(footer?.querySelector('[data-brand-logo="solscan"]'));
      const hasDuplicateBottomTabs = /\bDeals\b[\s\S]*\b1v1\b[\s\S]*\bSafety\b/i.test(footerText);
      const hasDesignSystemLink = /Design\s+System/i.test(footerText);
      return {
        logos: {
          SOL: hasVisibleLogo("SOL"),
          BTC: hasVisibleLogo("BTC"),
          ETH: hasVisibleLogo("ETH"),
          USDC: hasVisibleLogo("USDC"),
        },
        hasFooter: Boolean(footer && footer.getBoundingClientRect().height > 0),
        hasSolscanLogo,
        hasDuplicateBottomTabs,
        hasDesignSystemLink,
        xHref: xEl?.getAttribute("href") || "",
        creatorHref: creatorEl?.getAttribute("href") || "",
        ghHref: ghEl?.getAttribute("href") || "",
        hasDocs: Boolean(docsEl),
        hasSolscan: Boolean(solEl),
      };
  });

  try {
    const beginnerDiag = await page.evaluate(() => {
      const isVisible = (el) => {
        if (!el || el.closest('[aria-hidden="true"]')) return false;
        let cur = el;
        while (cur && cur.nodeType === 1) {
          const st = window.getComputedStyle(cur);
          if (st.display === "none" || st.visibility === "hidden" || Number(st.opacity) === 0) return false;
          cur = cur.parentElement;
        }
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      };

      const zoneCards = [0, 1, 2, 3]
        .map((i) => document.querySelector(`[data-testid="zone-card-${i}"]`))
        .filter((el) => isVisible(el));
      const executeBtn = document.querySelector('[data-testid="primary-execute-btn"]');
      const payoffChartVisibleByDefault = isVisible(document.querySelector('[data-testid="payoff-svg"]'));

      const mainText = (document.querySelector("main")?.innerText || "").trim();
      const bannedJargonMatch = mainText.match(
        /\b(?:Volatility Strip|Dutch-Book|Breakout Straddle|Iron Condor|Bull Convexity|Intra-Horizon)\b/i,
      );

      const monospaceOffenders = [];
      for (const el of document.querySelectorAll("main h2, main h3, main button, main label, main span, main p")) {
        if (!isVisible(el) || el.closest(".sr-only")) continue;
        const ff = window.getComputedStyle(el).fontFamily || "";
        if (/JetBrains\s*Mono|Fira\s*Code|SFMono|ui-monospace/i.test(ff) && monospaceOffenders.length < 5) {
          monospaceOffenders.push(`${el.tagName.toLowerCase()}("${(el.innerText || "").trim().slice(0, 28)}")`);
        }
      }

      return {
        zoneCount: zoneCards.length,
        pressedZones: zoneCards.map((el) => el.getAttribute("aria-pressed")),
        hasExecuteBtn: isVisible(executeBtn),
        executeText: (executeBtn?.innerText || "").trim(),
        payoffChartVisibleByDefault,
        bannedJargon: bannedJargonMatch ? bannedJargonMatch[0] : null,
        monospaceOffenders,
      };
    });

    if (beginnerDiag.zoneCount < 4) {
      throw new Error(`Expected 4 visible price-zone cards, found ${beginnerDiag.zoneCount}`);
    }
    if (!beginnerDiag.hasExecuteBtn) {
      throw new Error('Missing visible Wise primary CTA [data-testid="primary-execute-btn"]');
    }
    if (beginnerDiag.payoffChartVisibleByDefault) {
      throw new Error("Pro X/Y payoff chart should be collapsed by default in Beginner Pick mode");
    }
    if (beginnerDiag.bannedJargon) {
      throw new Error(`Banned quant jargon "${beginnerDiag.bannedJargon}" visible on default Beginner Pick view`);
    }
    if (beginnerDiag.monospaceOffenders.length > 0) {
      throw new Error(`Monospace font found on Beginner Pick view: ${beginnerDiag.monospaceOffenders.join(", ")}`);
    }

    // Toggle zone-card-1 ON and restore starter preset
    const zone1 = page.getByTestId("zone-card-1").first();
    const beforePressed = await zone1.getAttribute("aria-pressed");
    await zone1.click();
    await page.waitForTimeout(180);
    const afterPressed = await zone1.getAttribute("aria-pressed");
    if (beforePressed === afterPressed) {
      throw new Error(`Tapping zone-card-1 did not toggle aria-pressed (stayed ${afterPressed})`);
    }
    // Restore default Big move / Straddle starter idea
    const bigMoveChip = await firstVisible(page, [
      page.getByTestId("starter-straddle"),
      page.getByRole("button", { name: /big move/i }),
    ]);
    if (bigMoveChip) {
      await bigMoveChip.click();
      await page.waitForTimeout(180);
    } else {
      await zone1.click();
      await page.waitForTimeout(180);
    }

    report.features.beginnerPickCards = {
      status: "passed",
      zoneCards: beginnerDiag.zoneCount,
      cta: beginnerDiag.executeText,
    };
  } catch (err) {
    report.features.beginnerPickCards = { status: "failed", reason: err.message };
  }

  // 2. Signature Motion Graphic #1: LiveWinMapMotion (scrub + WCAG 2.2.2 Pause/Play toggle)
  const winMap = await firstVisible(page, [page.getByTestId("live-win-map")]);
  if (winMap) {
    try {
      await winMap.scrollIntoViewIfNeeded();
      const wmBox = await winMap.boundingBox();
      if (!wmBox || wmBox.width <= 0 || wmBox.height <= 0) {
        throw new Error('[data-testid="live-win-map"] has empty bounding box');
      }
      // Hover/scrub across right winning zone of LiveWinMapMotion bottom slider
      const winSlider = await firstVisible(page, [winMap.locator('[role="slider"]')]);
      const targetBox = (winSlider ? await winSlider.boundingBox() : null) || wmBox;
      await page.mouse.move(targetBox.x + targetBox.width * 0.88, targetBox.y + targetBox.height * 0.5);
      await page.waitForTimeout(240);
      await snap("02-live-win-map-scrub.png");
      report.a11y.push(await runA11yAudit(page, "desktop-live-win-map", false));

      const pauseBtn = await firstVisible(page, [
        winMap.getByTestId("win-map-pause-toggle"),
        winMap.locator('button[aria-label*="pause" i], button[aria-label*="play" i]'),
      ]);
      if (!pauseBtn) {
        throw new Error("LiveWinMapMotion missing WCAG 2.2.2 keyboard-accessible Pause/Play button");
      }
      const labelBefore = (await pauseBtn.getAttribute("aria-label")) || "";
      await pauseBtn.click();
      await page.waitForTimeout(150);
      const labelAfter = (await pauseBtn.getAttribute("aria-label")) || "";
      await pauseBtn.click();
      await page.waitForTimeout(100);
      if (labelBefore && labelAfter && labelBefore === labelAfter) {
        const pressedAfter = await pauseBtn.getAttribute("aria-pressed");
        if (pressedAfter === null) {
          throw new Error(`LiveWinMapMotion Pause toggle did not update aria-label or aria-pressed ("${labelAfter}")`);
        }
      }

      report.features.liveWinMapMotion = {
        status: "passed",
        size: { width: Math.round(wmBox.width), height: Math.round(wmBox.height) },
      };
    } catch (err) {
      report.features.liveWinMapMotion = { status: "failed", reason: err.message };
    }
  } else {
    report.features.liveWinMapMotion = {
      status: "missing",
      reason: '[data-testid="live-win-map"] not found on Pick view',
    };
  }

  // 3. Optional `Pro` Mode Switch -> Expands Payoff Curve, Optimizers, 2D Heatmap, CU X-Ray & Custom Market Creator
  const proSwitch = await firstVisible(page, [
    page.getByTestId("pro-mode-switch"),
    page.getByRole("switch", { name: /pro/i }),
    page.getByTestId("toggle-pro-mode"),
  ]);
  if (proSwitch) {
    try {
      await proSwitch.click();
      await page.getByTestId("payoff-svg").first().waitFor({ state: "visible", timeout: 5_000 });
      await page.waitForTimeout(300);

      // 3a. Payoff Curve Scrub
      const payoffSvg = await firstVisible(page, [page.getByTestId("payoff-svg")]);
      if (payoffSvg) {
        await payoffSvg.scrollIntoViewIfNeeded();
        const svgBox = await payoffSvg.boundingBox();
        if (svgBox && svgBox.width > 0 && svgBox.height > 0) {
          await page.mouse.move(svgBox.x + svgBox.width * 0.78, svgBox.y + svgBox.height * 0.48);
          await page.waitForTimeout(250);
          await snap("03-pro-payoff-curve.png");
          await snap("03b-pro-full-workbench.png", true);
          report.a11y.push(await runA11yAudit(page, "desktop-pro-payoff-curve", false));

          // Verify Pro layout integrity: no duplicate Simple+Pro stack, no clipped ladder rows, no overflowing button text
          const proLayoutDiag = await page.evaluate(() => {
            const isVis = (el) => {
              if (!el) return false;
              const r = el.getBoundingClientRect();
              return r.width > 0 && r.height > 0 && window.getComputedStyle(el).display !== "none";
            };
            const simpleZoneStillVisible = isVis(document.querySelector('[data-testid="zone-card-0"]'));
            const ladder = document.querySelector(".chart-ladder-cell");
            const ladderRect = ladder?.getBoundingClientRect();
            const clippedLadderBtns = [];
            if (ladder && ladderRect) {
              for (const btn of ladder.querySelectorAll("button")) {
                if (!isVis(btn)) continue;
                const br = btn.getBoundingClientRect();
                if (br.bottom > ladderRect.bottom + 2 || br.top < ladderRect.top - 2) {
                  clippedLadderBtns.push((btn.innerText || "").replace(/\s+/g, " ").trim().slice(0, 32));
                }
              }
            }
            const overflowingBtns = [];
            for (const btn of document.querySelectorAll("main button")) {
              if (!isVis(btn)) continue;
              if (btn.scrollWidth > btn.clientWidth + 2) {
                overflowingBtns.push(
                  `${(btn.innerText || "").replace(/\s+/g, " ").trim().slice(0, 28)} (${btn.scrollWidth}>${btn.clientWidth})`,
                );
              }
            }
            for (const tl of document.querySelectorAll('main [role="tablist"]')) {
              if (!isVis(tl)) continue;
              if (tl.scrollWidth > tl.clientWidth + 2) {
                overflowingBtns.push(
                  `tablist:${tl.getAttribute("aria-label") || "unnamed"} (${tl.scrollWidth}>${tl.clientWidth})`,
                );
              }
            }
            return {
              simpleZoneStillVisible,
              clippedLadderBtns,
              overflowingBtns,
            };
          });
          if (proLayoutDiag.simpleZoneStillVisible) {
            throw new Error("Simple 2x2 zone cards remained stacked above Pro mode");
          }
          if (proLayoutDiag.clippedLadderBtns.length > 0) {
            throw new Error(`Pro chart ladder clipped buttons: ${proLayoutDiag.clippedLadderBtns.join(", ")}`);
          }
          if (proLayoutDiag.overflowingBtns.length > 0) {
            throw new Error(`Pro buttons have out-of-box overflowing text: ${proLayoutDiag.overflowingBtns.join(", ")}`);
          }

          report.features.payoffScrub = { status: "passed" };
        } else {
          report.features.payoffScrub = { status: "failed", reason: "Payoff SVG bounding box is empty" };
        }
      } else {
        report.features.payoffScrub = { status: "failed", reason: "Payoff SVG not visible in Pro mode" };
      }

      // 3b. Closed-Form Payoff Optimizers (Equalize & Kelly / Best Edge)
      const equalizeBtn = await firstVisible(page, [
        page.getByTestId("optimize-equalize"),
        page.getByTestId("equalize-btn"),
        page.getByRole("button", { name: /equalize/i }),
      ]);
      const kellyBtn = await firstVisible(page, [
        page.getByTestId("optimize-kelly"),
        page.getByTestId("kelly-btn"),
        page.getByRole("button", { name: /best (?:edge|odds)|kelly/i }),
      ]);
      if (equalizeBtn && kellyBtn) {
        try {
          await equalizeBtn.scrollIntoViewIfNeeded();
          await equalizeBtn.click();
          await page.waitForTimeout(200);
          report.a11y.push(await runA11yAudit(page, "desktop-pro-equalize", false));

          await kellyBtn.scrollIntoViewIfNeeded();
          await kellyBtn.click();
          await page.waitForTimeout(200);
          await snap("04-pro-payoff-optimizers.png");
          report.a11y.push(await runA11yAudit(page, "desktop-pro-kelly", false));

          const bigMoveChip = await firstVisible(page, [
            page.getByTestId("starter-straddle"),
            page.getByRole("button", { name: /big move/i }),
          ]);
          if (bigMoveChip) {
            await bigMoveChip.scrollIntoViewIfNeeded();
            await bigMoveChip.click();
            await page.waitForTimeout(350);
          }
          report.features.payoffOptimizers = { status: "passed" };
        } catch (err) {
          report.features.payoffOptimizers = { status: "failed", reason: err.message };
        }
      } else {
        report.features.payoffOptimizers = {
          status: "missing",
          reason: `Missing optimizer button(s): equalize=${Boolean(equalizeBtn)}, kelly=${Boolean(kellyBtn)}`,
        };
      }

      // 3c. 2D Price x Time Heatmap
      const heatmapToggle = await firstVisible(page, [
        page.getByTestId("toggle-heatmap"),
        page.getByRole("tab", { name: /heatmap/i }),
        page.getByRole("button", { name: /heatmap/i }),
      ]);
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
            await snap("05-pro-payoff-heatmap.png");
            report.a11y.push(await runA11yAudit(page, "desktop-pro-heatmap", false));
            report.features.payoffHeatmap = { status: "passed" };
          } else {
            report.features.payoffHeatmap = { status: "failed", reason: "Heatmap surface has empty bounding box" };
          }
        } else {
          report.features.payoffHeatmap = { status: "failed", reason: "Heatmap surface not rendered" };
        }
        const curveToggle = await firstVisible(page, [
          page.getByTestId("toggle-curve"),
          page.getByRole("tab", { name: /curve/i }),
          page.getByRole("button", { name: /curve/i }),
        ]);
        if (curveToggle) await curveToggle.click();
        await page.waitForTimeout(150);
      } else {
        report.features.payoffHeatmap = { status: "missing", reason: "Heatmap toggle missing in Pro mode" };
      }

      // 3d. Solana BPF Compute Unit Preflight X-Ray
      let xrayTrigger = await firstVisible(page, [
        page.getByTestId("preflight-xray-trigger"),
        page.getByTestId("xray-toggle"),
      ]);
      if (!xrayTrigger) {
        const detailsToggle = await firstVisible(page, [page.getByTestId("order-details-toggle")]);
        if (detailsToggle) {
          await detailsToggle.scrollIntoViewIfNeeded();
          await detailsToggle.click();
          await page.waitForTimeout(200);
          xrayTrigger = await firstVisible(page, [
            page.getByTestId("preflight-xray-trigger"),
            page.getByTestId("xray-toggle"),
          ]);
        }
      }
      if (xrayTrigger) {
        await xrayTrigger.scrollIntoViewIfNeeded();
        await xrayTrigger.click();
        await page.waitForTimeout(1500);
        const xrayPanel = await firstVisible(page, [page.getByTestId("preflight-xray")]);
        if (xrayPanel) {
          await xrayPanel.scrollIntoViewIfNeeded();
          await page.waitForTimeout(180);
        }
        await snap("06-pro-preflight-xray.png", false, "v6-02-pick-pro-mode.png");
        report.a11y.push(await runA11yAudit(page, "desktop-pro-preflight-xray", false));
        report.features.preflightXRay = xrayPanel
          ? { status: "passed" }
          : { status: "failed", reason: "Preflight X-Ray panel did not render" };
        await xrayTrigger.scrollIntoViewIfNeeded();
        await xrayTrigger.click();
        await page.waitForTimeout(150);
      } else {
        report.features.preflightXRay = { status: "missing", reason: "X-Ray trigger missing" };
      }

      // 3e. Create Custom Market Modal
      const newStripBtn = await firstVisible(page, [
        page.getByTestId("create-strip-trigger"),
        page.getByRole("button", { name: /custom market|create.*market|new strip|create.*strip/i }),
      ]);
      if (newStripBtn) {
        await newStripBtn.scrollIntoViewIfNeeded();
        await newStripBtn.click();
        const createDialog = page.locator('[data-testid="create-strip-modal"], [role="dialog"]').first();
        try {
          await createDialog.waitFor({ state: "visible", timeout: 8_000 });
          await page.waitForTimeout(250);
          await snap("07-create-strip-modal.png");
          report.a11y.push(await runA11yAudit(page, "desktop-create-strip-modal", false));
          await page.keyboard.press("Escape");
          await createDialog.waitFor({ state: "hidden", timeout: 5_000 });
          report.features.createStripModal = { status: "passed" };
        } catch (err) {
          report.features.createStripModal = {
            status: "failed",
            reason: `Create market modal failed: ${err.message}`,
          };
          await page.keyboard.press("Escape").catch(() => {});
        }
      } else {
        report.features.createStripModal = { status: "missing", reason: "Create custom market trigger not found" };
      }

      // Toggle Pro switch back OFF and verify clean return to calm Beginner Pick view
      const proSwitchBack = await firstVisible(page, [
        page.getByTestId("pro-mode-switch"),
        page.getByRole("switch", { name: /pro/i }),
        page.getByTestId("toggle-pro-mode"),
      ]);
      if (proSwitchBack) {
        await proSwitchBack.scrollIntoViewIfNeeded();
        await proSwitchBack.click();
      }
      await page.getByTestId("payoff-svg").first().waitFor({ state: "hidden", timeout: 4_000 });
      await page.waitForTimeout(180);
      report.features.proModeSwitch = { status: "passed" };
    } catch (err) {
      report.features.proModeSwitch = { status: "failed", reason: err.message };
    }
  } else {
    report.features.proModeSwitch = {
      status: "missing",
      reason: '[data-testid="pro-mode-switch"] not found',
    };
  }

  // 4. `Deals` Top-Level View (AlphaScannerPanel + Full-Set / All 27 Markets + Funded Demo Balance Check)
  const navDeals = await firstVisible(page, [
    page.getByTestId("nav-deals"),
    page.locator("nav").getByRole("button", { name: /^deals|best deals/i }),
  ]);
  if (navDeals) {
    await navDeals.click();
    const alphaPanel = page.getByTestId("alpha-scanner-panel").first();
    try {
      await alphaPanel.waitFor({ state: "visible", timeout: 6_000 });
      await page.waitForTimeout(350);
      await snap("08-deals-desktop.png", false, "v6-03-deals.png");
      report.a11y.push(await runA11yAudit(page, "desktop-deals", false));

      const alphaText = ((await alphaPanel.innerText()) || "").trim();
      const hasEdgeCards = /edge|odds|deal/i.test(alphaText) && /solana|bitcoin|ethereum|sol|btc|eth/i.test(alphaText);
      if (!hasEdgeCards) {
        report.features.alphaScanner = {
          status: "failed",
          reason: "Deals view missing live edge / odds cards",
        };
      } else {
        report.features.alphaScanner = { status: "passed" };
      }

      // Expand "All markets" disclosure if present and verify multi-market directory & non-zero demo balance
      const allMarketsToggle = await firstVisible(page, [
        alphaPanel.getByRole("button", { name: /all markets/i }),
        alphaPanel.locator("summary", { hasText: /all markets/i }),
      ]);
      if (allMarketsToggle) {
        await allMarketsToggle.scrollIntoViewIfNeeded();
        await allMarketsToggle.click();
        await page.waitForTimeout(250);
        report.a11y.push(await runA11yAudit(page, "desktop-deals-all-markets", false));
      }

      const walletDiag = await page.evaluate(() => {
        const walletBtn =
          document.querySelector('[data-testid="wallet-connect-trigger"]') ||
          document.querySelector('[data-testid="wallet-collateral-trigger"]');
        const walletText = (walletBtn?.textContent || "").replace(/\s+/g, " ").trim();
        const numMatch = walletText.replace(/,/g, "").match(/\$?\s*([0-9]+(?:\.[0-9]+)?)/);
        const balance = numMatch ? Number(numMatch[1]) : null;
        const bodyText = document.body.innerText || "";
        const showsZeroWarning = /Wallet holds 0(?:\.00)?\s*mUSDC/i.test(bodyText);
        const rowCount = document.querySelectorAll('[data-testid="alpha-scanner-panel"] tr').length;
        return { walletText, balance, showsZeroWarning, rowCount };
      });

      if (walletDiag.showsZeroWarning || (walletDiag.balance !== null && walletDiag.balance <= 0)) {
        report.features.arbitrageScanner = {
          status: "failed",
          reason: `Wallet balance appears empty or shows 0 mUSDC warning (pill="${walletDiag.walletText}")`,
        };
      } else {
        report.features.arbitrageScanner = {
          status: "passed",
          walletPill: walletDiag.walletText,
          tableRows: walletDiag.rowCount,
        };
      }
    } catch (err) {
      report.features.alphaScanner = { status: "failed", reason: err.message };
      report.features.arbitrageScanner = { status: "failed", reason: err.message };
    }
  } else {
    report.features.alphaScanner = { status: "missing", reason: '[data-testid="nav-deals"] not found' };
    report.features.arbitrageScanner = { status: "missing", reason: '[data-testid="nav-deals"] not found' };
  }

  // 5. `Safety` Top-Level View — Signature Motion Graphic #2 (300-Bar Dual-Track Replay + WCAG 2.2.2 Toggle)
  const navSafety = await firstVisible(page, [
    page.getByTestId("nav-safety"),
    page.getByTestId("tab-wick-backtester"),
    page.locator("nav").getByRole("button", { name: /^safety|no liquidation/i }),
  ]);
  if (navSafety) {
    await navSafety.click();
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

      const autoPresetBtn = await firstVisible(page, [page.getByTestId("wick-preset-auto")]);
      if (autoPresetBtn) {
        await autoPresetBtn.click();
        await page.waitForTimeout(350);
      }

      const replayToggle = await firstVisible(page, [
        page.getByTestId("safety-replay-toggle"),
        wickPanel.locator('button[aria-label*="pause" i], button[aria-label*="replay" i], button[aria-label*="play" i]'),
      ]);
      if (!replayToggle) {
        throw new Error('Safety view missing WCAG 2.2.2 [data-testid="safety-replay-toggle"] control');
      }
      await replayToggle.click();
      await page.waitForTimeout(180);

      // Advance replay scrubber to ~72% (post-flash-wick) so 10x Leverage ($0 liquidated) vs Protected Contour Pick callouts are both visible
      const replaySlider = await firstVisible(page, [wickPanel.locator('[role="slider"]')]);
      if (replaySlider) {
        const rsBox = await replaySlider.boundingBox();
        if (rsBox && rsBox.width > 0 && rsBox.height > 0) {
          await page.mouse.click(rsBox.x + rsBox.width * 0.72, rsBox.y + rsBox.height * 0.5);
          await page.waitForTimeout(220);
        }
      }

      const wickText = ((await wickPanel.innerText()) || "").trim();
      const wickSvg = wickPanel.locator("svg").first();
      const wickSvgBox = (await wickSvg.count()) > 0 ? await wickSvg.boundingBox() : null;

      await snap("09-safety-replay-desktop.png", false, "v6-04-safety-motion.png");
      report.a11y.push(await runA11yAudit(page, "desktop-safety-replay", false));

      const stillLoading = /Loading 72h feed/i.test(wickText);
      const hasComparison = /(?:leverage|perp|10x)/i.test(wickText) && /contour/i.test(wickText);
      const hasGraphic = Boolean(wickSvgBox && wickSvgBox.width > 0 && wickSvgBox.height > 0 && /%/.test(wickText));

      if (stillLoading) {
        report.features.wickBacktester = {
          status: "failed",
          reason: '"Loading 72h feed" stuck state still visible in Safety view',
        };
      } else if (!hasComparison || !hasGraphic) {
        report.features.wickBacktester = {
          status: "failed",
          reason: "Safety replay missing dual-track SVG graphic or Leverage vs Contour comparison",
        };
      } else {
        report.features.wickBacktester = { status: "passed" };
      }
    } catch (err) {
      report.features.wickBacktester = { status: "failed", reason: err.message };
    }
  } else {
    report.features.wickBacktester = { status: "missing", reason: '[data-testid="nav-safety"] not found' };
  }

  // 6. `1v1` Top-Level View — Challenge a Friend (BetVault v2)
  const navDuels = await firstVisible(page, [
    page.getByTestId("nav-duels"),
    page.locator("nav").getByRole("button", { name: /^1v1|challenge|duels/i }),
  ]);
  if (navDuels) {
    await navDuels.click();
    await page.waitForTimeout(900);
    await snap("10-duels-1v1-desktop.png", true, "v6-05-1v1-duels.png");
    report.a11y.push(await runA11yAudit(page, "desktop-duels-1v1", false));
    const duelsText = await page.evaluate(() => (document.querySelector("main")?.innerText || "").trim());
    if (/1v1|challenge|yes|no/i.test(duelsText)) {
      report.features.duels = { status: "passed" };
    } else {
      report.features.duels = { status: "failed", reason: "1v1 view rendered without BetVault challenge cards" };
    }
  } else {
    report.features.duels = { status: "missing", reason: '[data-testid="nav-duels"] not found' };
  }

  // 7. `My Picks` & `Earn Pool Fees` (PortfolioPanel + QuantLabPanel + Roving Tablist Check)
  let rovingTabPassed = false;
  let rovingTabReason = "No visible [role='tablist'] with >=2 tabs tested yet";
  const navPicks = await firstVisible(page, [
    page.getByTestId("nav-picks"),
    page.locator("nav").getByRole("button", { name: /my picks|portfolio/i }),
  ]);
  if (navPicks) {
    await navPicks.click();
    await page.waitForTimeout(900);
    await snap("11-my-picks-lp-desktop.png", true, "v6-06-my-picks-lp.png");
    report.a11y.push(await runA11yAudit(page, "desktop-my-picks-lp", false));

    const picksDiag = await page.evaluate(() => {
      const mainTxt = (document.querySelector("main")?.innerText || "").trim();
      const hasTapeOrPicks =
        Boolean(document.querySelector('[data-testid="pm-amm-global-tape"]')) ||
        /active picks|recent solana activity|my picks/i.test(mainTxt);
      const lpBadge = document.querySelector('[data-testid="live-lp-position-badge"]');
      const lpBadgeText = (lpBadge?.textContent || "").trim();
      const hasEarnPool = Boolean(lpBadge) || /earn pool fees|add funds|pool snapshot/i.test(mainTxt);
      const hasAlwaysVisibleCurve = Array.from(
        document.querySelectorAll('section[aria-label="Earn pool fees"] svg'),
      ).some((s) => {
        const r = s.getBoundingClientRect();
        return r.width > 180 && r.height > 90;
      });
      return {
        hasTapeOrPicks,
        hasEarnPool,
        hasAlwaysVisibleCurve,
        hasDuplicateWithdrawInBadge: /\bwithdraw\b/i.test(lpBadgeText),
        lpBadgeText,
      };
    });

    report.features.portfolioMyPicks = picksDiag.hasTapeOrPicks
      ? { status: "passed" }
      : { status: "failed", reason: "My Picks view missing Active picks / Recent Solana activity cards" };

    if (!picksDiag.hasEarnPool) {
      report.features.liquidityLvr = {
        status: "failed",
        reason: "Earn pool fees (QuantLabPanel) section not rendered in My Picks",
      };
    } else if (picksDiag.hasDuplicateWithdrawInBadge) {
      report.features.liquidityLvr = {
        status: "failed",
        reason: `Pool share badge still has duplicate "Withdraw" word: "${picksDiag.lpBadgeText}"`,
      };
    } else if (!picksDiag.hasAlwaysVisibleCurve) {
      report.features.liquidityLvr = {
        status: "failed",
        reason: "Pool protection curve SVG is hidden instead of always visible",
      };
    } else {
      report.features.liquidityLvr = { status: "passed", lpBadge: picksDiag.lpBadgeText };
    }

    // Test WAI-ARIA roving ArrowRight / Home on QuantLabPanel (or any visible >=2-tab tablist)
    const tablists = page.locator('[role="tablist"]');
    const tlCount = await tablists.count();
    for (let i = 0; i < tlCount; i++) {
      const tl = tablists.nth(i);
      if (!(await tl.isVisible())) continue;
      const tabs = tl.locator('[role="tab"]');
      if ((await tabs.count()) < 2) continue;
      const selectedTab = tl.locator('[role="tab"][aria-selected="true"]').first();
      if ((await selectedTab.count()) === 0) continue;
      await selectedTab.scrollIntoViewIfNeeded();
      await selectedTab.focus();
      const beforeText = ((await selectedTab.innerText()) || "").trim();
      await page.keyboard.press("ArrowRight");
      await page.waitForTimeout(180);
      const afterRight = await page.evaluate(() => {
        const ae = document.activeElement;
        return {
          role: ae?.getAttribute("role") || "",
          text: (ae?.textContent || "").trim(),
          inTablist: Boolean(ae?.closest('[role="tablist"]')),
        };
      });
      await page.keyboard.press("Home");
      await page.waitForTimeout(150);
      if (afterRight.inTablist && afterRight.role === "tab" && afterRight.text !== beforeText) {
        rovingTabPassed = true;
        break;
      } else {
        rovingTabReason = `Roving ArrowRight failed (before="${beforeText}", after=${JSON.stringify(afterRight)})`;
      }
    }
  } else {
    report.features.portfolioMyPicks = { status: "missing", reason: '[data-testid="nav-picks"] not found' };
    report.features.liquidityLvr = { status: "missing", reason: '[data-testid="nav-picks"] not found' };
  }

  // 7b. `Guide` Top-Level View & Production Web3 `AppFooter` + Official Brand Logos (`guideAndWeb3Footer`)
  const navGuide = await firstVisible(page, [
    page.getByTestId("nav-guide"),
    page.locator("nav").getByRole("button", { name: /^guide$/i }),
  ]);
  if (navGuide) {
    try {
      const missingPickLogos = Object.entries(pickLogoAndFooterDiag.logos)
        .filter(([, ok]) => !ok)
        .map(([sym]) => sym);
      if (missingPickLogos.length > 0) {
        throw new Error(`Missing visible >=16px CryptoLogo on Pick view: ${missingPickLogos.join(", ")}`);
      }
      if (!pickLogoAndFooterDiag.hasFooter) {
        throw new Error('Missing visible [data-testid="app-footer"]');
      }
      if (
        !/^https:\/\/x\.com\/contourmarkets/i.test(pickLogoAndFooterDiag.xHref) ||
        !/^https:\/\/x\.com\/0xarshia/i.test(pickLogoAndFooterDiag.creatorHref) ||
        !/^https:\/\/github\.com\/arshiaxbt\/contour/i.test(pickLogoAndFooterDiag.ghHref) ||
        !pickLogoAndFooterDiag.hasDocs ||
        !pickLogoAndFooterDiag.hasSolscan
      ) {
        throw new Error(
          `AppFooter missing social/dev links (x="${pickLogoAndFooterDiag.xHref}", creator="${pickLogoAndFooterDiag.creatorHref}", github="${pickLogoAndFooterDiag.ghHref}", docs=${pickLogoAndFooterDiag.hasDocs}, solscan=${pickLogoAndFooterDiag.hasSolscan})`,
        );
      }
      if (!pickLogoAndFooterDiag.hasSolscanLogo) {
        throw new Error('AppFooter missing official [data-brand-logo="solscan"] brand icon');
      }
      if (pickLogoAndFooterDiag.hasDuplicateBottomTabs) {
        throw new Error("AppFooter still contains duplicate bottom navigation tabs");
      }
      if (pickLogoAndFooterDiag.hasDesignSystemLink) {
        throw new Error('AppFooter still contains unwanted "Design System" link');
      }

      await navGuide.click();
      const guidePanel = page.getByTestId("guide-panel").first();
      await guidePanel.waitFor({ state: "visible", timeout: 6_000 });
      await page.getByTestId("guide-about-section").first().waitFor({ state: "visible", timeout: 4_000 });
      await page.waitForTimeout(350);

      const hasPythLogo = await page.evaluate(() =>
        Array.from(document.querySelectorAll('[data-crypto-logo="PYTH"]')).some((el) => {
          const r = el.getBoundingClientRect();
          return r.width >= 16 && r.height >= 16;
        }),
      );
      if (!hasPythLogo) {
        throw new Error('Missing visible >=16px [data-crypto-logo="PYTH"] on Guide view');
      }

      await snap("18-guide-and-footer.png", true, "v6-09-guide-footer.png", true);
      report.a11y.push(await runA11yAudit(page, "desktop-guide-footer", false));
      report.features.guideAndWeb3Footer = {
        status: "passed",
        logosVerified: ["SOL", "BTC", "ETH", "USDC", "PYTH"],
      };
    } catch (err) {
      report.features.guideAndWeb3Footer = { status: "failed", reason: err.message };
    }
  } else {
    report.features.guideAndWeb3Footer = {
      status: "missing",
      reason: '[data-testid="nav-guide"] not found',
    };
  }

  // Return to `Pick` view for clean global modals & Share Card testing
  const navPick = await firstVisible(page, [
    page.getByTestId("nav-pick"),
    page.locator("nav").getByRole("button", { name: /^pick|make a pick/i }),
  ]);
  if (navPick) {
    await navPick.click();
    await page.waitForTimeout(300);
  }

  // 8. Cmd+K Command Palette (0ms keyboard open -> Wise light palette audit -> Escape + wait hidden)
  await page.keyboard.press("Control+k");
  let cmdPalette = null;
  try {
    await page.getByTestId("command-palette").first().waitFor({ state: "visible", timeout: 3_500 });
    cmdPalette = await firstVisible(page, [page.getByTestId("command-palette")]);
  } catch {
    const cmdkBtn = await firstVisible(page, [page.getByTestId("cmdk-trigger")]);
    if (cmdkBtn) {
      await cmdkBtn.click();
    } else {
      await page.keyboard.press("Meta+k");
    }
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
        await searchInput.fill("deal");
        await page.waitForTimeout(180);
      }
      await snap("12-cmdk-palette.png");
      report.a11y.push(await runA11yAudit(page, "desktop-cmdk-palette", false));
      await page.keyboard.press("Escape");
      await page.getByTestId("command-palette").first().waitFor({ state: "hidden", timeout: 5_000 });
      report.features.cmdKPalette = { status: "passed" };
    } catch (err) {
      report.features.cmdKPalette = { status: "failed", reason: `Command palette failed: ${err.message}` };
    }
  } else {
    report.features.cmdKPalette = { status: "missing", reason: "Command palette did not open" };
  }

  // 9. Wise 2x Retina Share Card Modal
  let shareOpened = false;
  const directShareTrigger = await firstVisible(page, [
    page.getByTestId("open-share-card"),
    page.getByTestId("share-strategy-btn"),
  ]);
  if (directShareTrigger) {
    await directShareTrigger.scrollIntoViewIfNeeded();
    await directShareTrigger.click();
    try {
      await page.getByTestId("share-card-modal").first().waitFor({ state: "visible", timeout: 2_500 });
      shareOpened = true;
    } catch {
      shareOpened = false;
    }
  }
  if (!shareOpened) {
    // Fallback: open via Cmd+K "Share" action or My Picks portfolio-open-share-card
    if (navPicks) {
      await navPicks.click();
      await page.waitForTimeout(250);
      const portShareBtn = await firstVisible(page, [page.getByTestId("portfolio-open-share-card")]);
      if (portShareBtn) {
        await portShareBtn.click();
        try {
          await page.getByTestId("share-card-modal").first().waitFor({ state: "visible", timeout: 4_000 });
          shareOpened = true;
        } catch {}
      }
    }
  }
  if (shareOpened) {
    const shareModal = page.getByTestId("share-card-modal").first();
    try {
      await page.waitForTimeout(250);
      const sharePreview = page.getByTestId("share-card-preview").first();
      await sharePreview.waitFor({ state: "visible", timeout: 4_000 });
      const previewBox = await sharePreview.boundingBox();
      await snap("13-share-card-modal.png", false, "v6-07-share-card.png");
      report.a11y.push(await runA11yAudit(page, "desktop-share-card-modal", false));
      await page.keyboard.press("Escape");
      await shareModal.waitFor({ state: "hidden", timeout: 5_000 });
      if (navPick) {
        await navPick.click();
        await page.waitForTimeout(200);
      }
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
      report.features.shareCardModal = { status: "failed", reason: err.message };
      await page.keyboard.press("Escape").catch(() => {});
    }
  } else {
    report.features.shareCardModal = {
      status: "missing",
      reason: "Share card modal trigger did not open [data-testid='share-card-modal']",
    };
  }

  // 10. Network Telemetry Popover (Live OrbitFlare WebSocket ms latency + Helius HTTP + Escape close)
  const telemetryTrigger = await firstVisible(page, [page.getByTestId("network-telemetry-trigger")]);
  if (telemetryTrigger) {
    await telemetryTrigger.click();
    const telemetryPopover = page.getByTestId("network-telemetry-popover").first();
    try {
      await telemetryPopover.waitFor({ state: "visible", timeout: 5_000 });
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
        const orbitSlice = oIdx >= 0 ? fullText.slice(oIdx, hIdx > oIdx ? hIdx : oIdx + 220) : "";
        const msMatch = orbitSlice.match(/\b(\d+)\s*ms\b/i);
        return {
          fullText,
          orbitSlice: orbitSlice.replace(/\s+/g, " ").trim(),
          orbitLatencyMs: msMatch ? Number(msMatch[1]) : null,
        };
      });

      await snap("14-network-telemetry.png");
      report.a11y.push(await runA11yAudit(page, "desktop-network-telemetry", false));
      await page.keyboard.press("Escape");
      await telemetryPopover.waitFor({ state: "hidden", timeout: 5_000 });

      const hasRpcInfo = /orbitflare|helius|solana|rpc/i.test(orbitDiag.fullText);
      if (orbitDiag.fullText.length <= 15 || !hasRpcInfo) {
        report.features.networkTelemetry = {
          status: "failed",
          reason: "Network telemetry popover missing OrbitFlare / Helius readout",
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
      report.features.networkTelemetry = { status: "failed", reason: err.message };
      await page.keyboard.press("Escape").catch(() => {});
    }
  } else {
    report.features.networkTelemetry = {
      status: "missing",
      reason: '[data-testid="network-telemetry-trigger"] not found',
    };
  }

  // 11. Headless Wallet Modal Cyclic Focus Trap & Escape Focus Restoration (+ Roving Tablist verdict)
  try {
    // If rovingTabPassed wasn't satisfied on My Picks, also check Order details mode tablist
    if (!rovingTabPassed) {
      const detailsToggle = await firstVisible(page, [page.getByTestId("order-details-toggle")]);
      if (detailsToggle) {
        await detailsToggle.click();
        await page.waitForTimeout(200);
      }
      const tablists = page.locator('[role="tablist"]');
      const tlCount = await tablists.count();
      for (let i = 0; i < tlCount; i++) {
        const tl = tablists.nth(i);
        if (!(await tl.isVisible())) continue;
        const tabs = tl.locator('[role="tab"]');
        if ((await tabs.count()) < 2) continue;
        const selectedTab = tl.locator('[role="tab"][aria-selected="true"]').first();
        if ((await selectedTab.count()) === 0) continue;
        await selectedTab.focus();
        const beforeText = ((await selectedTab.innerText()) || "").trim();
        await page.keyboard.press("ArrowRight");
        await page.waitForTimeout(180);
        const afterRight = await page.evaluate(() => {
          const ae = document.activeElement;
          return {
            role: ae?.getAttribute("role") || "",
            text: (ae?.textContent || "").trim(),
            inTablist: Boolean(ae?.closest('[role="tablist"]')),
          };
        });
        await page.keyboard.press("Home");
        await page.waitForTimeout(150);
        if (afterRight.inTablist && afterRight.role === "tab" && afterRight.text !== beforeText) {
          rovingTabPassed = true;
          break;
        }
      }
    }

    if (!rovingTabPassed) {
      throw new Error(rovingTabReason);
    }

    const walletTrigger = await firstVisible(page, [
      page.getByTestId("wallet-connect-trigger"),
      page.getByTestId("wallet-collateral-trigger"),
    ]);
    if (!walletTrigger) {
      throw new Error("Wallet trigger button not found in header for focus-trap check");
    }
    const expectedTriggerTestId = (await walletTrigger.getAttribute("data-testid")) || "";
    await walletTrigger.focus();
    await walletTrigger.click();

    const walletDialog = page
      .locator('[data-testid="headless-wallet-modal"], dialog[open], [role="dialog"]')
      .first();
    await walletDialog.waitFor({ state: "visible", timeout: 5_000 });
    await page.waitForTimeout(200);
    await snap("15-wallet-modal.png");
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
    await page.waitForTimeout(120);
    const restoredTestId = await page.evaluate(
      () => document.activeElement?.getAttribute("data-testid") || "",
    );
    if (expectedTriggerTestId && restoredTestId !== expectedTriggerTestId) {
      throw new Error(
        `Focus did not restore to ${expectedTriggerTestId} on Escape (active testid="${restoredTestId}")`,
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

  // 12. Forest-Obsidian Dark Mode + Header Theme Toggle (`darkModeAndThemePicker`)
  try {
    const themeToggle = await firstVisible(page, [page.getByTestId("theme-mode-toggle")]);
    if (!themeToggle) {
      throw new Error('Missing header [data-testid="theme-mode-toggle"] button');
    }
    // Cycle until data-theme === "dark" (at most 3 clicks across system/light/dark)
    let reachedDark = false;
    for (let k = 0; k < 3; k++) {
      await themeToggle.click();
      await page.waitForTimeout(160);
      if ((await page.evaluate(() => document.documentElement.dataset.theme)) === "dark") {
        reachedDark = true;
        break;
      }
    }
    if (!reachedDark) {
      throw new Error("Clicking theme-mode-toggle did not reach data-theme=dark");
    }

    await snap("19-dark-pick-beginner.png", false, "v7-10-dark-pick.png");
    report.a11y.push(await runA11yAudit(page, "desktop-dark-pick-beginner", false));

    const proSwDark = await firstVisible(page, [page.getByTestId("pro-mode-switch")]);
    if (proSwDark) {
      await proSwDark.click();
      await page.getByTestId("payoff-svg").first().waitFor({ state: "visible", timeout: 4_000 });
      await page.waitForTimeout(260);
      await snap("20-dark-pick-pro.png", true, "v7-11-dark-pro.png", true);
      report.a11y.push(await runA11yAudit(page, "desktop-dark-pick-pro", false));
      await proSwDark.click();
      await page.waitForTimeout(160);
    }

    // Cycle back to light/system
    for (let k = 0; k < 3; k++) {
      if ((await page.evaluate(() => document.documentElement.dataset.theme)) === "light") break;
      await themeToggle.click();
      await page.waitForTimeout(120);
    }

    report.features.darkModeAndThemePicker = { status: "passed" };
  } catch (err) {
    report.features.darkModeAndThemePicker = { status: "failed", reason: err.message };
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
  await mPage.waitForSelector('main h2, [data-testid="zone-card-0"], [data-testid="live-win-map"]', {
    timeout: 15_000,
  });
  await mPage.waitForTimeout(1800);

  const mobileWelcomeBtn = await firstVisible(mPage, [mPage.getByTestId("welcome-start-btn")]);
  if (mobileWelcomeBtn) {
    report.a11y.push(await runA11yAudit(mPage, "mobile-welcome-modal", true));
    await mobileWelcomeBtn.click();
    await mPage
      .getByTestId("welcome-onboarding-modal")
      .first()
      .waitFor({ state: "hidden", timeout: 4_000 })
      .catch(() => {});
    await mPage.waitForTimeout(200);
  }

  const mobileSnap1 = path.join(OUT_DIR, "16-mobile-pick.png");
  await mPage.screenshot({ path: mobileSnap1, fullPage: false });
  report.screenshots.push(mobileSnap1);
  if (SHOWCASE_DIR) {
    await mPage.screenshot({ path: path.join(SHOWCASE_DIR, "v6-08-mobile.png"), fullPage: false });
  }
  report.a11y.push(await runA11yAudit(mPage, "mobile-pick", true));

  const mobileDrawerTrigger = await firstVisible(mPage, [
    mPage.getByTestId("mobile-order-trigger"),
  ]);
  if (mobileDrawerTrigger) {
    await mobileDrawerTrigger.click();
    const mobileDrawer = mPage.getByTestId("mobile-order-drawer").first();
    try {
      await mobileDrawer.waitFor({ state: "visible", timeout: 5_000 });
      await mPage.waitForTimeout(550);
      const mobileSnap2 = path.join(OUT_DIR, "17-mobile-order-drawer.png");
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

  console.log("\n=== CONTOUR v6 (WISE NEO-CONSUMER) QA, CWV & WCAG 2.1 AA BENCHMARK ===");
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
      minFontPx: a.minFontSizePx,
      missingAria: a.missingAriaCount,
      orphanedInputs: a.orphanedInputsCount,
      lowContrast: a.lowContrastCount,
      undersized: a.undersizedTargetsCount,
      tinyText: a.tinyTextCount,
      badNums: a.badNumbersCount,
    })),
  );
  for (const a of report.a11y) {
    if (a.globalIssues.length > 0) {
      console.log(`Global issues on ${a.surface}:`, a.globalIssues);
    }
    if (a.lowContrastCount > 0) {
      console.log(`Low contrast on ${a.surface}:`, a.lowContrast);
    }
    if (a.undersizedTargetsCount > 0) {
      console.log(`Undersized targets on ${a.surface}:`, a.undersizedTargets);
    }
    if (a.tinyTextCount > 0) {
      console.log(`Micro-text (<12.5px) on ${a.surface}:`, a.tinyText);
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
      if (audit.tinyTextCount > 0) {
        fatalReasons.push(
          `${audit.surface} micro-text <12.5px (${audit.tinyTextCount}): ${JSON.stringify(audit.tinyText.slice(0, 5))}`,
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
