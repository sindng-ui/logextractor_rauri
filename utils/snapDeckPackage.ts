import { AnnotatorDocument } from '../types/screenshotAnnotator';
import {
  DEFAULT_DECK_TITLE,
  DeckExportProgress,
  SnapDeckMeta,
  SnapDeckPackageFile,
  SnapDeckPackageSlide,
  SnapSlideMeta,
} from '../types/snapDeck';
import {
  loadSlideDocument,
  saveDeckMeta,
  saveDeckSlides,
  saveSlideDocument,
} from './snapDeckStorage';
import { createThumbnailDataUrl, loadImageElement } from './annotatorImageOps';
import { renderSlideToExportCanvas } from './snapCompareRenderer';
import { generateUUID } from './uuid';

function yieldToMain(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(() => resolve());
    } else {
      setTimeout(resolve, 0);
    }
  });
}

function isSafeImageDataUrl(value: unknown): value is string {
  return typeof value === 'string' && /^data:image\/[a-zA-Z0-9.+-]+;base64,/i.test(value);
}

export async function buildSnapDeckPackage(
  deckMeta: SnapDeckMeta,
  slides: SnapSlideMeta[],
  loader: (id: string) => Promise<AnnotatorDocument | null> = loadSlideDocument,
  onProgress?: (progress: DeckExportProgress) => void,
  signal?: AbortSignal
): Promise<SnapDeckPackageFile> {
  const packedSlides: SnapDeckPackageSlide[] = [];

  for (let i = 0; i < slides.length; i++) {
    if (signal?.aborted) {
      throw new DOMException('Export cancelled', 'AbortError');
    }
    const meta = slides[i];
    onProgress?.({
      current: i + 1,
      total: slides.length,
      stage: `Packaging slide ${i + 1} / ${slides.length}…`,
    });
    const doc = await loader(meta.id);
    if (doc) {
      packedSlides.push({
        title: meta.title,
        note: meta.note,
        document: doc,
      });
    }
    if (i < slides.length - 1) {
      await yieldToMain();
    }
  }

  return {
    format: 'happytool-snap-deck',
    version: 1,
    exportedAt: Date.now(),
    deck: {
      title: deckMeta.title,
      description: deckMeta.description,
    },
    slides: packedSlides,
  };
}

export function validateSnapDeckPackage(
  raw: unknown
): { ok: true; data: SnapDeckPackageFile } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'Invalid JSON structure.' };
  }
  const obj = raw as Record<string, unknown>;
  if (obj.format !== 'happytool-snap-deck') {
    return { ok: false, error: 'Not a HappyTool Snap Deck (.snapdeck.json) file.' };
  }
  if (obj.version !== 1) {
    return { ok: false, error: `Unsupported deck format version: ${String(obj.version)}.` };
  }
  if (!obj.deck || typeof obj.deck !== 'object') {
    return { ok: false, error: 'Missing deck metadata.' };
  }
  const deckObj = obj.deck as Record<string, unknown>;
  if (typeof deckObj.title !== 'string') {
    return { ok: false, error: 'Missing deck title.' };
  }
  if (!Array.isArray(obj.slides) || obj.slides.length === 0) {
    return { ok: false, error: 'Deck contains no slides.' };
  }

  for (let i = 0; i < obj.slides.length; i++) {
    const s = obj.slides[i] as Record<string, unknown> | null;
    if (!s || typeof s !== 'object') {
      return { ok: false, error: `Slide #${i + 1} is malformed.` };
    }
    const doc = s.document as Record<string, unknown> | null;
    if (!doc || typeof doc !== 'object') {
      return { ok: false, error: `Slide #${i + 1} is missing its document.` };
    }
    if (!isSafeImageDataUrl(doc.baseDataUrl)) {
      return { ok: false, error: `Slide #${i + 1} has an invalid or unsafe base image URL.` };
    }
    if (
      typeof doc.width !== 'number' ||
      !Number.isFinite(doc.width) ||
      doc.width <= 0 ||
      typeof doc.height !== 'number' ||
      !Number.isFinite(doc.height) ||
      doc.height <= 0
    ) {
      return { ok: false, error: `Slide #${i + 1} has invalid image dimensions.` };
    }
    if (!Array.isArray(doc.annotations)) {
      return { ok: false, error: `Slide #${i + 1} has invalid annotations list.` };
    }
    if (doc.compare !== undefined && doc.compare !== null) {
      const cmp = doc.compare as Record<string, unknown>;
      if (!isSafeImageDataUrl(cmp.beforeDataUrl)) {
        return {
          ok: false,
          error: `Slide #${i + 1} has an invalid Before/After compare image URL.`,
        };
      }
    }
  }

  return { ok: true, data: raw as SnapDeckPackageFile };
}

export async function importSnapDeckPackage(
  pkg: SnapDeckPackageFile,
  onProgress?: (progress: DeckExportProgress) => void
): Promise<{ meta: SnapDeckMeta; slides: SnapSlideMeta[]; deckList: SnapDeckMeta[] }> {
  const now = Date.now();
  const deckId = generateUUID();
  const importedSlides: SnapSlideMeta[] = [];

  for (let i = 0; i < pkg.slides.length; i++) {
    const src = pkg.slides[i];
    onProgress?.({
      current: i + 1,
      total: pkg.slides.length,
      stage: `Importing slide ${i + 1} / ${pkg.slides.length}…`,
    });

    const slideId = generateUUID();
    const doc = src.document;
    await saveSlideDocument(slideId, doc);

    let thumb = doc.baseDataUrl;
    try {
      const baseImg = await loadImageElement(doc.baseDataUrl);
      const beforeImg = doc.compare?.beforeDataUrl
        ? await loadImageElement(doc.compare.beforeDataUrl).catch(() => null)
        : null;
      const canvas = renderSlideToExportCanvas(doc, baseImg, new Map(), beforeImg);
      thumb = createThumbnailDataUrl(canvas, 240);
    } catch {
      // Fallback to baseDataUrl in headless environments
    }

    importedSlides.push({
      id: slideId,
      title: src.title?.trim() || `Slide ${i + 1}`,
      note: src.note,
      width: doc.width,
      height: doc.height,
      annotationCount: doc.annotations.length,
      hasCompare: Boolean(doc.compare),
      thumbnailDataUrl: thumb,
      updatedAt: now,
    });

    if (i < pkg.slides.length - 1) {
      await yieldToMain();
    }
  }

  const meta: SnapDeckMeta = {
    id: deckId,
    title: pkg.deck.title.trim() || DEFAULT_DECK_TITLE,
    description: pkg.deck.description,
    createdAt: now,
    updatedAt: now,
    slideCount: importedSlides.length,
    coverThumbnailDataUrl: importedSlides[0]?.thumbnailDataUrl ?? '',
    slideOrder: importedSlides.map((s) => s.id),
  };

  await saveDeckSlides(deckId, importedSlides);
  const deckList = await saveDeckMeta(meta);
  return { meta, slides: importedSlides, deckList };
}
