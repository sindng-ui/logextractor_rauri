import { AnnotatorDocument } from '../types/screenshotAnnotator';
import { SnapDeckMeta, SnapSlideMeta } from '../types/snapDeck';
import { deleteStoredValue, getStoredValue, setStoredValue } from './db';
import { generateUUID } from './uuid';

export const DECKS_INDEX_KEY = 'snap_studio_decks_index';
export const MAX_SLIDE_DOC_BYTES = 16 * 1024 * 1024; // 16MB safety cap per slide (supports Before+After compare)

export const deckSlidesKey = (deckId: string) => `snap_studio_deck_slides_${deckId}`;
export const slideDocKey = (slideId: string) => `snap_studio_slide_doc_${slideId}`;

const NATURAL_COLLATOR = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: 'base',
});

export function sortFilePathsNaturally(paths: string[]): string[] {
  return [...paths].sort((a, b) => {
    const nameA = a.split(/[\\/]/).pop() ?? a;
    const nameB = b.split(/[\\/]/).pop() ?? b;
    const cmp = NATURAL_COLLATOR.compare(nameA, nameB);
    return cmp !== 0 ? cmp : NATURAL_COLLATOR.compare(a, b);
  });
}

export function sanitizeFileName(name: string, fallback = 'slide'): string {
  const cleaned = name
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[._]+|[._]+$/g, '')
    .slice(0, 80);
  return cleaned || fallback;
}

export function estimateSlideDocumentBytes(doc: AnnotatorDocument): number {
  let bytes = doc.baseDataUrl.length;
  if (doc.compare?.beforeDataUrl) {
    bytes += doc.compare.beforeDataUrl.length;
  }
  for (const ann of doc.annotations) {
    if (ann.type === 'overlayImage') {
      bytes += ann.dataUrl.length;
    } else {
      bytes += 160;
    }
  }
  return bytes;
}

export function reorderSlideArray(
  slides: SnapSlideMeta[],
  fromIndex: number,
  toIndex: number
): SnapSlideMeta[] {
  if (
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= slides.length ||
    toIndex >= slides.length
  ) {
    return slides;
  }
  const next = [...slides];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

export async function loadDeckIndex(): Promise<SnapDeckMeta[]> {
  const stored = await getStoredValue(DECKS_INDEX_KEY, []);
  if (!Array.isArray(stored)) return [];
  return stored
    .filter((d: any) => d && typeof d.id === 'string' && typeof d.title === 'string')
    .sort((a: SnapDeckMeta, b: SnapDeckMeta) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

export async function saveDeckMeta(meta: SnapDeckMeta): Promise<SnapDeckMeta[]> {
  const existing = await loadDeckIndex();
  const filtered = existing.filter((d) => d.id !== meta.id);
  const next = [meta, ...filtered].sort((a, b) => b.updatedAt - a.updatedAt);
  await setStoredValue(DECKS_INDEX_KEY, next);
  return next;
}

export async function loadDeckSlides(deckId: string): Promise<SnapSlideMeta[]> {
  const stored = await getStoredValue(deckSlidesKey(deckId), []);
  if (!Array.isArray(stored)) return [];
  return stored.filter((s: any) => s && typeof s.id === 'string');
}

export async function saveDeckSlides(deckId: string, slides: SnapSlideMeta[]): Promise<void> {
  await setStoredValue(deckSlidesKey(deckId), slides);
}

export async function loadSlideDocument(slideId: string): Promise<AnnotatorDocument | null> {
  const doc = await getStoredValue(slideDocKey(slideId), null);
  if (!doc || typeof doc.baseDataUrl !== 'string') return null;
  return doc as AnnotatorDocument;
}

export async function saveSlideDocument(
  slideId: string,
  doc: AnnotatorDocument
): Promise<boolean> {
  const byteSize = estimateSlideDocumentBytes(doc);
  if (byteSize > MAX_SLIDE_DOC_BYTES) {
    console.warn(`[SnapDeck] Slide ${slideId} exceeds ${MAX_SLIDE_DOC_BYTES}B cap (${byteSize}B)`);
    return false;
  }
  await setStoredValue(slideDocKey(slideId), doc);
  return true;
}

export async function deleteSlideDocument(slideId: string): Promise<void> {
  await deleteStoredValue(slideDocKey(slideId));
}

export async function deleteDeckCascade(deckId: string): Promise<SnapDeckMeta[]> {
  const existing = await loadDeckIndex();
  const target = existing.find((d) => d.id === deckId);
  const storedSlides = await loadDeckSlides(deckId);

  const slideIdsToDelete = new Set<string>();
  if (target?.slideOrder) {
    for (const sid of target.slideOrder) slideIdsToDelete.add(sid);
  }
  for (const s of storedSlides) {
    slideIdsToDelete.add(s.id);
  }

  for (const sid of slideIdsToDelete) {
    await deleteStoredValue(slideDocKey(sid));
  }
  await deleteStoredValue(deckSlidesKey(deckId));

  const next = existing.filter((d) => d.id !== deckId);
  await setStoredValue(DECKS_INDEX_KEY, next);
  return next;
}

export async function duplicateDeckCascade(
  deckId: string,
  newTitle?: string
): Promise<{ meta: SnapDeckMeta; slides: SnapSlideMeta[]; deckList: SnapDeckMeta[] } | null> {
  const existing = await loadDeckIndex();
  const source = existing.find((d) => d.id === deckId);
  if (!source) return null;

  const sourceSlides = await loadDeckSlides(deckId);
  const now = Date.now();
  const nextDeckId = generateUUID();
  const nextSlides: SnapSlideMeta[] = [];

  for (const slide of sourceSlides) {
    const newSlideId = generateUUID();
    const doc = await loadSlideDocument(slide.id);
    if (doc) {
      await saveSlideDocument(newSlideId, {
        ...doc,
        annotations: doc.annotations.map((a) => ({ ...a })),
        cutouts: doc.cutouts.map((c) => ({ ...c })),
        cropRect: doc.cropRect ? { ...doc.cropRect } : null,
        frameConfig: { ...doc.frameConfig },
        spotlightConfig: { ...doc.spotlightConfig },
        compare: doc.compare ? { ...doc.compare } : undefined,
      });
    }
    nextSlides.push({
      ...slide,
      id: newSlideId,
      updatedAt: now,
    });
  }

  const nextMeta: SnapDeckMeta = {
    ...source,
    id: nextDeckId,
    title: newTitle?.trim() || `${source.title} (Copy)`,
    createdAt: now,
    updatedAt: now,
    slideCount: nextSlides.length,
    coverThumbnailDataUrl: nextSlides[0]?.thumbnailDataUrl ?? source.coverThumbnailDataUrl,
    slideOrder: nextSlides.map((s) => s.id),
  };

  await saveDeckSlides(nextDeckId, nextSlides);
  const deckList = await saveDeckMeta(nextMeta);
  return { meta: nextMeta, slides: nextSlides, deckList };
}
