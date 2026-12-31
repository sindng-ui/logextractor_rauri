import { useCallback } from 'react';
import { AnnotatorDocument } from '../../../types/screenshotAnnotator';
import {
  DEFAULT_COMPARE_AFTER_LABEL,
  DEFAULT_COMPARE_BEFORE_LABEL,
  DEFAULT_COMPARE_SPLIT,
  IncomingSnapImage,
  SlideCompareConfig,
  SnapDeckMeta,
  SnapSlideMeta,
} from '../../../types/snapDeck';
import { loadSlideDocument, saveSlideDocument } from '../../../utils/snapDeckStorage';
import { snapSlideCache } from '../../../utils/snapSlideCache';
import { loadImageElement } from '../../../utils/annotatorImageOps';
import { renderSlideToExportCanvas } from '../../../utils/snapCompareRenderer';
import { buildThumbnailFromDoc } from '../../../utils/snapSlideThumbnail';

interface UseSnapDeckCompareParams {
  activeDeckRef: React.MutableRefObject<SnapDeckMeta | null>;
  slidesRef: React.MutableRefObject<SnapSlideMeta[]>;
  activeSlideIdRef: React.MutableRefObject<string | null>;
  docRef: React.MutableRefObject<AnnotatorDocument | null>;
  setSlides: React.Dispatch<React.SetStateAction<SnapSlideMeta[]>>;
  setPendingCompareSlideId: React.Dispatch<React.SetStateAction<string | null>>;
  flushActiveSlide: () => Promise<void>;
  persistDeckMetadata: (deck: SnapDeckMeta, nextSlides: SnapSlideMeta[]) => Promise<SnapDeckMeta>;
  updateCompareConfig: (compare: SlideCompareConfig | undefined) => void;
  setBaseAndCompare: (
    dataUrl: string,
    width: number,
    height: number,
    compare: SlideCompareConfig | undefined,
    keepAnnotations?: boolean
  ) => void;
  addToast: (msg: string, type?: 'success' | 'error' | 'info' | 'warning') => void;
}

export function useSnapDeckCompare({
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
}: UseSnapDeckCompareParams) {
  const setSlideCompareImage = useCallback(
    async (
      slideId: string,
      beforeImage: IncomingSnapImage,
      labels?: { beforeLabel?: string; afterLabel?: string }
    ) => {
      setPendingCompareSlideId(null);
      const compareCfg: SlideCompareConfig = {
        beforeDataUrl: beforeImage.dataUrl,
        beforeWidth: beforeImage.width,
        beforeHeight: beforeImage.height,
        beforeLabel: labels?.beforeLabel ?? DEFAULT_COMPARE_BEFORE_LABEL,
        afterLabel: labels?.afterLabel ?? DEFAULT_COMPARE_AFTER_LABEL,
        initialSplit: DEFAULT_COMPARE_SPLIT,
      };

      if (slideId === activeSlideIdRef.current && docRef.current) {
        snapSlideCache.invalidate(slideId);
        updateCompareConfig(compareCfg);
        addToast('Before / After compare enabled on this slide', 'success');
        return;
      }

      const deck = activeDeckRef.current;
      const existingDoc = await loadSlideDocument(slideId);
      if (!deck || !existingDoc) return;
      const nextDoc: AnnotatorDocument = { ...existingDoc, compare: compareCfg };
      snapSlideCache.invalidate(slideId);
      await saveSlideDocument(slideId, nextDoc);
      const thumb = await buildThumbnailFromDoc(nextDoc);
      const nextSlides = slidesRef.current.map((s) =>
        s.id === slideId ? { ...s, hasCompare: true, thumbnailDataUrl: thumb, updatedAt: Date.now() } : s
      );
      slidesRef.current = nextSlides;
      setSlides(nextSlides);
      await persistDeckMetadata(deck, nextSlides);
      addToast('Before / After compare attached', 'success');
    },
    [
      activeDeckRef,
      slidesRef,
      activeSlideIdRef,
      docRef,
      setSlides,
      setPendingCompareSlideId,
      updateCompareConfig,
      persistDeckMetadata,
      addToast,
    ]
  );

  const compareWithPreviousSlide = useCallback(
    async (slideId: string) => {
      await flushActiveSlide();
      const idx = slidesRef.current.findIndex((s) => s.id === slideId);
      if (idx <= 0) {
        addToast('No previous slide to compare with', 'warning');
        return;
      }
      const prevSlide = slidesRef.current[idx - 1];
      const prevDoc = await snapSlideCache.getOrLoadDoc(prevSlide.id);
      if (!prevDoc) return;

      let beforeDataUrl = prevDoc.baseDataUrl;
      let beforeWidth = prevDoc.width;
      let beforeHeight = prevDoc.height;
      try {
        const img = await loadImageElement(prevDoc.baseDataUrl);
        const canvas = renderSlideToExportCanvas(prevDoc, img, new Map());
        beforeDataUrl = canvas.toDataURL('image/png');
        beforeWidth = canvas.width;
        beforeHeight = canvas.height;
      } catch {
        // fallback to raw baseDataUrl
      }

      await setSlideCompareImage(
        slideId,
        { dataUrl: beforeDataUrl, width: beforeWidth, height: beforeHeight },
        {
          beforeLabel: prevSlide.title || DEFAULT_COMPARE_BEFORE_LABEL,
          afterLabel: slidesRef.current[idx]?.title || DEFAULT_COMPARE_AFTER_LABEL,
        }
      );
    },
    [flushActiveSlide, slidesRef, setSlideCompareImage, addToast]
  );

  const swapCompareImages = useCallback(() => {
    const current = docRef.current;
    if (!current?.compare) return;
    const prevCompare = current.compare;
    const nextCompare: SlideCompareConfig = {
      beforeDataUrl: current.baseDataUrl,
      beforeWidth: current.width,
      beforeHeight: current.height,
      beforeLabel: prevCompare.afterLabel,
      afterLabel: prevCompare.beforeLabel,
      initialSplit: prevCompare.initialSplit,
    };
    if (activeSlideIdRef.current) {
      snapSlideCache.invalidate(activeSlideIdRef.current);
    }
    // Single atomic commit so Ctrl+Z cleanly restores both images in 1 step
    setBaseAndCompare(
      prevCompare.beforeDataUrl,
      prevCompare.beforeWidth,
      prevCompare.beforeHeight,
      nextCompare,
      true
    );
    addToast('Swapped Before ↔ After images', 'info');
  }, [docRef, activeSlideIdRef, setBaseAndCompare, addToast]);

  return {
    setSlideCompareImage,
    compareWithPreviousSlide,
    swapCompareImages,
  };
}
