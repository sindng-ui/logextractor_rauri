import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  FileCode2,
  FileJson,
  FileText,
  FolderOpen,
  Images,
  Loader2,
  X,
} from 'lucide-react';
import {
  DeckExportFormat,
  DeckExportProgress,
  HtmlExportQuality,
  SnapDeckMeta,
  SnapSlideMeta,
} from '../../../types/snapDeck';
import {
  exportDeckAsHtml,
  exportDeckAsPackage,
  exportDeckAsPdf,
  exportDeckAsPngFolder,
} from '../../../utils/snapDeckMediaExporter';

interface SnapDeckExportModalProps {
  isOpen: boolean;
  deck: SnapDeckMeta | null;
  slides: SnapSlideMeta[];
  onFlushBeforeExport: () => Promise<void>;
  onClose: () => void;
  addToast: (msg: string, type?: 'success' | 'error' | 'info' | 'warning') => void;
}

const SnapDeckExportModal: React.FC<SnapDeckExportModalProps> = ({
  isOpen,
  deck,
  slides,
  onFlushBeforeExport,
  onClose,
  addToast,
}) => {
  const [htmlQuality, setHtmlQuality] = useState<HtmlExportQuality>('compact');
  const [isExporting, setIsExporting] = useState(false);
  const [progress, setProgress] = useState<DeckExportProgress | null>(null);
  const [completedFolder, setCompletedFolder] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  // Reset completion banner & progress ONLY when the modal opens (never when isExporting transitions)
  useEffect(() => {
    if (!isOpen) return;
    setCompletedFolder(null);
    setProgress(null);
  }, [isOpen]);

  // Escape key dismissal while idle
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isExporting) {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isOpen, isExporting, onClose]);

  // Abort any in-flight export if modal unmounts unexpectedly
  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  if (!isOpen || !deck) return null;

  const runExport = async (format: DeckExportFormat) => {
    if (isExporting || slides.length === 0) return;
    setIsExporting(true);
    setCompletedFolder(null);
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      setProgress({ current: 0, total: slides.length, stage: 'Preparing slides…' });
      await onFlushBeforeExport();

      if (format === 'html') {
        const res = await exportDeckAsHtml(
          deck,
          slides,
          htmlQuality,
          setProgress,
          controller.signal
        );
        if (res.status === 'success') {
          addToast(`Exported standalone HTML slideshow (${slides.length} slides)`, 'success');
          onClose();
        }
      } else if (format === 'pdf') {
        const res = await exportDeckAsPdf(deck, slides, setProgress, controller.signal);
        if (res.status === 'success') {
          addToast(`Exported PDF presentation (${slides.length} pages)`, 'success');
          onClose();
        }
      } else if (format === 'png-folder') {
        const res = await exportDeckAsPngFolder(deck, slides, setProgress, controller.signal);
        if (res.status === 'success') {
          addToast(`Exported ${res.count} PNG slides`, 'success');
          if (res.folderPath) {
            setCompletedFolder(res.folderPath);
          } else {
            onClose();
          }
        }
      } else if (format === 'package') {
        const res = await exportDeckAsPackage(deck, slides, setProgress, controller.signal);
        if (res.status === 'success') {
          addToast('Exported editable .snapdeck.json project package', 'success');
          onClose();
        }
      }
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        addToast('Export cancelled', 'info');
      } else {
        console.error('[SnapDeckExport] Export failed:', err);
        addToast(err?.message || 'Failed to export deck', 'error');
      }
    } finally {
      abortRef.current = null;
      setIsExporting(false);
      setProgress(null);
    }
  };

  const handleCancelExport = () => {
    abortRef.current?.abort();
  };

  const progressPct =
    progress && progress.total > 0
      ? Math.min(100, Math.round((progress.current / progress.total) * 100))
      : 0;

  return (
    <div
      data-testid="snap-deck-export-modal"
      className="fixed inset-0 z-50 bg-[#050814]/80 flex items-center justify-center p-4 select-none"
      onClick={() => {
        if (!isExporting) onClose();
      }}
    >
      <div
        className="w-full max-w-xl bg-[#0f172a] border border-indigo-500/35 rounded-2xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 py-3 bg-[#111b33] border-b border-indigo-500/20 flex items-center justify-between">
          <div>
            <div className="text-sm font-bold text-slate-100">Export Slide Deck</div>
            <div className="text-[11px] text-slate-400">
              {deck.title} · {slides.length} {slides.length === 1 ? 'slide' : 'slides'}
            </div>
          </div>
          <button
            type="button"
            disabled={isExporting}
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 disabled:opacity-40"
          >
            <X size={15} />
          </button>
        </div>

        <div className="p-4 space-y-3">
          {/* 4 Export Format Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {/* 1. Standalone HTML Slideshow */}
            <div className="p-3 rounded-xl bg-slate-900 border border-slate-800 hover:border-indigo-400/50 flex flex-col justify-between gap-2.5">
              <div className="flex items-start gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-indigo-500/15 border border-indigo-400/30 text-indigo-300 flex items-center justify-center shrink-0">
                  <FileCode2 size={16} />
                </div>
                <div>
                  <div className="text-xs font-bold text-slate-100">HTML Slideshow (.html)</div>
                  <div className="text-[11px] text-slate-400 mt-0.5 leading-snug">
                    Single offline file with keyboard, zoom, laser & Before/After curtain.
                  </div>
                </div>
              </div>
              <div className="flex items-center justify-between gap-2 pt-1">
                <div className="flex bg-slate-950 p-0.5 rounded-lg border border-slate-800 text-[10px]">
                  <button
                    type="button"
                    disabled={isExporting}
                    onClick={() => setHtmlQuality('compact')}
                    className={`px-2 py-0.5 rounded font-semibold ${
                      htmlQuality === 'compact'
                        ? 'bg-indigo-600 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Compact
                  </button>
                  <button
                    type="button"
                    disabled={isExporting}
                    onClick={() => setHtmlQuality('crisp')}
                    className={`px-2 py-0.5 rounded font-semibold ${
                      htmlQuality === 'crisp'
                        ? 'bg-indigo-600 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Crisp PNG
                  </button>
                </div>
                <button
                  type="button"
                  disabled={isExporting}
                  onClick={() => void runExport('html')}
                  className="px-3 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white text-[11px] font-bold"
                >
                  Export
                </button>
              </div>
            </div>

            {/* 2. PDF Document */}
            <div className="p-3 rounded-xl bg-slate-900 border border-slate-800 hover:border-rose-400/50 flex flex-col justify-between gap-2.5">
              <div className="flex items-start gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-rose-500/15 border border-rose-400/30 text-rose-300 flex items-center justify-center shrink-0">
                  <FileText size={16} />
                </div>
                <div>
                  <div className="text-xs font-bold text-slate-100">PDF Document (.pdf)</div>
                  <div className="text-[11px] text-slate-400 mt-0.5 leading-snug">
                    Multi-page high-resolution PDF sized accurately to each slide.
                  </div>
                </div>
              </div>
              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  disabled={isExporting}
                  onClick={() => void runExport('pdf')}
                  className="px-3 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-40 text-white text-[11px] font-bold"
                >
                  Export PDF
                </button>
              </div>
            </div>

            {/* 3. PNG Image Folder */}
            <div className="p-3 rounded-xl bg-slate-900 border border-slate-800 hover:border-emerald-400/50 flex flex-col justify-between gap-2.5">
              <div className="flex items-start gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-emerald-500/15 border border-emerald-400/30 text-emerald-300 flex items-center justify-center shrink-0">
                  <Images size={16} />
                </div>
                <div>
                  <div className="text-xs font-bold text-slate-100">PNG Image Folder</div>
                  <div className="text-[11px] text-slate-400 mt-0.5 leading-snug">
                    Batch save numbered 01_title.png, 02_title.png… into a folder.
                  </div>
                </div>
              </div>
              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  disabled={isExporting}
                  onClick={() => void runExport('png-folder')}
                  className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-[11px] font-bold"
                >
                  Choose Folder
                </button>
              </div>
            </div>

            {/* 4. Editable .snapdeck.json Package */}
            <div className="p-3 rounded-xl bg-slate-900 border border-slate-800 hover:border-amber-400/50 flex flex-col justify-between gap-2.5">
              <div className="flex items-start gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-amber-500/15 border border-amber-400/30 text-amber-300 flex items-center justify-center shrink-0">
                  <FileJson size={16} />
                </div>
                <div>
                  <div className="text-xs font-bold text-slate-100">
                    Snap Deck Package (.snapdeck.json)
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5 leading-snug">
                    Share editable slides with all vector arrows, spotlights & Compare intact.
                  </div>
                </div>
              </div>
              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  disabled={isExporting}
                  onClick={() => void runExport('package')}
                  className="px-3 py-1 rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-40 text-white text-[11px] font-bold"
                >
                  Export Package
                </button>
              </div>
            </div>
          </div>

          {/* Live Progress Bar */}
          {isExporting && progress && (
            <div className="p-3 rounded-xl bg-slate-950 border border-indigo-500/30 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-2 text-indigo-200 font-medium">
                  <Loader2 size={13} className="animate-spin" />
                  <span>{progress.stage}</span>
                </span>
                <button
                  type="button"
                  onClick={handleCancelExport}
                  className="px-2 py-0.5 rounded bg-slate-800 hover:bg-rose-950 text-[11px] text-rose-300"
                >
                  Cancel
                </button>
              </div>
              <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-indigo-500 transition-all duration-150"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>
          )}

          {/* Completed PNG Folder Banner */}
          {completedFolder && !isExporting && (
            <div className="p-3 rounded-xl bg-emerald-950/40 border border-emerald-500/40 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0 text-xs text-emerald-200">
                <CheckCircle2 size={15} className="text-emerald-400 shrink-0" />
                <span className="truncate font-mono text-[11px]">{completedFolder}</span>
              </div>
              {window.electronAPI?.openExternal && (
                <button
                  type="button"
                  onClick={() => void window.electronAPI!.openExternal(completedFolder)}
                  className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold flex items-center gap-1.5 shrink-0"
                >
                  <FolderOpen size={12} />
                  <span>Open Folder</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default React.memo(SnapDeckExportModal);
