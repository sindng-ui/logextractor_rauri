import { AnnotatorDocument } from '../types/screenshotAnnotator';
import { createThumbnailDataUrl, loadImageElement } from './annotatorImageOps';
import { renderSlideToExportCanvas } from './snapCompareRenderer';

const THUMB_MAX_DIM = 240;

export async function buildThumbnailFromDoc(
  doc: AnnotatorDocument,
  existingBaseImg?: HTMLImageElement | null,
  existingBeforeImg?: HTMLImageElement | null,
  overlayCache?: Map<string, HTMLImageElement>
): Promise<string> {
  try {
    const baseImg =
      existingBaseImg && existingBaseImg.complete && existingBaseImg.naturalWidth > 0
        ? existingBaseImg
        : await loadImageElement(doc.baseDataUrl);
    let beforeImg = existingBeforeImg ?? null;
    if (doc.compare?.beforeDataUrl && (!beforeImg || !beforeImg.complete)) {
      beforeImg = await loadImageElement(doc.compare.beforeDataUrl).catch(() => null);
    }
    const cache = overlayCache ?? new Map<string, HTMLImageElement>();
    const canvas = renderSlideToExportCanvas(doc, baseImg, cache, beforeImg);
    return createThumbnailDataUrl(canvas, THUMB_MAX_DIM);
  } catch {
    return doc.baseDataUrl;
  }
}

export function yieldFrame(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(() => resolve());
    } else {
      setTimeout(resolve, 0);
    }
  });
}
