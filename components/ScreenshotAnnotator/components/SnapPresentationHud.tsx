import React from 'react';
import {
  ChevronLeft,
  ChevronRight,
  CircleDot,
  Eraser,
  Grid2x2,
  Maximize2,
  Minimize2,
  MonitorOff,
  Pencil,
  PencilLine,
  RotateCcw,
  Subtitles,
  X,
} from 'lucide-react';
import { PresenterOverlayTool } from '../../../types/snapDeck';

export const PRESENTER_PEN_COLORS = ['#ef4444', '#facc15', '#38bdf8'] as const;

interface SnapPresentationHudProps {
  currentIndex: number;
  totalSlides: number;
  slideTitle?: string;
  showCaption: boolean;
  isBlackout: boolean;
  hudVisible: boolean;
  overlayTool: PresenterOverlayTool;
  penColor: string;
  zoomPct: number;
  hasMultipleSlides: boolean;
  canJumpToEdit: boolean;
  isFullscreen: boolean;
  onHudMouseEnter: () => void;
  onHudMouseLeave: () => void;
  onPrev: () => void;
  onNext: () => void;
  onToggleLaser: () => void;
  onTogglePen: () => void;
  onChangePenColor: (color: string) => void;
  onClearPen: () => void;
  onResetZoom: () => void;
  onOpenOverview: () => void;
  onToggleBlackout: (active: boolean) => void;
  onToggleCaption: () => void;
  onJumpToEdit: () => void;
  onToggleFullscreen: () => void;
  onClose: () => void;
}

const SnapPresentationHud: React.FC<SnapPresentationHudProps> = ({
  currentIndex,
  totalSlides,
  slideTitle,
  showCaption,
  isBlackout,
  hudVisible,
  overlayTool,
  penColor,
  zoomPct,
  hasMultipleSlides,
  canJumpToEdit,
  isFullscreen,
  onHudMouseEnter,
  onHudMouseLeave,
  onPrev,
  onNext,
  onToggleLaser,
  onTogglePen,
  onChangePenColor,
  onClearPen,
  onResetZoom,
  onOpenOverview,
  onToggleBlackout,
  onToggleCaption,
  onJumpToEdit,
  onToggleFullscreen,
  onClose,
}) => {
  const progressPct = totalSlides > 0 ? ((currentIndex + 1) / totalSlides) * 100 : 100;

  return (
    <>
      {/* Top 2px Presentation Progress Bar */}
      <div className="absolute top-0 left-0 right-0 h-0.5 bg-slate-900 z-20 pointer-events-none">
        <div
          className="h-full bg-indigo-500 transition-all duration-150"
          style={{ width: `${progressPct}%` }}
        />
      </div>

      {/* Bottom-Left Caption Pill */}
      {showCaption && slideTitle && !isBlackout && (
        <div
          className={`absolute bottom-5 left-5 z-20 max-w-md px-3 py-1.5 rounded-xl bg-[#0d1424]/92 border border-slate-700/80 text-xs font-semibold text-slate-100 truncate transition-opacity duration-200 pointer-events-none ${
            hudVisible ? 'opacity-100' : 'opacity-80'
          }`}
        >
          <span className="font-mono text-indigo-300 mr-2">
            {String(currentIndex + 1).padStart(2, '0')}
          </span>
          <span>{slideTitle}</span>
        </div>
      )}

      {/* Auto-Hide Floating Control HUD (Zero-Blur) */}
      {!isBlackout && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          onMouseEnter={onHudMouseEnter}
          onMouseLeave={onHudMouseLeave}
          className={`absolute bottom-4 left-1/2 -translate-x-1/2 z-30 h-10 px-2 rounded-2xl bg-[#0d1424]/95 border border-slate-700/90 shadow-2xl flex items-center gap-1 transition-opacity duration-200 ${
            hudVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
          }`}
        >
          <button
            type="button"
            onClick={onPrev}
            disabled={currentIndex <= 0}
            className="w-7 h-7 rounded-lg text-slate-200 hover:bg-slate-800 disabled:opacity-30 flex items-center justify-center"
            title="Previous Slide (←)"
          >
            <ChevronLeft size={16} />
          </button>

          <span
            data-testid="presentation-slide-counter"
            className="px-2 text-xs font-mono font-bold text-slate-100 tabular-nums"
          >
            {currentIndex + 1} / {Math.max(1, totalSlides)}
          </span>

          <button
            type="button"
            onClick={onNext}
            disabled={currentIndex >= totalSlides - 1}
            className="w-7 h-7 rounded-lg text-slate-200 hover:bg-slate-800 disabled:opacity-30 flex items-center justify-center"
            title="Next Slide (→ / Space)"
          >
            <ChevronRight size={16} />
          </button>

          <div className="w-px h-5 bg-slate-700 mx-1" />

          <button
            type="button"
            onClick={onToggleLaser}
            className={`w-7 h-7 rounded-lg flex items-center justify-center ${
              overlayTool === 'laser'
                ? 'bg-rose-600 text-white'
                : 'text-slate-300 hover:bg-slate-800'
            }`}
            title="Laser Pointer (L)"
          >
            <CircleDot size={14} />
          </button>

          <button
            type="button"
            onClick={onTogglePen}
            className={`w-7 h-7 rounded-lg flex items-center justify-center ${
              overlayTool === 'pen'
                ? 'bg-indigo-600 text-white'
                : 'text-slate-300 hover:bg-slate-800'
            }`}
            title="Temporary Pen (P)"
          >
            <Pencil size={14} />
          </button>

          {overlayTool === 'pen' && (
            <div className="flex items-center gap-1 px-1">
              {PRESENTER_PEN_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => onChangePenColor(c)}
                  style={{ backgroundColor: c }}
                  className={`w-3.5 h-3.5 rounded-full border ${
                    penColor === c ? 'border-white scale-110' : 'border-white/30'
                  }`}
                />
              ))}
              <button
                type="button"
                onClick={onClearPen}
                className="w-6 h-6 rounded text-slate-300 hover:bg-slate-800 flex items-center justify-center"
                title="Clear Pen Ink (E)"
              >
                <Eraser size={12} />
              </button>
            </div>
          )}

          {zoomPct !== 100 && (
            <button
              type="button"
              onClick={onResetZoom}
              className="px-1.5 h-7 rounded-lg bg-slate-800 text-[11px] font-mono text-indigo-300 hover:text-white flex items-center gap-1"
              title="Reset Zoom (0)"
            >
              <RotateCcw size={11} />
              <span>{zoomPct}%</span>
            </button>
          )}

          <div className="w-px h-5 bg-slate-700 mx-1" />

          {hasMultipleSlides && (
            <button
              type="button"
              onClick={onOpenOverview}
              className="w-7 h-7 rounded-lg text-slate-300 hover:bg-slate-800 flex items-center justify-center"
              title="Slide Grid Overview (G)"
            >
              <Grid2x2 size={14} />
            </button>
          )}

          <button
            type="button"
            onClick={() => onToggleBlackout(true)}
            className="w-7 h-7 rounded-lg text-slate-300 hover:bg-slate-800 flex items-center justify-center"
            title="Black Screen (B)"
          >
            <MonitorOff size={14} />
          </button>

          <button
            type="button"
            onClick={onToggleCaption}
            className={`w-7 h-7 rounded-lg flex items-center justify-center ${
              showCaption ? 'text-indigo-300 hover:bg-slate-800' : 'text-slate-500 hover:bg-slate-800'
            }`}
            title="Toggle Caption (C)"
          >
            <Subtitles size={14} />
          </button>

          {canJumpToEdit && (
            <button
              type="button"
              onClick={onJumpToEdit}
              className="w-7 h-7 rounded-lg text-slate-300 hover:text-amber-300 hover:bg-slate-800 flex items-center justify-center"
              title="Edit Current Slide (Ctrl+E)"
            >
              <PencilLine size={14} />
            </button>
          )}

          <button
            type="button"
            onClick={onToggleFullscreen}
            className="w-7 h-7 rounded-lg text-slate-300 hover:bg-slate-800 flex items-center justify-center"
            title={isFullscreen ? 'Switch to Windowed Presentation' : 'Switch to Fullscreen'}
          >
            {isFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
          </button>

          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 rounded-lg bg-rose-600/80 hover:bg-rose-500 text-white flex items-center justify-center ml-0.5"
            title="Exit Presentation (Esc)"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* Pure Black Screen Overlay (B) */}
      {isBlackout && (
        <div
          data-testid="snap-blackout-overlay"
          onClick={() => onToggleBlackout(false)}
          className="fixed inset-0 z-[9100] bg-black flex items-end justify-center pb-6 cursor-pointer"
        >
          <span className="text-[11px] font-mono text-slate-700">
            Black screen · Press B or Esc to resume
          </span>
        </div>
      )}
    </>
  );
};

export default React.memo(SnapPresentationHud);
