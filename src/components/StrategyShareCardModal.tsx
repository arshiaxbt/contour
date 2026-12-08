import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Copy, Download, Link2, X } from "lucide-react";
import { toast } from "sonner";
import type { SupportedAsset } from "../lib/constants";
import {
  doesLegResolveYesAtPrice,
  type ContourStrip,
  type StripLegDescriptor,
} from "../lib/contour-strips";
import {
  clampNegZero,
  fmtPrice,
  fmtUsd,
} from "../lib/number-format";
import {
  getPresetAllocations,
  solveContourStrategy,
  STRATEGY_PRESETS,
  type ContourSolution,
  type StrategyPresetId,
} from "../lib/payoff-solver";
import { CryptoLogo, drawCryptoLogoOnCanvas } from "./CryptoLogo";
import type { HeldLegPosition } from "./PortfolioPanel";

export type ShareCardSource =
  | {
      kind: "strategy";
      strip: ContourStrip;
      preset: StrategyPresetId;
      strategyName: string;
      spotPrice: number;
      stakeUsdc?: number;
      solution: ContourSolution;
      showPerpComparison?: boolean;
    }
  | {
      kind: "position";
      position: HeldLegPosition;
      exitValueUsdc: number;
      strip: ContourStrip | null;
      spotPrice: number;
    };

export interface StrategyShareCardModalProps {
  open: boolean;
  onClose: () => void;
  strip?: ContourStrip | null;
  preset?: StrategyPresetId;
  strategyName?: string;
  spotPrice?: number;
  stakeUsdc?: number;
  solution?: ContourSolution | null;
  showPerpComparison?: boolean;
  source?: ShareCardSource | null;
  shareUrl?: string;
}

interface CanvasCurvePoint {
  price: number;
  payoutUsdc: number;
}

interface WinBarSegment {
  label: string;
  payoutUsdc: number;
  isWin: boolean;
  weight: number;
}

interface NormalizedShareModel {
  asset: SupportedAsset;
  assetName: string;
  expiryLabel: string;
  spotPrice: number;
  badgeLabel: string;
  title: string;
  isPosition: boolean;
  putInUsdc: number;
  winUpToUsdc: number;
  profitUsdc: number;
  multiple: number;
  winProbPct: number;
  putInShort: string;
  putInFull: string;
  winUpToFull: string;
  profitLabel: string;
  multipleLabel: string;
  thresholds: number[];
  points: CanvasCurvePoint[];
  segments: WinBarSegment[];
  slug: string;
}

const ASSET_NAME: Record<SupportedAsset, string> = {
  SOL: "Solana",
  BTC: "Bitcoin",
  ETH: "Ethereum",
};

const FRIENDLY_PRESET_TITLE: Record<StrategyPresetId, string> = {
  straddle: "Big move",
  condor: "Stays calm",
  bull_turbo: "Goes up",
  crash_shield: "Drops",
  custom: "Custom pick",
};

const JARGON_PATTERN =
  /straddle|condor|turbo|contour|arbitrage|dutch|kelly|leg|strip|pm-amm|cusdc|musdc|perp|wick/i;

function fmtCompactDollar(val: number): string {
  const clean = Math.max(0, clampNegZero(val, 1e-4));
  if (Math.abs(clean - Math.round(clean)) < 0.005) {
    return fmtUsd(Math.round(clean), 0);
  }
  return fmtUsd(clean, 2);
}

function fmtZonePrice(price: number, asset: SupportedAsset): string {
  if (asset === "BTC" || price >= 1000) {
    return `$${Math.round(price).toLocaleString("en-US")}`;
  }
  if (Math.abs(price - Math.round(price)) < 0.005) {
    return `$${Math.round(price)}`;
  }
  return `$${price.toFixed(2)}`;
}

function describeLegZone(
  leg: StripLegDescriptor,
  side: "yes" | "no",
  asset: SupportedAsset,
): string {
  const lo = leg.lowerBound;
  const hi = leg.upperBound;
  let zone = leg.shortLabel || leg.label;
  if (lo == null && hi != null) {
    zone = `Under ${fmtZonePrice(hi, asset)}`;
  } else if (lo != null && hi != null) {
    zone = `${fmtZonePrice(lo, asset)} to ${fmtZonePrice(hi, asset)}`;
  } else if (lo != null && hi == null) {
    zone = `Over ${fmtZonePrice(lo, asset)}`;
  }
  return side === "yes" ? zone : `Outside ${zone}`;
}

function drawRoundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function truncateTextToWidth(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let trimmed = text;
  while (trimmed.length > 3 && ctx.measureText(`${trimmed}…`).width > maxWidth) {
    trimmed = trimmed.slice(0, -1);
  }
  return `${trimmed}…`;
}

function drawPill(
  ctx: CanvasRenderingContext2D,
  opts: {
    x: number;
    y: number;
    h: number;
    padX: number;
    text: string;
    font: string;
    fill: string;
    textColor: string;
    stroke?: string;
    strokeWidth?: number;
    alignRight?: boolean;
    maxWidth?: number;
  },
): number {
  ctx.font = opts.font;
  const content = opts.maxWidth
    ? truncateTextToWidth(ctx, opts.text, Math.max(40, opts.maxWidth - opts.padX * 2))
    : opts.text;
  const textW = ctx.measureText(content).width;
  const w = Math.ceil(textW + opts.padX * 2);
  const drawX = opts.alignRight ? opts.x - w : opts.x;

  drawRoundRect(ctx, drawX, opts.y, w, opts.h, opts.h / 2);
  ctx.fillStyle = opts.fill;
  ctx.fill();
  if (opts.stroke) {
    ctx.strokeStyle = opts.stroke;
    ctx.lineWidth = opts.strokeWidth ?? 1;
    ctx.stroke();
  }

  ctx.fillStyle = opts.textColor;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(content, drawX + opts.padX, opts.y + opts.h / 2 + 0.5);
  return w;
}

function buildStrategyCanvasPoints(
  strip: ContourStrip,
  sol: ContourSolution,
  spot: number,
): CanvasCurvePoint[] {
  if (sol.curve.length === 0) return [];
  const minP = sol.curve[0].price;
  const maxP = sol.curve[sol.curve.length - 1].price;
  const span = Math.max(maxP - minP, 1e-4);
  const eps = span * 1e-4;

  const evalGross = (p: number) => {
    let gross = 0;
    for (const ord of sol.orders) {
      const yesWins = doesLegResolveYesAtPrice(ord.leg, p, strip);
      if ((ord.side === "yes" && yesWins) || (ord.side === "no" && !yesWins)) {
        gross += ord.expectedTokens;
      }
    }
    return Math.max(0, clampNegZero(gross, 1e-4));
  };

  const xs: number[] = sol.curve.map((c) => c.price);
  for (const th of strip.thresholds) {
    if (th > minP + eps && th < maxP - eps) {
      xs.push(th - eps, th + eps);
    }
  }
  if (spot > minP && spot < maxP) xs.push(spot);
  xs.sort((a, b) => a - b);

  const pts: CanvasCurvePoint[] = [];
  for (let i = 0; i < xs.length; i++) {
    const p = xs[i];
    if (i > 0 && Math.abs(p - xs[i - 1]) < eps * 0.25) continue;
    pts.push({
      price: p,
      payoutUsdc: evalGross(p),
    });
  }
  return pts;
}

function evalPayoutAtPrice(points: CanvasCurvePoint[], p: number): number {
  if (points.length === 0) return 0;
  if (p <= points[0].price) return points[0].payoutUsdc;
  if (p >= points[points.length - 1].price) return points[points.length - 1].payoutUsdc;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    if (p >= a.price && p <= b.price) {
      const span = b.price - a.price;
      if (span <= 1e-9) return b.payoutUsdc;
      const t = (p - a.price) / span;
      return a.payoutUsdc * (1 - t) + b.payoutUsdc * t;
    }
  }
  return points[points.length - 1].payoutUsdc;
}

function buildWinBarSegments(
  asset: SupportedAsset,
  thresholds: number[],
  points: CanvasCurvePoint[],
  putInUsdc: number,
): WinBarSegment[] {
  if (thresholds.length === 3 && points.length > 0) {
    const [t1, t2, t3] = thresholds;
    const minP = Math.min(points[0].price, t1 * 0.96);
    const maxP = Math.max(points[points.length - 1].price, t3 * 1.04);
    const mids = [
      (minP + t1) / 2,
      (t1 + t2) / 2,
      (t2 + t3) / 2,
      (t3 + maxP) / 2,
    ];
    const labels = [
      `Under ${fmtZonePrice(t1, asset)}`,
      `${fmtZonePrice(t1, asset)}-${fmtZonePrice(t2, asset)}`,
      `${fmtZonePrice(t2, asset)}-${fmtZonePrice(t3, asset)}`,
      `Over ${fmtZonePrice(t3, asset)}`,
    ];
    return mids.map((m, idx) => {
      const pay = evalPayoutAtPrice(points, m);
      return {
        label: labels[idx],
        payoutUsdc: pay,
        isWin: pay > putInUsdc + 0.05,
        weight: 1,
      };
    });
  }

  if (points.length < 2) {
    return [{ label: "All prices", payoutUsdc: putInUsdc, isWin: false, weight: 1 }];
  }

  const runs: Array<{ startP: number; endP: number; maxPay: number; isWin: boolean }> = [];
  for (let i = 0; i < points.length; i++) {
    const pt = points[i];
    const win = pt.payoutUsdc > putInUsdc + 0.05;
    const last = runs[runs.length - 1];
    if (!last || last.isWin !== win) {
      runs.push({
        startP: last ? last.endP : pt.price,
        endP: pt.price,
        maxPay: pt.payoutUsdc,
        isWin: win,
      });
    } else {
      last.endP = pt.price;
      last.maxPay = Math.max(last.maxPay, pt.payoutUsdc);
    }
  }

  return runs
    .filter((r) => r.endP > r.startP)
    .slice(0, 4)
    .map((r) => ({
      label: `${fmtZonePrice(r.startP, asset)}-${fmtZonePrice(r.endP, asset)}`,
      payoutUsdc: r.maxPay,
      isWin: r.isWin,
      weight: Math.max(0.2, r.endP - r.startP),
    }));
}

function cleanShareUrlLabel(rawUrl: string): string {
  if (typeof window !== "undefined" && window.location?.hostname) {
    const hn = window.location.hostname;
    if (!/^(?:127\.0\.0\.1|localhost|0\.0\.0\.0|\[::1\])$/i.test(hn)) {
      return window.location.host;
    }
  }
  try {
    const u = new URL(rawUrl);
    if (/^(?:127\.0\.0\.1|localhost|0\.0\.0\.0|\[::1\])$/i.test(u.hostname)) {
      return "contour.app";
    }
    return u.host || "contour.app";
  } catch {
    return rawUrl.replace(/^https?:\/\//, "").split("?")[0] || "contour.app";
  }
}

function paintShareCard(
  canvas: HTMLCanvasElement,
  model: NormalizedShareModel,
  shareUrl: string,
) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const W = 1200;
  const H = 630;
  const DISPLAY = '"Inter Tight", "Inter", -apple-system, BlinkMacSystemFont, sans-serif';
  const SANS = '"Inter", -apple-system, BlinkMacSystemFont, sans-serif';

  ctx.clearRect(0, 0, W, H);

  // 1. Wise Sage Mist Canvas (#E8EBE6) + subtle organic lime wash
  ctx.fillStyle = "#E8EBE6";
  ctx.fillRect(0, 0, W, H);

  const glowTop = ctx.createRadialGradient(1040, 60, 20, 1040, 60, 420);
  glowTop.addColorStop(0, "rgba(159, 232, 112, 0.24)");
  glowTop.addColorStop(1, "rgba(159, 232, 112, 0)");
  ctx.fillStyle = glowTop;
  ctx.fillRect(0, 0, W, H);

  // 2. Top Brand & Context Header (y: 32..76)
  const orbCx = 62;
  const orbCy = 54;
  const orbR = 21;

  ctx.save();
  ctx.beginPath();
  ctx.arc(orbCx, orbCy, orbR, 0, Math.PI * 2);
  ctx.fillStyle = "#9FE870";
  ctx.fill();
  ctx.clip();

  // Subtle lower wave wash inside orb
  ctx.beginPath();
  ctx.moveTo(orbCx - orbR, orbCy + 3);
  ctx.bezierCurveTo(orbCx - 10, orbCy - 7, orbCx - 3, orbCy - 7, orbCx + 2, orbCy + 1);
  ctx.bezierCurveTo(orbCx + 8, orbCy + 9, orbCx + 14, orbCy + 9, orbCx + orbR, orbCy - 1);
  ctx.lineTo(orbCx + orbR, orbCy + orbR);
  ctx.lineTo(orbCx - orbR, orbCy + orbR);
  ctx.closePath();
  ctx.fillStyle = "#8EE05A";
  ctx.fill();

  // Deep Forest contour wave stroke
  ctx.beginPath();
  ctx.moveTo(orbCx - 15, orbCy + 3);
  ctx.bezierCurveTo(orbCx - 9, orbCy - 7, orbCx - 3, orbCy - 7, orbCx + 1, orbCy + 1);
  ctx.bezierCurveTo(orbCx + 6, orbCy + 8, orbCx + 11, orbCy + 8, orbCx + 16, orbCy - 2);
  ctx.strokeStyle = "#163300";
  ctx.lineWidth = 2.8;
  ctx.lineCap = "round";
  ctx.stroke();
  ctx.restore();

  ctx.beginPath();
  ctx.arc(orbCx, orbCy, orbR, 0, Math.PI * 2);
  ctx.strokeStyle = "#163300";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Wordmark
  ctx.font = `900 31px ${DISPLAY}`;
  ctx.fillStyle = "#163300";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText("Contour", 94, 55);

  // Coin & Spot pills (with official full-color vector medallion)
  let headerX = 230;
  const drawLogoPill = (opts: {
    x: number;
    y: number;
    h: number;
    asset: SupportedAsset;
    logoR: number;
    text: string;
    font: string;
    fill: string;
    textColor: string;
    stroke?: string;
    strokeWidth?: number;
  }): number => {
    ctx.font = opts.font;
    const textW = ctx.measureText(opts.text).width;
    const padLeft = 8;
    const gap = 8;
    const padRight = 15;
    const w = Math.ceil(padLeft + opts.logoR * 2 + gap + textW + padRight);

    drawRoundRect(ctx, opts.x, opts.y, w, opts.h, opts.h / 2);
    ctx.fillStyle = opts.fill;
    ctx.fill();
    if (opts.stroke) {
      ctx.strokeStyle = opts.stroke;
      ctx.lineWidth = opts.strokeWidth ?? 1;
      ctx.stroke();
    }

    const logoCx = opts.x + padLeft + opts.logoR;
    const logoCy = opts.y + opts.h / 2;
    drawCryptoLogoOnCanvas(ctx, opts.asset, logoCx, logoCy, opts.logoR);

    ctx.font = opts.font;
    ctx.fillStyle = opts.textColor;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(opts.text, opts.x + padLeft + opts.logoR * 2 + gap, logoCy + 0.5);
    return w;
  };

  headerX +=
    drawLogoPill({
      x: headerX,
      y: 36,
      h: 36,
      asset: model.asset,
      logoR: 11,
      text: model.assetName,
      font: `700 15px ${SANS}`,
      fill: "#FFFFFF",
      textColor: "#163300",
      stroke: "#163300",
      strokeWidth: 1.4,
    }) + 8;

  headerX +=
    drawPill(ctx, {
      x: headerX,
      y: 36,
      h: 36,
      padX: 15,
      text: `Now ${fmtPrice(model.spotPrice, model.asset)}`,
      font: `600 15px ${SANS}`,
      fill: "#FFFFFF",
      textColor: "#163300",
      stroke: "#D5D8D2",
    }) + 8;

  if (model.expiryLabel) {
    drawPill(ctx, {
      x: headerX,
      y: 36,
      h: 36,
      padX: 15,
      text: model.expiryLabel,
      font: `600 15px ${SANS}`,
      fill: "#FFFFFF",
      textColor: "#454745",
      stroke: "#D5D8D2",
      maxWidth: 220,
    });
  }

  // Right header reassurance badge: "$0 liquidation"
  drawPill(ctx, {
    x: 1160,
    y: 36,
    h: 36,
    padX: 16,
    text: "$0 liquidation",
    font: `700 15px ${SANS}`,
    fill: "#E2F6D5",
    textColor: "#163300",
    stroke: "#163300",
    strokeWidth: 1.25,
    alignRight: true,
  });

  // 3. Left Card — Wise Conversion Ticket (x: 40, y: 94, w: 500, h: 444)
  const lx = 40;
  const ly = 94;
  const lw = 500;
  const lh = 444;

  ctx.save();
  ctx.shadowColor = "rgba(22, 51, 0, 0.06)";
  ctx.shadowBlur = 22;
  ctx.shadowOffsetY = 8;
  drawRoundRect(ctx, lx, ly, lw, lh, 28);
  ctx.fillStyle = "#FFFFFF";
  ctx.fill();
  ctx.restore();
  drawRoundRect(ctx, lx, ly, lw, lh, 28);
  ctx.strokeStyle = "#D5D8D2";
  ctx.lineWidth = 1;
  ctx.stroke();

  // Eyebrow pill inside left card
  drawPill(ctx, {
    x: lx + 30,
    y: ly + 26,
    h: 30,
    padX: 13,
    text: model.badgeLabel,
    font: `700 14px ${SANS}`,
    fill: "#F3F5F1",
    textColor: "#163300",
    stroke: "#D5D8D2",
  });

  // Friendly Pick Headline
  ctx.font = `800 35px ${DISPLAY}`;
  ctx.fillStyle = "#163300";
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  const headline = truncateTextToWidth(ctx, model.title, lw - 60);
  ctx.fillText(headline, lx + 30, ly + 98);

  // Clear 1-line conversion summary ("Put in $25 -> Win up to $54.44 (2.18x)")
  ctx.font = `600 16px ${SANS}`;
  ctx.fillStyle = "#454745";
  const summaryLine = `Put in ${model.putInShort} -> Win up to ${model.winUpToFull} (${model.multipleLabel})`;
  ctx.fillText(truncateTextToWidth(ctx, summaryLine, lw - 60), lx + 30, ly + 128);

  // "You put in" Whisper Sage Well
  const wellX = lx + 30;
  const wellW = lw - 60;
  const inY = ly + 148;
  const inH = 84;
  drawRoundRect(ctx, wellX, inY, wellW, inH, 20);
  ctx.fillStyle = "#F3F5F1";
  ctx.fill();
  ctx.strokeStyle = "#D5D8D2";
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.font = `600 17px ${SANS}`;
  ctx.fillStyle = "#454745";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText("You put in", wellX + 22, inY + inH / 2);

  ctx.font = `800 32px ${DISPLAY}`;
  ctx.fillStyle = "#0E0F0C";
  ctx.textAlign = "right";
  ctx.fillText(model.putInFull, wellX + wellW - 22, inY + inH / 2 + 1);

  // "Win up to" Wise Lime Highlight Well
  const outY = inY + inH + 16;
  const outH = 164;
  drawRoundRect(ctx, wellX, outY, wellW, outH, 22);
  ctx.fillStyle = "#9FE870";
  ctx.fill();
  ctx.strokeStyle = "#163300";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Overlapping conversion arrow circle between "You put in" & "Win up to"
  const arrowCx = wellX + wellW / 2;
  const arrowCy = inY + inH + 8;
  ctx.beginPath();
  ctx.arc(arrowCx, arrowCy, 17, 0, Math.PI * 2);
  ctx.fillStyle = "#163300";
  ctx.fill();
  ctx.strokeStyle = "#FFFFFF";
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(arrowCx, arrowCy - 6);
  ctx.lineTo(arrowCx, arrowCy + 6);
  ctx.moveTo(arrowCx - 5, arrowCy + 1.5);
  ctx.lineTo(arrowCx, arrowCy + 6.5);
  ctx.lineTo(arrowCx + 5, arrowCy + 1.5);
  ctx.strokeStyle = "#9FE870";
  ctx.lineWidth = 2.2;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.stroke();

  // Inside Wise Lime Well: top label + multiple pill
  ctx.font = `700 17px ${SANS}`;
  ctx.fillStyle = "#163300";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(model.isPosition ? "Max payout" : "Win up to", wellX + 22, outY + 38);

  drawPill(ctx, {
    x: wellX + wellW - 20,
    y: outY + 21,
    h: 34,
    padX: 14,
    text: model.multipleLabel,
    font: `800 16px ${DISPLAY}`,
    fill: "#163300",
    textColor: "#9FE870",
    alignRight: true,
  });

  // Giant payout figure + profit badge
  ctx.font = `900 50px ${DISPLAY}`;
  ctx.fillStyle = "#163300";
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillText(model.winUpToFull, wellX + 22, outY + 122);

  if (model.profitLabel) {
    drawPill(ctx, {
      x: wellX + wellW - 20,
      y: outY + 94,
      h: 34,
      padX: 13,
      text: model.profitLabel,
      font: `700 15px ${SANS}`,
      fill: "#E2F6D5",
      textColor: "#163300",
      stroke: "#163300",
      strokeWidth: 1,
      alignRight: true,
    });
  }

  // 4. Right Card — Visual Win Map (x: 560, y: 94, w: 600, h: 444)
  const rx = 560;
  const ry = 94;
  const rw = 600;
  const rh = 444;

  ctx.save();
  ctx.shadowColor = "rgba(22, 51, 0, 0.06)";
  ctx.shadowBlur = 22;
  ctx.shadowOffsetY = 8;
  drawRoundRect(ctx, rx, ry, rw, rh, 28);
  ctx.fillStyle = "#FFFFFF";
  ctx.fill();
  ctx.restore();
  drawRoundRect(ctx, rx, ry, rw, rh, 28);
  ctx.strokeStyle = "#D5D8D2";
  ctx.lineWidth = 1;
  ctx.stroke();

  // Right Card Header + Legend
  ctx.font = `800 24px ${DISPLAY}`;
  ctx.fillStyle = "#163300";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText("Win map", rx + 30, ry + 40);

  // Legend on right
  const legY = ry + 33;
  ctx.font = `600 14px ${SANS}`;
  const lossLbl = "Max loss capped";
  const lossW = ctx.measureText(lossLbl).width;
  const lossTextX = rx + rw - 30 - lossW;
  drawRoundRect(ctx, lossTextX - 20, legY, 14, 14, 4);
  ctx.fillStyle = "#E1E4DF";
  ctx.fill();
  ctx.strokeStyle = "#B9BDB5";
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = "#454745";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(lossLbl, lossTextX, legY + 7.5);

  const winLbl = "Win zone";
  const winW = ctx.measureText(winLbl).width;
  const winTextX = lossTextX - 36 - winW;
  drawRoundRect(ctx, winTextX - 20, legY, 14, 14, 4);
  ctx.fillStyle = "#9FE870";
  ctx.fill();
  ctx.strokeStyle = "#163300";
  ctx.lineWidth = 1.25;
  ctx.stroke();
  ctx.fillStyle = "#163300";
  ctx.fillText(winLbl, winTextX, legY + 7.5);

  // Payout Curve Plot Well
  const px = rx + 30;
  const py = ry + 70;
  const pw = rw - 60;
  const ph = 258;
  drawRoundRect(ctx, px, py, pw, ph, 20);
  ctx.fillStyle = "#F3F5F1";
  ctx.fill();
  ctx.strokeStyle = "#D5D8D2";
  ctx.lineWidth = 1;
  ctx.stroke();

  const pts = model.points;
  if (pts.length >= 2) {
    const cx0 = px + 22;
    const cx1 = px + pw - 22;
    const cyTop = py + 44;
    const cyBot = py + ph - 36;
    const minP = pts[0].price;
    const maxP = pts[pts.length - 1].price;
    const pSpan = Math.max(maxP - minP, 1e-4);

    let maxCurvePay = model.winUpToUsdc;
    for (const pt of pts) {
      if (pt.payoutUsdc > maxCurvePay) maxCurvePay = pt.payoutUsdc;
    }
    const yMax = Math.max(maxCurvePay * 1.08, model.putInUsdc * 1.35, 1);

    const xOf = (price: number) =>
      cx0 + Math.max(0, Math.min(1, (price - minP) / pSpan)) * (cx1 - cx0);
    const yOf = (pay: number) =>
      cyBot - Math.max(0, Math.min(1, pay / yMax)) * (cyBot - cyTop);

    const yStake = yOf(model.putInUsdc);

    // Clip inner plot area for fills
    ctx.save();
    drawRoundRect(ctx, px + 2, py + 2, pw - 4, ph - 4, 18);
    ctx.clip();

    // Base fill under entire payout curve (subtle sage tint)
    ctx.beginPath();
    ctx.moveTo(xOf(pts[0].price), cyBot);
    for (const pt of pts) {
      ctx.lineTo(xOf(pt.price), yOf(pt.payoutUsdc));
    }
    ctx.lineTo(xOf(pts[pts.length - 1].price), cyBot);
    ctx.closePath();
    ctx.fillStyle = "rgba(185, 189, 181, 0.28)";
    ctx.fill();

    // Vibrant Wise Lime fill on winning regions (payout > putIn)
    ctx.save();
    ctx.beginPath();
    ctx.rect(px, py, pw, Math.max(0, yStake - py));
    ctx.clip();

    ctx.beginPath();
    ctx.moveTo(xOf(pts[0].price), cyBot);
    for (const pt of pts) {
      ctx.lineTo(xOf(pt.price), yOf(pt.payoutUsdc));
    }
    ctx.lineTo(xOf(pts[pts.length - 1].price), cyBot);
    ctx.closePath();
    const limeGrad = ctx.createLinearGradient(0, cyTop, 0, yStake);
    limeGrad.addColorStop(0, "rgba(159, 232, 112, 0.88)");
    limeGrad.addColorStop(1, "rgba(159, 232, 112, 0.36)");
    ctx.fillStyle = limeGrad;
    ctx.fill();
    ctx.restore();

    // Zone threshold vertical hairlines
    let lastLabelRight = -Infinity;
    for (const th of model.thresholds) {
      if (th <= minP || th >= maxP) continue;
      const tx = xOf(th);
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(tx, py + 16);
      ctx.lineTo(tx, cyBot);
      ctx.strokeStyle = "#B9BDB5";
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();

      const lbl = fmtZonePrice(th, model.asset);
      ctx.font = `600 14px ${SANS}`;
      const tw = ctx.measureText(lbl).width;
      const left = Math.max(cx0, Math.min(cx1 - tw, tx - tw / 2));
      if (left > lastLabelRight + 10) {
        ctx.fillStyle = "#555953";
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillText(lbl, left, cyBot + 18);
        lastLabelRight = left + tw;
      }
    }

    // $0 floor line
    ctx.beginPath();
    ctx.moveTo(cx0, cyBot);
    ctx.lineTo(cx1, cyBot);
    ctx.strokeStyle = "#B9BDB5";
    ctx.lineWidth = 1.25;
    ctx.stroke();

    // Break-even "Put in" dashed baseline
    ctx.save();
    ctx.setLineDash([5, 5]);
    ctx.beginPath();
    ctx.moveTo(cx0, yStake);
    ctx.lineTo(cx1, yStake);
    ctx.strokeStyle = "#454745";
    ctx.lineWidth = 1.3;
    ctx.stroke();
    ctx.restore();

    // Bold Deep Forest Payout Contour Line
    ctx.beginPath();
    pts.forEach((pt, idx) => {
      const x = xOf(pt.price);
      const y = yOf(pt.payoutUsdc);
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = "#163300";
    ctx.lineWidth = 3.5;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.stroke();

    // "Put in $25" baseline tag
    drawPill(ctx, {
      x: cx0 + 4,
      y: Math.max(py + 12, Math.min(cyBot - 28, yStake - 13)),
      h: 26,
      padX: 10,
      text: `Put in ${model.putInShort}`,
      font: `600 14px ${SANS}`,
      fill: "#FFFFFF",
      textColor: "#454745",
      stroke: "#D5D8D2",
    });

    // Live Spot Pin
    const spotInView = model.spotPrice >= minP && model.spotPrice <= maxP;
    const spotX = spotInView ? xOf(model.spotPrice) : (cx0 + cx1) / 2;
    if (spotInView) {
      const spotPay = evalPayoutAtPrice(pts, model.spotPrice);
      const spotY = yOf(spotPay);

      ctx.save();
      ctx.setLineDash([3, 4]);
      ctx.beginPath();
      ctx.moveTo(spotX, py + 34);
      ctx.lineTo(spotX, cyBot);
      ctx.strokeStyle = "#163300";
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();

      ctx.beginPath();
      ctx.arc(spotX, spotY, 7.5, 0, Math.PI * 2);
      ctx.fillStyle = "#163300";
      ctx.fill();
      ctx.beginPath();
      ctx.arc(spotX, spotY, 4, 0, Math.PI * 2);
      ctx.fillStyle = "#9FE870";
      ctx.fill();

      const spotTag = `Now ${fmtZonePrice(model.spotPrice, model.asset)}`;
      ctx.font = `700 14px ${SANS}`;
      const tagW = Math.ceil(ctx.measureText(spotTag).width + 20);
      const tagX = Math.max(px + 10, Math.min(px + pw - 10 - tagW, spotX - tagW / 2));
      drawPill(ctx, {
        x: tagX,
        y: py + 8,
        h: 26,
        padX: 10,
        text: spotTag,
        font: `700 14px ${SANS}`,
        fill: "#163300",
        textColor: "#FFFFFF",
      });
    }

    // Peak Payout Badge (placed clear of the Now pill)
    let bestPt = pts[0];
    let bestScore = -Infinity;
    for (const pt of pts) {
      const distBonus = Math.abs(xOf(pt.price) - spotX) > 75 ? 0.02 : 0;
      const score = pt.payoutUsdc + distBonus;
      if (score > bestScore) {
        bestScore = score;
        bestPt = pt;
      }
    }
    if (bestPt.payoutUsdc > model.putInUsdc + 0.05) {
      const peakX = xOf(bestPt.price);
      const peakY = yOf(bestPt.payoutUsdc);
      const peakText = `Win ${fmtCompactDollar(bestPt.payoutUsdc)}`;
      ctx.font = `800 14px ${DISPLAY}`;
      const badgeW = Math.ceil(ctx.measureText(peakText).width + 22);
      const badgeX = Math.max(px + 12, Math.min(px + pw - 12 - badgeW, peakX - badgeW / 2));
      const badgeY = Math.max(py + 10, peakY - 34);
      if (!spotInView || Math.abs(badgeX + badgeW / 2 - spotX) > 84 || badgeY > py + 36) {
        drawPill(ctx, {
          x: badgeX,
          y: badgeY,
          h: 26,
          padX: 11,
          text: peakText,
          font: `800 14px ${DISPLAY}`,
          fill: "#FFFFFF",
          textColor: "#163300",
          stroke: "#163300",
          strokeWidth: 1.5,
        });
      }
    }

    ctx.restore();
  }

  // 5. 4-Zone Win Bar Strip under Plot (y: ry + 344, h: 72)
  const segs = model.segments;
  if (segs.length > 0) {
    const barX = rx + 30;
    const barY = ry + 344;
    const barW = rw - 60;
    const barH = 72;
    const gap = 8;
    const totalWeight = segs.reduce((acc, s) => acc + s.weight, 0) || 1;
    const availW = barW - gap * (segs.length - 1);

    let curX = barX;
    segs.forEach((seg, idx) => {
      const cellW =
        idx === segs.length - 1
          ? barX + barW - curX
          : Math.max(80, Math.round((seg.weight / totalWeight) * availW));

      drawRoundRect(ctx, curX, barY, cellW, barH, 16);
      ctx.fillStyle = seg.isWin ? "#9FE870" : "#F3F5F1";
      ctx.fill();
      ctx.strokeStyle = seg.isWin ? "#163300" : "#D5D8D2";
      ctx.lineWidth = seg.isWin ? 1.5 : 1;
      ctx.stroke();

      ctx.font = `${seg.isWin ? 600 : 500} 14px ${SANS}`;
      ctx.fillStyle = seg.isWin ? "#163300" : "#555953";
      ctx.textAlign = "left";
      ctx.textBaseline = "alphabetic";
      ctx.fillText(truncateTextToWidth(ctx, seg.label, cellW - 20), curX + 12, barY + 27);

      const payText = seg.isWin
        ? `Win ${fmtCompactDollar(seg.payoutUsdc)}`
        : seg.payoutUsdc > 0.5
          ? fmtCompactDollar(seg.payoutUsdc)
          : "$0";
      ctx.font = `800 18px ${DISPLAY}`;
      ctx.fillStyle = seg.isWin ? "#163300" : "#555953";
      ctx.fillText(truncateTextToWidth(ctx, payText, cellW - 20), curX + 12, barY + 54);

      curX += cellW + gap;
    });
  }

  // 6. Bottom Reassurance & Share Link Footer (y: 556..594)
  let footX = 40;
  footX +=
    drawPill(ctx, {
      x: footX,
      y: 556,
      h: 38,
      padX: 16,
      text: `${Math.round(clampNegZero(model.winProbPct))}% win chance`,
      font: `700 15px ${SANS}`,
      fill: "#DCF5E4",
      textColor: "#054D28",
    }) + 10;

  footX +=
    drawPill(ctx, {
      x: footX,
      y: 556,
      h: 38,
      padX: 16,
      text: "Cash out anytime",
      font: `600 15px ${SANS}`,
      fill: "#FFFFFF",
      textColor: "#163300",
      stroke: "#D5D8D2",
    }) + 10;

  drawLogoPill({
    x: footX,
    y: 556,
    h: 38,
    asset: "SOL",
    logoR: 11,
    text: "On Solana",
    font: `600 15px ${SANS}`,
    fill: "#FFFFFF",
    textColor: "#163300",
    stroke: "#D5D8D2",
  });

  drawPill(ctx, {
    x: 1160,
    y: 556,
    h: 38,
    padX: 18,
    text: cleanShareUrlLabel(shareUrl),
    font: `700 15px ${SANS}`,
    fill: "#163300",
    textColor: "#9FE870",
    alignRight: true,
    maxWidth: 360,
  });
}

export function StrategyShareCardModal({
  open,
  onClose,
  strip: flatStrip,
  preset: flatPreset = "straddle",
  strategyName: flatStrategyName,
  spotPrice: flatSpotPrice,
  stakeUsdc: flatStakeUsdc = 25,
  solution: flatSolution,
  source,
  shareUrl,
}: StrategyShareCardModalProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const downloadBtnRef = useRef<HTMLButtonElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const timersRef = useRef<number[]>([]);
  const [downloaded, setDownloaded] = useState(false);
  const [copiedImg, setCopiedImg] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const scheduleReset = useCallback((fn: () => void, ms = 1800) => {
    const id = window.setTimeout(fn, ms);
    timersRef.current.push(id);
  }, []);

  useEffect(() => {
    return () => {
      for (const t of timersRef.current) window.clearTimeout(t);
      timersRef.current = [];
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const previousFocus =
      typeof document !== "undefined" ? (document.activeElement as HTMLElement | null) : null;

    const focusFrame = window.requestAnimationFrame(() => {
      if (downloadBtnRef.current) {
        downloadBtnRef.current.focus();
      } else {
        dialogRef.current?.focus();
      }
    });

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onCloseRef.current();
        return;
      }
      if (e.key === "Tab" && dialogRef.current) {
        const dialog = dialogRef.current;
        const focusables = Array.from(
          dialog.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
          ),
        ).filter((el) => el.offsetParent !== null || el.getClientRects().length > 0);

        if (focusables.length === 0) {
          e.preventDefault();
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement as HTMLElement | null;

        if (e.shiftKey) {
          if (!active || active === first || !dialog.contains(active)) {
            e.preventDefault();
            last.focus();
          }
        } else if (!active || active === last || !dialog.contains(active)) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.cancelAnimationFrame(focusFrame);
      window.removeEventListener("keydown", onKeyDown);
      if (
        previousFocus &&
        typeof previousFocus.focus === "function" &&
        document.contains(previousFocus)
      ) {
        previousFocus.focus();
      }
    };
  }, [open]);

  const resolvedShareUrl = useMemo(() => {
    if (shareUrl && shareUrl.trim()) return shareUrl.trim();
    if (typeof window !== "undefined") return window.location.href;
    return "https://contour.app";
  }, [shareUrl]);

  const model = useMemo<NormalizedShareModel | null>(() => {
    // Branch 1: Held position source
    if (source && source.kind === "position") {
      const { position, exitValueUsdc, strip: posStrip, spotPrice: posSpot } = source;
      const asset: SupportedAsset = posStrip?.asset ?? "SOL";
      const assetName = ASSET_NAME[asset];
      const spot =
        Number.isFinite(posSpot) && posSpot > 0 ? posSpot : (posStrip?.anchorPrice ?? 61.0);
      const basis =
        position.entrySpendUsdc && position.entrySpendUsdc > 0
          ? position.entrySpendUsdc
          : position.tokens *
            (position.side === "yes" ? position.leg.state.price : 1 - position.leg.state.price);
      const putInUsdc = Math.max(0.01, basis);
      const winUpToUsdc = Math.max(position.tokens, exitValueUsdc, 0);
      const profitUsdc = Math.max(0, winUpToUsdc - putInUsdc);
      const multiple = winUpToUsdc / putInUsdc;
      const winProbPct =
        (position.side === "yes" ? position.leg.state.price : 1 - position.leg.state.price) * 100;

      const minP = spot * 0.86;
      const maxP = spot * 1.14;
      const pts: CanvasCurvePoint[] = [];
      for (let i = 0; i <= 80; i++) {
        const p = minP + ((maxP - minP) * i) / 80;
        const yesWins = posStrip ? doesLegResolveYesAtPrice(position.leg, p, posStrip) : p >= spot;
        const wins = (position.side === "yes" && yesWins) || (position.side === "no" && !yesWins);
        pts.push({
          price: p,
          payoutUsdc: wins ? position.tokens : 0,
        });
      }

      const thresholds = posStrip?.thresholds ?? [];
      const zoneTitle = describeLegZone(position.leg, position.side, asset);

      return {
        asset,
        assetName,
        expiryLabel: posStrip?.expiryLabel ?? "",
        spotPrice: spot,
        badgeLabel: "Active pick",
        title: `${assetName}: ${zoneTitle}`,
        isPosition: true,
        putInUsdc,
        winUpToUsdc,
        profitUsdc,
        multiple,
        winProbPct,
        putInShort: fmtCompactDollar(putInUsdc),
        putInFull: fmtUsd(putInUsdc, 2),
        winUpToFull: fmtUsd(winUpToUsdc, 2),
        profitLabel: profitUsdc > 0 ? `+${fmtUsd(profitUsdc, 2)} profit` : "",
        multipleLabel: `${clampNegZero(multiple, 0.005).toFixed(2)}x`,
        thresholds,
        points: pts,
        segments: buildWinBarSegments(asset, thresholds, pts, putInUsdc),
        slug: `${asset.toLowerCase()}-pick`,
      };
    }

    // Branch 2: Strategy pick source
    const activeStrip =
      source && source.kind === "strategy" ? source.strip : (flatStrip ?? null);
    if (!activeStrip) return null;

    const activePreset = source && source.kind === "strategy" ? source.preset : flatPreset;
    const spot =
      source && source.kind === "strategy"
        ? source.spotPrice
        : Number.isFinite(flatSpotPrice) && (flatSpotPrice ?? 0) > 0
          ? (flatSpotPrice as number)
          : activeStrip.anchorPrice;
    const safeStake =
      source && source.kind === "strategy" && source.stakeUsdc
        ? source.stakeUsdc
        : Number.isFinite(flatStakeUsdc) && flatStakeUsdc > 0
          ? flatStakeUsdc
          : 25;

    const sol =
      (source && source.kind === "strategy" ? source.solution : flatSolution) ??
      solveContourStrategy(
        activeStrip,
        activePreset !== "custom"
          ? getPresetAllocations(activeStrip, activePreset)
          : getPresetAllocations(activeStrip, "straddle"),
        safeStake,
        100,
        spot,
        activePreset !== "custom" ? STRATEGY_PRESETS[activePreset].perpDirection : "long",
      );

    const assetName = ASSET_NAME[activeStrip.asset];
    const rawCustomName =
      (source && source.kind === "strategy" ? source.strategyName : flatStrategyName) ?? "";
    const baseFriendly =
      activePreset === "custom" && rawCustomName && !JARGON_PATTERN.test(rawCustomName)
        ? rawCustomName
        : FRIENDLY_PRESET_TITLE[activePreset];
    const title = baseFriendly.toLowerCase().includes(assetName.toLowerCase())
      ? baseFriendly
      : `${baseFriendly} on ${assetName}`;

    const putInUsdc = sol.totalSpendUsdc > 0 ? sol.totalSpendUsdc : safeStake;
    const winUpToUsdc = Math.max(0, sol.maxPayoutUsdc);
    const profitUsdc = Math.max(0, sol.maxNetPnlUsdc);
    const multiple = clampNegZero(sol.peakMultiple, 0.005);
    const pts = buildStrategyCanvasPoints(activeStrip, sol, spot);

    return {
      asset: activeStrip.asset,
      assetName,
      expiryLabel: activeStrip.expiryLabel,
      spotPrice: spot,
      badgeLabel: "My pick",
      title,
      isPosition: false,
      putInUsdc,
      winUpToUsdc,
      profitUsdc,
      multiple,
      winProbPct: sol.analytics.popExpiryPct,
      putInShort: fmtCompactDollar(putInUsdc),
      putInFull: fmtUsd(putInUsdc, 2),
      winUpToFull: fmtUsd(winUpToUsdc, 2),
      profitLabel: profitUsdc > 0 ? `+${fmtUsd(profitUsdc, 2)} profit` : "",
      multipleLabel: `${multiple.toFixed(2)}x`,
      thresholds: activeStrip.thresholds,
      points: pts,
      segments: buildWinBarSegments(activeStrip.asset, activeStrip.thresholds, pts, putInUsdc),
      slug: `${activeStrip.asset.toLowerCase()}-${activePreset}`,
    };
  }, [
    flatPreset,
    flatSolution,
    flatSpotPrice,
    flatStakeUsdc,
    flatStrategyName,
    flatStrip,
    source,
  ]);

  useEffect(() => {
    if (!open || !model || !canvasRef.current) return;
    const canvas = canvasRef.current;
    paintShareCard(canvas, model, resolvedShareUrl);

    let cancelled = false;
    if (typeof document !== "undefined" && document.fonts) {
      Promise.all([
        document.fonts.load('800 48px "Inter Tight"'),
        document.fonts.load('900 50px "Inter Tight"'),
        document.fonts.load('600 18px "Inter"'),
        document.fonts.load('700 18px "Inter"'),
        document.fonts.ready,
      ])
        .then(() => {
          if (!cancelled && canvasRef.current) {
            paintShareCard(canvasRef.current, model, resolvedShareUrl);
          }
        })
        .catch(() => {});
    }
    return () => {
      cancelled = true;
    };
  }, [model, open, resolvedShareUrl]);

  const handleDownloadPng = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.toBlob((blob) => {
      if (!blob) return;
      const objUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = objUrl;
      link.download = `contour-${model?.slug ?? "pick"}.png`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.setTimeout(() => URL.revokeObjectURL(objUrl), 1000);
      setDownloaded(true);
      toast.success("Image downloaded");
      scheduleReset(() => setDownloaded(false));
    }, "image/png");
  }, [model?.slug, scheduleReset]);

  const handleCopyImage = useCallback(async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    try {
      if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
        const blobPromise = new Promise<Blob>((resolve, reject) => {
          canvas.toBlob(
            (b) => (b ? resolve(b) : reject(new Error("Canvas PNG encoding failed"))),
            "image/png",
          );
        });
        await navigator.clipboard.write([new ClipboardItem({ "image/png": blobPromise })]);
        setCopiedImg(true);
        toast.success("Image copied");
        scheduleReset(() => setCopiedImg(false));
        return;
      }
      throw new Error("Clipboard image API unavailable");
    } catch {
      handleDownloadPng();
    }
  }, [handleDownloadPng, scheduleReset]);

  const handleCopyStrategyLink = useCallback(async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(resolvedShareUrl);
      } else {
        const ta = document.createElement("textarea");
        ta.value = resolvedShareUrl;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
      }
      setCopiedLink(true);
      toast.success("Link copied");
      scheduleReset(() => setCopiedLink(false));
    } catch {
      toast.error("Could not copy link");
    }
  }, [resolvedShareUrl, scheduleReset]);

  if (!open) return null;

  const canvasAlt = model
    ? `${model.title}: Put in ${model.putInShort}, win up to ${model.winUpToFull} (${model.multipleLabel}), $0 liquidation`
    : "Contour share card";

  const modalContent = (
    <div
      className="dialog-backdrop fixed inset-0 z-50 flex items-center justify-center bg-[#0E0F0C]/45 p-4 overscroll-contain"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="share-card-modal-title"
        data-testid="share-card-modal"
        tabIndex={-1}
        className="surface-floating scroll-pane max-h-[calc(100dvh-32px)] w-full max-w-[680px] overflow-y-auto rounded-[24px] bg-white p-6 text-[#0E0F0C] focus:outline-none"
      >
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            {model && <CryptoLogo asset={model.asset} size={24} />}
            <h2
              id="share-card-modal-title"
              className="font-display text-[24px] font-extrabold leading-[1.15] tracking-[-0.02em] text-[#163300]"
            >
              Share my pick
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#F3F5F1] text-[#454745] transition-[background-color,transform] duration-150 hover:bg-[#E4E8E1] hover:text-[#163300] active:scale-[0.97]"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-4 overflow-hidden rounded-[20px] border border-[#D5D8D2] bg-[#E8EBE6]">
          <canvas
            ref={canvasRef}
            data-testid="share-card-preview"
            role="img"
            aria-label={canvasAlt}
            width={1200}
            height={630}
            className="block aspect-[1200/630] h-auto w-full"
          />
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              ref={downloadBtnRef}
              type="button"
              onClick={handleDownloadPng}
              className="wise-cta inline-flex min-h-[46px] items-center gap-2 px-5 text-[15px] active:scale-[0.97]"
            >
              {downloaded ? (
                <Check className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Download className="h-4 w-4" aria-hidden="true" />
              )}
              <span>{downloaded ? "Downloaded" : "Download image"}</span>
            </button>

            <button
              type="button"
              onClick={() => void handleCopyImage()}
              className="surface-pill inline-flex min-h-[46px] items-center gap-2 rounded-full px-4 text-[15px] font-semibold active:scale-[0.97]"
            >
              {copiedImg ? (
                <Check className="h-4 w-4 text-[#054D28]" aria-hidden="true" />
              ) : (
                <Copy className="h-4 w-4" aria-hidden="true" />
              )}
              <span>{copiedImg ? "Copied" : "Copy image"}</span>
            </button>

            <button
              type="button"
              onClick={() => void handleCopyStrategyLink()}
              className="surface-pill inline-flex min-h-[46px] items-center gap-2 rounded-full px-4 text-[15px] font-semibold active:scale-[0.97]"
            >
              {copiedLink ? (
                <Check className="h-4 w-4 text-[#054D28]" aria-hidden="true" />
              ) : (
                <Link2 className="h-4 w-4" aria-hidden="true" />
              )}
              <span>{copiedLink ? "Link copied" : "Copy link"}</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="surface-pill inline-flex min-h-[46px] items-center justify-center rounded-full px-5 text-[15px] font-semibold text-[#454745] active:scale-[0.97]"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );

  if (typeof document !== "undefined") {
    return createPortal(modalContent, document.body);
  }
  return modalContent;
}

export default StrategyShareCardModal;
