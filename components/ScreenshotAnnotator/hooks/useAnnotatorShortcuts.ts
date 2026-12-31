import { useEffect } from 'react';
import { AnnotationItem, AnnotatorDocument, AnnotatorTool } from '../../../types/screenshotAnnotator';
import { cloneAnnotation, translateAnnotation } from '../../../utils/annotatorGeometry';
import { generateUUID } from '../../../utils/uuid';

const TOOL_KEY_MAP: Record<string, AnnotatorTool> = {
  KeyV: 'select',
  Digit1: 'rect',
  Digit2: 'ellipse',
  Digit3: 'arrow',
  Digit4: 'step',
  Digit5: 'text',
  Digit6: 'highlighter',
  Digit7: 'mosaic',
  Digit8: 'freehand',
  KeyS: 'spotlight',
  KeyX: 'cutout',
  KeyC: 'crop',
};

interface UseAnnotatorShortcutsParams {
  isActive: boolean;
  isPresentationOpen: boolean;
  isExportModalOpen: boolean;
  hasPendingIncoming: boolean;
  isEditingText: boolean;
  doc: AnnotatorDocument | null;
  selectedId: string | null;
  isFrameOpen: boolean;
  isSdbPopoverOpen: boolean;
  isSdbAvailable: boolean;
  isDeckMode: boolean;
  hasActiveSlide: boolean;
  canPresent: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onCopyImage: () => void;
  onSaveImage: () => void;
  onTriggerSdbCapture: () => void;
  onAddAnnotation: (item: AnnotationItem) => void;
  onSetSelectedId: (id: string | null) => void;
  onDeleteAnnotation: (id: string) => void;
  onSetTool: (tool: AnnotatorTool) => void;
  onFitToViewport: () => void;
  onCloseFramePopover: () => void;
  onCloseSdbPopover: () => void;
  onStartPresentation: (fromCurrent: boolean) => void;
  onReplaceActiveSlideFromClipboard: () => void;
  onMoveActiveSlide: (delta: -1 | 1) => void;
  onNavigateSlide: (delta: -1 | 1) => void;
}

export function useAnnotatorShortcuts({
  isActive,
  isPresentationOpen,
  isExportModalOpen,
  hasPendingIncoming,
  isEditingText,
  doc,
  selectedId,
  isFrameOpen,
  isSdbPopoverOpen,
  isSdbAvailable,
  isDeckMode,
  hasActiveSlide,
  canPresent,
  onUndo,
  onRedo,
  onCopyImage,
  onSaveImage,
  onTriggerSdbCapture,
  onAddAnnotation,
  onSetSelectedId,
  onDeleteAnnotation,
  onSetTool,
  onFitToViewport,
  onCloseFramePopover,
  onCloseSdbPopover,
  onStartPresentation,
  onReplaceActiveSlideFromClipboard,
  onMoveActiveSlide,
  onNavigateSlide,
}: UseAnnotatorShortcutsParams) {
  useEffect(() => {
    if (!isActive || isPresentationOpen || isExportModalOpen) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (hasPendingIncoming || isEditingText) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      const ctrl = e.ctrlKey || e.metaKey;

      // PPT F5 / Shift+F5 Presentation launch
      if (e.key === 'F5' && !ctrl && !e.altKey) {
        if (canPresent) {
          e.preventDefault();
          onStartPresentation(e.shiftKey);
        }
        return;
      }

      // Deck Alt+Up / Alt+Down manual slide reordering
      if (e.altKey && !ctrl && isDeckMode && hasActiveSlide) {
        if (e.key === 'ArrowUp') {
          e.preventDefault();
          onMoveActiveSlide(-1);
          return;
        }
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          onMoveActiveSlide(1);
          return;
        }
      }

      if (ctrl && !e.altKey) {
        if (e.code === 'KeyZ') {
          e.preventDefault();
          if (e.shiftKey) onRedo();
          else onUndo();
          return;
        }
        if (e.code === 'KeyY') {
          e.preventDefault();
          onRedo();
          return;
        }
        // Ctrl+Shift+V: immediately replace active slide with clipboard image in Deck mode
        if (e.code === 'KeyV' && e.shiftKey && isDeckMode && hasActiveSlide) {
          e.preventDefault();
          onReplaceActiveSlideFromClipboard();
          return;
        }
        if (e.code === 'KeyC' && doc) {
          e.preventDefault();
          onCopyImage();
          return;
        }
        if (e.code === 'KeyS' && doc) {
          e.preventDefault();
          onSaveImage();
          return;
        }
        if (e.code === 'KeyD' && e.shiftKey && isSdbAvailable) {
          e.preventDefault();
          onTriggerSdbCapture();
          return;
        }
        if (e.code === 'KeyD' && !e.shiftKey && doc && selectedId) {
          e.preventDefault();
          const target = doc.annotations.find((a) => a.id === selectedId);
          if (target) {
            const cloned = translateAnnotation(
              cloneAnnotation(target, generateUUID(), doc.nextStepNumber),
              18,
              18
            );
            onAddAnnotation(cloned);
            onSetSelectedId(cloned.id);
          }
          return;
        }
        if (e.code === 'Digit0' && doc) {
          e.preventDefault();
          onFitToViewport();
          return;
        }
        return;
      }

      if (e.altKey) return;

      // Deck quick slide navigation via PageUp / PageDown
      if (isDeckMode && hasActiveSlide) {
        if (e.key === 'PageUp') {
          e.preventDefault();
          onNavigateSlide(-1);
          return;
        }
        if (e.key === 'PageDown') {
          e.preventDefault();
          onNavigateSlide(1);
          return;
        }
      }

      if (e.key === 'Escape') {
        if (isSdbPopoverOpen) onCloseSdbPopover();
        else if (isFrameOpen) onCloseFramePopover();
        else if (selectedId) onSetSelectedId(null);
        else onSetTool('select');
        return;
      }

      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedId) {
        e.preventDefault();
        onDeleteAnnotation(selectedId);
        return;
      }

      if (!doc) return;
      const mappedTool = TOOL_KEY_MAP[e.code];
      if (mappedTool) {
        e.preventDefault();
        onSetTool(mappedTool);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    isActive,
    isPresentationOpen,
    isExportModalOpen,
    hasPendingIncoming,
    isEditingText,
    doc,
    selectedId,
    isFrameOpen,
    isSdbPopoverOpen,
    isSdbAvailable,
    isDeckMode,
    hasActiveSlide,
    canPresent,
    onUndo,
    onRedo,
    onCopyImage,
    onSaveImage,
    onTriggerSdbCapture,
    onAddAnnotation,
    onSetSelectedId,
    onDeleteAnnotation,
    onSetTool,
    onFitToViewport,
    onCloseFramePopover,
    onCloseSdbPopover,
    onStartPresentation,
    onReplaceActiveSlideFromClipboard,
    onMoveActiveSlide,
    onNavigateSlide,
  ]);
}
