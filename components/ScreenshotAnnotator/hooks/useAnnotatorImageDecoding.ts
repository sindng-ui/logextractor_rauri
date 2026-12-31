import { useEffect, useState } from 'react';
import { AnnotatorDocument, OverlayImageAnnotation } from '../../../types/screenshotAnnotator';
import { clearAnnotatorRenderCaches } from '../../../utils/annotatorCanvasRenderer';
import { loadImageElement, renderDocumentToExportCanvas } from '../../../utils/annotatorImageOps';
import { renderCompareComposite } from '../../../utils/snapCompareRenderer';

interface DecodingRefs {
  baseImgRef: React.MutableRefObject<HTMLImageElement | null>;
  beforeImgRef: React.MutableRefObject<HTMLImageElement | null>;
  overlayCacheRef: React.MutableRefObject<Map<string, HTMLImageElement>>;
  comparePreviewCanvasRef: React.MutableRefObject<HTMLCanvasElement | null>;
}

export function useAnnotatorImageDecoding(
  doc: AnnotatorDocument | null,
  isComparePreview: boolean,
  onClearComparePreview: () => void,
  refs: DecodingRefs
) {
  const { baseImgRef, beforeImgRef, overlayCacheRef, comparePreviewCanvasRef } = refs;
  const [baseImgVersion, setBaseImgVersion] = useState(0);
  const [beforeImgVersion, setBeforeImgVersion] = useState(0);

  // Decode base image whenever doc.baseDataUrl changes
  useEffect(() => {
    if (!doc?.baseDataUrl) {
      baseImgRef.current = null;
      clearAnnotatorRenderCaches();
      setBaseImgVersion((v) => v + 1);
      return;
    }
    let cancelled = false;
    loadImageElement(doc.baseDataUrl)
      .then((img) => {
        if (!cancelled) {
          baseImgRef.current = img;
          setBaseImgVersion((v) => v + 1);
        }
      })
      .catch((err) => {
        console.error('[SnapStudio] Failed to decode base image:', err);
      });
    return () => {
      cancelled = true;
    };
  }, [doc?.baseDataUrl]);

  // Decode optional Before compare image
  useEffect(() => {
    const beforeUrl = doc?.compare?.beforeDataUrl;
    if (!beforeUrl) {
      beforeImgRef.current = null;
      onClearComparePreview();
      setBeforeImgVersion((v) => v + 1);
      return;
    }
    let cancelled = false;
    loadImageElement(beforeUrl)
      .then((img) => {
        if (!cancelled) {
          beforeImgRef.current = img;
          setBeforeImgVersion((v) => v + 1);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [doc?.compare?.beforeDataUrl, onClearComparePreview]);

  // Decode overlay sticker images lazily and prune unused entries from previous slides
  useEffect(() => {
    if (!doc) {
      overlayCacheRef.current.clear();
      return;
    }
    let cancelled = false;
    const overlays = doc.annotations.filter(
      (a): a is OverlayImageAnnotation => a.type === 'overlayImage'
    );
    const activeUrls = new Set(overlays.map((o) => o.dataUrl));
    for (const cachedUrl of Array.from(overlayCacheRef.current.keys())) {
      if (!activeUrls.has(cachedUrl)) {
        overlayCacheRef.current.delete(cachedUrl);
      }
    }
    for (const ov of overlays) {
      if (!overlayCacheRef.current.has(ov.dataUrl)) {
        loadImageElement(ov.dataUrl)
          .then((img) => {
            if (!cancelled) {
              overlayCacheRef.current.set(ov.dataUrl, img);
              setBaseImgVersion((v) => v + 1);
            }
          })
          .catch(() => {});
      }
    }
    return () => {
      cancelled = true;
    };
  }, [doc]);

  // Repaint editor Compare Split Preview canvas when active
  useEffect(() => {
    if (!isComparePreview || !doc?.compare || !baseImgRef.current || !beforeImgRef.current) return;
    const canvas = comparePreviewCanvasRef.current;
    if (!canvas) return;
    const afterCanvas = renderDocumentToExportCanvas(
      doc,
      baseImgRef.current,
      overlayCacheRef.current
    );
    canvas.width = afterCanvas.width;
    canvas.height = afterCanvas.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    renderCompareComposite(ctx, {
      afterCanvas,
      beforeImg: beforeImgRef.current,
      compare: doc.compare,
      splitRatio: doc.compare.initialSplit,
      showHandle: true,
      showLabels: true,
    });
  }, [isComparePreview, doc, baseImgVersion, beforeImgVersion]);

  // Cleanup GPU caches on unmount
  useEffect(() => {
    return () => {
      clearAnnotatorRenderCaches();
      overlayCacheRef.current.clear();
    };
  }, []);

  return {
    baseImgRef,
    beforeImgRef,
    overlayCacheRef,
    comparePreviewCanvasRef,
    baseImgVersion,
  };
}
