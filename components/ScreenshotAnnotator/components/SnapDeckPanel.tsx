import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  DndContext,
  DragEndEvent,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { restrictToVerticalAxis } from '@dnd-kit/modifiers';
import {
  Check,
  ClipboardPaste,
  Download,
  FileUp,
  FolderOpen,
  Layers,
  Play,
  Plus,
  RefreshCw,
  Save,
  X,
} from 'lucide-react';
import { SnapDeckMeta, SnapDeckPasteMode, SnapSlideMeta } from '../../../types/snapDeck';
import SnapSlideCard from './SnapSlideCard';
import SnapDeckListDrawer from './SnapDeckListDrawer';

interface SnapDeckPanelProps {
  deck: SnapDeckMeta;
  deckList: SnapDeckMeta[];
  slides: SnapSlideMeta[];
  activeSlideId: string | null;
  pasteMode: SnapDeckPasteMode;
  replaceKeepAnnotations: boolean;
  pendingReplaceSlideId: string | null;
  pendingCompareSlideId: string | null;
  lastSavedAt: number | null;
  isBusy: boolean;
  showSdbCapture: boolean;
  onRenameDeck: (title: string) => void | Promise<unknown>;
  onSaveDeck: () => void | Promise<unknown>;
  onOpenExportModal: () => void;
  onNewDeck: () => void | Promise<unknown>;
  onOpenDeck: (deckId: string) => void | Promise<unknown>;
  onPresentDeck: (deckId: string) => void | Promise<unknown>;
  onImportDeckFile: () => void;
  onDuplicateDeck: (deckId: string) => void | Promise<unknown>;
  onDeleteDeck: (deckId: string) => void | Promise<unknown>;
  onCloseDeck: () => void | Promise<unknown>;
  onChangePasteMode: (mode: SnapDeckPasteMode) => void;
  onToggleKeepAnnotations: (keep: boolean) => void;
  onStartPresentation: (fromCurrent: boolean) => void | Promise<unknown>;
  onSelectSlide: (slideId: string) => void | Promise<unknown>;
  onReorderSlides: (activeId: string, overId: string) => void | Promise<unknown>;
  onRenameSlide: (slideId: string, title: string) => void | Promise<unknown>;
  onReplaceFromClipboard: (slideId: string) => void;
  onStartReplaceWithFile: (slideId: string) => void;
  onStartReplaceWithSdb: (slideId: string) => void;
  onCancelPendingTarget: () => void;
  onCompareFromClipboard: (slideId: string) => void;
  onCompareWithPrevious: (slideId: string) => void | Promise<unknown>;
  onStartCompareWithFile: (slideId: string) => void;
  onDuplicateSlide: (slideId: string) => void | Promise<unknown>;
  onDeleteSlide: (slideId: string) => void | Promise<unknown>;
  onPasteSlide: () => void | Promise<unknown>;
  onAddFiles: () => void;
}

function formatSavedTime(ts: number | null): string {
  if (!ts) return 'Auto-save';
  const d = new Date(ts);
  return `Saved ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

const SnapDeckPanel: React.FC<SnapDeckPanelProps> = ({
  deck,
  deckList,
  slides,
  activeSlideId,
  pasteMode,
  replaceKeepAnnotations,
  pendingReplaceSlideId,
  pendingCompareSlideId,
  lastSavedAt,
  isBusy,
  showSdbCapture,
  onRenameDeck,
  onSaveDeck,
  onOpenExportModal,
  onNewDeck,
  onOpenDeck,
  onPresentDeck,
  onImportDeckFile,
  onDuplicateDeck,
  onDeleteDeck,
  onCloseDeck,
  onChangePasteMode,
  onToggleKeepAnnotations,
  onStartPresentation,
  onSelectSlide,
  onReorderSlides,
  onRenameSlide,
  onReplaceFromClipboard,
  onStartReplaceWithFile,
  onStartReplaceWithSdb,
  onCancelPendingTarget,
  onCompareFromClipboard,
  onCompareWithPrevious,
  onStartCompareWithFile,
  onDuplicateSlide,
  onDeleteSlide,
  onPasteSlide,
  onAddFiles,
}) => {
  const [titleDraft, setTitleDraft] = useState(deck.title);
  const [panelTab, setPanelTab] = useState<'slides' | 'decks'>('slides');

  useEffect(() => {
    setTitleDraft(deck.title);
  }, [deck.id, deck.title]);

  const handleOpenDeckAndShowSlides = useCallback(
    (deckId: string) => {
      void onOpenDeck(deckId);
      setPanelTab('slides');
    },
    [onOpenDeck]
  );

  const handleNewDeckAndShowSlides = useCallback(() => {
    void onNewDeck();
    setPanelTab('slides');
  }, [onNewDeck]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (over && active.id !== over.id) {
      onReorderSlides(String(active.id), String(over.id));
    }
  };

  const commitTitle = () => {
    const trimmed = titleDraft.trim();
    if (trimmed && trimmed !== deck.title) {
      onRenameDeck(trimmed);
    } else if (!trimmed) {
      setTitleDraft(deck.title);
    }
  };

  const slideIds = useMemo(() => slides.map((s) => s.id), [slides]);

  const pendingReplaceIndex = pendingReplaceSlideId
    ? slides.findIndex((s) => s.id === pendingReplaceSlideId)
    : -1;
  const pendingCompareIndex = pendingCompareSlideId
    ? slides.findIndex((s) => s.id === pendingCompareSlideId)
    : -1;

  return (
    <aside
      data-testid="snap-deck-panel"
      className="w-[214px] shrink-0 bg-[#0b1120] border-r border-indigo-500/25 flex flex-col select-none z-20"
    >
      {/* Top Switcher Tabs (Slides | Decks) & Actions */}
      <div className="p-2 border-b border-slate-800 space-y-2">
        <div className="flex items-center justify-between gap-1">
          <div className="flex items-center bg-slate-950 p-0.5 rounded-lg border border-slate-800">
            <button
              type="button"
              data-testid="deck-panel-tab-slides"
              onClick={() => setPanelTab('slides')}
              className={`px-1.5 py-1 rounded-md text-[10px] font-bold flex items-center gap-1 transition-colors ${
                panelTab === 'slides'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
              title="Current deck slides"
            >
              <Layers size={11} />
              <span>Slides</span>
              <span className="font-mono text-[9px] opacity-85">{slides.length}</span>
            </button>
            <button
              type="button"
              data-testid="deck-panel-tab-decks"
              onClick={() => setPanelTab('decks')}
              className={`px-1.5 py-1 rounded-md text-[10px] font-bold flex items-center gap-1 transition-colors ${
                panelTab === 'decks'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
              title="Switch between saved slide decks"
            >
              <FolderOpen size={11} />
              <span>Decks</span>
              <span className="font-mono text-[9px] opacity-85">{deckList.length}</span>
            </button>
          </div>
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={handleNewDeckAndShowSlides}
              className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
              title="Create New Empty Deck"
            >
              <Plus size={12} />
            </button>
            <button
              type="button"
              onClick={onSaveDeck}
              className="p-1 rounded-lg text-slate-400 hover:text-emerald-300 hover:bg-slate-800"
              title="Save Deck Now"
            >
              <Save size={12} />
            </button>
            <button
              type="button"
              onClick={onOpenExportModal}
              disabled={slides.length === 0}
              className="p-1 rounded-lg text-slate-400 hover:text-indigo-300 hover:bg-slate-800 disabled:opacity-35"
              title="Export Deck (HTML / PDF / PNG / Package)"
            >
              <Download size={12} />
            </button>
            <button
              type="button"
              onClick={onCloseDeck}
              className="p-1 rounded-lg text-slate-400 hover:text-rose-300 hover:bg-slate-800"
              title="Exit Slide Deck Mode"
            >
              <X size={12} />
            </button>
          </div>
        </div>

        {panelTab === 'slides' && (
          <>
            {/* Inline Deck Title Input */}
            <input
              type="text"
              aria-label="Deck Title"
              value={titleDraft}
              onChange={(e) => setTitleDraft(e.target.value)}
              onBlur={commitTitle}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Enter') {
                  commitTitle();
                  (e.target as HTMLInputElement).blur();
                } else if (e.key === 'Escape') {
                  setTitleDraft(deck.title);
                  (e.target as HTMLInputElement).blur();
                }
              }}
              placeholder="Presentation title…"
              className="w-full h-7 px-2 rounded-lg bg-slate-950 border border-slate-800 focus:border-indigo-400/70 focus:outline-none text-xs font-semibold text-slate-100 placeholder-slate-600"
            />

            {/* Paste Mode Toggle (Append vs Replace) */}
            <div className="flex items-center justify-between gap-1.5">
              <div className="flex-1 flex bg-slate-950 p-0.5 rounded-lg border border-slate-800 text-[10px] font-semibold">
                <button
                  type="button"
                  onClick={() => onChangePasteMode('append')}
                  className={`flex-1 py-1 rounded-md flex items-center justify-center gap-1 transition-colors ${
                    pasteMode === 'append'
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                  title="Ctrl+V / SDB appends next slide automatically"
                >
                  <Plus size={10} />
                  <span>Append</span>
                </button>
                <button
                  type="button"
                  onClick={() => onChangePasteMode('replace')}
                  className={`flex-1 py-1 rounded-md flex items-center justify-center gap-1 transition-colors ${
                    pasteMode === 'replace'
                      ? 'bg-amber-600 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                  title="Ctrl+V / SDB replaces the currently selected slide"
                >
                  <RefreshCw size={10} />
                  <span>Replace</span>
                </button>
              </div>
            </div>

            {/* Present F5 Primary CTA */}
            <button
              type="button"
              disabled={slides.length === 0 || isBusy}
              onClick={() => onStartPresentation(false)}
              className="w-full h-8 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-colors active:scale-[0.99]"
              title="Start Fullscreen Presentation from Slide 1 (F5) · Shift+F5 from current slide"
            >
              <Play size={12} fill="currentColor" />
              <span>Present (F5)</span>
            </button>

            <div className="flex items-center justify-between text-[10px] text-slate-500 px-0.5">
              <span className="flex items-center gap-1">
                <Check size={10} className="text-emerald-400" />
                {isBusy ? 'Processing…' : formatSavedTime(lastSavedAt)}
              </span>
              <span className="font-mono">Alt+↑↓ Move</span>
            </div>
          </>
        )}
      </div>

      {panelTab === 'decks' ? (
        <SnapDeckListDrawer
          decks={deckList}
          activeDeckId={deck.id}
          onOpenDeck={handleOpenDeckAndShowSlides}
          onPresentDeck={onPresentDeck}
          onNewDeck={handleNewDeckAndShowSlides}
          onImportDeckFile={onImportDeckFile}
          onDuplicateDeck={onDuplicateDeck}
          onDeleteDeck={onDeleteDeck}
        />
      ) : (
        <>
          {/* Pending Replace / Compare Banner */}
      {(pendingReplaceIndex >= 0 || pendingCompareIndex >= 0) && (
        <div
          className={`px-2.5 py-2 border-b text-[11px] flex items-center justify-between gap-1.5 ${
            pendingReplaceIndex >= 0
              ? 'bg-amber-950/50 border-amber-500/40 text-amber-200'
              : 'bg-emerald-950/50 border-emerald-500/40 text-emerald-200'
          }`}
        >
          <span className="truncate">
            {pendingReplaceIndex >= 0
              ? `Replace #${pendingReplaceIndex + 1}: Paste/SDB`
              : `Before #${pendingCompareIndex + 1}: Paste/Drop`}
          </span>
          <button
            type="button"
            onClick={onCancelPendingTarget}
            className="px-1.5 py-0.5 rounded bg-slate-900 text-[10px] text-slate-300 hover:text-white shrink-0"
          >
            Cancel
          </button>
        </div>
      )}

      {/* Sortable Slide List */}
      <div className="flex-1 overflow-y-auto custom-scrollbar p-2 space-y-2">
        {slides.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-3 py-8 text-slate-500 text-[11px]">
            <ClipboardPaste size={22} className="mb-2 opacity-40" />
            <div className="font-semibold text-slate-400">Ready for slides</div>
            <div className="mt-1 leading-relaxed">
              Press <kbd className="px-1 py-0.5 rounded bg-slate-900 border border-slate-700 text-rose-300 font-mono text-[10px]">Ctrl+V</kbd>, capture SDB, or drop multiple images.
            </div>
          </div>
        ) : (
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            modifiers={[restrictToVerticalAxis]}
            onDragEnd={handleDragEnd}
          >
            <SortableContext items={slideIds} strategy={verticalListSortingStrategy}>
              {slides.map((slide, index) => (
                <SnapSlideCard
                  key={slide.id}
                  slide={slide}
                  index={index}
                  isActive={slide.id === activeSlideId}
                  isPendingReplace={slide.id === pendingReplaceSlideId}
                  isPendingCompare={slide.id === pendingCompareSlideId}
                  showSdbCapture={showSdbCapture}
                  replaceKeepAnnotations={replaceKeepAnnotations}
                  onSelect={onSelectSlide}
                  onRename={onRenameSlide}
                  onReplaceFromClipboard={onReplaceFromClipboard}
                  onStartReplaceWithFile={onStartReplaceWithFile}
                  onStartReplaceWithSdb={onStartReplaceWithSdb}
                  onToggleKeepAnnotations={onToggleKeepAnnotations}
                  onCompareFromClipboard={onCompareFromClipboard}
                  onCompareWithPrevious={onCompareWithPrevious}
                  onStartCompareWithFile={onStartCompareWithFile}
                  onDuplicate={onDuplicateSlide}
                  onDelete={onDeleteSlide}
                />
              ))}
            </SortableContext>
          </DndContext>
        )}
      </div>

      {/* Bottom Quick Add Buttons */}
      <div className="p-2 border-t border-slate-800 flex items-center gap-1.5">
        <button
          type="button"
          onClick={onPasteSlide}
          className="flex-1 h-8 rounded-lg bg-slate-800/90 hover:bg-indigo-600/80 border border-white/10 text-slate-200 hover:text-white text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-colors"
          title="Paste image from clipboard as next slide (Ctrl+V)"
        >
          <ClipboardPaste size={12} />
          <span>+ Paste</span>
        </button>
        <button
          type="button"
          onClick={onAddFiles}
          className="h-8 px-2.5 rounded-lg bg-slate-800/90 hover:bg-slate-700 border border-white/10 text-slate-300 hover:text-white text-[11px] font-semibold flex items-center justify-center gap-1 transition-colors"
          title="Add one or more image files as slides"
        >
          <FileUp size={12} />
        </button>
      </div>
        </>
      )}
    </aside>
  );
};

export default React.memo(SnapDeckPanel);
