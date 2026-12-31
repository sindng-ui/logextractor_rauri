import { useCallback, useEffect, useRef, useState } from 'react';
import { AnnotatorDocument, OverlayImageAnnotation, Point } from '../../../types/screenshotAnnotator';
import { PresenterOverlayTool, SnapSlideMeta } from '../../../types/snapDeck';
import { snapSlideCache } from '../../../utils/snapSlideCache';
import { loadImageElement, renderDocumentToExportCanvas } from '../../../utils/annotatorImageOps';
import { clampSplitRatio, renderCompareComposite } from '../../../utils/snapCompareRenderer';

interface PenStroke {
  color: string;
  points: Point[];
}

interface LaserPoint {
  x: number;
  y: number;
  t: number;
}

interface UsePresentationCanvasParams {
  slides: SnapSlideMeta[];
  currentIndex: number;
  singleDoc: AnnotatorDocument | null;
  overlayTool: PresenterOverlayTool;
  penColor: string;
  showOverview: boolean;
  onRevealHud: () => void;
  onGoNext: () => void;
  onGoPrev: () => void;
}

export function usePresentationCanvas({
  slides,
  currentIndex,
  singleDoc,
  overlayTool,
  penColor,
  showOverview,
  onRevealHud,
  onGoNext,
  onGoPrev,
}: UsePresentationCanvasParams) {
  const [zoomPct, setZoomPct] = useState(100);
  const [hasCompare, setHasCompare] = useState(false);

  const containerRef = useRef<HTMLDivElement>(null);
  const mainCanvasRef = useRef<HTMLCanvasElement>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement>(null);

  const activeDocRef = useRef<AnnotatorDocument | null>(null);
  const renderedAfterCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const beforeImgRef = useRef<HTMLImageElement | null>(null);
  const splitRatioRef = useRef<number>(0.5);
  const viewRef = useRef({ zoom: 1, panX: 0, panY: 0, drawX: 0, drawY: 0, drawW: 1, drawH: 1 });

  const penStrokesRef = useRef<PenStroke[]>([]);
  const activePenStrokeRef = useRef<PenStroke | null>(null);
  const laserPointsRef = useRef<LaserPoint[]>([]);
  const dragActionRef = useRef<
    | { kind: 'none' }
    | { kind: 'curtain' }
    | { kind: 'pan'; startX: number; startY: number; startPanX: number; startPanY: number }
    | { kind: 'pen' }
  >({ kind: 'none' });

  const mainRafRef = useRef<number | null>(null);
  const overlayRafRef = useRef<number | null>(null);

  const paintMainCanvas = useCallback(() => {
    mainRafRef.current = null;
    const canvas = mainCanvasRef.current;
    const container = containerRef.current;
    const afterCanvas = renderedAfterCanvasRef.current;
    if (!canvas || !container) return;

    const rect = container.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cw = Math.max(1, Math.floor(rect.width * dpr));
    const ch = Math.max(1, Math.floor(rect.height * dpr));
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw;
      canvas.height = ch;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, rect.width, rect.height);
    if (!afterCanvas) return;

    const pad = 24;
    const fitScale = Math.min(
      (rect.width - pad * 2) / Math.max(1, afterCanvas.width),
      (rect.height - pad * 2) / Math.max(1, afterCanvas.height)
    );
    const scale = Math.max(0.05, fitScale * viewRef.current.zoom);
    const drawW = afterCanvas.width * scale;
    const drawH = afterCanvas.height * scale;
    const drawX = (rect.width - drawW) / 2 + viewRef.current.panX;
    const drawY = (rect.height - drawH) / 2 + viewRef.current.panY;

    viewRef.current.drawX = drawX;
    viewRef.current.drawY = drawY;
    viewRef.current.drawW = drawW;
    viewRef.current.drawH = drawH;

    ctx.save();
    ctx.translate(drawX, drawY);
    ctx.scale(scale, scale);

    const doc = activeDocRef.current;
    const beforeImg = beforeImgRef.current;
    if (doc?.compare && beforeImg && beforeImg.complete && beforeImg.naturalWidth > 0) {
      renderCompareComposite(ctx, {
        afterCanvas,
        beforeImg,
        compare: doc.compare,
        splitRatio: splitRatioRef.current,
        showHandle: true,
        showLabels: true,
      });
    } else {
      ctx.drawImage(afterCanvas, 0, 0);
    }
    ctx.restore();
  }, []);

  const scheduleMainPaint = useCallback(() => {
    if (mainRafRef.current !== null) return;
    mainRafRef.current = window.requestAnimationFrame(paintMainCanvas);
  }, [paintMainCanvas]);

  const paintOverlayCanvas = useCallback(() => {
    overlayRafRef.current = null;
    const canvas = overlayCanvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const rect = container.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cw = Math.max(1, Math.floor(rect.width * dpr));
    const ch = Math.max(1, Math.floor(rect.height * dpr));
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw;
      canvas.height = ch;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, rect.width, rect.height);

    const allStrokes = activePenStrokeRef.current
      ? [...penStrokesRef.current, activePenStrokeRef.current]
      : penStrokesRef.current;
    for (const stroke of allStrokes) {
      if (stroke.points.length < 2) continue;
      ctx.save();
      ctx.strokeStyle = stroke.color;
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(stroke.points[0].x, stroke.points[0].y);
      for (let i = 1; i < stroke.points.length; i++) {
        ctx.lineTo(stroke.points[i].x, stroke.points[i].y);
      }
      ctx.stroke();
      ctx.restore();
    }

    const now = performance.now();
    const alive = laserPointsRef.current.filter((p) => now - p.t < 420);
    laserPointsRef.current = alive;
    if (alive.length > 0) {
      for (let i = 1; i < alive.length; i++) {
        const prev = alive[i - 1];
        const curr = alive[i];
        const alpha = Math.max(0, 1 - (now - curr.t) / 420);
        ctx.save();
        ctx.strokeStyle = `rgba(244, 63, 94, ${alpha * 0.7})`;
        ctx.lineWidth = Math.max(1.5, alpha * 5);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(prev.x, prev.y);
        ctx.lineTo(curr.x, curr.y);
        ctx.stroke();
        ctx.restore();
      }
      const head = alive[alive.length - 1];
      ctx.save();
      ctx.beginPath();
      ctx.arc(head.x, head.y, 12, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(244, 63, 94, 0.25)';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(head.x, head.y, 6, 0, Math.PI * 2);
      ctx.fillStyle = '#f43f5e';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(head.x, head.y, 2.5, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.restore();

      overlayRafRef.current = window.requestAnimationFrame(paintOverlayCanvas);
    }
  }, []);

  const scheduleOverlayPaint = useCallback(() => {
    if (overlayRafRef.current !== null) return;
    overlayRafRef.current = window.requestAnimationFrame(paintOverlayCanvas);
  }, [paintOverlayCanvas]);

  const clearPenStrokes = useCallback(() => {
    penStrokesRef.current = [];
    activePenStrokeRef.current = null;
    scheduleOverlayPaint();
  }, [scheduleOverlayPaint]);

  const resetZoom = useCallback(() => {
    viewRef.current.zoom = 1;
    viewRef.current.panX = 0;
    viewRef.current.panY = 0;
    setZoomPct(100);
    scheduleMainPaint();
  }, [scheduleMainPaint]);

  const adjustZoom = useCallback(
    (delta: number) => {
      const next = Math.max(1, Math.min(5, Math.round((viewRef.current.zoom + delta) * 10) / 10));
      viewRef.current.zoom = next;
      if (next === 1) {
        viewRef.current.panX = 0;
        viewRef.current.panY = 0;
      }
      setZoomPct(Math.round(next * 100));
      scheduleMainPaint();
    },
    [scheduleMainPaint]
  );

  const nudgeSplit = useCallback(
    (delta: number) => {
      if (!activeDocRef.current?.compare) return false;
      splitRatioRef.current = clampSplitRatio(splitRatioRef.current + delta);
      scheduleMainPaint();
      return true;
    },
    [scheduleMainPaint]
  );

  const slidesRef = useRef(slides);
  slidesRef.current = slides;
  const activeSlideId = slides[currentIndex]?.id ?? null;

  // Load active slide & prefetch ±1 neighbors (keyed by activeSlideId so metadata flushes never reset zoom/pen)
  useEffect(() => {
    let cancelled = false;
    penStrokesRef.current = [];
    activePenStrokeRef.current = null;
    viewRef.current.zoom = 1;
    viewRef.current.panX = 0;
    viewRef.current.panY = 0;
    setZoomPct(100);
    scheduleOverlayPaint();

    const loadCurrent = async () => {
      let doc: AnnotatorDocument | null = null;
      let slideId = '__single__';
      const curSlides = slidesRef.current;
      if (activeSlideId && curSlides.length > 0) {
        slideId = activeSlideId;
        doc = await snapSlideCache.getOrLoadDoc(slideId);
        snapSlideCache.prefetchAdjacent(curSlides.map((s) => s.id), currentIndex);
      } else if (singleDoc) {
        doc = singleDoc;
      }

      if (cancelled || !doc) return;
      activeDocRef.current = doc;
      splitRatioRef.current = clampSplitRatio(doc.compare?.initialSplit ?? 0.5);
      setHasCompare(Boolean(doc.compare));

      try {
        const baseImg =
          activeSlideId
            ? await snapSlideCache.getOrDecodeImage(slideId, 'base', doc.baseDataUrl)
            : await loadImageElement(doc.baseDataUrl);

        const overlayCache = new Map<string, HTMLImageElement>();
        const overlays = doc.annotations.filter(
          (a): a is OverlayImageAnnotation => a.type === 'overlayImage'
        );
        for (const ov of overlays) {
          try {
            overlayCache.set(ov.dataUrl, await loadImageElement(ov.dataUrl));
          } catch {
            // ignore missing sticker
          }
        }

        let beforeImg: HTMLImageElement | null = null;
        if (doc.compare?.beforeDataUrl) {
          beforeImg =
            activeSlideId
              ? await snapSlideCache
                  .getOrDecodeImage(slideId, 'before', doc.compare.beforeDataUrl)
                  .catch(() => null)
              : await loadImageElement(doc.compare.beforeDataUrl).catch(() => null);
        }

        if (cancelled) return;
        beforeImgRef.current = beforeImg;
        renderedAfterCanvasRef.current = renderDocumentToExportCanvas(doc, baseImg, overlayCache);
        scheduleMainPaint();
      } catch {
        // ignore decode error in headless/jsdom
      }
    };

    void loadCurrent();
    return () => {
      cancelled = true;
    };
  }, [activeSlideId, currentIndex, singleDoc, scheduleMainPaint, scheduleOverlayPaint]);

  useEffect(() => {
    const el = containerRef.current;
    const ro =
      el && typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            scheduleMainPaint();
            scheduleOverlayPaint();
          })
        : null;
    if (ro && el) ro.observe(el);

    return () => {
      ro?.disconnect();
      if (mainRafRef.current !== null) window.cancelAnimationFrame(mainRafRef.current);
      if (overlayRafRef.current !== null) window.cancelAnimationFrame(overlayRafRef.current);
      // Immediately release GPU canvas backing store and memory refs on presentation exit
      if (renderedAfterCanvasRef.current) {
        renderedAfterCanvasRef.current.width = 0;
        renderedAfterCanvasRef.current.height = 0;
        renderedAfterCanvasRef.current = null;
      }
      beforeImgRef.current = null;
      activeDocRef.current = null;
      penStrokesRef.current = [];
      activePenStrokeRef.current = null;
      laserPointsRef.current = [];
    };
  }, [scheduleMainPaint, scheduleOverlayPaint]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    onRevealHud();
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    if (overlayTool === 'pen') {
      e.currentTarget.setPointerCapture(e.pointerId);
      activePenStrokeRef.current = { color: penColor, points: [{ x, y }] };
      dragActionRef.current = { kind: 'pen' };
      scheduleOverlayPaint();
      return;
    }

    if (overlayTool === 'none' && activeDocRef.current?.compare) {
      const { drawX, drawW } = viewRef.current;
      if (x >= drawX && x <= drawX + drawW) {
        e.currentTarget.setPointerCapture(e.pointerId);
        splitRatioRef.current = clampSplitRatio((x - drawX) / Math.max(1, drawW));
        dragActionRef.current = { kind: 'curtain' };
        scheduleMainPaint();
        return;
      }
    }

    if (overlayTool === 'none' && viewRef.current.zoom > 1) {
      e.currentTarget.setPointerCapture(e.pointerId);
      dragActionRef.current = {
        kind: 'pan',
        startX: e.clientX,
        startY: e.clientY,
        startPanX: viewRef.current.panX,
        startPanY: viewRef.current.panY,
      };
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    onRevealHud();
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    if (overlayTool === 'laser') {
      laserPointsRef.current.push({ x, y, t: performance.now() });
      if (laserPointsRef.current.length > 48) laserPointsRef.current.shift();
      scheduleOverlayPaint();
      return;
    }

    const action = dragActionRef.current;
    if (action.kind === 'pen' && activePenStrokeRef.current) {
      activePenStrokeRef.current.points.push({ x, y });
      scheduleOverlayPaint();
    } else if (action.kind === 'curtain') {
      const { drawX, drawW } = viewRef.current;
      splitRatioRef.current = clampSplitRatio((x - drawX) / Math.max(1, drawW));
      scheduleMainPaint();
    } else if (action.kind === 'pan') {
      viewRef.current.panX = action.startPanX + (e.clientX - action.startX);
      viewRef.current.panY = action.startPanY + (e.clientY - action.startY);
      scheduleMainPaint();
    }
  };

  const handlePointerUp = () => {
    if (dragActionRef.current.kind === 'pen' && activePenStrokeRef.current) {
      penStrokesRef.current.push(activePenStrokeRef.current);
      activePenStrokeRef.current = null;
      scheduleOverlayPaint();
    }
    dragActionRef.current = { kind: 'none' };
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      adjustZoom(e.deltaY < 0 ? 0.25 : -0.25);
      return;
    }
    if (viewRef.current.zoom === 1 && !showOverview) {
      if (e.deltaY > 24) onGoNext();
      else if (e.deltaY < -24) onGoPrev();
    }
  };

  return {
    containerRef,
    mainCanvasRef,
    overlayCanvasRef,
    zoomPct,
    hasCompare,
    adjustZoom,
    resetZoom,
    nudgeSplit,
    clearPenStrokes,
    handlePointerDown,
    handlePointerMove,
    handlePointerUp,
    handleWheel,
  };
}
