import React from 'react';
import { Camera, Grid2x2, X } from 'lucide-react';
import { SnapSlideMeta } from '../../../types/snapDeck';

interface SnapSlideOverviewGridProps {
  deckTitle: string;
  slides: SnapSlideMeta[];
  currentIndex: number;
  onSelectIndex: (index: number) => void;
  onClose: () => void;
}

const SnapSlideOverviewGrid: React.FC<SnapSlideOverviewGridProps> = ({
  deckTitle,
  slides,
  currentIndex,
  onSelectIndex,
  onClose,
}) => {
  return (
    <div
      data-testid="snap-overview-grid"
      className="fixed inset-0 z-[9200] bg-[#050811]/95 flex flex-col select-none"
      onClick={onClose}
    >
      <div
        className="h-14 px-6 border-b border-slate-800 flex items-center justify-between shrink-0"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5">
          <Grid2x2 size={16} className="text-indigo-400" />
          <span className="text-sm font-bold text-slate-100">{deckTitle}</span>
          <span className="px-2 py-0.5 rounded bg-slate-900 border border-slate-800 text-xs font-mono text-slate-400">
            {slides.length} slides
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="h-8 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200 flex items-center gap-1.5"
        >
          <X size={14} />
          <span>Close (G / Esc)</span>
        </button>
      </div>

      <div
        className="flex-1 overflow-y-auto custom-scrollbar p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="max-w-6xl mx-auto grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
          {slides.map((slide, idx) => {
            const isCurrent = idx === currentIndex;
            return (
              <button
                key={slide.id}
                type="button"
                onClick={() => onSelectIndex(idx)}
                className={`group rounded-xl border overflow-hidden text-left transition-colors ${
                  isCurrent
                    ? 'bg-indigo-950/60 border-indigo-400 ring-2 ring-indigo-500/40'
                    : 'bg-[#0d1424] border-slate-800 hover:border-indigo-400/60'
                }`}
              >
                <div className="relative h-32 bg-slate-950 flex items-center justify-center overflow-hidden">
                  {slide.thumbnailDataUrl ? (
                    <img
                      src={slide.thumbnailDataUrl}
                      alt={slide.title}
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <Camera size={20} className="text-slate-700" />
                  )}
                  <span
                    className={`absolute top-2 left-2 px-1.5 py-0.5 rounded text-[10px] font-mono font-bold ${
                      isCurrent ? 'bg-indigo-600 text-white' : 'bg-[#090d16]/95 text-slate-300'
                    }`}
                  >
                    {String(idx + 1).padStart(2, '0')}
                  </span>
                  {slide.hasCompare && (
                    <span className="absolute top-2 right-2 px-1.5 py-0.5 rounded bg-emerald-600 text-[9px] font-bold text-white">
                      B/A
                    </span>
                  )}
                </div>
                <div className="px-2.5 py-2">
                  <div className="text-xs font-semibold text-slate-200 truncate">
                    {slide.title}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export default React.memo(SnapSlideOverviewGrid);
