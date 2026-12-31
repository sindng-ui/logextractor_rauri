import { useCallback, useRef } from 'react';
import {
  AnnotatorDocument,
  OverlayImageAnnotation,
  StitchMode,
} from '../../../types/screenshotAnnotator';
import {
  DEFAULT_COMPARE_AFTER_LABEL,
  DEFAULT_COMPARE_BEFORE_LABEL,
  DEFAULT_COMPARE_SPLIT,
  IncomingSnapImage,
} from '../../../types/snapDeck';
import {
  createSampleScreenshotDataUrl,
  loadImageElement,
  stitchImages,
} from '../../../utils/annotatorImageOps';
import { importSnapDeckPackage, validateSnapDeckPackage } from '../../../utils/snapDeckPackage';
import { generateUUID } from '../../../utils/uuid';
import { useAnnotatorState } from './useAnnotatorState';
import { useSnapDeck } from './useSnapDeck';

type AnnotatorStateReturn = ReturnType<typeof useAnnotatorState>;
type SnapDeckReturn = ReturnType<typeof useSnapDeck>;

interface UseAnnotatorDeckActionsParams {
  doc: AnnotatorDocument | null;
  baseImgRef: React.MutableRefObject<HTMLImageElement | null>;
  state: AnnotatorStateReturn;
  deck: SnapDeckReturn;
  pendingIncoming: IncomingSnapImage | null;
  setPendingIncoming: (img: IncomingSnapImage | null) => void;
  setIsComparePreview: (val: boolean) => void;
  setIsHistoryOpen: (val: boolean) => void;
  setPresentationState: (val: { open: boolean; startIndex: number }) => void;
  pendingFileTargetRef: React.MutableRefObject<((img: IncomingSnapImage) => Promise<void>) | null>;
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  pasteFromClipboard: (customTarget?: (img: IncomingSnapImage) => Promise<void>) => Promise<boolean>;
  triggerSdbCapture: () => void;
  addToast: (msg: string, type?: 'success' | 'error' | 'info' | 'warning') => void;
}

export function useAnnotatorDeckActions({
  doc,
  baseImgRef,
  state,
  deck,
  pendingIncoming,
  setPendingIncoming,
  setIsComparePreview,
  setIsHistoryOpen,
  setPresentationState,
  pendingFileTargetRef,
  fileInputRef,
  pasteFromClipboard,
  triggerSdbCapture,
  addToast,
}: UseAnnotatorDeckActionsParams) {
  // Store volatile snapshots in refs so returned callbacks keep stable identity for React.memo children
  const snapRef = useRef({ doc, pendingIncoming, state, deck });
  snapRef.current = { doc, pendingIncoming, state, deck };

  const {
    replaceSlideFromImage,
    setSlideCompareImage,
    appendSlideFromImage,
    flushActiveSlide,
    openDeck,
    refreshDeckIndex,
    setPendingCompareSlideId,
    setPendingReplaceSlideId,
  } = deck;

  const {
    loadNewDocument,
    setBaseAndCompare,
    addAnnotation,
    setTool,
    replaceBaseImage,
  } = state;

  const handleIncomingImage = useCallback(
    async (img: IncomingSnapImage) => {
      const { deck: curDeck, doc: curDoc } = snapRef.current;
      if (curDeck.pendingReplaceSlideId) {
        await replaceSlideFromImage(curDeck.pendingReplaceSlideId, img);
        return;
      }
      if (curDeck.pendingCompareSlideId) {
        await setSlideCompareImage(curDeck.pendingCompareSlideId, img);
        return;
      }
      if (curDeck.isDeckMode) {
        if (curDeck.pasteMode === 'replace' && curDeck.activeSlideId) {
          await replaceSlideFromImage(curDeck.activeSlideId, img);
        } else {
          await appendSlideFromImage(img);
        }
        return;
      }
      if (!curDoc) {
        await loadNewDocument(img.dataUrl, img.width, img.height, img.title);
        addToast(`Loaded ${img.width}×${img.height} capture`, 'success');
      } else {
        setPendingIncoming(img);
      }
    },
    [
      replaceSlideFromImage,
      setSlideCompareImage,
      appendSlideFromImage,
      loadNewDocument,
      setPendingIncoming,
      addToast,
    ]
  );

  const handleImportDeckPackageText = useCallback(
    async (jsonText: string) => {
      try {
        const parsed = JSON.parse(jsonText);
        const validation = validateSnapDeckPackage(parsed);
        if (!validation.ok) {
          addToast(validation.error, 'error');
          return;
        }
        const res = await importSnapDeckPackage(validation.data);
        await refreshDeckIndex();
        await openDeck(res.meta.id, 0);
        addToast(`Imported deck "${res.meta.title}" (${res.slides.length} slides)`, 'success');
      } catch {
        addToast('Failed to parse .snapdeck.json file', 'error');
      }
    },
    [refreshDeckIndex, openDeck, addToast]
  );

  const handleSdbCaptured = useCallback(
    async (dataUrl: string, title: string, forceReplace: boolean) => {
      try {
        const imgEl = await loadImageElement(dataUrl);
        const incoming: IncomingSnapImage = {
          dataUrl,
          width: imgEl.naturalWidth,
          height: imgEl.naturalHeight,
          title,
        };
        const { deck: curDeck, doc: curDoc } = snapRef.current;
        if (curDeck.pendingReplaceSlideId || curDeck.pendingCompareSlideId || curDeck.isDeckMode) {
          await handleIncomingImage(incoming);
          return;
        }
        if (!curDoc || forceReplace) {
          await loadNewDocument(incoming.dataUrl, incoming.width, incoming.height, title);
          addToast(`Captured ${incoming.width}×${incoming.height} (${title})`, 'success');
          return;
        }
        setPendingIncoming(incoming);
      } catch {
        addToast('Failed to decode captured SDB screenshot', 'error');
      }
    },
    [loadNewDocument, setPendingIncoming, addToast, handleIncomingImage]
  );

  const handleStartPresentation = useCallback(
    async (fromCurrent: boolean) => {
      const { deck: curDeck, doc: curDoc } = snapRef.current;
      if (curDeck.isDeckMode) {
        if (curDeck.slides.length === 0) return;
        await flushActiveSlide();
        const curIdx = curDeck.activeSlideId
          ? Math.max(0, curDeck.slides.findIndex((s) => s.id === curDeck.activeSlideId))
          : 0;
        setPresentationState({ open: true, startIndex: fromCurrent ? curIdx : 0 });
      } else if (curDoc) {
        setPresentationState({ open: true, startIndex: 0 });
      }
    },
    [flushActiveSlide, setPresentationState]
  );

  const handleOpenAndPresentDeck = useCallback(
    async (deckId: string) => {
      const ok = await openDeck(deckId, 0);
      if (ok) {
        setIsHistoryOpen(false);
        setPresentationState({ open: true, startIndex: 0 });
      }
    },
    [openDeck, setIsHistoryOpen, setPresentationState]
  );

  const handleReplaceSlideFromClipboard = useCallback(
    (slideId: string) => {
      void pasteFromClipboard(async (img) => {
        await replaceSlideFromImage(slideId, img);
      });
    },
    [pasteFromClipboard, replaceSlideFromImage]
  );

  const handleCompareSlideFromClipboard = useCallback(
    (slideId: string) => {
      void pasteFromClipboard(async (img) => {
        await setSlideCompareImage(slideId, img);
      });
    },
    [pasteFromClipboard, setSlideCompareImage]
  );

  const handleStartReplaceWithFile = useCallback(
    (slideId: string) => {
      pendingFileTargetRef.current = async (img) => {
        await replaceSlideFromImage(slideId, img);
      };
      fileInputRef.current?.click();
    },
    [replaceSlideFromImage, pendingFileTargetRef, fileInputRef]
  );

  const handleStartCompareWithFile = useCallback(
    (slideId: string) => {
      pendingFileTargetRef.current = async (img) => {
        await setSlideCompareImage(slideId, img);
      };
      fileInputRef.current?.click();
    },
    [setSlideCompareImage, pendingFileTargetRef, fileInputRef]
  );

  const handleStartReplaceWithSdb = useCallback(
    (slideId: string) => {
      setPendingCompareSlideId(null);
      setPendingReplaceSlideId(slideId);
      triggerSdbCapture();
    },
    [setPendingCompareSlideId, setPendingReplaceSlideId, triggerSdbCapture]
  );

  const handleStitchChoice = useCallback(
    async (mode: StitchMode) => {
      const { pendingIncoming: incoming, doc: curDoc } = snapRef.current;
      setPendingIncoming(null);
      if (!incoming) return;

      if (mode === 'slide') {
        await appendSlideFromImage(incoming);
        return;
      }

      if (mode === 'compare' && curDoc) {
        // Atomic single-commit compare setup (1 clean Ctrl+Z step)
        setBaseAndCompare(
          incoming.dataUrl,
          incoming.width,
          incoming.height,
          {
            beforeDataUrl: curDoc.baseDataUrl,
            beforeWidth: curDoc.width,
            beforeHeight: curDoc.height,
            beforeLabel: DEFAULT_COMPARE_BEFORE_LABEL,
            afterLabel: DEFAULT_COMPARE_AFTER_LABEL,
            initialSplit: DEFAULT_COMPARE_SPLIT,
          },
          true
        );
        setIsComparePreview(true);
        addToast('Created Before / After compare slide', 'success');
        return;
      }

      if (mode === 'replace' || !curDoc || !baseImgRef.current) {
        await loadNewDocument(incoming.dataUrl, incoming.width, incoming.height, incoming.title);
        addToast('Replaced canvas (previous work saved to History)', 'info');
        return;
      }

      if (mode === 'overlay') {
        const maxW = Math.min(incoming.width, Math.round(curDoc.width * 0.55));
        const scale = maxW / Math.max(1, incoming.width);
        const w = Math.max(40, Math.round(incoming.width * scale));
        const h = Math.max(40, Math.round(incoming.height * scale));
        const overlay: OverlayImageAnnotation = {
          id: generateUUID(),
          type: 'overlayImage',
          x: Math.round((curDoc.width - w) / 2),
          y: Math.round((curDoc.height - h) / 2),
          w,
          h,
          dataUrl: incoming.dataUrl,
          color: '#ffffff',
          strokeWidth: 1,
        };
        addAnnotation(overlay);
        setTool('select');
        addToast('Added as movable overlay sticker', 'success');
        return;
      }

      try {
        const incImg = await loadImageElement(incoming.dataUrl);
        const stitched = stitchImages(baseImgRef.current, incImg, mode);
        replaceBaseImage(stitched.dataUrl, stitched.width, stitched.height);
        addToast(
          mode === 'right'
            ? `Stitched side-by-side (${stitched.width}×${stitched.height})`
            : `Stitched vertically (${stitched.width}×${stitched.height})`,
          'success'
        );
      } catch {
        addToast('Failed to stitch images', 'error');
      }
    },
    [
      setPendingIncoming,
      appendSlideFromImage,
      setBaseAndCompare,
      setIsComparePreview,
      loadNewDocument,
      baseImgRef,
      addAnnotation,
      setTool,
      replaceBaseImage,
      addToast,
    ]
  );

  const handleLoadSample = useCallback(async () => {
    const sample = createSampleScreenshotDataUrl();
    if (snapRef.current.deck.isDeckMode) {
      await appendSlideFromImage({
        dataUrl: sample.dataUrl,
        width: sample.width,
        height: sample.height,
        title: 'Edge Hub Diagnostics Sample',
      });
    } else {
      await loadNewDocument(
        sample.dataUrl,
        sample.width,
        sample.height,
        'Edge Hub Diagnostics Sample'
      );
      addToast('Sample screenshot loaded — try Arrow (3), Step (4), Mosaic (7), Spotlight (S)!', 'info');
    }
  }, [appendSlideFromImage, loadNewDocument, addToast]);

  return {
    handleIncomingImage,
    handleImportDeckPackageText,
    handleSdbCaptured,
    handleStartPresentation,
    handleOpenAndPresentDeck,
    handleReplaceSlideFromClipboard,
    handleCompareSlideFromClipboard,
    handleStartReplaceWithFile,
    handleStartCompareWithFile,
    handleStartReplaceWithSdb,
    handleStitchChoice,
    handleLoadSample,
  };
}
