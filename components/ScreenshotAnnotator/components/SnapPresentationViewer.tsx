import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnnotatorDocument } from '../../../types/screenshotAnnotator';
import { PresenterOverlayTool, SnapSlideMeta } from '../../../types/snapDeck';
import { useOptionalHappyTool } from '../../../contexts/HappyToolContext';
import { usePresentationCanvas } from '../hooks/usePresentationCanvas';
import SnapPresentationHud, { PRESENTER_PEN_COLORS } from './SnapPresentationHud';
import SnapSlideOverviewGrid from './SnapSlideOverviewGrid';

interface SnapPresentationViewerProps {
  deckTitle: string;
  slides: SnapSlideMeta[];
  initialIndex: number;
  singleDoc?: AnnotatorDocument | null;
  onClose: () => void;
  onJumpToEditSlide?: (slideId: string) => void;
}

const SnapPresentationViewer: React.FC<SnapPresentationViewerProps> = ({
  deckTitle,
  slides,
  initialIndex,
  singleDoc = null,
  onClose,
  onJumpToEditSlide,
}) => {
  const happyTool = useOptionalHappyTool();
  const prevFocusRef = useRef<boolean>(happyTool?.isFocusMode ?? false);
  const [isFullscreen, setIsFullscreen] = useState(true);

  const totalSlides = slides.length > 0 ? slides.length : singleDoc ? 1 : 0;
  const [currentIndex, setCurrentIndex] = useState(() =>
    Math.max(0, Math.min(Math.max(0, totalSlides - 1), initialIndex))
  );
  const [showOverview, setShowOverview] = useState(false);
  const [isBlackout, setIsBlackout] = useState(false);
  const [showCaption, setShowCaption] = useState(true);
  const [overlayTool, setOverlayTool] = useState<PresenterOverlayTool>('none');
  const [penColor, setPenColor] = useState<string>(PRESENTER_PEN_COLORS[0]);
  const [hudVisible, setHudVisible] = useState(true);
  const hudVisibleRef = useRef(true);
  const lastHudArmRef = useRef(0);
  const hudTimerRef = useRef<number | null>(null);

  const currentSlideMeta = slides[currentIndex] ?? null;

  // Enter fullscreen focus mode on mount & strictly restore on unmount
  useEffect(() => {
    prevFocusRef.current = happyTool?.isFocusMode ?? false;
    happyTool?.setFocusMode(true);
    return () => {
      happyTool?.setFocusMode(prevFocusRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggleFullscreenMode = useCallback(() => {
    setIsFullscreen((prev) => {
      const next = !prev;
      happyTool?.setFocusMode(next);
      return next;
    });
  }, [happyTool]);

  const revealHudTemporarily = useCallback(() => {
    const now = performance.now();
    if (!hudVisibleRef.current) {
      hudVisibleRef.current = true;
      setHudVisible(true);
    } else if (now - lastHudArmRef.current < 250 && hudTimerRef.current !== null) {
      return;
    }
    lastHudArmRef.current = now;
    if (hudTimerRef.current !== null) window.clearTimeout(hudTimerRef.current);
    hudTimerRef.current = window.setTimeout(() => {
      hudTimerRef.current = null;
      hudVisibleRef.current = false;
      setHudVisible(false);
    }, 2000);
  }, []);

  useEffect(() => {
    revealHudTemporarily();
    return () => {
      if (hudTimerRef.current !== null) window.clearTimeout(hudTimerRef.current);
    };
  }, [revealHudTemporarily]);

  const goPrev = useCallback(() => setCurrentIndex((i) => Math.max(0, i - 1)), []);
  const goNext = useCallback(
    () => setCurrentIndex((i) => Math.min(Math.max(0, totalSlides - 1), i + 1)),
    [totalSlides]
  );

  const canvas = usePresentationCanvas({
    slides,
    currentIndex,
    singleDoc,
    overlayTool,
    penColor,
    showOverview,
    onRevealHud: revealHudTemporarily,
    onGoNext: goNext,
    onGoPrev: goPrev,
  });
  const { nudgeSplit, resetZoom, clearPenStrokes, adjustZoom } = canvas;

  // PPT F5 standard keyboard navigation + engineer extras
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const ctrl = e.ctrlKey || e.metaKey;

      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (showOverview) setShowOverview(false);
        else if (isBlackout) setIsBlackout(false);
        else if (overlayTool !== 'none') setOverlayTool('none');
        else onClose();
        return;
      }

      if (e.code === 'KeyB' && !ctrl && !e.altKey) {
        e.preventDefault();
        e.stopPropagation();
        setIsBlackout((v) => !v);
        return;
      }

      if (isBlackout) {
        e.preventDefault();
        e.stopPropagation();
        setIsBlackout(false);
        return;
      }

      if (e.code === 'KeyG' && !ctrl && !e.altKey && slides.length > 0) {
        e.preventDefault();
        e.stopPropagation();
        setShowOverview((v) => !v);
        return;
      }

      if (showOverview) return;

      if (ctrl && e.code === 'KeyE') {
        e.preventDefault();
        e.stopPropagation();
        if (currentSlideMeta && onJumpToEditSlide) {
          onJumpToEditSlide(currentSlideMeta.id);
        }
        onClose();
        return;
      }

      if (e.shiftKey) {
        if (e.key === 'ArrowLeft' && nudgeSplit(-0.05)) {
          e.preventDefault();
          e.stopPropagation();
          return;
        }
        if (e.key === 'ArrowRight' && nudgeSplit(0.05)) {
          e.preventDefault();
          e.stopPropagation();
          return;
        }
      }

      if (['ArrowRight', 'ArrowDown', 'Space', 'Enter', 'PageDown'].includes(e.code) || e.key === ' ') {
        e.preventDefault();
        e.stopPropagation();
        goNext();
        return;
      }
      if (['ArrowLeft', 'ArrowUp', 'Backspace', 'PageUp'].includes(e.code)) {
        e.preventDefault();
        e.stopPropagation();
        goPrev();
        return;
      }
      if (e.code === 'Home') {
        e.preventDefault();
        setCurrentIndex(0);
        return;
      }
      if (e.code === 'End') {
        e.preventDefault();
        setCurrentIndex(Math.max(0, totalSlides - 1));
        return;
      }
      if (!ctrl && !e.altKey && e.code.startsWith('Digit')) {
        const digit = Number(e.code.replace('Digit', ''));
        if (digit === 0) {
          e.preventDefault();
          resetZoom();
        } else if (digit >= 1 && digit <= 9 && digit - 1 < totalSlides) {
          e.preventDefault();
          setCurrentIndex(digit - 1);
        }
        return;
      }
      if (e.code === 'KeyL' && !ctrl) {
        e.preventDefault();
        setOverlayTool((t) => (t === 'laser' ? 'none' : 'laser'));
        return;
      }
      if (e.code === 'KeyP' && !ctrl) {
        e.preventDefault();
        setOverlayTool((t) => (t === 'pen' ? 'none' : 'pen'));
        return;
      }
      if (e.code === 'KeyE' && !ctrl) {
        e.preventDefault();
        clearPenStrokes();
        return;
      }
      if (e.code === 'KeyC' && !ctrl) {
        e.preventDefault();
        setShowCaption((v) => !v);
        return;
      }
      if (e.key === '+' || e.key === '=' || e.code === 'NumpadAdd') {
        e.preventDefault();
        adjustZoom(0.25);
        return;
      }
      if (e.key === '-' || e.code === 'NumpadSubtract') {
        e.preventDefault();
        adjustZoom(-0.25);
      }
    };

    window.addEventListener('keydown', onKeyDown, { capture: true });
    return () => window.removeEventListener('keydown', onKeyDown, { capture: true });
  }, [
    showOverview,
    isBlackout,
    overlayTool,
    slides.length,
    totalSlides,
    currentSlideMeta,
    onJumpToEditSlide,
    onClose,
    goNext,
    goPrev,
    nudgeSplit,
    resetZoom,
    clearPenStrokes,
    adjustZoom,
  ]);

  const cursorStyle =
    !hudVisible && overlayTool === 'none'
      ? 'cursor-none'
      : overlayTool === 'pen'
        ? 'cursor-crosshair'
        : overlayTool === 'laser'
          ? 'cursor-none'
          : canvas.hasCompare
            ? 'cursor-ew-resize'
            : canvas.zoomPct > 100
              ? 'cursor-grab active:cursor-grabbing'
              : 'cursor-default';

  return (
    <div
      ref={canvas.containerRef}
      data-testid="snap-presentation-viewer"
      onPointerDown={canvas.handlePointerDown}
      onPointerMove={canvas.handlePointerMove}
      onPointerUp={canvas.handlePointerUp}
      onWheel={canvas.handleWheel}
      className={`fixed inset-0 z-[9000] bg-[#05070e] select-none overflow-hidden ${cursorStyle}`}
    >
      <canvas ref={canvas.mainCanvasRef} className="absolute inset-0 w-full h-full block" />
      <canvas
        ref={canvas.overlayCanvasRef}
        className="absolute inset-0 w-full h-full block pointer-events-none z-10"
      />

      <SnapPresentationHud
        currentIndex={currentIndex}
        totalSlides={totalSlides}
        slideTitle={currentSlideMeta?.title}
        showCaption={showCaption}
        isBlackout={isBlackout}
        hudVisible={hudVisible}
        overlayTool={overlayTool}
        penColor={penColor}
        zoomPct={canvas.zoomPct}
        hasMultipleSlides={slides.length > 0}
        canJumpToEdit={Boolean(currentSlideMeta && onJumpToEditSlide)}
        isFullscreen={isFullscreen}
        onHudMouseEnter={() => {
          if (hudTimerRef.current !== null) window.clearTimeout(hudTimerRef.current);
          hudVisibleRef.current = true;
          setHudVisible(true);
        }}
        onHudMouseLeave={revealHudTemporarily}
        onPrev={goPrev}
        onNext={goNext}
        onToggleLaser={() => setOverlayTool((t) => (t === 'laser' ? 'none' : 'laser'))}
        onTogglePen={() => setOverlayTool((t) => (t === 'pen' ? 'none' : 'pen'))}
        onChangePenColor={setPenColor}
        onClearPen={canvas.clearPenStrokes}
        onResetZoom={canvas.resetZoom}
        onOpenOverview={() => setShowOverview(true)}
        onToggleBlackout={setIsBlackout}
        onToggleCaption={() => setShowCaption((v) => !v)}
        onJumpToEdit={() => {
          if (currentSlideMeta && onJumpToEditSlide) {
            onJumpToEditSlide(currentSlideMeta.id);
          }
          onClose();
        }}
        onToggleFullscreen={toggleFullscreenMode}
        onClose={onClose}
      />

      {showOverview && slides.length > 0 && (
        <SnapSlideOverviewGrid
          deckTitle={deckTitle}
          slides={slides}
          currentIndex={currentIndex}
          onSelectIndex={(idx) => {
            setCurrentIndex(idx);
            setShowOverview(false);
          }}
          onClose={() => setShowOverview(false)}
        />
      )}
    </div>
  );
};

export default React.memo(SnapPresentationViewer);
