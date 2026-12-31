import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AnnotatorDocument,
  FrameConfig,
  SpotlightConfig,
} from '../../../types/screenshotAnnotator';
import {
  DEFAULT_DECK_TITLE,
  SlideCompareConfig,
  SnapDeckMeta,
  SnapDeckPasteMode,
  SnapSlideMeta,
} from '../../../types/snapDeck';
import {
  deleteDeckCascade,
  duplicateDeckCascade,
  loadDeckIndex,
  loadDeckSlides,
  saveDeckMeta,
  saveDeckSlides,
  saveSlideDocument,
} from '../../../utils/snapDeckStorage';
import { snapSlideCache } from '../../../utils/snapSlideCache';
import { buildThumbnailFromDoc } from '../../../utils/snapSlideThumbnail';
import { generateUUID } from '../../../utils/uuid';
import { useSnapDeckCompare } from './useSnapDeckCompare';
import { useSnapDeckSlideOps } from './useSnapDeckSlideOps';

interface UseSnapDeckParams {
  doc: AnnotatorDocument | null;
  docTitle: string;
  baseImgRef: React.MutableRefObject<HTMLImageElement | null>;
  beforeImgRef: React.MutableRefObject<HTMLImageElement | null>;
  overlayCacheRef: React.MutableRefObject<Map<string, HTMLImageElement>>;
  savedFrameConfig: FrameConfig;
  savedSpotlightConfig: SpotlightConfig;
  loadExternalDocument: (
    doc: AnnotatorDocument,
    id: string,
    title: string,
    opts?: { suppressHistory?: boolean }
  ) => void;
  setSuppressHistory: (flag: boolean) => void;
  replaceBaseImageWithMode: (
    dataUrl: string,
    width: number,
    height: number,
    keepAnnotations: boolean
  ) => void;
  updateCompareConfig: (compare: SlideCompareConfig | undefined) => void;
  setBaseAndCompare: (
    dataUrl: string,
    width: number,
    height: number,
    compare: SlideCompareConfig | undefined,
    keepAnnotations?: boolean
  ) => void;
  clearDocument: () => void;
  addToast: (msg: string, type?: 'success' | 'error' | 'info' | 'warning') => void;
}

export function useSnapDeck({
  doc,
  docTitle,
  baseImgRef,
  beforeImgRef,
  overlayCacheRef,
  savedFrameConfig,
  savedSpotlightConfig,
  loadExternalDocument,
  setSuppressHistory,
  replaceBaseImageWithMode,
  updateCompareConfig,
  setBaseAndCompare,
  clearDocument,
  addToast,
}: UseSnapDeckParams) {
  const [isDeckMode, setIsDeckMode] = useState(false);
  const [isDeckPanelOpen, setIsDeckPanelOpen] = useState(true);
  const [deckList, setDeckList] = useState<SnapDeckMeta[]>([]);
  const [isDecksLoaded, setIsDecksLoaded] = useState(false);
  const [activeDeck, setActiveDeck] = useState<SnapDeckMeta | null>(null);
  const [slides, setSlides] = useState<SnapSlideMeta[]>([]);
  const [activeSlideId, setActiveSlideId] = useState<string | null>(null);
  const [pasteMode, setPasteMode] = useState<SnapDeckPasteMode>('append');
  const [replaceKeepAnnotations, setReplaceKeepAnnotations] = useState(false);
  const [pendingReplaceSlideId, setPendingReplaceSlideId] = useState<string | null>(null);
  const [pendingCompareSlideId, setPendingCompareSlideId] = useState<string | null>(null);
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  const isDeckModeRef = useRef(isDeckMode);
  isDeckModeRef.current = isDeckMode;
  const activeDeckRef = useRef(activeDeck);
  activeDeckRef.current = activeDeck;
  const slidesRef = useRef(slides);
  slidesRef.current = slides;
  const activeSlideIdRef = useRef(activeSlideId);
  activeSlideIdRef.current = activeSlideId;
  const docRef = useRef(doc);
  docRef.current = doc;
  const lastPersistedDocRef = useRef<AnnotatorDocument | null>(null);
  const flushTimerRef = useRef<number | null>(null);

  useEffect(() => {
    let active = true;
    loadDeckIndex().then((list) => {
      if (active) {
        setDeckList(list);
        setIsDecksLoaded(true);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    return () => {
      if (flushTimerRef.current !== null) {
        window.clearTimeout(flushTimerRef.current);
        flushTimerRef.current = null;
      }
      snapSlideCache.clear();
    };
  }, []);

  const persistDeckMetadata = useCallback(
    async (deck: SnapDeckMeta, nextSlides: SnapSlideMeta[]) => {
      const now = Date.now();
      const updatedMeta: SnapDeckMeta = {
        ...deck,
        updatedAt: now,
        slideCount: nextSlides.length,
        coverThumbnailDataUrl: nextSlides[0]?.thumbnailDataUrl ?? '',
        slideOrder: nextSlides.map((s) => s.id),
      };
      activeDeckRef.current = updatedMeta;
      setActiveDeck(updatedMeta);
      await saveDeckSlides(updatedMeta.id, nextSlides);
      const updatedIndex = await saveDeckMeta(updatedMeta);
      setDeckList(updatedIndex);
      setLastSavedAt(now);
      return updatedMeta;
    },
    []
  );

  const flushActiveSlide = useCallback(async (force = false) => {
    if (flushTimerRef.current !== null) {
      window.clearTimeout(flushTimerRef.current);
      flushTimerRef.current = null;
    }
    const deck = activeDeckRef.current;
    const slideId = activeSlideIdRef.current;
    const currentDoc = docRef.current;
    if (!isDeckModeRef.current || !deck || !slideId || !currentDoc) return;
    // Skip redundant canvas render + IndexedDB writes when slide is unmodified
    if (!force && currentDoc === lastPersistedDocRef.current) return;

    snapSlideCache.putDoc(slideId, currentDoc);
    await saveSlideDocument(slideId, currentDoc);
    lastPersistedDocRef.current = currentDoc;

    const thumb = await buildThumbnailFromDoc(
      currentDoc,
      baseImgRef.current,
      beforeImgRef.current,
      overlayCacheRef.current
    );
    const now = Date.now();
    const nextSlides = slidesRef.current.map((s) =>
      s.id === slideId
        ? {
            ...s,
            width: currentDoc.width,
            height: currentDoc.height,
            annotationCount: currentDoc.annotations.length,
            hasCompare: Boolean(currentDoc.compare),
            thumbnailDataUrl: thumb,
            updatedAt: now,
          }
        : s
    );
    slidesRef.current = nextSlides;
    setSlides(nextSlides);
    await persistDeckMetadata(deck, nextSlides);
  }, [baseImgRef, beforeImgRef, overlayCacheRef, persistDeckMetadata]);

  useEffect(() => {
    if (!isDeckMode || !activeDeck || !activeSlideId || !doc) return;
    if (doc === lastPersistedDocRef.current) return;
    if (flushTimerRef.current !== null) window.clearTimeout(flushTimerRef.current);
    flushTimerRef.current = window.setTimeout(() => {
      flushTimerRef.current = null;
      void flushActiveSlide();
    }, 450);
    return () => {
      if (flushTimerRef.current !== null) {
        window.clearTimeout(flushTimerRef.current);
        flushTimerRef.current = null;
      }
    };
  }, [isDeckMode, activeDeck?.id, activeSlideId, doc, flushActiveSlide]);

  const createEmptyDeck = useCallback(
    async (title?: string) => {
      if (isDeckModeRef.current) await flushActiveSlide();
      setSuppressHistory(true);
      clearDocument();
      snapSlideCache.clear();
      const now = Date.now();
      const deck: SnapDeckMeta = {
        id: generateUUID(),
        title: title?.trim() || DEFAULT_DECK_TITLE,
        createdAt: now,
        updatedAt: now,
        slideCount: 0,
        coverThumbnailDataUrl: '',
        slideOrder: [],
      };
      activeDeckRef.current = deck;
      slidesRef.current = [];
      activeSlideIdRef.current = null;
      docRef.current = null;
      lastPersistedDocRef.current = null;
      isDeckModeRef.current = true;
      setActiveDeck(deck);
      setSlides([]);
      setActiveSlideId(null);
      setIsDeckMode(true);
      setIsDeckPanelOpen(true);
      setPendingReplaceSlideId(null);
      setPendingCompareSlideId(null);
      await persistDeckMetadata(deck, []);
      return deck;
    },
    [flushActiveSlide, setSuppressHistory, clearDocument, persistDeckMetadata]
  );

  const promoteCurrentDocToDeck = useCallback(
    async (sourceDoc?: AnnotatorDocument | null, sourceTitle?: string) => {
      const targetDoc = sourceDoc ?? docRef.current;
      if (!targetDoc) return createEmptyDeck(sourceTitle);
      setSuppressHistory(true);
      const now = Date.now();
      const deckId = generateUUID();
      const slideId = generateUUID();
      const thumb = await buildThumbnailFromDoc(
        targetDoc,
        baseImgRef.current,
        beforeImgRef.current,
        overlayCacheRef.current
      );
      const slideMeta: SnapSlideMeta = {
        id: slideId,
        title: sourceTitle?.trim() || docTitle || 'Slide 1',
        width: targetDoc.width,
        height: targetDoc.height,
        annotationCount: targetDoc.annotations.length,
        hasCompare: Boolean(targetDoc.compare),
        thumbnailDataUrl: thumb,
        updatedAt: now,
      };
      const deck: SnapDeckMeta = {
        id: deckId,
        title: sourceTitle?.trim() || DEFAULT_DECK_TITLE,
        createdAt: now,
        updatedAt: now,
        slideCount: 1,
        coverThumbnailDataUrl: thumb,
        slideOrder: [slideId],
      };

      await saveSlideDocument(slideId, targetDoc);
      snapSlideCache.putDoc(slideId, targetDoc);
      activeDeckRef.current = deck;
      slidesRef.current = [slideMeta];
      activeSlideIdRef.current = slideId;
      isDeckModeRef.current = true;

      setActiveDeck(deck);
      setSlides([slideMeta]);
      setActiveSlideId(slideId);
      setIsDeckMode(true);
      setIsDeckPanelOpen(true);
      docRef.current = targetDoc;
      lastPersistedDocRef.current = targetDoc;
      loadExternalDocument(targetDoc, slideId, slideMeta.title, { suppressHistory: true });
      await persistDeckMetadata(deck, [slideMeta]);
      return deck;
    },
    [
      createEmptyDeck,
      setSuppressHistory,
      baseImgRef,
      beforeImgRef,
      overlayCacheRef,
      docTitle,
      loadExternalDocument,
      persistDeckMetadata,
    ]
  );

  const ensureDeckReady = useCallback(
    async (fallbackTitle?: string): Promise<SnapDeckMeta> => {
      if (isDeckModeRef.current && activeDeckRef.current) {
        await flushActiveSlide();
        return activeDeckRef.current;
      }
      if (docRef.current) {
        return promoteCurrentDocToDeck(docRef.current, docTitle);
      }
      return createEmptyDeck(fallbackTitle);
    },
    [flushActiveSlide, promoteCurrentDocToDeck, docTitle, createEmptyDeck]
  );

  const selectSlide = useCallback(
    async (slideId: string) => {
      if (slideId === activeSlideIdRef.current && docRef.current) return true;
      await flushActiveSlide();
      const targetMeta = slidesRef.current.find((s) => s.id === slideId);
      if (!targetMeta) return false;
      const loadedDoc = await snapSlideCache.getOrLoadDoc(slideId);
      if (!loadedDoc) {
        addToast('Failed to load slide data', 'error');
        return false;
      }
      activeSlideIdRef.current = slideId;
      docRef.current = loadedDoc;
      lastPersistedDocRef.current = loadedDoc;
      setActiveSlideId(slideId);
      loadExternalDocument(loadedDoc, slideId, targetMeta.title, { suppressHistory: true });
      const idx = slidesRef.current.findIndex((s) => s.id === slideId);
      snapSlideCache.prefetchAdjacent(slidesRef.current.map((s) => s.id), idx);
      return true;
    },
    [flushActiveSlide, loadExternalDocument, addToast]
  );

  const openDeck = useCallback(
    async (deckId: string, startIndex = 0): Promise<boolean> => {
      if (isDeckModeRef.current) await flushActiveSlide();
      const index = await loadDeckIndex();
      setDeckList(index);
      const targetDeck = index.find((d) => d.id === deckId);
      if (!targetDeck) return false;

      const loadedSlides = await loadDeckSlides(deckId);
      snapSlideCache.clear();
      setSuppressHistory(true);
      activeDeckRef.current = targetDeck;
      slidesRef.current = loadedSlides;
      isDeckModeRef.current = true;
      setActiveDeck(targetDeck);
      setSlides(loadedSlides);
      setIsDeckMode(true);
      setIsDeckPanelOpen(true);
      setPendingReplaceSlideId(null);
      setPendingCompareSlideId(null);

      if (loadedSlides.length === 0) {
        activeSlideIdRef.current = null;
        docRef.current = null;
        lastPersistedDocRef.current = null;
        setActiveSlideId(null);
        clearDocument();
        return true;
      }
      const clampedIdx = Math.max(0, Math.min(loadedSlides.length - 1, startIndex));
      const initialSlide = loadedSlides[clampedIdx];
      const slideDoc = await snapSlideCache.getOrLoadDoc(initialSlide.id);
      if (!slideDoc) {
        docRef.current = null;
        lastPersistedDocRef.current = null;
        clearDocument();
        return false;
      }
      activeSlideIdRef.current = initialSlide.id;
      docRef.current = slideDoc;
      lastPersistedDocRef.current = slideDoc;
      setActiveSlideId(initialSlide.id);
      loadExternalDocument(slideDoc, initialSlide.id, initialSlide.title, { suppressHistory: true });
      snapSlideCache.prefetchAdjacent(loadedSlides.map((s) => s.id), clampedIdx);
      return true;
    },
    [flushActiveSlide, setSuppressHistory, clearDocument, loadExternalDocument]
  );

  const closeDeckMode = useCallback(async () => {
    await flushActiveSlide();
    snapSlideCache.clear();
    isDeckModeRef.current = false;
    activeDeckRef.current = null;
    slidesRef.current = [];
    activeSlideIdRef.current = null;
    docRef.current = null;
    lastPersistedDocRef.current = null;
    setIsDeckMode(false);
    setActiveDeck(null);
    setSlides([]);
    setActiveSlideId(null);
    setPendingReplaceSlideId(null);
    setPendingCompareSlideId(null);
    setSuppressHistory(false);
  }, [flushActiveSlide, setSuppressHistory]);

  const renameDeck = useCallback(
    async (newTitle: string) => {
      const deck = activeDeckRef.current;
      if (!deck) return;
      await persistDeckMetadata(
        { ...deck, title: newTitle.trim() || DEFAULT_DECK_TITLE },
        slidesRef.current
      );
    },
    [persistDeckMetadata]
  );

  const saveDeckNow = useCallback(async () => {
    const deck = activeDeckRef.current;
    if (!deck) return;
    await flushActiveSlide();
    await persistDeckMetadata(deck, slidesRef.current);
    addToast(`Saved "${deck.title}" (${slidesRef.current.length} slides)`, 'success');
  }, [flushActiveSlide, persistDeckMetadata, addToast]);

  const deleteSavedDeck = useCallback(
    async (deckId: string) => {
      const nextList = await deleteDeckCascade(deckId);
      setDeckList(nextList);
      if (activeDeckRef.current?.id === deckId) {
        snapSlideCache.clear();
        isDeckModeRef.current = false;
        activeDeckRef.current = null;
        slidesRef.current = [];
        activeSlideIdRef.current = null;
        docRef.current = null;
        lastPersistedDocRef.current = null;
        setIsDeckMode(false);
        setActiveDeck(null);
        setSlides([]);
        setActiveSlideId(null);
        setSuppressHistory(false);
        clearDocument();
      }
      addToast('Deleted presentation deck', 'info');
    },
    [setSuppressHistory, clearDocument, addToast]
  );

  const duplicateSavedDeck = useCallback(
    async (deckId: string) => {
      const res = await duplicateDeckCascade(deckId);
      if (res) {
        setDeckList(res.deckList);
        addToast(`Duplicated deck "${res.meta.title}"`, 'success');
      }
    },
    [addToast]
  );

  const refreshDeckIndex = useCallback(async () => {
    const list = await loadDeckIndex();
    setDeckList(list);
    return list;
  }, []);

  const slideOps = useSnapDeckSlideOps({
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
  });

  const compareOps = useSnapDeckCompare({
    activeDeckRef,
    slidesRef,
    activeSlideIdRef,
    docRef,
    setSlides,
    setPendingCompareSlideId,
    flushActiveSlide,
    persistDeckMetadata,
    updateCompareConfig,
    setBaseAndCompare,
    addToast,
  });

  return {
    isDeckMode,
    isDeckPanelOpen,
    setIsDeckPanelOpen,
    deckList,
    isDecksLoaded,
    activeDeck,
    slides,
    activeSlideId,
    pasteMode,
    setPasteMode,
    replaceKeepAnnotations,
    setReplaceKeepAnnotations,
    pendingReplaceSlideId,
    setPendingReplaceSlideId,
    pendingCompareSlideId,
    setPendingCompareSlideId,
    lastSavedAt,
    isBusy,
    flushActiveSlide,
    createEmptyDeck,
    promoteCurrentDocToDeck,
    openDeck,
    closeDeckMode,
    selectSlide,
    renameDeck,
    saveDeckNow,
    deleteSavedDeck,
    duplicateSavedDeck,
    refreshDeckIndex,
    ...slideOps,
    ...compareOps,
  };
}
