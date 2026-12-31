import React from 'react';
import { ArrowLeftRight, Columns2, Eye, EyeOff, RefreshCw, Trash2 } from 'lucide-react';
import { SlideCompareConfig } from '../../../types/snapDeck';
import { clampSplitRatio } from '../../../utils/snapCompareRenderer';

interface SnapCompareControlBarProps {
  compare: SlideCompareConfig;
  isPreviewSplit: boolean;
  onTogglePreviewSplit: () => void;
  onUpdateCompare: (next: SlideCompareConfig) => void;
  onSwapImages: () => void;
  onReplaceBeforeFromClipboard: () => void;
  onRemoveCompare: () => void;
}

const SnapCompareControlBar: React.FC<SnapCompareControlBarProps> = ({
  compare,
  isPreviewSplit,
  onTogglePreviewSplit,
  onUpdateCompare,
  onSwapImages,
  onReplaceBeforeFromClipboard,
  onRemoveCompare,
}) => {
  const splitPct = Math.round(clampSplitRatio(compare.initialSplit) * 100);

  return (
    <div className="h-10 shrink-0 px-3 bg-[#0d1424] border-b border-emerald-500/30 flex items-center justify-between gap-2 overflow-x-auto custom-scrollbar select-none z-20">
      <div className="flex items-center gap-2 min-w-0">
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/35 text-[11px] font-bold text-emerald-300 shrink-0">
          <Columns2 size={12} />
          <span>Before / After</span>
        </span>

        <button
          type="button"
          onClick={onTogglePreviewSplit}
          className={`h-7 px-2 rounded-lg border text-[11px] font-semibold flex items-center gap-1.5 transition-colors shrink-0 ${
            isPreviewSplit
              ? 'bg-emerald-600 border-emerald-400/50 text-white'
              : 'bg-slate-900 border-slate-700 text-slate-300 hover:text-white'
          }`}
          title="Toggle live curtain split preview (annotations edit on After image)"
        >
          {isPreviewSplit ? <Eye size={12} /> : <EyeOff size={12} />}
          <span>{isPreviewSplit ? 'Split Preview' : 'Edit After'}</span>
        </button>

        <div className="flex items-center gap-1.5 shrink-0">
          <span className="text-[10px] font-mono text-slate-400">Split {splitPct}%</span>
          <input
            type="range"
            min={5}
            max={95}
            value={splitPct}
            onChange={(e) =>
              onUpdateCompare({
                ...compare,
                initialSplit: clampSplitRatio(Number(e.target.value) / 100),
              })
            }
            className="w-24 accent-emerald-500 cursor-pointer"
          />
        </div>

        <div className="hidden lg:flex items-center gap-1 shrink-0">
          <input
            type="text"
            value={compare.beforeLabel}
            onChange={(e) => onUpdateCompare({ ...compare, beforeLabel: e.target.value })}
            placeholder="BEFORE"
            className="w-20 h-6 px-1.5 rounded bg-slate-950 border border-slate-800 text-[10px] font-semibold text-rose-200 focus:border-rose-400/60 focus:outline-none"
            title="Before label"
          />
          <span className="text-[10px] text-slate-600">vs</span>
          <input
            type="text"
            value={compare.afterLabel}
            onChange={(e) => onUpdateCompare({ ...compare, afterLabel: e.target.value })}
            placeholder="AFTER"
            className="w-20 h-6 px-1.5 rounded bg-slate-950 border border-slate-800 text-[10px] font-semibold text-emerald-200 focus:border-emerald-400/60 focus:outline-none"
            title="After label"
          />
        </div>
      </div>

      <div className="flex items-center gap-1 shrink-0">
        <button
          type="button"
          onClick={onSwapImages}
          className="h-7 px-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[11px] text-slate-200 flex items-center gap-1"
          title="Swap Before and After images"
        >
          <ArrowLeftRight size={11} />
          <span className="hidden sm:inline">Swap</span>
        </button>
        <button
          type="button"
          onClick={onReplaceBeforeFromClipboard}
          className="h-7 px-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[11px] text-slate-200 flex items-center gap-1"
          title="Replace Before image from clipboard"
        >
          <RefreshCw size={11} />
          <span className="hidden sm:inline">Before</span>
        </button>
        <button
          type="button"
          onClick={onRemoveCompare}
          className="h-7 px-2 rounded-lg bg-slate-900 hover:bg-rose-950 border border-slate-700 hover:border-rose-500/40 text-[11px] text-slate-400 hover:text-rose-300 flex items-center gap-1"
          title="Remove Before/After comparison from this slide"
        >
          <Trash2 size={11} />
        </button>
      </div>
    </div>
  );
};

export default React.memo(SnapCompareControlBar);
