import { AnnotatorDocument, OverlayImageAnnotation } from '../types/screenshotAnnotator';
import {
  DeckExportProgress,
  HtmlExportQuality,
  SnapDeckMeta,
  SnapSlideMeta,
} from '../types/snapDeck';
import {
  canvasToBlob,
  loadImageElement,
  renderDocumentToExportCanvas,
} from './annotatorImageOps';
import { renderSlideToExportCanvas } from './snapCompareRenderer';
import { loadSlideDocument, sanitizeFileName } from './snapDeckStorage';
import { buildSnapDeckPackage } from './snapDeckPackage';
import { generateStandaloneSlideshowHtml, HtmlSlidePayload } from './snapDeckHtmlExporter';
import { buildPdfFromJpegPages, PdfJpegPage } from './snapDeckPdfBuilder';

function yieldToMain(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(() => resolve());
    } else {
      setTimeout(resolve, 0);
    }
  });
}

function triggerBrowserDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

async function saveOutputBytes(
  bytes: Uint8Array,
  defaultName: string,
  filterName: string,
  extensions: string[],
  mimeType: string
): Promise<{ status: 'success' | 'canceled'; filePath?: string }> {
  if (window.electronAPI?.saveBinaryFile) {
    const res = await window.electronAPI.saveBinaryFile(bytes, {
      defaultName,
      filterName,
      extensions,
    });
    if (res.status === 'success') {
      return { status: 'success', filePath: res.filePath };
    }
    return { status: 'canceled' };
  }
  const safeCopy = bytes.slice();
  triggerBrowserDownload(new Blob([safeCopy.buffer], { type: mimeType }), defaultName);
  return { status: 'success' };
}

async function decodeDocResources(doc: AnnotatorDocument): Promise<{
  baseImg: HTMLImageElement;
  overlayCache: Map<string, HTMLImageElement>;
  beforeImg: HTMLImageElement | null;
}> {
  const baseImg = await loadImageElement(doc.baseDataUrl);
  const overlayCache = new Map<string, HTMLImageElement>();
  const overlays = doc.annotations.filter(
    (a): a is OverlayImageAnnotation => a.type === 'overlayImage'
  );
  for (const ov of overlays) {
    try {
      const ovImg = await loadImageElement(ov.dataUrl);
      overlayCache.set(ov.dataUrl, ovImg);
    } catch {
      // ignore missing overlay
    }
  }
  let beforeImg: HTMLImageElement | null = null;
  if (doc.compare?.beforeDataUrl) {
    beforeImg = await loadImageElement(doc.compare.beforeDataUrl).catch(() => null);
  }
  return { baseImg, overlayCache, beforeImg };
}

export async function exportDeckAsHtml(
  deckMeta: SnapDeckMeta,
  slides: SnapSlideMeta[],
  quality: HtmlExportQuality,
  onProgress?: (p: DeckExportProgress) => void,
  signal?: AbortSignal
): Promise<{ status: 'success' | 'canceled'; filePath?: string }> {
  const payloads: HtmlSlidePayload[] = [];
  const mime = quality === 'crisp' ? 'image/png' : 'image/jpeg';
  const q = quality === 'crisp' ? undefined : 0.9;

  for (let i = 0; i < slides.length; i++) {
    if (signal?.aborted) throw new DOMException('Export cancelled', 'AbortError');
    const meta = slides[i];
    onProgress?.({
      current: i + 1,
      total: slides.length,
      stage: `Rendering HTML slide ${i + 1} / ${slides.length}…`,
    });

    const doc = await loadSlideDocument(meta.id);
    if (!doc) continue;
    const { baseImg, overlayCache, beforeImg } = await decodeDocResources(doc);
    const afterCanvas = renderDocumentToExportCanvas(doc, baseImg, overlayCache);
    const afterDataUrl = afterCanvas.toDataURL(mime, q);

    let beforeDataUrl: string | undefined;
    if (doc.compare && beforeImg) {
      const bCanvas = document.createElement('canvas');
      bCanvas.width = beforeImg.naturalWidth || doc.compare.beforeWidth;
      bCanvas.height = beforeImg.naturalHeight || doc.compare.beforeHeight;
      const bCtx = bCanvas.getContext('2d');
      if (bCtx) {
        bCtx.drawImage(beforeImg, 0, 0, bCanvas.width, bCanvas.height);
        beforeDataUrl = bCanvas.toDataURL(mime, q);
      } else {
        beforeDataUrl = doc.compare.beforeDataUrl;
      }
    }

    payloads.push({
      title: meta.title,
      note: meta.note,
      afterDataUrl,
      beforeDataUrl,
      beforeLabel: doc.compare?.beforeLabel,
      afterLabel: doc.compare?.afterLabel,
      initialSplit: doc.compare?.initialSplit,
      width: afterCanvas.width,
      height: afterCanvas.height,
    });
    if (i < slides.length - 1) await yieldToMain();
  }

  const html = generateStandaloneSlideshowHtml(deckMeta.title, payloads);
  const bytes = new TextEncoder().encode(html);
  const fileName = `${sanitizeFileName(deckMeta.title, 'presentation')}.html`;
  return saveOutputBytes(bytes, fileName, 'HTML Slideshow', ['html'], 'text/html;charset=utf-8');
}

export async function exportDeckAsPdf(
  deckMeta: SnapDeckMeta,
  slides: SnapSlideMeta[],
  onProgress?: (p: DeckExportProgress) => void,
  signal?: AbortSignal
): Promise<{ status: 'success' | 'canceled'; filePath?: string }> {
  const pdfPages: PdfJpegPage[] = [];

  for (let i = 0; i < slides.length; i++) {
    if (signal?.aborted) throw new DOMException('Export cancelled', 'AbortError');
    const meta = slides[i];
    onProgress?.({
      current: i + 1,
      total: slides.length,
      stage: `Encoding PDF page ${i + 1} / ${slides.length}…`,
    });

    const doc = await loadSlideDocument(meta.id);
    if (!doc) continue;
    const { baseImg, overlayCache, beforeImg } = await decodeDocResources(doc);
    const canvas = renderSlideToExportCanvas(doc, baseImg, overlayCache, beforeImg);
    const blob = await canvasToBlob(canvas, 'image/jpeg', 0.94);
    const jpegBytes = new Uint8Array(await blob.arrayBuffer());
    pdfPages.push({ jpegBytes, widthPx: canvas.width, heightPx: canvas.height });

    if (i < slides.length - 1) await yieldToMain();
  }

  if (pdfPages.length === 0) {
    throw new Error('No slides available to export.');
  }

  const pdfBytes = buildPdfFromJpegPages(pdfPages);
  const fileName = `${sanitizeFileName(deckMeta.title, 'presentation')}.pdf`;
  return saveOutputBytes(pdfBytes, fileName, 'PDF Document', ['pdf'], 'application/pdf');
}

export async function exportDeckAsPngFolder(
  deckMeta: SnapDeckMeta,
  slides: SnapSlideMeta[],
  onProgress?: (p: DeckExportProgress) => void,
  signal?: AbortSignal
): Promise<{ status: 'success' | 'canceled'; folderPath?: string; count: number }> {
  const canPickFolder =
    typeof window.electronAPI?.pickFolder === 'function' &&
    typeof window.electronAPI?.saveFileDirect === 'function';

  let targetFolder: string | null = null;
  if (canPickFolder) {
    targetFolder = await window.electronAPI!.pickFolder!();
    if (!targetFolder) {
      return { status: 'canceled', count: 0 };
    }
  }

  const sep = targetFolder && targetFolder.includes('\\') ? '\\' : '/';
  const normalizedFolder = targetFolder ? targetFolder.replace(/[\\/]+$/, '') : null;
  const deckSlug = sanitizeFileName(deckMeta.title, 'deck');
  let exportedCount = 0;

  for (let i = 0; i < slides.length; i++) {
    if (signal?.aborted) throw new DOMException('Export cancelled', 'AbortError');
    const meta = slides[i];
    onProgress?.({
      current: i + 1,
      total: slides.length,
      stage: `Saving PNG ${i + 1} / ${slides.length}…`,
    });

    const doc = await loadSlideDocument(meta.id);
    if (!doc) continue;
    const { baseImg, overlayCache, beforeImg } = await decodeDocResources(doc);
    const canvas = renderSlideToExportCanvas(doc, baseImg, overlayCache, beforeImg);
    const blob = await canvasToBlob(canvas, 'image/png');
    const numPrefix = String(i + 1).padStart(2, '0');
    const slideSlug = sanitizeFileName(meta.title, `slide_${numPrefix}`);
    const fileName = `${numPrefix}_${slideSlug}.png`;

    if (normalizedFolder && window.electronAPI?.saveFileDirect) {
      const bytes = new Uint8Array(await blob.arrayBuffer());
      const fullPath = `${normalizedFolder}${sep}${fileName}`;
      await window.electronAPI.saveFileDirect(bytes, fullPath);
    } else {
      triggerBrowserDownload(blob, `${deckSlug}_${fileName}`);
    }
    exportedCount += 1;
    if (i < slides.length - 1) await yieldToMain();
  }

  return {
    status: 'success',
    folderPath: normalizedFolder ?? undefined,
    count: exportedCount,
  };
}

export async function exportDeckAsPackage(
  deckMeta: SnapDeckMeta,
  slides: SnapSlideMeta[],
  onProgress?: (p: DeckExportProgress) => void,
  signal?: AbortSignal
): Promise<{ status: 'success' | 'canceled'; filePath?: string }> {
  const pkg = await buildSnapDeckPackage(deckMeta, slides, loadSlideDocument, onProgress, signal);
  const bytes = new TextEncoder().encode(JSON.stringify(pkg, null, 2));
  const fileName = `${sanitizeFileName(deckMeta.title, 'presentation')}.snapdeck.json`;
  return saveOutputBytes(
    bytes,
    fileName,
    'Snap Deck Project',
    ['json'],
    'application/json;charset=utf-8'
  );
}
