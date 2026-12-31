import React, { useEffect, useRef, useState } from 'react';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  Camera,
  ChevronDown,
  ClipboardPaste,
  Columns2,
  Copy,
  FileUp,
  GripVertical,
  MonitorSmartphone,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { SnapSlideMeta } from '../../../types/snapDeck';

interface SnapSlideCardProps {
  slide: SnapSlideMeta;
  index: number;
  isActive: boolean;
  isPendingReplace: boolean;
  isPendingCompare: boolean;
  showSdbCapture: boolean;
  replaceKeepAnnotations: boolean;
  onSelect: (slideId: string) => void | Promise<unknown>;
  onRename: (slideId: string, newTitle: string) => void | Promise<unknown>;
  onReplaceFromClipboard: (slideId: string) => void;
  onStartReplaceWithFile: (slideId: string) => void;
  onStartReplaceWithSdb: (slideId: string) => void;
  onToggleKeepAnnotations: (keep: boolean) => void;
  onCompareFromClipboard: (slideId: string) => void;
  onCompareWithPrevious: (slideId: string) => void | Promise<unknown>;
  onStartCompareWithFile: (slideId: string) => void;
  onDuplicate: (slideId: string) => void | Promise<unknown>;
  onDelete: (slideId: string) => void | Promise<unknown>;
}

const SnapSlideCard: React.FC<SnapSlideCardProps> = ({
  slide,
  index,
  isActive,
  isPendingReplace,
  isPendingCompare,
  showSdbCapture,
  replaceKeepAnnotations,
  onSelect,
  onRename,
  onReplaceFromClipboard,
  onStartReplaceWithFile,
  onStartReplaceWithSdb,
  onToggleKeepAnnotations,
  onCompareFromClipboard,
  onCompareWithPrevious,
  onStartCompareWithFile,
  onDuplicate,
  onDelete,
}) => {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: slide.id,
  });

  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [draftTitle, setDraftTitle] = useState(slide.title);
  const [openMenu, setOpenMenu] = useState<'none' | 'replace' | 'compare'>('none');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setDraftTitle(slide.title);
  }, [slide.title]);

  useEffect(() => {
    if (isEditingTitle) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [isEditingTitle]);

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    zIndex: isDragging ? 40 : openMenu !== 'none' ? 30 : undefined,
    opacity: isDragging ? 0.85 : 1,
  };

  const commitRename = () => {
    setIsEditingTitle(false);
    const trimmed = draftTitle.trim();
    if (trimmed && trimmed !== slide.title) {
      onRename(slide.id, trimmed);
    } else {
      setDraftTitle(slide.title);
    }
  };

  const indexLabel = String(index + 1).padStart(2, '0');

  return (
    <div
      ref={setNodeRef}
      style={style}
      onClick={() => {
        setOpenMenu('none');
        onSelect(slide.id);
      }}
      onMouseLeave={() => {
        if (openMenu !== 'none') setOpenMenu('none');
      }}
      className={`group relative rounded-xl border transition-colors cursor-pointer select-none ${
        isPendingReplace
          ? 'bg-amber-950/40 border-amber-400/70'
          : isPendingCompare
            ? 'bg-emerald-950/40 border-emerald-400/70'
            : isActive
              ? 'bg-indigo-950/55 border-indigo-400/80 shadow'
              : 'bg-[#0f172a] border-slate-800 hover:border-indigo-500/45'
      }`}
    >
      {/* Thumbnail Area */}
      <div className="relative h-[86px] bg-slate-950 rounded-t-[10px] overflow-hidden flex items-center justify-center">
        {slide.thumbnailDataUrl ? (
          <img
            src={slide.thumbnailDataUrl}
            alt={slide.title}
            loading="lazy"
            decoding="async"
            className="w-full h-full object-contain pointer-events-none"
          />
        ) : (
          <Camera size={18} className="text-slate-700" />
        )}

        {/* Drag Handle + Slide Index Badge */}
        <div
          {...attributes}
          {...listeners}
          onClick={(e) => e.stopPropagation()}
          title="Drag to reorder slide"
          className={`absolute top-1.5 left-1.5 flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[10px] font-mono font-bold cursor-grab active:cursor-grabbing ${
            isActive
              ? 'bg-indigo-600 text-white'
              : 'bg-[#090d16]/95 border border-slate-700 text-slate-300'
          }`}
        >
          <GripVertical size={10} className="opacity-70" />
          <span>{indexLabel}</span>
        </div>

        {/* Badges (Compare / Marks) */}
        <div className="absolute bottom-1 left-1.5 flex items-center gap-1 pointer-events-none">
          {slide.hasCompare && (
            <span className="px-1.5 py-0.5 rounded bg-emerald-600/95 text-[9px] font-bold text-white leading-none">
              B/A
            </span>
          )}
          {slide.annotationCount > 0 && (
            <span className="px-1.5 py-0.5 rounded bg-[#090d16]/95 border border-slate-700 text-[9px] font-mono text-slate-300 leading-none">
              {slide.annotationCount}
            </span>
          )}
        </div>

        {/* Hover Quick Action Bar (Zero-Blur) */}
        <div
          onClick={(e) => e.stopPropagation()}
          className="absolute top-1.5 right-1.5 flex items-center gap-0.5 p-0.5 rounded-lg bg-[#090d16]/95 border border-slate-700 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity"
        >
          <button
            type="button"
            onClick={() => {
              setOpenMenu('none');
              onReplaceFromClipboard(slide.id);
            }}
            className="p-1 rounded text-slate-300 hover:text-amber-300 hover:bg-slate-800"
            title="Replace from Clipboard (Ctrl+Shift+V for active)"
          >
            <RefreshCw size={11} />
          </button>
          <button
            type="button"
            onClick={() => setOpenMenu((m) => (m === 'replace' ? 'none' : 'replace'))}
            className="px-0.5 py-1 rounded text-slate-400 hover:text-white hover:bg-slate-800"
            title="Replace options (File / SDB / Keep Annotations)"
          >
            <ChevronDown size={10} />
          </button>
          <button
            type="button"
            onClick={() => setOpenMenu((m) => (m === 'compare' ? 'none' : 'compare'))}
            className={`p-1 rounded hover:bg-slate-800 ${
              slide.hasCompare ? 'text-emerald-300' : 'text-slate-300 hover:text-emerald-300'
            }`}
            title="Before / After Compare"
          >
            <Columns2 size={11} />
          </button>
          <button
            type="button"
            onClick={() => onDuplicate(slide.id)}
            className="p-1 rounded text-slate-300 hover:text-indigo-300 hover:bg-slate-800"
            title="Duplicate Slide (Step-by-step buildup)"
          >
            <Copy size={11} />
          </button>
          <button
            type="button"
            onClick={() => onDelete(slide.id)}
            className="p-1 rounded text-slate-400 hover:text-rose-300 hover:bg-rose-950/70"
            title="Delete Slide"
          >
            <Trash2 size={11} />
          </button>
        </div>
      </div>

      {/* Replace / Compare Dropdown Popover (Zero-Blur) */}
      {openMenu === 'replace' && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="absolute right-1 top-8 z-40 w-[178px] rounded-xl bg-[#0d1424] border border-amber-500/40 shadow-2xl p-1.5 text-[11px]"
        >
          <div className="px-2 py-1 text-[10px] font-bold text-amber-300 uppercase tracking-wider">
            Replace Slide #{index + 1}
          </div>
          <button
            type="button"
            onClick={() => {
              setOpenMenu('none');
              onReplaceFromClipboard(slide.id);
            }}
            className="w-full px-2 py-1.5 rounded-lg text-left text-slate-200 hover:bg-slate-800 flex items-center gap-2"
          >
            <ClipboardPaste size={12} className="text-rose-300" />
            <span>From Clipboard</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setOpenMenu('none');
              onStartReplaceWithFile(slide.id);
            }}
            className="w-full px-2 py-1.5 rounded-lg text-left text-slate-200 hover:bg-slate-800 flex items-center gap-2"
          >
            <FileUp size={12} className="text-indigo-300" />
            <span>Choose Image File…</span>
          </button>
          {showSdbCapture && (
            <button
              type="button"
              onClick={() => {
                setOpenMenu('none');
                onStartReplaceWithSdb(slide.id);
              }}
              className="w-full px-2 py-1.5 rounded-lg text-left text-slate-200 hover:bg-slate-800 flex items-center gap-2"
            >
              <MonitorSmartphone size={12} className="text-emerald-300" />
              <span>Capture via SDB</span>
            </button>
          )}
          <label className="mt-1 pt-1.5 px-2 pb-1 border-t border-slate-800 flex items-center gap-2 text-[10px] text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={replaceKeepAnnotations}
              onChange={(e) => onToggleKeepAnnotations(e.target.checked)}
              className="accent-indigo-500 rounded"
            />
            <span>Keep annotations</span>
          </label>
        </div>
      )}

      {openMenu === 'compare' && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="absolute right-1 top-8 z-40 w-[184px] rounded-xl bg-[#0d1424] border border-emerald-500/40 shadow-2xl p-1.5 text-[11px]"
        >
          <div className="px-2 py-1 text-[10px] font-bold text-emerald-300 uppercase tracking-wider">
            Before / After Compare
          </div>
          {index > 0 && (
            <button
              type="button"
              onClick={() => {
                setOpenMenu('none');
                onCompareWithPrevious(slide.id);
              }}
              className="w-full px-2 py-1.5 rounded-lg text-left text-slate-200 hover:bg-slate-800 flex items-center gap-2"
            >
              <Columns2 size={12} className="text-emerald-300" />
              <span>Compare with Slide #{index}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setOpenMenu('none');
              onCompareFromClipboard(slide.id);
            }}
            className="w-full px-2 py-1.5 rounded-lg text-left text-slate-200 hover:bg-slate-800 flex items-center gap-2"
          >
            <ClipboardPaste size={12} className="text-rose-300" />
            <span>Set Before (Clipboard)</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setOpenMenu('none');
              onStartCompareWithFile(slide.id);
            }}
            className="w-full px-2 py-1.5 rounded-lg text-left text-slate-200 hover:bg-slate-800 flex items-center gap-2"
          >
            <FileUp size={12} className="text-indigo-300" />
            <span>Set Before (File)…</span>
          </button>
        </div>
      )}

      {/* Footer Caption (Double-click to inline rename) */}
      <div
        className="px-2 py-1.5"
        onDoubleClick={(e) => {
          e.stopPropagation();
          setIsEditingTitle(true);
        }}
      >
        {isEditingTitle ? (
          <input
            ref={inputRef}
            type="text"
            value={draftTitle}
            onChange={(e) => setDraftTitle(e.target.value)}
            onClick={(e) => e.stopPropagation()}
            onBlur={commitRename}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter') commitRename();
              else if (e.key === 'Escape') {
                setDraftTitle(slide.title);
                setIsEditingTitle(false);
              }
            }}
            className="w-full h-5 px-1.5 rounded bg-slate-950 border border-indigo-400 text-[11px] text-white outline-none"
          />
        ) : (
          <div
            className="text-[11px] font-medium text-slate-200 truncate"
            title={`${slide.title} (Double-click to rename)`}
          >
            {slide.title}
          </div>
        )}
      </div>
    </div>
  );
};

export default React.memo(SnapSlideCard);
