import React, { useMemo, useState } from 'react';
import { Copy, FileUp, Layers, Play, Plus, Search, Trash2 } from 'lucide-react';
import { SnapDeckMeta } from '../../../types/snapDeck';

interface SnapDeckListDrawerProps {
  decks: SnapDeckMeta[];
  activeDeckId: string | null;
  onOpenDeck: (deckId: string) => void | Promise<unknown>;
  onPresentDeck: (deckId: string) => void | Promise<unknown>;
  onNewDeck: () => void | Promise<unknown>;
  onImportDeckFile: () => void;
  onDuplicateDeck: (deckId: string) => void | Promise<unknown>;
  onDeleteDeck: (deckId: string) => void | Promise<unknown>;
}

function formatRelativeTime(ts: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'just now';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

const SnapDeckListDrawer: React.FC<SnapDeckListDrawerProps> = ({
  decks,
  activeDeckId,
  onOpenDeck,
  onPresentDeck,
  onNewDeck,
  onImportDeckFile,
  onDuplicateDeck,
  onDeleteDeck,
}) => {
  const [query, setQuery] = useState('');

  const filteredDecks = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return decks;
    return decks.filter((d) => d.title.toLowerCase().includes(q));
  }, [decks, query]);

  return (
    <div className="flex-1 flex flex-col min-h-0">
      {/* Search + Actions */}
      <div className="p-2.5 border-b border-slate-800 space-y-2">
        <div className="relative">
          <Search
            size={12}
            className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500 pointer-events-none"
          />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search saved decks…"
            className="w-full h-7 pl-7 pr-2.5 rounded-lg bg-slate-950 border border-slate-800 focus:border-indigo-400/60 focus:outline-none text-xs text-slate-200 placeholder-slate-600"
          />
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onNewDeck}
            className="flex-1 h-7 rounded-lg bg-indigo-600/90 hover:bg-indigo-500 text-white text-[11px] font-semibold flex items-center justify-center gap-1 transition-colors"
          >
            <Plus size={12} />
            <span>New Deck</span>
          </button>
          <button
            type="button"
            onClick={onImportDeckFile}
            className="h-7 px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[11px] font-semibold flex items-center justify-center gap-1 transition-colors"
            title="Import .snapdeck.json package"
          >
            <FileUp size={12} />
            <span>Import</span>
          </button>
        </div>
      </div>

      {/* Deck Cards */}
      <div className="flex-1 overflow-y-auto custom-scrollbar p-2.5 space-y-2">
        {filteredDecks.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-4 text-slate-500 text-xs">
            <Layers size={24} className="mb-2 opacity-40" />
            <div>{decks.length === 0 ? 'No saved decks yet.' : 'No decks match your search.'}</div>
            <div className="text-[11px] mt-1">
              Build sequential slide decks and present with F5.
            </div>
          </div>
        ) : (
          filteredDecks.map((deck) => {
            const isCurrent = deck.id === activeDeckId;
            return (
              <div
                key={deck.id}
                onClick={() => onOpenDeck(deck.id)}
                className={`group rounded-xl border overflow-hidden cursor-pointer transition-colors ${
                  isCurrent
                    ? 'bg-indigo-950/50 border-indigo-400/60'
                    : 'bg-[#0f172a] border-slate-800 hover:border-indigo-500/40'
                }`}
              >
                <div className="relative h-24 bg-slate-950 flex items-center justify-center overflow-hidden">
                  {deck.coverThumbnailDataUrl ? (
                    <img
                      src={deck.coverThumbnailDataUrl}
                      alt={deck.title}
                      loading="lazy"
                      decoding="async"
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <Layers size={20} className="text-slate-700" />
                  )}

                  <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-[#090d16]/95 border border-slate-700 text-[9px] font-mono font-bold text-slate-200">
                    {deck.slideCount} {deck.slideCount === 1 ? 'slide' : 'slides'}
                  </span>

                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="absolute top-1.5 right-1.5 flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity"
                  >
                    {deck.slideCount > 0 && (
                      <button
                        type="button"
                        onClick={() => onPresentDeck(deck.id)}
                        className="p-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white"
                        title="Present Slideshow (F5)"
                      >
                        <Play size={11} fill="currentColor" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onDuplicateDeck(deck.id)}
                      className="p-1.5 rounded-lg bg-[#090d16]/95 border border-slate-700 text-slate-300 hover:text-indigo-300"
                      title="Duplicate Deck"
                    >
                      <Copy size={11} />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteDeck(deck.id)}
                      className="p-1.5 rounded-lg bg-[#090d16]/95 border border-slate-700 text-slate-400 hover:text-rose-300 hover:border-rose-500/50"
                      title="Delete Deck"
                    >
                      <Trash2 size={11} />
                    </button>
                  </div>
                </div>

                <div className="px-2.5 py-2 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[11px] font-semibold text-slate-200 truncate">
                      {deck.title}
                    </div>
                    <div className="text-[10px] text-slate-500">
                      {isCurrent ? 'Currently open' : 'Click to edit'}
                    </div>
                  </div>
                  <span className="text-[10px] text-slate-500 shrink-0">
                    {formatRelativeTime(deck.updatedAt)}
                  </span>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};

export default React.memo(SnapDeckListDrawer);
