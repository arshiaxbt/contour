import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, Copy, Download, Link2, X } from "lucide-react";
import { toast } from "sonner";
import { shortenAddr, type SupportedAsset } from "../lib/constants";
import {
  doesLegResolveYesAtPrice,
  type ContourStrip,
} from "../lib/contour-strips";
import {
  clampNegZero,
  fmtPct,
  fmtPrice,
  fmtSignedPct,
  fmtSignedUsd,
  fmtUsd,
} from "../lib/number-format";
import {
  computePerpWickLiqProbPct,
  getPresetAllocations,
  solveContourStrategy,
  STRATEGY_PRESETS,
  type ContourSolution,
  type StrategyPresetId,
} from "../lib/payoff-solver";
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
  terminalPnl: number;
  mtmPnl: number;
  perpPnl?: number;
  perpLiquidated?: boolean;
}

interface NormalizedShareModel {
  asset: SupportedAsset;
  stripTitle: string;
  expiryLabel: string;
  spotPrice: number;
  modeBadge: string;
  title: string;
  heroCaption: string;
  heroValue: string;
  heroColor: string;
  heroSubline: string;
  kpiMaxPayout: string;
  kpiWinProb: string;
  kpiOrderStake: string;
  kpiWickSub: string;
  thresholds: number[];
  breakevens: number[];
  points: CanvasCurvePoint[];
  showPerp: boolean;
  chips: string[];
  pdaAddress: string;
  pdaKindLabel: string;
  slug: string;
}

function drawRoundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const radius = Math.min(r, w / 2, h / 2);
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

  const evalTerm = (p: number) => {
    let gross = 0;
    for (const ord of sol.orders) {
      const yesWins = doesLegResolveYesAtPrice(ord.leg, p, strip);
      if ((ord.side === "yes" && yesWins) || (ord.side === "no" && !yesWins)) {
        gross += ord.expectedTokens;
      }
    }
    return gross - sol.totalSpendUsdc;
  };

  const interp = (p: number) => {
    if (p <= minP) return sol.curve[0];
    if (p >= maxP) return sol.curve[sol.curve.length - 1];
    const idxF = ((p - minP) / span) * (sol.curve.length - 1);
    const i0 = Math.max(0, Math.min(sol.curve.length - 2, Math.floor(idxF)));
    const f = idxF - i0;
    const a = sol.curve[i0];
    const b = sol.curve[i0 + 1];
    return {
      mtmNowPnlUsdc: a.mtmNowPnlUsdc * (1 - f) + b.mtmNowPnlUsdc * f,
      perp10xPnlUsdc: a.perp10xPnlUsdc * (1 - f) + b.perp10xPnlUsdc * f,
      perpLiquidated: f < 0.5 ? a.perpLiquidated : b.perpLiquidated,
    };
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
    const mid = interp(p);
    pts.push({
      price: p,
      terminalPnl: clampNegZero(evalTerm(p), 1e-4),
      mtmPnl: clampNegZero(mid.mtmNowPnlUsdc, 1e-4),
      perpPnl: clampNegZero(mid.perp10xPnlUsdc, 1e-4),
      perpLiquidated: mid.perpLiquidated,
    });
  }
  return pts;
}

function paintShareCard(
  canvas: HTMLCanvasElement,
  model: NormalizedShareModel,
  shareUrl: string,
  timestampUtc: string,
) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const W = 1200;
  const H = 630;
  ctx.clearRect(0, 0, W, H);

  // 1. Obsidian Canvas & Top/Bottom Chrome Bands
  ctx.fillStyle = "#0B0D11";
  ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = "#0F1218";
  ctx.fillRect(0, 0, W, 76);
  ctx.fillRect(0, 562, W, 68);

  // Architectural Drafting Grid on Plot Pane (x: 472..1199, y: 76..562)
  ctx.save();
  ctx.beginPath();
  ctx.rect(473, 77, 726, 484);
  ctx.clip();
  ctx.strokeStyle = "#161A23";
  ctx.lineWidth = 1;
  for (let gx = 472; gx <= W; gx += 36) {
    ctx.beginPath();
    ctx.moveTo(gx + 0.5, 76);
    ctx.lineTo(gx + 0.5, 562);
    ctx.stroke();
  }
  for (let gy = 76; gy <= 562; gy += 36) {
    ctx.beginPath();
    ctx.moveTo(472, gy + 0.5);
    ctx.lineTo(W, gy + 0.5);
    ctx.stroke();
  }
  ctx.restore();

  // Structural Hairlines
  ctx.strokeStyle = "#1D222D";
  ctx.lineWidth = 1.5;
  ctx.strokeRect(0.75, 0.75, W - 1.5, H - 1.5);

  ctx.beginPath();
  ctx.moveTo(0, 76.25);
  ctx.lineTo(W, 76.25);
  ctx.moveTo(0, 562.25);
  ctx.lineTo(W, 562.25);
  ctx.moveTo(472.25, 76);
  ctx.lineTo(472.25, 562);
  ctx.stroke();

  // Corner Drafting Ticks
  ctx.strokeStyle = "#2B3242";
  ctx.lineWidth = 2;
  const tick = 10;
  ctx.beginPath();
  ctx.moveTo(1.5, 1.5 + tick);
  ctx.lineTo(1.5, 1.5);
  ctx.lineTo(1.5 + tick, 1.5);
  ctx.moveTo(W - 1.5 - tick, 1.5);
  ctx.lineTo(W - 1.5, 1.5);
  ctx.lineTo(W - 1.5, 1.5 + tick);
  ctx.moveTo(1.5, H - 1.5 - tick);
  ctx.lineTo(1.5, H - 1.5);
  ctx.lineTo(1.5 + tick, H - 1.5);
  ctx.moveTo(W - 1.5 - tick, H - 1.5);
  ctx.lineTo(W - 1.5, H - 1.5);
  ctx.lineTo(W - 1.5, H - 1.5 - tick);
  ctx.stroke();

  // 2. Row 1 — Header Bar (y: 0..76)
  // Brand Mark
  ctx.beginPath();
  ctx.moveTo(39.2, 45.6);
  ctx.bezierCurveTo(44.0, 45.6, 44.8, 31.2, 50.4, 31.2);
  ctx.bezierCurveTo(56.0, 31.2, 56.8, 45.6, 61.6, 45.6);
  ctx.strokeStyle = "#F3F5F8";
  ctx.lineWidth = 2.8;
  ctx.lineCap = "round";
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(50.4, 31.2, 3.3, 0, Math.PI * 2);
  ctx.fillStyle = "#4C8DFF";
  ctx.fill();

  ctx.font = '600 22px "Inter", system-ui, sans-serif';
  ctx.fillStyle = "#F3F5F8";
  ctx.textAlign = "left";
  ctx.fillText("Contour", 72, 45);

  ctx.strokeStyle = "#252C3A";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(174, 24);
  ctx.lineTo(174, 52);
  ctx.stroke();

  // Strip Title + Expiry Pill
  ctx.font = '500 17px "Inter", system-ui, sans-serif';
  ctx.fillStyle = "#D6DBE5";
  const stripLabel = truncateTextToWidth(ctx, model.stripTitle, 520);
  ctx.fillText(stripLabel, 192, 44);
  const titleW = ctx.measureText(stripLabel).width;

  ctx.font = '500 13px "JetBrains Mono", monospace';
  const expText = model.expiryLabel || "Devnet";
  const expW = ctx.measureText(expText).width + 20;
  const expX = 192 + titleW + 12;
  drawRoundRect(ctx, expX, 24, expW, 28, 5);
  ctx.fillStyle = "#161A23";
  ctx.fill();
  ctx.strokeStyle = "#252C3A";
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = "#8E96A4";
  ctx.fillText(expText, expX + 10, 42.5);

  // Right Pyth Oracle Spot Pill
  const assetPair = `${model.asset}/USD`;
  const spotFormatted = fmtPrice(model.spotPrice, model.asset);
  ctx.font = '500 13.5px "Inter", system-ui, sans-serif';
  const pairW = ctx.measureText(`Pyth ${assetPair}`).width;
  ctx.font = '600 15px "JetBrains Mono", monospace';
  const priceW = ctx.measureText(spotFormatted).width;
  const spotPillW = 32 + pairW + 10 + priceW + 14;
  const spotPillX = W - 36 - spotPillW;

  drawRoundRect(ctx, spotPillX, 21, spotPillW, 34, 6);
  ctx.fillStyle = "#131720";
  ctx.fill();
  ctx.strokeStyle = "#252C3A";
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(spotPillX + 15, 38, 3.8, 0, Math.PI * 2);
  ctx.fillStyle = "#2BD47D";
  ctx.fill();

  ctx.font = '500 13.5px "Inter", system-ui, sans-serif';
  ctx.fillStyle = "#8E96A4";
  ctx.fillText(`Pyth ${assetPair}`, spotPillX + 26, 42.5);

  ctx.font = '600 15px "JetBrains Mono", monospace';
  ctx.fillStyle = "#F3F5F8";
  ctx.fillText(spotFormatted, spotPillX + 26 + pairW + 10, 43);

  // 3. Row 2, Col A — Strategy Identity, Hero Readout & 4 Big Tabular KPIs (x: 0..472)
  ctx.font = '500 12.5px "Inter", system-ui, sans-serif';
  const b1W = ctx.measureText(model.modeBadge).width + 20;
  drawRoundRect(ctx, 36, 98, b1W, 26, 5);
  ctx.fillStyle = "rgba(76, 141, 255, 0.14)";
  ctx.fill();
  ctx.strokeStyle = "rgba(76, 141, 255, 0.38)";
  ctx.stroke();
  ctx.fillStyle = "#9BC0FF";
  ctx.fillText(model.modeBadge, 46, 115.5);

  const wickBadgeText = "Wick liquidation: $0.00";
  ctx.font = '600 12.5px "JetBrains Mono", monospace';
  const b2W = ctx.measureText(wickBadgeText).width + 20;
  const b2X = 36 + b1W + 8;
  drawRoundRect(ctx, b2X, 98, b2W, 26, 5);
  ctx.fillStyle = "rgba(43, 212, 125, 0.13)";
  ctx.fill();
  ctx.strokeStyle = "rgba(43, 212, 125, 0.40)";
  ctx.stroke();
  ctx.fillStyle = "#2BD47D";
  ctx.fillText(wickBadgeText, b2X + 10, 115.5);

  // Strategy Title
  ctx.font = '700 28px "Inter", system-ui, sans-serif';
  ctx.fillStyle = "#F3F5F8";
  ctx.fillText(truncateTextToWidth(ctx, model.title, 404), 36, 158);

  // Hero Value
  ctx.font = '500 13.5px "Inter", system-ui, sans-serif';
  ctx.fillStyle = "#8E96A4";
  ctx.fillText(model.heroCaption, 36, 196);

  ctx.font = '700 56px "JetBrains Mono", monospace';
  ctx.fillStyle = model.heroColor;
  ctx.fillText(truncateTextToWidth(ctx, model.heroValue, 408), 36, 256);

  ctx.font = '500 14px "JetBrains Mono", monospace';
  ctx.fillStyle = "#D6DBE5";
  ctx.fillText(truncateTextToWidth(ctx, model.heroSubline, 408), 36, 286);

  // 2x2 Tabular KPI Grid (y: 316..534)
  ctx.strokeStyle = "#1D222D";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(36, 316.5);
  ctx.lineTo(440, 316.5);
  ctx.moveTo(36, 424.5);
  ctx.lineTo(440, 424.5);
  ctx.moveTo(238.5, 326);
  ctx.lineTo(238.5, 528);
  ctx.stroke();

  // KPI (0,0): Max payout / Multiple
  ctx.font = '500 13px "Inter", system-ui, sans-serif';
  ctx.fillStyle = "#7A8394";
  ctx.fillText("Max payout / Multiple", 36, 346);
  ctx.font = '600 20px "JetBrains Mono", monospace';
  ctx.fillStyle = "#2BD47D";
  ctx.fillText(truncateTextToWidth(ctx, model.kpiMaxPayout, 192), 36, 380);
  ctx.font = '500 11.5px "Inter", system-ui, sans-serif';
  ctx.fillStyle = "#8E96A4";
  ctx.fillText("Net of 2% AMM fee", 36, 402);

  // KPI (0,1): Win prob. (PoP)
  ctx.font = '500 13px "Inter", system-ui, sans-serif';
  ctx.fillStyle = "#7A8394";
  ctx.fillText("Win prob. (PoP)", 254, 346);
  ctx.font = '600 22px "JetBrains Mono", monospace';
  ctx.fillStyle = "#F3F5F8";
  ctx.fillText(model.kpiWinProb, 254, 380);
  ctx.font = '500 11.5px "Inter", system-ui, sans-serif';
  ctx.fillStyle = "#8E96A4";
  ctx.fillText("Implied at settlement", 254, 402);

  // KPI (1,0): Order stake
  ctx.font = '500 13px "Inter", system-ui, sans-serif';
  ctx.fillStyle = "#7A8394";
  ctx.fillText("Order stake", 36, 454);
  ctx.font = '600 22px "JetBrains Mono", monospace';
  ctx.fillStyle = "#F3F5F8";
  ctx.fillText(model.kpiOrderStake, 36, 488);
  ctx.font = '500 11.5px "Inter", system-ui, sans-serif';
  ctx.fillStyle = "#8E96A4";
  ctx.fillText("100% capped max loss", 36, 510);

  // KPI (1,1): Wick liquidation
  ctx.font = '500 13px "Inter", system-ui, sans-serif';
  ctx.fillStyle = "#7A8394";
  ctx.fillText("Wick liquidation", 254, 454);
  ctx.font = '600 22px "JetBrains Mono", monospace';
  ctx.fillStyle = "#2BD47D";
  ctx.fillText("$0.00", 254, 488);
  ctx.font = '500 11.5px "JetBrains Mono", monospace';
  ctx.fillStyle = "#FF5C70";
  ctx.fillText(truncateTextToWidth(ctx, model.kpiWickSub, 182), 254, 510);

  // 4. Row 2, Col B — High-Contrast Payoff Contour Plot (x: 472..1200, y: 76..562)
  ctx.font = '500 13.5px "Inter", system-ui, sans-serif';
  ctx.fillStyle = "#8E96A4";
  ctx.textAlign = "left";
  ctx.fillText("Payoff profile by settlement price", 504, 108);

  // Right Legend
  let legRight = 1164;
  ctx.font = '500 12px "Inter", system-ui, sans-serif';

  if (model.showPerp) {
    const tPerp = "10x perp";
    const wPerp = ctx.measureText(tPerp).width;
    ctx.fillStyle = "#8E96A4";
    ctx.fillText(tPerp, legRight - wPerp, 108);
    ctx.save();
    ctx.strokeStyle = "#F0445A";
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(legRight - wPerp - 20, 104);
    ctx.lineTo(legRight - wPerp - 6, 104);
    ctx.stroke();
    ctx.restore();
    legRight -= wPerp + 34;
  }

  const tMtm = "Early exit (T+0)";
  const wMtm = ctx.measureText(tMtm).width;
  ctx.fillStyle = "#8E96A4";
  ctx.fillText(tMtm, legRight - wMtm, 108);
  ctx.fillStyle = "#4C8DFF";
  ctx.fillRect(legRight - wMtm - 20, 103, 14, 2.5);
  legRight -= wMtm + 34;

  const tExp = "Expiry";
  const wExp = ctx.measureText(tExp).width;
  ctx.fillStyle = "#D6DBE5";
  ctx.fillText(tExp, legRight - wExp, 108);
  ctx.fillStyle = "#2BD47D";
  ctx.fillRect(legRight - wExp - 20, 102.5, 14, 3);

  const plotL = 552;
  const plotR = 1164;
  const plotT = 138;
  const plotB = 474;
  const plotW = plotR - plotL;
  const plotH = plotB - plotT;

  const pts = model.points;
  if (pts.length >= 2) {
    const minP = pts[0].price;
    const maxP = pts[pts.length - 1].price;
    const spanP = Math.max(maxP - minP, 1e-6);

    let minY = -1;
    let maxY = 1;
    for (const pt of pts) {
      if (pt.terminalPnl < minY) minY = pt.terminalPnl;
      if (pt.terminalPnl > maxY) maxY = pt.terminalPnl;
      if (pt.mtmPnl < minY) minY = pt.mtmPnl;
      if (pt.mtmPnl > maxY) maxY = pt.mtmPnl;
      if (model.showPerp && pt.perpPnl !== undefined) {
        if (pt.perpPnl < minY) minY = pt.perpPnl;
        if (pt.perpPnl > maxY) maxY = Math.min(pt.perpPnl, Math.max(maxY, Math.abs(minY) * 2.5));
      }
    }
    const padVal = Math.max((maxY - minY) * 0.1, 1);
    const loY = Math.min(minY - padVal * 0.6, -1);
    const hiY = Math.max(maxY + padVal, 1);
    const spanY = Math.max(hiY - loY, 1e-6);

    const xOf = (p: number) => plotL + Math.max(0, Math.min(1, (p - minP) / spanP)) * plotW;
    const yOf = (v: number) => plotT + (1 - Math.max(0, Math.min(1, (v - loY) / spanY))) * plotH;
    const zeroY = yOf(0);

    // Strike Vertical Guides & Threshold Labels
    ctx.save();
    ctx.strokeStyle = "#1F2634";
    ctx.lineWidth = 1.25;
    ctx.setLineDash([4, 5]);
    ctx.font = '500 12px "JetBrains Mono", monospace';
    ctx.fillStyle = "#7A8394";
    ctx.textAlign = "center";

    let lastLabelX = -100;
    for (const th of model.thresholds) {
      const tx = xOf(th);
      if (tx <= plotL + 16 || tx >= plotR - 16) continue;
      ctx.beginPath();
      ctx.moveTo(tx, plotT);
      ctx.lineTo(tx, plotB);
      ctx.stroke();

      if (tx - lastLabelX >= 68) {
        ctx.fillText(fmtPrice(th, model.asset), tx, plotB + 20);
        lastLabelX = tx;
      }
    }
    ctx.restore();

    // $0 Breakeven Axis + Y-Axis Ticks
    ctx.strokeStyle = "#2B3242";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(plotL, zeroY);
    ctx.lineTo(plotR, zeroY);
    ctx.stroke();

    ctx.font = '500 12px "JetBrains Mono", monospace';
    ctx.textAlign = "right";
    ctx.fillStyle = "#2BD47D";
    ctx.fillText(fmtSignedUsd(maxY, 0), plotL - 10, plotT + 10);
    ctx.fillStyle = "#8E96A4";
    ctx.fillText("$0", plotL - 10, zeroY + 4);
    ctx.fillStyle = "#FF5C70";
    ctx.fillText(fmtSignedUsd(minY, 0), plotL - 10, plotB - 2);
    ctx.textAlign = "left";

    // Shaded Jade Profit Area
    const profitGrad = ctx.createLinearGradient(0, plotT, 0, zeroY);
    profitGrad.addColorStop(0, "rgba(43, 212, 125, 0.25)");
    profitGrad.addColorStop(1, "rgba(43, 212, 125, 0.02)");
    ctx.beginPath();
    ctx.moveTo(xOf(pts[0].price), zeroY);
    for (const pt of pts) {
      ctx.lineTo(xOf(pt.price), yOf(Math.max(0, pt.terminalPnl)));
    }
    ctx.lineTo(xOf(pts[pts.length - 1].price), zeroY);
    ctx.closePath();
    ctx.fillStyle = profitGrad;
    ctx.fill();

    // Shaded Crimson Capped-Loss Area
    const lossGrad = ctx.createLinearGradient(0, zeroY, 0, plotB);
    lossGrad.addColorStop(0, "rgba(240, 68, 90, 0.02)");
    lossGrad.addColorStop(1, "rgba(240, 68, 90, 0.14)");
    ctx.beginPath();
    ctx.moveTo(xOf(pts[0].price), zeroY);
    for (const pt of pts) {
      ctx.lineTo(xOf(pt.price), yOf(Math.min(0, pt.terminalPnl)));
    }
    ctx.lineTo(xOf(pts[pts.length - 1].price), zeroY);
    ctx.closePath();
    ctx.fillStyle = lossGrad;
    ctx.fill();

    // Live Pyth Spot Vertical Dashed Line + Pill
    const spotX = xOf(model.spotPrice);
    ctx.save();
    ctx.strokeStyle = "rgba(76, 141, 255, 0.72)";
    ctx.lineWidth = 1.5;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(spotX, plotT);
    ctx.lineTo(spotX, plotB);
    ctx.stroke();
    ctx.restore();

    const spotTag = `Spot ${fmtPrice(model.spotPrice, model.asset)}`;
    ctx.font = '500 11.5px "JetBrains Mono", monospace';
    const stW = ctx.measureText(spotTag).width + 16;
    const stX = Math.max(plotL, Math.min(plotR - stW, spotX - stW / 2));
    drawRoundRect(ctx, stX, plotT - 2, stW, 22, 4);
    ctx.fillStyle = "#131A29";
    ctx.fill();
    ctx.strokeStyle = "#273959";
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = "#9BC0FF";
    ctx.fillText(spotTag, stX + 8, plotT + 13);

    // Optional 10x Perp Dashed Line
    if (model.showPerp) {
      ctx.save();
      ctx.strokeStyle = "#F0445A";
      ctx.lineWidth = 1.75;
      ctx.globalAlpha = 0.75;
      ctx.setLineDash([6, 5]);
      ctx.beginPath();
      pts.forEach((pt, idx) => {
        const px = xOf(pt.price);
        const py = yOf(pt.perpPnl ?? 0);
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.stroke();
      ctx.restore();

      const liqPt = pts.find((pt) => pt.perpLiquidated);
      if (liqPt && liqPt.perpPnl !== undefined) {
        const lx = xOf(liqPt.price);
        const ly = yOf(liqPt.perpPnl);
        ctx.beginPath();
        ctx.arc(lx, ly, 4, 0, Math.PI * 2);
        ctx.fillStyle = "#F0445A";
        ctx.fill();
      }
    }

    // Smooth Early-Exit T+0 Curve (#4C8DFF)
    ctx.save();
    ctx.strokeStyle = "#4C8DFF";
    ctx.lineWidth = 2.4;
    ctx.lineJoin = "round";
    ctx.globalAlpha = 0.92;
    ctx.beginPath();
    pts.forEach((pt, idx) => {
      const px = xOf(pt.price);
      const py = yOf(pt.mtmPnl);
      if (idx === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.stroke();
    ctx.restore();

    // Crisp Terminal Expiry Payoff Silhouette (#2BD47D)
    ctx.save();
    ctx.strokeStyle = "#2BD47D";
    ctx.lineWidth = 3.5;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.beginPath();
    let peakPt = pts[0];
    pts.forEach((pt, idx) => {
      if (pt.terminalPnl > peakPt.terminalPnl) peakPt = pt;
      const px = xOf(pt.price);
      const py = yOf(pt.terminalPnl);
      if (idx === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.stroke();
    ctx.restore();

    // Breakeven Ticks on zeroY
    for (const be of model.breakevens.slice(0, 3)) {
      const bx = xOf(be);
      if (bx < plotL + 6 || bx > plotR - 6) continue;
      ctx.beginPath();
      ctx.arc(bx, zeroY, 4.2, 0, Math.PI * 2);
      ctx.fillStyle = "#0B0D11";
      ctx.fill();
      ctx.strokeStyle = "#F3F5F8";
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // Peak Vertex Dot
    if (peakPt.terminalPnl > 0) {
      const pkX = xOf(peakPt.price);
      const pkY = yOf(peakPt.terminalPnl);
      ctx.beginPath();
      ctx.arc(pkX, pkY, 5, 0, Math.PI * 2);
      ctx.fillStyle = "#2BD47D";
      ctx.fill();
      ctx.strokeStyle = "#0B0D11";
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }

  // Leg Allocation Chips (y: 516..544)
  let chipX = 504;
  ctx.font = '500 12px "JetBrains Mono", monospace';
  for (const chip of model.chips.slice(0, 3)) {
    const text = truncateTextToWidth(ctx, chip, 200);
    const cw = ctx.measureText(text).width + 20;
    if (chipX + cw > 1166) break;
    drawRoundRect(ctx, chipX, 514, cw, 28, 5);
    ctx.fillStyle = "#131720";
    ctx.fill();
    ctx.strokeStyle = "#252C3A";
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = "#D6DBE5";
    ctx.fillText(text, chipX + 10, 532);
    chipX += cw + 8;
  }

  // 5. Row 3 — Verified Solana Devnet Provenance & Timestamp Footer (y: 562..630)
  // Checkmark circle
  ctx.beginPath();
  ctx.arc(44, 596, 7.5, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(43, 212, 125, 0.18)";
  ctx.fill();
  ctx.strokeStyle = "#2BD47D";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(40.5, 596);
  ctx.lineTo(43.1, 598.8);
  ctx.lineTo(48, 593.2);
  ctx.strokeStyle = "#2BD47D";
  ctx.lineWidth = 1.8;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.stroke();

  let fx = 60;
  ctx.font = '600 13px "Inter", system-ui, sans-serif';
  ctx.fillStyle = "#F3F5F8";
  ctx.fillText("Solana Devnet", fx, 600.5);
  fx += ctx.measureText("Solana Devnet").width + 14;

  const drawFooterDivider = (xPos: number) => {
    ctx.strokeStyle = "#252C3A";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(xPos, 586);
    ctx.lineTo(xPos, 606);
    ctx.stroke();
  };

  drawFooterDivider(fx);
  fx += 14;

  ctx.font = '500 12.5px "Inter", system-ui, sans-serif';
  ctx.fillStyle = "#7A8394";
  ctx.fillText(model.pdaKindLabel, fx, 600.5);
  fx += ctx.measureText(model.pdaKindLabel).width + 6;

  ctx.font = '500 12.5px "JetBrains Mono", monospace';
  ctx.fillStyle = "#D6DBE5";
  const shortPda = shortenAddr(model.pdaAddress, 6);
  ctx.fillText(shortPda, fx, 600.5);
  fx += ctx.measureText(shortPda).width + 14;

  drawFooterDivider(fx);
  fx += 14;

  ctx.font = '500 12.5px "Inter", system-ui, sans-serif';
  ctx.fillStyle = "#7A8394";
  ctx.fillText("pm-AMM", fx, 600.5);
  fx += ctx.measureText("pm-AMM").width + 6;

  ctx.font = '500 12.5px "JetBrains Mono", monospace';
  ctx.fillStyle = "#8E96A4";
  ctx.fillText("GV1F…N16y", fx, 600.5);
  fx += ctx.measureText("GV1F…N16y").width + 14;

  drawFooterDivider(fx);
  fx += 14;

  ctx.font = '500 12px "JetBrains Mono", monospace';
  ctx.fillStyle = "#8E96A4";
  ctx.fillText(timestampUtc, fx, 600.5);

  // Right URL Pill
  const cleanUrl = (shareUrl || "contour.solana.devnet").replace(/^https?:\/\//i, "");
  ctx.font = '500 12px "JetBrains Mono", monospace';
  const urlDisplay = truncateTextToWidth(ctx, cleanUrl, 340);
  const urlW = ctx.measureText(urlDisplay).width + 22;
  const urlX = W - 36 - urlW;
  drawRoundRect(ctx, urlX, 580, urlW, 32, 5);
  ctx.fillStyle = "#161A23";
  ctx.fill();
  ctx.strokeStyle = "#252C3A";
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = "#9BC0FF";
  ctx.fillText(urlDisplay, urlX + 11, 600.5);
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
  showPerpComparison = true,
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
        } else {
          if (!active || active === last || !dialog.contains(active)) {
            e.preventDefault();
            first.focus();
          }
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

  const timestampUtc = useMemo(() => {
    const now = new Date();
    const yyyy = now.getUTCFullYear();
    const mm = String(now.getUTCMonth() + 1).padStart(2, "0");
    const dd = String(now.getUTCDate()).padStart(2, "0");
    const hh = String(now.getUTCHours()).padStart(2, "0");
    const min = String(now.getUTCMinutes()).padStart(2, "0");
    return `${yyyy}-${mm}-${dd} ${hh}:${min} UTC`;
  }, [open]);

  const resolvedShareUrl = useMemo(() => {
    if (shareUrl && shareUrl.trim()) return shareUrl.trim();
    if (typeof window !== "undefined") return window.location.href;
    return "https://contour.pm-amm.dev";
  }, [shareUrl]);

  const model = useMemo<NormalizedShareModel | null>(() => {
    // Branch 1: Position card source
    if (source && source.kind === "position") {
      const { position, exitValueUsdc, strip: posStrip, spotPrice: posSpot } = source;
      const asset: SupportedAsset = posStrip?.asset ?? "SOL";
      const spot = Number.isFinite(posSpot) && posSpot > 0 ? posSpot : (posStrip?.anchorPrice ?? 61.0);
      const basis =
        position.entrySpendUsdc && position.entrySpendUsdc > 0
          ? position.entrySpendUsdc
          : position.tokens * (position.side === "yes" ? position.leg.state.price : 1 - position.leg.state.price);
      const safeBasis = Math.max(0.01, basis);
      const netPnl = exitValueUsdc - safeBasis;
      const roiPct = (netPnl / safeBasis) * 100;
      const maxPay = position.tokens;
      const mult = maxPay / safeBasis;
      const winProb =
        (position.side === "yes" ? position.leg.state.price : 1 - position.leg.state.price) * 100;
      const remSecs = Math.max(position.leg.state.secondsLeft, 3600);
      const perpRisk = computePerpWickLiqProbPct(0.72, remSecs, "long");

      const minP = spot * 0.86;
      const maxP = spot * 1.14;
      const pts: CanvasCurvePoint[] = [];
      for (let i = 0; i <= 80; i++) {
        const p = minP + ((maxP - minP) * i) / 80;
        const yesWins = posStrip
          ? doesLegResolveYesAtPrice(position.leg, p, posStrip)
          : p >= spot;
        const wins = (position.side === "yes" && yesWins) || (position.side === "no" && !yesWins);
        const term = (wins ? position.tokens : 0) - safeBasis;
        pts.push({
          price: p,
          terminalPnl: clampNegZero(term, 1e-4),
          mtmPnl: clampNegZero(term * 0.65, 1e-4),
        });
      }

      return {
        asset,
        stripTitle: posStrip?.title ?? position.stripTitle,
        expiryLabel: posStrip?.expiryLabel ?? "Devnet",
        spotPrice: spot,
        modeBadge: position.simulated ? "Simulated position" : "On-chain position",
        title: `${position.side === "yes" ? "Yes" : "No"} ${position.leg.label}`,
        heroCaption: position.entrySpendUsdc ? "Mark-to-market return" : "Mark-to-market value",
        heroValue: position.entrySpendUsdc ? fmtSignedPct(roiPct, 1) : fmtUsd(exitValueUsdc),
        heroColor: netPnl >= 0 ? "#2BD47D" : "#FF5C70",
        heroSubline: `${fmtUsd(exitValueUsdc)} mark on ${position.tokens.toFixed(2)} shares`,
        kpiMaxPayout: `${fmtUsd(maxPay)} (${clampNegZero(mult).toFixed(2)}x)`,
        kpiWinProb: fmtPct(winProb, 1),
        kpiOrderStake: fmtUsd(safeBasis),
        kpiWickSub: `10x risk ${fmtPct(perpRisk, 0)}`,
        thresholds: posStrip?.thresholds ?? [],
        breakevens: [],
        points: pts,
        showPerp: false,
        chips: [`${position.tokens.toFixed(1)} ${position.side.toUpperCase()} ${position.leg.shortLabel}`],
        pdaAddress: position.leg.marketPda.toBase58(),
        pdaKindLabel: "Market",
        slug: `${asset.toLowerCase()}-position`,
      };
    }

    // Branch 2: Strategy source (either explicit source.kind === "strategy" or flat props)
    const activeStrip =
      source && source.kind === "strategy" ? source.strip : (flatStrip ?? null);
    if (!activeStrip) return null;

    const activePreset =
      source && source.kind === "strategy" ? source.preset : flatPreset;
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

    const displayName =
      (source && source.kind === "strategy" ? source.strategyName : flatStrategyName) ||
      (activePreset === "custom" ? "Custom contour" : STRATEGY_PRESETS[activePreset].name);

    const showPerp =
      source && source.kind === "strategy"
        ? Boolean(source.showPerpComparison ?? true)
        : showPerpComparison;

    const spend = sol.totalSpendUsdc > 0 ? sol.totalSpendUsdc : safeStake;
    const maxRoiPct = spend > 0 ? (sol.maxNetPnlUsdc / spend) * 100 : 0;
    const multStr = `${clampNegZero(sol.peakMultiple, 0.005).toFixed(2)}x`;

    const chips = sol.orders.map(
      (o) =>
        `${Math.round(o.weightPct)}% ${o.side === "yes" ? "Yes" : "No"} ${o.leg.shortLabel} @ ${Math.round(o.entryPrice * 100)}c`,
    );

    return {
      asset: activeStrip.asset,
      stripTitle: activeStrip.title,
      expiryLabel: activeStrip.expiryLabel,
      spotPrice: spot,
      modeBadge: "Structured payoff",
      title: displayName,
      heroCaption: "Peak payout multiple",
      heroValue: multStr,
      heroColor: sol.maxNetPnlUsdc > 0 ? "#2BD47D" : "#F3F5F8",
      heroSubline: `Max ${fmtUsd(sol.maxPayoutUsdc)} on ${fmtUsd(spend)} (${fmtSignedPct(maxRoiPct, 1)})`,
      kpiMaxPayout: `${fmtUsd(sol.maxPayoutUsdc)} (${multStr})`,
      kpiWinProb: fmtPct(sol.analytics.popExpiryPct, 1),
      kpiOrderStake: fmtUsd(spend),
      kpiWickSub: `10x risk ${fmtPct(sol.analytics.perpWickLiqProbPct, 0)}`,
      thresholds: activeStrip.thresholds,
      breakevens: sol.analytics.breakevenPrices,
      points: buildStrategyCanvasPoints(activeStrip, sol, spot),
      showPerp,
      chips: chips.length > 0 ? chips : ["Custom multi-leg contour"],
      pdaAddress: activeStrip.groupPda.toBase58(),
      pdaKindLabel: activeStrip.isNativeGroup ? "GroupMarket" : "Strip PDA",
      slug: `${activeStrip.asset.toLowerCase()}-${activePreset}`,
    };
  }, [
    flatPreset,
    flatSolution,
    flatSpotPrice,
    flatStakeUsdc,
    flatStrategyName,
    flatStrip,
    showPerpComparison,
    source,
  ]);

  useEffect(() => {
    if (!open || !model || !canvasRef.current) return;
    const canvas = canvasRef.current;
    paintShareCard(canvas, model, resolvedShareUrl, timestampUtc);

    let cancelled = false;
    if (typeof document !== "undefined" && document.fonts) {
      Promise.all([
        document.fonts.load('700 28px "Inter"'),
        document.fonts.load('700 56px "JetBrains Mono"'),
        document.fonts.ready,
      ])
        .then(() => {
          if (!cancelled && canvasRef.current) {
            paintShareCard(canvasRef.current, model, resolvedShareUrl, timestampUtc);
          }
        })
        .catch(() => {});
    }
    return () => {
      cancelled = true;
    };
  }, [model, open, resolvedShareUrl, timestampUtc]);

  const handleDownloadPng = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.toBlob((blob) => {
      if (!blob) return;
      const objUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = objUrl;
      link.download = `contour-${model?.slug ?? "strategy"}.png`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.setTimeout(() => URL.revokeObjectURL(objUrl), 1000);
      setDownloaded(true);
      toast.success("Downloaded 1200x630 Retina PNG");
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
        toast.success("Strategy card image copied to clipboard");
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
      toast.success("Shareable strategy link copied");
      scheduleReset(() => setCopiedLink(false));
    } catch {
      toast.error("Unable to copy link in this browser context");
    }
  }, [resolvedShareUrl, scheduleReset]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 overscroll-contain"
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
        className="surface-floating w-full max-w-[664px] rounded-[8px] border border-[#252C3A] bg-[#12161F] p-4 shadow-2xl overscroll-contain"
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-[#1D222D] pb-3">
          <div>
            <h2 id="share-card-modal-title" className="text-[15px] font-semibold text-[#F3F5F8]">
              Share strategy card
            </h2>
            <p className="mt-0.5 text-[11.5px] text-[#8E96A4]">
              2x Retina 1200x630 institutional payoff card verified on Solana Devnet
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close share card modal"
            className="inline-flex h-8 w-8 items-center justify-center rounded-[5px] text-[#8E96A4] transition-colors hover:bg-[#161A23] hover:text-[#F3F5F8]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* 2x Retina Canvas Preview */}
        <div className="mt-3.5 overflow-hidden rounded-[6px] border border-[#1D222D] bg-[#0B0D11] ring-1 ring-inset ring-white/10">
          <canvas
            ref={canvasRef}
            data-testid="share-card-preview"
            width={1200}
            height={630}
            className="block aspect-[1200/630] h-auto w-full"
          />
        </div>

        {/* Action Buttons (all min-h-[34px] >= 32px, WCAG 2.1 AA) */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              ref={downloadBtnRef}
              type="button"
              onClick={handleDownloadPng}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-[5px] bg-[#2BD47D] px-3.5 text-[12px] font-semibold text-[#08120C] transition-colors hover:bg-[#35de87]"
            >
              {downloaded ? (
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{downloaded ? "Downloaded" : "Download PNG"}</span>
            </button>

            <button
              type="button"
              onClick={() => void handleCopyImage()}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-[5px] border border-[#252C3A] bg-[#161A23] px-3 text-[12px] font-medium text-[#F3F5F8] transition-colors hover:border-[#353F54] hover:bg-[#1D2330]"
            >
              {copiedImg ? (
                <Check className="h-3.5 w-3.5 text-[#2BD47D]" aria-hidden="true" />
              ) : (
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{copiedImg ? "Image copied" : "Copy image"}</span>
            </button>

            <button
              type="button"
              onClick={() => void handleCopyStrategyLink()}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-[5px] border border-[#252C3A] bg-[#161A23] px-3 text-[12px] font-medium text-[#D6DBE5] transition-colors hover:border-[#353F54] hover:bg-[#1D2330] hover:text-[#F3F5F8]"
            >
              {copiedLink ? (
                <Check className="h-3.5 w-3.5 text-[#2BD47D]" aria-hidden="true" />
              ) : (
                <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{copiedLink ? "Link copied" : "Copy strategy link"}</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-[34px] items-center justify-center rounded-[5px] border border-[#252C3A] bg-transparent px-3.5 text-[12px] font-medium text-[#8E96A4] transition-colors hover:bg-[#161A23] hover:text-[#F3F5F8]"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

export default StrategyShareCardModal;
