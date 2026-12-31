import { useCallback, useEffect, useRef } from 'react';
import { AnnotatorDocument } from '../../../types/screenshotAnnotator';
import { IncomingSnapImage } from '../../../types/snapDeck';
import { isTauriEnvironment } from '../../../utils/tauriBridge';
import {
  blobToDataUrl,
  canvasToBlob,
  loadImageElement,
  rgbaToDataUrl,
} from '../../../utils/annotatorImageOps';
import { renderSlideToExportCanvas } from '../../../utils/snapCompareRenderer';
import { sortFilePathsNaturally } from '../../../utils/snapDeckStorage';

const MIME_BY_EXT: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  bmp: 'image/bmp',
};

const MAX_DROPPED_FILE_BYTES = 32 * 1024 * 1024;

interface UseAnnotatorMediaIOParams {
  isActive: boolean;
  isPresentationOpen: boolean;
  isEditingText: boolean;
  doc: AnnotatorDocument | null;
  baseImgRef: React.MutableRefObject<HTMLImageElement | null>;
  beforeImgRef: React.MutableRefObject<HTMLImageElement | null>;
  overlayCacheRef: React.MutableRefObject<Map<string, HTMLImageElement>>;
  onIncomingImage: (image: IncomingSnapImage) => Promise<void>;
  onIncomingImagesBulk: (images: IncomingSnapImage[]) => Promise<void>;
  onImportDeckPackageText: (jsonText: string) => Promise<void>;
  onPersistSingleHistory: () => void;
  setIsDraggingFile: (dragging: boolean) => void;
  addToast: (msg: string, type?: 'success' | 'error' | 'info' | 'warning') => void;
}

export function useAnnotatorMediaIO({
  isActive,
  isPresentationOpen,
  isEditingText,
  doc,
  baseImgRef,
  beforeImgRef,
  overlayCacheRef,
  onIncomingImage,
  onIncomingImagesBulk,
  onImportDeckPackageText,
  onPersistSingleHistory,
  setIsDraggingFile,
  addToast,
}: UseAnnotatorMediaIOParams) {
  const isActiveRef = useRef(isActive);
  isActiveRef.current = isActive;
  const isPresentationRef = useRef(isPresentationOpen);
  isPresentationRef.current = isPresentationOpen;
  const onIncomingRef = useRef(onIncomingImage);
  onIncomingRef.current = onIncomingImage;
  const onIncomingBulkRef = useRef(onIncomingImagesBulk);
  onIncomingBulkRef.current = onIncomingImagesBulk;
  const onImportPackageRef = useRef(onImportDeckPackageText);
  onImportPackageRef.current = onImportDeckPackageText;

  const decodeDataUrlImage = useCallback(
    async (dataUrl: string, title?: string): Promise<IncomingSnapImage> => {
      const img = await loadImageElement(dataUrl);
      return {
        dataUrl,
        width: img.naturalWidth,
        height: img.naturalHeight,
        title,
      };
    },
    []
  );

  const readImageFromClipboardRaw = useCallback(async (): Promise<IncomingSnapImage | null> => {
    // 1. Tauri Native arboard zero-copy RGBA read (fastest & permission-free)
    if (window.electronAPI?.readImageFromClipboard) {
      try {
        const nativeImg = await window.electronAPI.readImageFromClipboard();
        if (nativeImg) {
          const dataUrl = rgbaToDataUrl(nativeImg.width, nativeImg.height, nativeImg.rgba);
          return { dataUrl, width: nativeImg.width, height: nativeImg.height };
        }
      } catch (err) {
        console.warn('[SnapStudio] Native clipboard read failed, trying web fallback:', err);
      }
    }

    // 2. Web Clipboard API fallback
    if (navigator.clipboard?.read) {
      try {
        const items = await navigator.clipboard.read();
        for (const item of items) {
          const imgType = item.types.find((t) => t.startsWith('image/'));
          if (imgType) {
            const blob = await item.getType(imgType);
            const dataUrl = await blobToDataUrl(blob);
            return await decodeDataUrlImage(dataUrl);
          }
        }
      } catch {
        // permission denied or unsupported
      }
    }

    return null;
  }, [decodeDataUrlImage]);

  const handlePasteFromClipboard = useCallback(
    async (customTarget?: (image: IncomingSnapImage) => Promise<void>) => {
      const img = await readImageFromClipboardRaw();
      if (!img) {
        addToast('No image found in clipboard. Capture with Win+Shift+S first!', 'warning');
        return false;
      }
      if (customTarget) {
        await customTarget(img);
      } else {
        await onIncomingRef.current(img);
      }
      return true;
    },
    [readImageFromClipboardRaw, addToast]
  );

  const handleCopyImage = useCallback(async () => {
    if (!doc || !baseImgRef.current) return;
    try {
      const exportCanvas = renderSlideToExportCanvas(
        doc,
        baseImgRef.current,
        overlayCacheRef.current,
        beforeImgRef.current
      );

      if (window.electronAPI?.copyImageToClipboard) {
        const ctx = exportCanvas.getContext('2d');
        if (ctx) {
          const imgData = ctx.getImageData(0, 0, exportCanvas.width, exportCanvas.height);
          const res = await window.electronAPI.copyImageToClipboard(
            exportCanvas.width,
            exportCanvas.height,
            imgData.data
          );
          if (res?.status === 'success') {
            addToast(`Copied ${exportCanvas.width}×${exportCanvas.height} to clipboard!`, 'success');
            onPersistSingleHistory();
            return;
          }
        }
      }

      if (navigator.clipboard?.write && typeof ClipboardItem !== 'undefined') {
        const blob = await canvasToBlob(exportCanvas, 'image/png');
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        addToast(`Copied ${exportCanvas.width}×${exportCanvas.height} to clipboard!`, 'success');
        onPersistSingleHistory();
        return;
      }

      addToast('Clipboard image write is not supported in this browser context', 'error');
    } catch (err) {
      console.error('[SnapStudio] Copy failed:', err);
      addToast('Failed to copy image to clipboard', 'error');
    }
  }, [doc, baseImgRef, beforeImgRef, overlayCacheRef, addToast, onPersistSingleHistory]);

  const handleSaveImage = useCallback(async () => {
    if (!doc || !baseImgRef.current) return;
    try {
      const exportCanvas = renderSlideToExportCanvas(
        doc,
        baseImgRef.current,
        overlayCacheRef.current,
        beforeImgRef.current
      );
      const blob = await canvasToBlob(exportCanvas, 'image/png');
      const now = new Date();
      const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}_${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}${String(now.getSeconds()).padStart(2, '0')}`;
      const defaultName = `snap_${stamp}.png`;

      if (window.electronAPI?.saveBinaryFile) {
        const bytes = new Uint8Array(await blob.arrayBuffer());
        const res = await window.electronAPI.saveBinaryFile(bytes, {
          defaultName,
          filterName: 'PNG Image',
          extensions: ['png'],
        });
        if (res.status === 'success') {
          addToast('Saved PNG image', 'success');
        }
        return;
      }

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = defaultName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      addToast(`Downloaded ${defaultName}`, 'success');
    } catch {
      addToast('Failed to save PNG image', 'error');
    }
  }, [doc, baseImgRef, beforeImgRef, overlayCacheRef, addToast]);

  const handleFilesSelected = useCallback(
    async (
      filesInput: FileList | File[],
      customSingleTarget?: (image: IncomingSnapImage) => Promise<void>
    ) => {
      const files = Array.from(filesInput);
      if (files.length === 0) return;

      // Detect .snapdeck.json package file drop/select
      const deckFile = files.find(
        (f) => f.name.toLowerCase().endsWith('.snapdeck.json') || f.type === 'application/json'
      );
      if (deckFile && !customSingleTarget) {
        try {
          const text = await deckFile.text();
          await onImportPackageRef.current(text);
          return;
        } catch {
          addToast('Failed to read Snap Deck package file', 'error');
          return;
        }
      }

      const imageFiles = files.filter((f) => f.type.startsWith('image/'));
      if (imageFiles.length === 0) {
        addToast('Please drop or select image files (PNG/JPG/WebP) or .snapdeck.json', 'warning');
        return;
      }

      // Natural sort by filename for predictable multi-file slide sequencing
      const sortedNames = sortFilePathsNaturally(imageFiles.map((f) => f.name));
      const byName = new Map<string, File[]>();
      for (const f of imageFiles) {
        const list = byName.get(f.name) ?? [];
        list.push(f);
        byName.set(f.name, list);
      }
      const orderedFiles: File[] = [];
      for (const name of sortedNames) {
        const bucket = byName.get(name);
        if (bucket && bucket.length > 0) {
          orderedFiles.push(bucket.shift()!);
        }
      }

      if (orderedFiles.length === 1 || customSingleTarget) {
        try {
          const f = orderedFiles[0];
          const dataUrl = await blobToDataUrl(f);
          const decoded = await decodeDataUrlImage(dataUrl, f.name.replace(/\.[^.]+$/, ''));
          if (customSingleTarget) {
            await customSingleTarget(decoded);
          } else {
            await onIncomingRef.current(decoded);
          }
        } catch {
          addToast('Failed to load image file', 'error');
        }
        return;
      }

      const decodedList: IncomingSnapImage[] = [];
      for (const f of orderedFiles) {
        try {
          const dataUrl = await blobToDataUrl(f);
          const decoded = await decodeDataUrlImage(dataUrl, f.name.replace(/\.[^.]+$/, ''));
          decodedList.push(decoded);
        } catch {
          // skip unreadable file
        }
      }
      if (decodedList.length > 0) {
        await onIncomingBulkRef.current(decodedList);
      }
    },
    [decodeDataUrlImage, addToast]
  );

  // Global paste listener (active only when Snap Studio is visible and not presenting)
  useEffect(() => {
    if (!isActive || isPresentationOpen) return;
    const onPaste = async (e: ClipboardEvent) => {
      if (isEditingText) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;

      const items = e.clipboardData?.items;
      if (items) {
        for (let i = 0; i < items.length; i++) {
          if (items[i].type.startsWith('image/')) {
            const file = items[i].getAsFile();
            if (file) {
              e.preventDefault();
              try {
                const dataUrl = await blobToDataUrl(file);
                const decoded = await decodeDataUrlImage(dataUrl);
                await onIncomingRef.current(decoded);
              } catch {
                addToast('Failed to load pasted image', 'error');
              }
              return;
            }
          }
        }
      }
      e.preventDefault();
      await handlePasteFromClipboard();
    };

    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [isActive, isPresentationOpen, isEditingText, decodeDataUrlImage, handlePasteFromClipboard, addToast]);

  // Tauri native OS drag-and-drop (supports single image, bulk multi-image drop, and .snapdeck.json)
  useEffect(() => {
    if (!isTauriEnvironment()) return;
    let unlisten: (() => void) | null = null;
    let cancelled = false;

    import('@tauri-apps/api/webview')
      .then(({ getCurrentWebview }) =>
        getCurrentWebview().onDragDropEvent(async (event) => {
          if (cancelled || !isActiveRef.current || isPresentationRef.current) return;
          const payload = event.payload;
          if (payload.type === 'enter' || payload.type === 'over') {
            setIsDraggingFile(true);
            return;
          }
          if (payload.type === 'leave') {
            setIsDraggingFile(false);
            return;
          }
          if (payload.type === 'drop') {
            setIsDraggingFile(false);
            const rawPaths = payload.paths ?? [];
            if (rawPaths.length === 0 || !window.electronAPI?.getFileSize || !window.electronAPI?.readFileSegment) {
              return;
            }

            // Detect .snapdeck.json package drop
            const pkgPath = rawPaths.find((p) => p.toLowerCase().endsWith('.snapdeck.json'));
            if (pkgPath && window.electronAPI.readFile) {
              try {
                const text = await window.electronAPI.readFile(pkgPath);
                await onImportPackageRef.current(text);
                return;
              } catch {
                addToast('Failed to read dropped .snapdeck.json file', 'error');
                return;
              }
            }

            const sortedPaths = sortFilePathsNaturally(
              rawPaths.filter((p) => {
                const ext = p.split('.').pop()?.toLowerCase() ?? '';
                return Boolean(MIME_BY_EXT[ext]);
              })
            );

            if (sortedPaths.length === 0) {
              addToast('Unsupported file type. Drop PNG/JPG/WebP/BMP or .snapdeck.json.', 'warning');
              return;
            }

            const decodedList: IncomingSnapImage[] = [];
            for (const path of sortedPaths) {
              const ext = path.split('.').pop()?.toLowerCase() ?? '';
              const mime = MIME_BY_EXT[ext];
              if (!mime) continue;
              try {
                const size = await window.electronAPI.getFileSize(path);
                if (size <= 0 || size > MAX_DROPPED_FILE_BYTES) continue;
                const bytes = await window.electronAPI.readFileSegment({ path, start: 0, end: size });
                const dataUrl = await blobToDataUrl(
                  new Blob([bytes.buffer as ArrayBuffer], { type: mime })
                );
                const fileName = path.split(/[\\/]/).pop()?.replace(/\.[^.]+$/, '') ?? 'Dropped Image';
                const decoded = await decodeDataUrlImage(dataUrl, fileName);
                decodedList.push(decoded);
              } catch {
                // skip failing file
              }
            }

            if (decodedList.length === 1) {
              await onIncomingRef.current(decodedList[0]);
            } else if (decodedList.length > 1) {
              await onIncomingBulkRef.current(decodedList);
            } else {
              addToast('Failed to load dropped image file(s)', 'error');
            }
          }
        })
      )
      .then((fn) => {
        if (cancelled) fn();
        else unlisten = fn;
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      if (unlisten) {
        unlisten();
        unlisten = null;
      }
    };
  }, [decodeDataUrlImage, setIsDraggingFile, addToast]);

  return {
    readImageFromClipboardRaw,
    handlePasteFromClipboard,
    handleCopyImage,
    handleSaveImage,
    handleFilesSelected,
  };
}
