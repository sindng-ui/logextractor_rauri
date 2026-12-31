import { AnnotatorDocument } from '../types/screenshotAnnotator';
import { loadImageElement } from './annotatorImageOps';
import { loadSlideDocument } from './snapDeckStorage';

interface CachedSlideEntry {
  doc: AnnotatorDocument;
  baseImg?: HTMLImageElement;
  baseUrl?: string;
  beforeImg?: HTMLImageElement;
  beforeUrl?: string;
}

export class SnapSlideCache {
  private readonly maxEntries: number;
  private readonly entries = new Map<string, CachedSlideEntry>();
  private readonly inFlightLoads = new Map<string, Promise<AnnotatorDocument | null>>();

  constructor(maxEntries = 6) {
    this.maxEntries = Math.max(2, maxEntries);
  }

  get size(): number {
    return this.entries.size;
  }

  has(slideId: string): boolean {
    return this.entries.has(slideId);
  }

  private touch(slideId: string, entry: CachedSlideEntry): void {
    this.entries.delete(slideId);
    this.entries.set(slideId, entry);
    while (this.entries.size > this.maxEntries) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey === undefined) break;
      this.entries.delete(oldestKey);
    }
  }

  getDoc(slideId: string): AnnotatorDocument | null {
    const entry = this.entries.get(slideId);
    if (!entry) return null;
    this.touch(slideId, entry);
    return entry.doc;
  }

  putDoc(slideId: string, doc: AnnotatorDocument): void {
    const existing = this.entries.get(slideId);
    const next: CachedSlideEntry = {
      doc,
      baseImg: existing && existing.baseUrl === doc.baseDataUrl ? existing.baseImg : undefined,
      baseUrl: existing && existing.baseUrl === doc.baseDataUrl ? existing.baseUrl : undefined,
      beforeImg:
        existing &&
        doc.compare?.beforeDataUrl &&
        existing.beforeUrl === doc.compare.beforeDataUrl
          ? existing.beforeImg
          : undefined,
      beforeUrl:
        existing &&
        doc.compare?.beforeDataUrl &&
        existing.beforeUrl === doc.compare.beforeDataUrl
          ? existing.beforeUrl
          : undefined,
    };
    this.touch(slideId, next);
  }

  async getOrLoadDoc(
    slideId: string,
    loader: (id: string) => Promise<AnnotatorDocument | null> = loadSlideDocument
  ): Promise<AnnotatorDocument | null> {
    const cached = this.getDoc(slideId);
    if (cached) return cached;

    const pending = this.inFlightLoads.get(slideId);
    if (pending) return pending;

    const promise = loader(slideId)
      .then((doc) => {
        if (this.inFlightLoads.get(slideId) !== promise) {
          return doc;
        }
        this.inFlightLoads.delete(slideId);
        if (doc) {
          this.putDoc(slideId, doc);
        }
        return doc;
      })
      .catch((err) => {
        if (this.inFlightLoads.get(slideId) === promise) {
          this.inFlightLoads.delete(slideId);
        }
        throw err;
      });

    this.inFlightLoads.set(slideId, promise);
    return promise;
  }

  getCachedImage(slideId: string, role: 'base' | 'before', dataUrl: string): HTMLImageElement | null {
    const entry = this.entries.get(slideId);
    if (!entry) return null;
    if (role === 'base' && entry.baseUrl === dataUrl && entry.baseImg) {
      return entry.baseImg;
    }
    if (role === 'before' && entry.beforeUrl === dataUrl && entry.beforeImg) {
      return entry.beforeImg;
    }
    return null;
  }

  async getOrDecodeImage(
    slideId: string,
    role: 'base' | 'before',
    dataUrl: string
  ): Promise<HTMLImageElement> {
    const cached = this.getCachedImage(slideId, role, dataUrl);
    if (cached) return cached;

    const img = await loadImageElement(dataUrl);
    if (typeof img.decode === 'function') {
      try {
        await img.decode();
      } catch {
        // Ignore decode rejection in environments where onload already decoded pixels
      }
    }

    const entry = this.entries.get(slideId);
    if (entry) {
      if (role === 'base') {
        entry.baseImg = img;
        entry.baseUrl = dataUrl;
      } else {
        entry.beforeImg = img;
        entry.beforeUrl = dataUrl;
      }
      this.touch(slideId, entry);
    }
    return img;
  }

  invalidate(slideId: string): void {
    this.entries.delete(slideId);
    this.inFlightLoads.delete(slideId);
  }

  prefetchAdjacent(
    slideIds: string[],
    activeIndex: number,
    loader: (id: string) => Promise<AnnotatorDocument | null> = loadSlideDocument,
    decodeImages = true
  ): void {
    const neighbors = [activeIndex + 1, activeIndex - 1].filter(
      (idx) => idx >= 0 && idx < slideIds.length
    );

    for (const idx of neighbors) {
      const targetId = slideIds[idx];
      if (!targetId) continue;
      void this.getOrLoadDoc(targetId, loader)
        .then(async (doc) => {
          if (!doc || !decodeImages || typeof Image === 'undefined') return;
          await this.getOrDecodeImage(targetId, 'base', doc.baseDataUrl).catch(() => {});
          if (doc.compare?.beforeDataUrl) {
            await this.getOrDecodeImage(targetId, 'before', doc.compare.beforeDataUrl).catch(
              () => {}
            );
          }
        })
        .catch(() => {});
    }
  }

  clear(): void {
    this.entries.clear();
    this.inFlightLoads.clear();
  }
}

export const snapSlideCache = new SnapSlideCache(6);
