/**
 * Zero-dependency TradingView lightweight-charts v5 (5.3.0) ISeriesPrimitive canvas overlays:
 *  1. PayoffPriceBandsPrimitive — HiDPI shaded profit/loss zones + dashed breakeven lines + axis BE pills
 *  2. VolatilityConePrimitive   — +-1sigma & +-2sigma log-normal probability cone projected into future bars
 */
import type { CanvasRenderingTarget2D } from "fancy-canvas";
import {
  LineStyle,
  type Coordinate,
  type DrawingUtils,
  type IChartApiBase,
  type IPrimitivePaneRenderer,
  type IPrimitivePaneView,
  type ISeriesApi,
  type ISeriesPrimitive,
  type ISeriesPrimitiveAxisView,
  type Logical,
  type PrimitivePaneViewZOrder,
  type SeriesAttachedParameter,
  type SeriesType,
  type Time,
} from "lightweight-charts";

export interface PriceBandSpec {
  id: string;
  minPrice: number;
  maxPrice: number;
  fillColor: string;
  borderPrice?: number;
  borderColor?: string;
  borderStyle?: LineStyle;
  axisLabel?: string;
}

interface ComputedBand {
  yTopMedia: Coordinate;
  yBottomMedia: Coordinate;
  fillColor: string;
  yBorderMedia: Coordinate | null;
  borderColor?: string;
  borderStyle?: LineStyle;
}

function bitmapBox(p1Media: number, p2Media: number, pixelRatio: number) {
  const s1 = Math.round(p1Media * pixelRatio);
  const s2 = Math.round(p2Media * pixelRatio);
  return { position: Math.min(s1, s2), length: Math.abs(s2 - s1) + 1 };
}

class PriceBandsPaneRenderer implements IPrimitivePaneRenderer {
  constructor(private readonly _bands: readonly ComputedBand[]) {}

  draw(target: CanvasRenderingTarget2D, utils?: DrawingUtils): void {
    if (this._bands.length === 0) return;

    target.useBitmapCoordinateSpace(({ context: ctx, bitmapSize, verticalPixelRatio }) => {
      for (const b of this._bands) {
        const vert = bitmapBox(b.yTopMedia, b.yBottomMedia, verticalPixelRatio);
        ctx.fillStyle = b.fillColor;
        ctx.fillRect(0, vert.position, bitmapSize.width, vert.length);
      }
    });

    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      for (const b of this._bands) {
        if (b.yBorderMedia === null || !b.borderColor) continue;
        ctx.save();
        ctx.strokeStyle = b.borderColor;
        ctx.lineWidth = 1;
        utils?.setLineStyle(ctx, b.borderStyle ?? LineStyle.Dashed);
        const y = Math.round(b.yBorderMedia) + 0.5;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(mediaSize.width, y);
        ctx.stroke();
        ctx.restore();
      }
    });
  }
}

class PriceBandsPaneView implements IPrimitivePaneView {
  private _computed: ComputedBand[] = [];
  constructor(private readonly _source: PayoffPriceBandsPrimitive) {}

  zOrder(): PrimitivePaneViewZOrder {
    return "bottom";
  }

  update(): void {
    const series = this._source.series;
    if (!series) {
      this._computed = [];
      return;
    }
    const next: ComputedBand[] = [];
    for (const b of this._source.bands) {
      const y1 = series.priceToCoordinate(b.maxPrice);
      const y2 = series.priceToCoordinate(b.minPrice);
      if (y1 === null || y2 === null) continue;
      next.push({
        yTopMedia: y1,
        yBottomMedia: y2,
        fillColor: b.fillColor,
        yBorderMedia: b.borderPrice !== undefined ? series.priceToCoordinate(b.borderPrice) : null,
        borderColor: b.borderColor,
        borderStyle: b.borderStyle,
      });
    }
    this._computed = next;
  }

  renderer(): IPrimitivePaneRenderer | null {
    return this._computed.length > 0 ? new PriceBandsPaneRenderer(this._computed) : null;
  }
}

class BreakevenAxisView implements ISeriesPrimitiveAxisView {
  private _coord = -1000;
  constructor(
    private readonly _source: PayoffPriceBandsPrimitive,
    private readonly _price: number,
    private readonly _text: string,
    private readonly _bgColor: string,
  ) {}

  update(): void {
    this._coord = this._source.series?.priceToCoordinate(this._price) ?? -1000;
  }
  coordinate(): number {
    return this._coord;
  }
  text(): string {
    return this._text;
  }
  textColor(): string {
    return "#08120C";
  }
  backColor(): string {
    return this._bgColor;
  }
  visible(): boolean {
    return this._coord >= 0;
  }
  tickVisible(): boolean {
    return true;
  }
}

export class PayoffPriceBandsPrimitive implements ISeriesPrimitive<Time> {
  public series: SeriesAttachedParameter<Time, SeriesType>["series"] | null = null;
  private _requestUpdate?: () => void;
  private readonly _paneViews: readonly [PriceBandsPaneView];
  private _axisViews: BreakevenAxisView[] = [];
  public bands: PriceBandSpec[] = [];

  constructor(initialBands: PriceBandSpec[] = []) {
    this._paneViews = [new PriceBandsPaneView(this)];
    this.setBands(initialBands);
  }

  attached({ series, requestUpdate }: SeriesAttachedParameter<Time, SeriesType>): void {
    this.series = series;
    this._requestUpdate = requestUpdate;
    this.updateAllViews();
    this._requestUpdate();
  }

  detached(): void {
    this.series = null;
    this._requestUpdate = undefined;
  }

  setBands(bands: PriceBandSpec[]): void {
    this.bands = bands;
    this._axisViews = bands
      .filter(
        (b): b is PriceBandSpec & { borderPrice: number; axisLabel: string } =>
          b.borderPrice !== undefined && Boolean(b.axisLabel),
      )
      .map(
        (b) => new BreakevenAxisView(this, b.borderPrice, b.axisLabel, b.borderColor ?? "#2BD47D"),
      );
    this.updateAllViews();
    this._requestUpdate?.();
  }

  updateAllViews(): void {
    this._paneViews[0].update();
    for (const av of this._axisViews) av.update();
  }

  paneViews(): readonly IPrimitivePaneView[] {
    return this._paneViews;
  }

  priceAxisViews(): readonly ISeriesPrimitiveAxisView[] {
    return this._axisViews;
  }
}

// ---- Volatility Probability Cone Primitive (+-1sigma & +-2sigma) -------------

export interface VolatilityConeParams {
  spotPrice: number;
  annualizedVol: number;
  anchorLogicalIndex: number; // MUST be integer (candles.length - 1)
  horizonBars: number; // integer future bars into rightOffset
  barIntervalSec: number;
  enabled: boolean;
}

interface ConeStepCoords {
  x: Coordinate;
  u1: Coordinate;
  l1: Coordinate;
  u2: Coordinate;
  l2: Coordinate;
}

const SECONDS_PER_YEAR = 365.25 * 86400;

class VolatilityConeRenderer implements IPrimitivePaneRenderer {
  constructor(private readonly _pts: readonly ConeStepCoords[]) {}

  draw(target: CanvasRenderingTarget2D, utils?: DrawingUtils): void {
    const pts = this._pts;
    if (pts.length < 2) return;

    target.useMediaCoordinateSpace(({ context: ctx }) => {
      const fillEnvelope = (
        upperKey: "u1" | "u2",
        lowerKey: "l1" | "l2",
        fill: string,
        stroke: string,
        dashed: boolean,
      ) => {
        const region = new Path2D();
        const upperEdge = new Path2D();
        const lowerEdge = new Path2D();

        region.moveTo(pts[0].x, pts[0][upperKey]);
        upperEdge.moveTo(pts[0].x, pts[0][upperKey]);
        for (let i = 1; i < pts.length; i++) {
          region.lineTo(pts[i].x, pts[i][upperKey]);
          upperEdge.lineTo(pts[i].x, pts[i][upperKey]);
        }
        for (let i = pts.length - 1; i >= 0; i--) {
          region.lineTo(pts[i].x, pts[i][lowerKey]);
          if (i === pts.length - 1) lowerEdge.moveTo(pts[i].x, pts[i][lowerKey]);
          else lowerEdge.lineTo(pts[i].x, pts[i][lowerKey]);
        }
        region.closePath();

        ctx.fillStyle = fill;
        ctx.fill(region);

        ctx.save();
        ctx.strokeStyle = stroke;
        ctx.lineWidth = 1;
        if (dashed) utils?.setLineStyle(ctx, LineStyle.Dashed);
        ctx.stroke(upperEdge);
        ctx.stroke(lowerEdge);
        ctx.restore();
      };

      fillEnvelope("u2", "l2", "rgba(76, 141, 255, 0.055)", "rgba(76, 141, 255, 0.25)", true);
      fillEnvelope("u1", "l1", "rgba(76, 141, 255, 0.11)", "rgba(76, 141, 255, 0.52)", false);
    });
  }
}

class VolatilityConePaneView implements IPrimitivePaneView {
  private _pts: ConeStepCoords[] = [];
  constructor(private readonly _source: VolatilityConePrimitive) {}

  zOrder(): PrimitivePaneViewZOrder {
    return "bottom";
  }

  update(): void {
    const { chart, series, params } = this._source;
    if (!chart || !series || !params || !params.enabled || params.spotPrice <= 0) {
      this._pts = [];
      return;
    }
    const ts = chart.timeScale();
    const baseIdx = Math.round(params.anchorLogicalIndex);
    const steps = Math.max(1, Math.round(params.horizonBars));
    const sigma = params.annualizedVol;
    const s0 = params.spotPrice;
    const out: ConeStepCoords[] = [];

    for (let k = 0; k <= steps; k++) {
      const x = ts.logicalToCoordinate((baseIdx + k) as Logical);
      if (x === null) continue;
      const dtYears = (k * params.barIntervalSec) / SECONDS_PER_YEAR;
      const stdMove = sigma * Math.sqrt(dtYears);
      const drift = -0.5 * sigma * sigma * dtYears;

      const u1 = series.priceToCoordinate(s0 * Math.exp(drift + stdMove));
      const l1 = series.priceToCoordinate(s0 * Math.exp(drift - stdMove));
      const u2 = series.priceToCoordinate(s0 * Math.exp(drift + 2 * stdMove));
      const l2 = series.priceToCoordinate(s0 * Math.exp(drift - 2 * stdMove));
      if (u1 === null || l1 === null || u2 === null || l2 === null) continue;

      out.push({ x, u1, l1, u2, l2 });
    }
    this._pts = out;
  }

  renderer(): IPrimitivePaneRenderer | null {
    return this._pts.length >= 2 ? new VolatilityConeRenderer(this._pts) : null;
  }
}

export class VolatilityConePrimitive implements ISeriesPrimitive<Time> {
  public chart: IChartApiBase<Time> | null = null;
  public series: ISeriesApi<SeriesType, Time> | null = null;
  public params: VolatilityConeParams | null = null;
  private _requestUpdate?: () => void;
  private readonly _paneViews: readonly [VolatilityConePaneView];

  constructor(params: VolatilityConeParams | null = null) {
    this.params = params;
    this._paneViews = [new VolatilityConePaneView(this)];
  }

  attached({ chart, series, requestUpdate }: SeriesAttachedParameter<Time, SeriesType>): void {
    this.chart = chart;
    this.series = series;
    this._requestUpdate = requestUpdate;
    this.updateAllViews();
    this._requestUpdate();
  }

  detached(): void {
    this.chart = null;
    this.series = null;
    this._requestUpdate = undefined;
  }

  setParams(params: VolatilityConeParams | null): void {
    this.params = params;
    this.updateAllViews();
    this._requestUpdate?.();
  }

  updateAllViews(): void {
    this._paneViews[0].update();
  }

  paneViews(): readonly IPrimitivePaneView[] {
    return this._paneViews;
  }
}
