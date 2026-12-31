import { useCallback } from 'react';
import {
  AnnotatorDocument,
  FrameConfig,
  SpotlightConfig,
} from '../../../types/screenshotAnnotator';
import {
  DEFAULT_DECK_TITLE,
  IncomingSnapImage,
  SnapDeckMeta,
  SnapSlideMeta,
} from '../../../types/snapDeck';
import {
  deleteSlideDocument,
  loadSlideDocument,
  reorderSlideArray,
  saveSlideDocument,
} from '../../../utils/snapDeckStorage';
import { loadAnnotatorHistoryDocument } from '../../../utils/annotatorHistoryStorage';
import { snapSlideCache } from '../../../utils/snapSlideCache';
import { buildThumbnailFromDoc, yieldFrame } from '../../../utils/snapSlideThumbnail';
import { generateUUID } from '../../../utils/uuid';
import { createEmptyDocument } from './useAnnotatorState';

interface UseSnapDeckSlideOpsParams {
  activeDeckRef: React.MutableRefObject<SnapDeckMeta | null>;
  slidesRef: React.MutableRefObject<SnapSlideMeta[]>;
  activeSlideIdRef: React.MutableRefObject<string | null>;
  docRef: React.MutableRefObject<AnnotatorDocument | null>;
  lastPersistedDocRef: React.MutableRefObject<AnnotatorDocument | null>;
  replaceKeepAnnotations: boolean;
  savedFrameConfig: FrameConfig;
  savedSpotlightConfig: SpotlightConfig;
  setSlides: React.Dispatch<React.SetStateAction<SnapSlideMeta[]>>;
  setActiveSlideId: React.Dispatch<React.SetStateAction<string | null>>;
  setPendingReplaceSlideId: React.Dispatch<React.SetStateAction<string | null>>;
  setIsBusy: React.Dispatch<React.SetStateAction<boolean>>;
  ensureDeckReady: (fallbackTitle?: string) => Promise<SnapDeckMeta>;
  flushActiveSlide: () => Promise<void>;
  persistDeckMetadata: (deck: SnapDeckMeta, nextSlides: SnapSlideMeta[]) => Promise<SnapDeckMeta>;
  selectSlide: (slideId: string) => Promise<boolean>;
  loadExternalDocument: (
    doc: AnnotatorDocument,
    id: string,
    title: string,
    opts?: { suppressHistory?: boolean }
  ) => void;
  replaceBaseImageWithMode: (
    dataUrl: string,
    width: number,
    height: number,
    keepAnnotations: boolean
  ) => void;
  clearDocument: () => void;
  addToast: (msg: string, type?: 'success' | 'error' | 'info' | 'warning') => void;
}

export function useSnapDeckSlideOps({
  activeDeckRef,
  slidesRef,
  activeSlideIdRef,
  docRef,
  lastPersistedDocRef,
  replaceKeepAnnotations,
  savedFrameConfig,
  savedSpotlightConfig,
  setSlides,
  setActiveSlideId,
  setPendingReplaceSlideId,
  setIsBusy,
  ensureDeckReady,
  flushActiveSlide,
  persistDeckMetadata,
  selectSlide,
  loadExternalDocument,
  replaceBaseImageWithMode,
  clearDocument,
  addToast,
}: UseSnapDeckSlideOpsParams) {
  const appendSlideFromImage = useCallback(
    async (
      image: IncomingSnapImage,
      opts?: { insertAfterActive?: boolean; silent?: boolean }
    ) => {
      const deck = await ensureDeckReady();
      const newSlideId = generateUUID();
      const newDoc = createEmptyDocument(
        image.dataUrl,
        image.width,
        image.height,
        savedFrameConfig,
        savedSpotlightConfig
      );
      const saved = await saveSlideDocument(newSlideId, newDoc);
      if (!saved) {
        addToast('Slide image exceeds 16MB safety cap', 'warning');
        return null;
      }

      const thumb = await buildThumbnailFromDoc(newDoc);
      const nextNum = slidesRef.current.length + 1;
      const slideMeta: SnapSlideMeta = {
        id: newSlideId,
        title: image.title?.trim() || `Slide ${nextNum}`,
        width: image.width,
        height: image.height,
        annotationCount: 0,
        hasCompare: false,
        thumbnailDataUrl: thumb,
        updatedAt: Date.now(),
      };
      snapSlideCache.putDoc(newSlideId, newDoc);

      const curSlides = slidesRef.current;
      let insertIdx = curSlides.length;
      if (opts?.insertAfterActive !== false && activeSlideIdRef.current) {
        const curIdx = curSlides.findIndex((s) => s.id === activeSlideIdRef.current);
        if (curIdx >= 0) insertIdx = curIdx + 1;
      }

      const nextSlides = [
        ...curSlides.slice(0, insertIdx),
        slideMeta,
        ...curSlides.slice(insertIdx),
      ];
      slidesRef.current = nextSlides;
      activeSlideIdRef.current = newSlideId;
      docRef.current = newDoc;
      lastPersistedDocRef.current = newDoc;
      setSlides(nextSlides);
      setActiveSlideId(newSlideId);
      loadExternalDocument(newDoc, newSlideId, slideMeta.title, { suppressHistory: true });
      await persistDeckMetadata(deck, nextSlides);
      snapSlideCache.prefetchAdjacent(nextSlides.map((s) => s.id), insertIdx);

      if (!opts?.silent) addToast(`Slide #${insertIdx + 1} added`, 'success');
      return slideMeta;
    },
    [
      ensureDeckReady,
      savedFrameConfig,
      savedSpotlightConfig,
      slidesRef,
      activeSlideIdRef,
      setSlides,
      setActiveSlideId,
      loadExternalDocument,
      persistDeckMetadata,
      addToast,
    ]
  );

  const appendSlidesBulk = useCallback(
    async (images: IncomingSnapImage[]) => {
      if (images.length === 0) return;
      setIsBusy(true);
      try {
        const deck = await ensureDeckReady(images[0].title || DEFAULT_DECK_TITLE);
        const appended: SnapSlideMeta[] = [];
        let lastDoc: AnnotatorDocument | null = null;
        let lastMeta: SnapSlideMeta | null = null;

        for (let i = 0; i < images.length; i++) {
          const img = images[i];
          const slideId = generateUUID();
          const slideDoc = createEmptyDocument(
            img.dataUrl,
            img.width,
            img.height,
            savedFrameConfig,
            savedSpotlightConfig
          );
          if (!(await saveSlideDocument(slideId, slideDoc))) continue;

          const thumb = await buildThumbnailFromDoc(slideDoc);
          const meta: SnapSlideMeta = {
            id: slideId,
            title: img.title?.trim() || `Slide ${slidesRef.current.length + appended.length + 1}`,
            width: img.width,
            height: img.height,
            annotationCount: 0,
            hasCompare: false,
            thumbnailDataUrl: thumb,
            updatedAt: Date.now(),
          };
          appended.push(meta);
          lastDoc = slideDoc;
          lastMeta = meta;
          if (i < images.length - 1) await yieldFrame();
        }

        if (appended.length > 0 && lastDoc && lastMeta) {
          const nextSlides = [...slidesRef.current, ...appended];
          slidesRef.current = nextSlides;
          activeSlideIdRef.current = lastMeta.id;
          docRef.current = lastDoc;
          lastPersistedDocRef.current = lastDoc;
          snapSlideCache.putDoc(lastMeta.id, lastDoc);
          setSlides(nextSlides);
          setActiveSlideId(lastMeta.id);
          loadExternalDocument(lastDoc, lastMeta.id, lastMeta.title, { suppressHistory: true });
          await persistDeckMetadata(deck, nextSlides);
          addToast(`Added ${appended.length} slides to deck`, 'success');
        }
      } finally {
        setIsBusy(false);
      }
    },
    [
      setIsBusy,
      ensureDeckReady,
      savedFrameConfig,
      savedSpotlightConfig,
      slidesRef,
      activeSlideIdRef,
      setSlides,
      setActiveSlideId,
      loadExternalDocument,
      persistDeckMetadata,
      addToast,
    ]
  );

  const replaceSlideFromImage = useCallback(
    async (slideId: string, image: IncomingSnapImage, keepAnnotationsOverride?: boolean) => {
      const deck = activeDeckRef.current;
      if (!deck) return;
      const keep = keepAnnotationsOverride ?? replaceKeepAnnotations;
      setPendingReplaceSlideId(null);

      if (slideId === activeSlideIdRef.current && docRef.current) {
        snapSlideCache.invalidate(slideId);
        replaceBaseImageWithMode(image.dataUrl, image.width, image.height, keep);
        addToast(
          keep
            ? 'Replaced slide background (annotations kept · Ctrl+Z to undo)'
            : 'Replaced slide capture (Ctrl+Z to undo)',
          'info'
        );
        return;
      }

      const existingDoc = await loadSlideDocument(slideId);
      if (!existingDoc) return;
      const nextDoc: AnnotatorDocument = {
        ...existingDoc,
        baseDataUrl: image.dataUrl,
        width: image.width,
        height: image.height,
        annotations: keep ? existingDoc.annotations : [],
        cutouts: [],
        cropRect: null,
        nextStepNumber: keep ? existingDoc.nextStepNumber : 1,
      };
      snapSlideCache.invalidate(slideId);
      await saveSlideDocument(slideId, nextDoc);
      snapSlideCache.putDoc(slideId, nextDoc);

      const thumb = await buildThumbnailFromDoc(nextDoc);
      const nextSlides = slidesRef.current.map((s) =>
        s.id === slideId
          ? {
              ...s,
              width: image.width,
              height: image.height,
              annotationCount: nextDoc.annotations.length,
              thumbnailDataUrl: thumb,
              updatedAt: Date.now(),
            }
          : s
      );
      slidesRef.current = nextSlides;
      setSlides(nextSlides);
      await persistDeckMetadata(deck, nextSlides);
      addToast('Replaced target slide capture', 'success');
    },
    [
      activeDeckRef,
      activeSlideIdRef,
      docRef,
      slidesRef,
      replaceKeepAnnotations,
      setPendingReplaceSlideId,
      replaceBaseImageWithMode,
      setSlides,
      persistDeckMetadata,
      addToast,
    ]
  );

  const reorderSlides = useCallback(
    async (activeId: string, overId: string) => {
      const deck = activeDeckRef.current;
      if (!deck || activeId === overId) return;
      const cur = slidesRef.current;
      const fromIdx = cur.findIndex((s) => s.id === activeId);
      const toIdx = cur.findIndex((s) => s.id === overId);
      if (fromIdx < 0 || toIdx < 0) return;

      const nextSlides = reorderSlideArray(cur, fromIdx, toIdx);
      slidesRef.current = nextSlides;
      setSlides(nextSlides);
      await persistDeckMetadata(deck, nextSlides);
    },
    [activeDeckRef, slidesRef, setSlides, persistDeckMetadata]
  );

  const moveSlideByOffset = useCallback(
    async (slideId: string, delta: -1 | 1) => {
      const deck = activeDeckRef.current;
      if (!deck) return;
      const cur = slidesRef.current;
      const fromIdx = cur.findIndex((s) => s.id === slideId);
      const toIdx = fromIdx + delta;
      if (fromIdx < 0 || toIdx < 0 || toIdx >= cur.length) return;

      const nextSlides = reorderSlideArray(cur, fromIdx, toIdx);
      slidesRef.current = nextSlides;
      setSlides(nextSlides);
      await persistDeckMetadata(deck, nextSlides);
    },
    [activeDeckRef, slidesRef, setSlides, persistDeckMetadata]
  );

  const navigateSlideByOffset = useCallback(
    async (delta: -1 | 1) => {
      const cur = slidesRef.current;
      if (cur.length === 0 || !activeSlideIdRef.current) return;
      const idx = cur.findIndex((s) => s.id === activeSlideIdRef.current);
      const targetIdx = idx + delta;
      if (targetIdx >= 0 && targetIdx < cur.length) {
        await selectSlide(cur[targetIdx].id);
      }
    },
    [slidesRef, activeSlideIdRef, selectSlide]
  );

  const duplicateSlide = useCallback(
    async (slideId: string) => {
      const deck = activeDeckRef.current;
      if (!deck) return;
      if (slideId === activeSlideIdRef.current) await flushActiveSlide();
      const sourceIdx = slidesRef.current.findIndex((s) => s.id === slideId);
      if (sourceIdx < 0) return;
      const sourceMeta = slidesRef.current[sourceIdx];
      const sourceDoc = await snapSlideCache.getOrLoadDoc(slideId);
      if (!sourceDoc) return;

      const clonedDoc: AnnotatorDocument = {
        ...sourceDoc,
        annotations: sourceDoc.annotations.map((a) => ({ ...a })),
        cutouts: sourceDoc.cutouts.map((c) => ({ ...c })),
        cropRect: sourceDoc.cropRect ? { ...sourceDoc.cropRect } : null,
        frameConfig: { ...sourceDoc.frameConfig },
        spotlightConfig: { ...sourceDoc.spotlightConfig },
        compare: sourceDoc.compare ? { ...sourceDoc.compare } : undefined,
      };
      const newId = generateUUID();
      await saveSlideDocument(newId, clonedDoc);
      snapSlideCache.putDoc(newId, clonedDoc);

      const newMeta: SnapSlideMeta = {
        ...sourceMeta,
        id: newId,
        title: `${sourceMeta.title} (Copy)`,
        updatedAt: Date.now(),
      };
      const nextSlides = [
        ...slidesRef.current.slice(0, sourceIdx + 1),
        newMeta,
        ...slidesRef.current.slice(sourceIdx + 1),
      ];
      slidesRef.current = nextSlides;
      activeSlideIdRef.current = newId;
      docRef.current = clonedDoc;
      lastPersistedDocRef.current = clonedDoc;
      setSlides(nextSlides);
      setActiveSlideId(newId);
      loadExternalDocument(clonedDoc, newId, newMeta.title, { suppressHistory: true });
      await persistDeckMetadata(deck, nextSlides);
      addToast(`Duplicated slide #${sourceIdx + 1} for step-by-step buildup`, 'success');
    },
    [
      activeDeckRef,
      activeSlideIdRef,
      slidesRef,
      flushActiveSlide,
      setSlides,
      setActiveSlideId,
      loadExternalDocument,
      persistDeckMetadata,
      addToast,
    ]
  );

  const deleteSlide = useCallback(
    async (slideId: string) => {
      const deck = activeDeckRef.current;
      if (!deck) return;
      const cur = slidesRef.current;
      const idx = cur.findIndex((s) => s.id === slideId);
      if (idx < 0) return;

      const nextSlides = cur.filter((s) => s.id !== slideId);
      slidesRef.current = nextSlides;
      setSlides(nextSlides);
      snapSlideCache.invalidate(slideId);
      await deleteSlideDocument(slideId);

      if (activeSlideIdRef.current === slideId) {
        if (nextSlides.length === 0) {
          activeSlideIdRef.current = null;
          docRef.current = null;
          lastPersistedDocRef.current = null;
          setActiveSlideId(null);
          clearDocument();
        } else {
          const fallback = nextSlides[Math.min(idx, nextSlides.length - 1)];
          const loaded = await snapSlideCache.getOrLoadDoc(fallback.id);
          activeSlideIdRef.current = fallback.id;
          docRef.current = loaded;
          lastPersistedDocRef.current = loaded;
          setActiveSlideId(fallback.id);
          if (loaded) {
            loadExternalDocument(loaded, fallback.id, fallback.title, { suppressHistory: true });
          }
        }
      }
      await persistDeckMetadata(deck, nextSlides);
    },
    [activeDeckRef, slidesRef, activeSlideIdRef, setSlides, setActiveSlideId, clearDocument, loadExternalDocument, persistDeckMetadata]
  );

  const renameSlide = useCallback(
    async (slideId: string, newTitle: string) => {
      const deck = activeDeckRef.current;
      if (!deck) return;
      const trimmed = newTitle.trim();
      const nextSlides = slidesRef.current.map((s) =>
        s.id === slideId ? { ...s, title: trimmed || s.title, updatedAt: Date.now() } : s
      );
      slidesRef.current = nextSlides;
      setSlides(nextSlides);
      await persistDeckMetadata(deck, nextSlides);
    },
    [activeDeckRef, slidesRef, setSlides, persistDeckMetadata]
  );

  const addHistoryItemToDeck = useCallback(
    async (historyId: string, historyTitle?: string) => {
      const loadedDoc = await loadAnnotatorHistoryDocument(historyId);
      if (!loadedDoc) {
        addToast('Failed to load history capture', 'error');
        return;
      }
      const deck = await ensureDeckReady();
      const newSlideId = generateUUID();
      await saveSlideDocument(newSlideId, loadedDoc);
      snapSlideCache.putDoc(newSlideId, loadedDoc);
      const thumb = await buildThumbnailFromDoc(loadedDoc);
      const meta: SnapSlideMeta = {
        id: newSlideId,
        title: historyTitle?.trim() || `Slide ${slidesRef.current.length + 1}`,
        width: loadedDoc.width,
        height: loadedDoc.height,
        annotationCount: loadedDoc.annotations.length,
        hasCompare: Boolean(loadedDoc.compare),
        thumbnailDataUrl: thumb,
        updatedAt: Date.now(),
      };
      const nextSlides = [...slidesRef.current, meta];
      slidesRef.current = nextSlides;
      activeSlideIdRef.current = newSlideId;
      docRef.current = loadedDoc;
      lastPersistedDocRef.current = loadedDoc;
      setSlides(nextSlides);
      setActiveSlideId(newSlideId);
      loadExternalDocument(loadedDoc, newSlideId, meta.title, { suppressHistory: true });
      await persistDeckMetadata(deck, nextSlides);
      addToast(`Added "${meta.title}" to Slide Deck`, 'success');
    },
    [ensureDeckReady, slidesRef, activeSlideIdRef, setSlides, setActiveSlideId, loadExternalDocument, persistDeckMetadata, addToast]
  );

  return {
    appendSlideFromImage,
    appendSlidesBulk,
    replaceSlideFromImage,
    reorderSlides,
    moveSlideByOffset,
    navigateSlideByOffset,
    duplicateSlide,
    deleteSlide,
    renameSlide,
    addHistoryItemToDeck,
  };
}
