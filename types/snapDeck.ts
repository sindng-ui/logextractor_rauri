import { AnnotatorDocument } from './screenshotAnnotator';

export interface SlideCompareConfig {
  beforeDataUrl: string;
  beforeWidth: number;
  beforeHeight: number;
  beforeLabel: string;
  afterLabel: string;
  /** Initial split ratio from 0.05 to 0.95 (default 0.5) */
  initialSplit: number;
}

export interface SnapSlideMeta {
  id: string;
  title: string;
  note?: string;
  width: number;
  height: number;
  annotationCount: number;
  hasCompare?: boolean;
  thumbnailDataUrl: string;
  updatedAt: number;
}

export interface SnapDeckMeta {
  id: string;
  title: string;
  description?: string;
  createdAt: number;
  updatedAt: number;
  slideCount: number;
  coverThumbnailDataUrl: string;
  slideOrder: string[];
}

export type SnapDeckPasteMode = 'append' | 'replace';

export type PresenterOverlayTool = 'none' | 'laser' | 'pen';

export interface SnapDeckPackageSlide {
  title: string;
  note?: string;
  document: AnnotatorDocument;
}

export interface SnapDeckPackageFile {
  format: 'happytool-snap-deck';
  version: 1;
  exportedAt: number;
  deck: {
    title: string;
    description?: string;
  };
  slides: SnapDeckPackageSlide[];
}

export type DeckExportFormat = 'html' | 'pdf' | 'png-folder' | 'package';

export type HtmlExportQuality = 'compact' | 'crisp';

export interface DeckExportProgress {
  current: number;
  total: number;
  stage: string;
}

export interface IncomingSnapImage {
  dataUrl: string;
  width: number;
  height: number;
  title?: string;
}

export const DEFAULT_COMPARE_BEFORE_LABEL = 'BEFORE';
export const DEFAULT_COMPARE_AFTER_LABEL = 'AFTER';
export const DEFAULT_COMPARE_SPLIT = 0.5;
export const DEFAULT_DECK_TITLE = 'Untitled Presentation';
