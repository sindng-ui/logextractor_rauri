import { AnnotatorDocument } from '../types/screenshotAnnotator';
import {
  DEFAULT_COMPARE_AFTER_LABEL,
  DEFAULT_COMPARE_BEFORE_LABEL,
  DEFAULT_COMPARE_SPLIT,
  SlideCompareConfig,
} from '../types/snapDeck';
import { renderDocumentToExportCanvas } from './annotatorImageOps';

export function clampSplitRatio(ratio: number): number {
  if (!Number.isFinite(ratio)) return DEFAULT_COMPARE_SPLIT;
  return Math.min(0.95, Math.max(0.05, ratio));
}

export interface FitRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Computes aspect-preserving centered fit rectangle for source image inside target bounds. */
export function computeAspectFitRect(
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number
): FitRect {
  const safeSrcW = Math.max(1, srcW);
  const safeSrcH = Math.max(1, srcH);
  const safeDstW = Math.max(1, dstW);
  const safeDstH = Math.max(1, dstH);

  const scale = Math.min(safeDstW / safeSrcW, safeDstH / safeSrcH);
  const w = safeSrcW * scale;
  const h = safeSrcH * scale;
  return {
    x: (safeDstW - w) / 2,
    y: (safeDstH - h) / 2,
    w,
    h,
  };
}

function drawBadgePill(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  alignRight: boolean,
  accentColor: string
): void {
  const label = text.trim();
  if (!label) return;
  ctx.save();
  const fontSize = Math.max(12, Math.min(18, Math.round(ctx.canvas.width * 0.013)));
  ctx.font = `700 ${fontSize}px "Segoe UI", system-ui, sans-serif`;
  const textW = ctx.measureText(label).width;
  const padX = Math.round(fontSize * 0.7);
  const boxW = Math.ceil(textW + padX * 2);
  const boxH = Math.ceil(fontSize * 1.85);
  const boxX = alignRight ? x - boxW : x;

  ctx.fillStyle = 'rgba(8, 13, 26, 0.9)';
  ctx.strokeStyle = accentColor;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(boxX, y, boxW, boxH, 7);
  } else {
    ctx.rect(boxX, y, boxW, boxH);
  }
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#f8fafc';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, boxX + boxW / 2, y + boxH / 2 + 0.5);
  ctx.restore();
}

export interface CompareCompositeOptions {
  afterCanvas: HTMLCanvasElement;
  beforeImg: HTMLImageElement;
  compare: SlideCompareConfig;
  splitRatio?: number;
  showHandle?: boolean;
  showLabels?: boolean;
}

/**
 * Renders a crisp Zero-Blur Before/After curtain composite onto ctx covering
 * (0, 0, afterCanvas.width, afterCanvas.height).
 */
export function renderCompareComposite(
  ctx: CanvasRenderingContext2D,
  opts: CompareCompositeOptions
): void {
  const { afterCanvas, beforeImg, compare, showHandle = true, showLabels = true } = opts;
  const w = afterCanvas.width;
  const h = afterCanvas.height;
  if (w <= 0 || h <= 0) return;

  const split = clampSplitRatio(opts.splitRatio ?? compare.initialSplit);
  const splitX = Math.round(w * split);

  // 1. Full After frame on base layer
  ctx.save();
  ctx.drawImage(afterCanvas, 0, 0, w, h);

  // 2. Clipped Before frame on left [0..splitX]
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, splitX, h);
  ctx.clip();

  ctx.fillStyle = '#080d1a';
  ctx.fillRect(0, 0, splitX, h);

  const fit = computeAspectFitRect(
    beforeImg.naturalWidth || compare.beforeWidth,
    beforeImg.naturalHeight || compare.beforeHeight,
    w,
    h
  );
  ctx.drawImage(beforeImg, fit.x, fit.y, fit.w, fit.h);
  ctx.restore();

  // 3. Crisp vertical divider line (dark casing + bright core)
  ctx.fillStyle = 'rgba(2, 6, 23, 0.75)';
  ctx.fillRect(splitX - 2, 0, 4, h);
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(splitX - 1, 0, 2, h);

  // 4. Optional grab handle centered vertically on divider
  if (showHandle) {
    const cy = Math.round(h / 2);
    const radius = Math.max(15, Math.min(22, Math.round(Math.min(w, h) * 0.025)));
    ctx.beginPath();
    ctx.arc(splitX, cy, radius, 0, Math.PI * 2);
    ctx.fillStyle = '#0f172a';
    ctx.fill();
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Left / Right chevrons
    const arm = Math.round(radius * 0.36);
    const offset = Math.round(radius * 0.25);
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(splitX - offset, cy - arm);
    ctx.lineTo(splitX - offset - arm, cy);
    ctx.lineTo(splitX - offset, cy + arm);
    ctx.moveTo(splitX + offset, cy - arm);
    ctx.lineTo(splitX + offset + arm, cy);
    ctx.lineTo(splitX + offset, cy + arm);
    ctx.stroke();
  }

  // 5. Crisp Zero-Blur labels
  if (showLabels) {
    const margin = Math.max(12, Math.round(Math.min(w, h) * 0.022));
    drawBadgePill(
      ctx,
      compare.beforeLabel || DEFAULT_COMPARE_BEFORE_LABEL,
      margin,
      margin,
      false,
      'rgba(244, 63, 94, 0.75)'
    );
    drawBadgePill(
      ctx,
      compare.afterLabel || DEFAULT_COMPARE_AFTER_LABEL,
      w - margin,
      margin,
      true,
      'rgba(16, 185, 129, 0.75)'
    );
  }

  ctx.restore();
}

/**
 * Renders a full slide to an offscreen export canvas (composing Before/After curtain if configured).
 */
export function renderSlideToExportCanvas(
  doc: AnnotatorDocument,
  baseImg: HTMLImageElement,
  overlayCache: Map<string, HTMLImageElement>,
  beforeImg?: HTMLImageElement | null,
  splitOverride?: number
): HTMLCanvasElement {
  const afterCanvas = renderDocumentToExportCanvas(doc, baseImg, overlayCache);
  if (!doc.compare || !beforeImg || !beforeImg.complete || beforeImg.naturalWidth === 0) {
    return afterCanvas;
  }

  const out = document.createElement('canvas');
  out.width = afterCanvas.width;
  out.height = afterCanvas.height;
  const ctx = out.getContext('2d');
  if (!ctx) return afterCanvas;

  renderCompareComposite(ctx, {
    afterCanvas,
    beforeImg,
    compare: doc.compare,
    splitRatio: splitOverride ?? doc.compare.initialSplit,
    showHandle: false,
    showLabels: true,
  });
  return out;
}
