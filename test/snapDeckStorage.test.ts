import { describe, it, expect, beforeEach } from 'vitest';
import {
  AnnotatorDocument,
  DEFAULT_FRAME_CONFIG,
  DEFAULT_SPOTLIGHT_CONFIG,
} from '../types/screenshotAnnotator';
import { SnapDeckMeta, SnapSlideMeta } from '../types/snapDeck';
import {
  deleteDeckCascade,
  duplicateDeckCascade,
  loadDeckIndex,
  loadDeckSlides,
  loadSlideDocument,
  reorderSlideArray,
  sanitizeFileName,
  saveDeckMeta,
  saveDeckSlides,
  saveSlideDocument,
  sortFilePathsNaturally,
} from '../utils/snapDeckStorage';
import { db } from '../utils/db';

function makeSlideDoc(tag: string): AnnotatorDocument {
  return {
    baseDataUrl: `data:image/png;base64,iVBORw0KGgo=${tag}`,
    width: 1280,
    height: 720,
    annotations: [],
    cutouts: [],
    cropRect: null,
    frameConfig: { ...DEFAULT_FRAME_CONFIG },
    spotlightConfig: { ...DEFAULT_SPOTLIGHT_CONFIG },
    nextStepNumber: 1,
  };
}

function makeSlideMeta(id: string, title: string): SnapSlideMeta {
  return {
    id,
    title,
    width: 1280,
    height: 720,
    annotationCount: 0,
    thumbnailDataUrl: 'data:image/jpeg;base64,thumb',
    updatedAt: Date.now(),
  };
}

describe('snapDeckStorage', () => {
  beforeEach(async () => {
    await db.appState.clear();
  });

  it('sorts file paths naturally by numeric filename order', () => {
    const unsorted = [
      'C:\\caps\\slide_10.png',
      'C:\\caps\\slide_2.png',
      'C:\\caps\\slide_1.png',
      'C:\\caps\\slide_12.png',
    ];
    expect(sortFilePathsNaturally(unsorted)).toEqual([
      'C:\\caps\\slide_1.png',
      'C:\\caps\\slide_2.png',
      'C:\\caps\\slide_10.png',
      'C:\\caps\\slide_12.png',
    ]);
  });

  it('sanitizes unsafe filename characters cleanly', () => {
    expect(sanitizeFileName('SDB: Bug / #1 * <Fix>?')).toBe('SDB_Bug_#1_Fix');
    expect(sanitizeFileName('   ...   ', 'fallback')).toBe('fallback');
  });

  it('reorders slide arrays purely without mutating originals', () => {
    const list = [
      makeSlideMeta('s1', 'One'),
      makeSlideMeta('s2', 'Two'),
      makeSlideMeta('s3', 'Three'),
    ];
    const reordered = reorderSlideArray(list, 2, 0);
    expect(reordered.map((s) => s.id)).toEqual(['s3', 's1', 's2']);
    expect(list.map((s) => s.id)).toEqual(['s1', 's2', 's3']);
    // Out-of-bounds is a no-op
    expect(reorderSlideArray(list, -1, 2)).toBe(list);
  });

  it('persists normalized 3-tier deck data and cleans up all orphan slide docs on cascade delete', async () => {
    const s1 = makeSlideMeta('s1', 'Step 1');
    const s2 = makeSlideMeta('s2', 'Step 2');
    await saveSlideDocument('s1', makeSlideDoc('A'));
    await saveSlideDocument('s2', makeSlideDoc('B'));
    await saveDeckSlides('deck-1', [s1, s2]);

    const meta: SnapDeckMeta = {
      id: 'deck-1',
      title: 'Tizen Crash Walkthrough',
      createdAt: 1000,
      updatedAt: 2000,
      slideCount: 2,
      coverThumbnailDataUrl: s1.thumbnailDataUrl,
      slideOrder: ['s1', 's2'],
    };
    await saveDeckMeta(meta);

    const loadedIndex = await loadDeckIndex();
    expect(loadedIndex).toHaveLength(1);
    expect(loadedIndex[0].title).toBe('Tizen Crash Walkthrough');

    const loadedSlides = await loadDeckSlides('deck-1');
    expect(loadedSlides.map((s) => s.id)).toEqual(['s1', 's2']);
    expect((await loadSlideDocument('s1'))?.baseDataUrl).toContain('A');
    expect((await loadSlideDocument('s2'))?.baseDataUrl).toContain('B');

    // Cascade delete must leave 0 orphan slide docs
    const remaining = await deleteDeckCascade('deck-1');
    expect(remaining).toHaveLength(0);
    expect(await loadDeckSlides('deck-1')).toHaveLength(0);
    expect(await loadSlideDocument('s1')).toBeNull();
    expect(await loadSlideDocument('s2')).toBeNull();
  });

  it('duplicates a deck with fresh UUIDs for deck and all slides', async () => {
    const s1 = makeSlideMeta('orig-s1', 'Intro');
    await saveSlideDocument('orig-s1', makeSlideDoc('INTRO'));
    await saveDeckSlides('orig-deck', [s1]);
    await saveDeckMeta({
      id: 'orig-deck',
      title: 'Demo Deck',
      createdAt: 1000,
      updatedAt: 1000,
      slideCount: 1,
      coverThumbnailDataUrl: s1.thumbnailDataUrl,
      slideOrder: ['orig-s1'],
    });

    const dup = await duplicateDeckCascade('orig-deck');
    expect(dup).not.toBeNull();
    expect(dup!.meta.id).not.toBe('orig-deck');
    expect(dup!.meta.title).toBe('Demo Deck (Copy)');
    expect(dup!.slides).toHaveLength(1);
    expect(dup!.slides[0].id).not.toBe('orig-s1');

    const copiedDoc = await loadSlideDocument(dup!.slides[0].id);
    expect(copiedDoc?.baseDataUrl).toContain('INTRO');
  });
});
