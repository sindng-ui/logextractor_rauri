import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useToast } from '../../contexts/ToastContext';
import { isTauriEnvironment } from '../../utils/tauriBridge';
import { AnnotatorTool } from '../../types/screenshotAnnotator';
import { IncomingSnapImage } from '../../types/snapDeck';
import { computeDocumentLayout } from '../../utils/annotatorGeometry';
import { useAnnotatorState } from './hooks/useAnnotatorState';
import { useAnnotatorCanvasInteraction } from './hooks/useAnnotatorCanvasInteraction';
import { useAnnotatorSdbCapture } from './hooks/useAnnotatorSdbCapture';
import { useAnnotatorMediaIO } from './hooks/useAnnotatorMediaIO';
import { useAnnotatorShortcuts } from './hooks/useAnnotatorShortcuts';
import { useAnnotatorImageDecoding } from './hooks/useAnnotatorImageDecoding';
import { useAnnotatorDeckActions } from './hooks/useAnnotatorDeckActions';
import { useSnapDeck } from './hooks/useSnapDeck';
import AnnotatorHeader from './components/AnnotatorHeader';
import AnnotatorToolRail from './components/AnnotatorToolRail';
import AnnotatorStyleBar from './components/AnnotatorStyleBar';
import AnnotatorCanvasStage from './components/AnnotatorCanvasStage';
import AnnotatorEmptyState from './components/AnnotatorEmptyState';
import AnnotatorFramePopover from './components/AnnotatorFramePopover';
import AnnotatorSdbPopover from './components/AnnotatorSdbPopover';
import AnnotatorStitchModal from './components/AnnotatorStitchModal';
import AnnotatorHistoryDrawer, { DrawerTab } from './components/AnnotatorHistoryDrawer';
import SnapDeckPanel from './components/SnapDeckPanel';
import SnapCompareControlBar from './components/SnapCompareControlBar';
import SnapPresentationViewer from './components/SnapPresentationViewer';
import SnapDeckExportModal from './components/SnapDeckExportModal';

interface ScreenshotAnnotatorProps {
  isActive?: boolean;
  onOpenApps?: () => void;
  onAppReady?: () => void;
}

const ScreenshotAnnotator: React.FC<ScreenshotAnnotatorProps> = ({
  isActive = true,
  onOpenApps,
  onAppReady,
}) => {
  const { addToast } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const deckPackageInputRef = useRef<HTMLInputElement>(null);
  const pendingFileTargetRef = useRef<((img: IncomingSnapImage) => Promise<void>) | null>(null);

  const [isFrameOpen, setIsFrameOpen] = useState(false);
  const [isSdbPopoverOpen, setIsSdbPopoverOpen] = useState(false);
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<DrawerTab>('history');
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [isComparePreview, setIsComparePreview] = useState(false);
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [presentationState, setPresentationState] = useState({ open: false, startIndex: 0 });
  const [pendingIncoming, setPendingIncoming] = useState<IncomingSnapImage | null>(null);

  const clearComparePreview = useCallback(() => setIsComparePreview(false), []);

  const baseImgRef = useRef<HTMLImageElement | null>(null);
  const beforeImgRef = useRef<HTMLImageElement | null>(null);
  const overlayCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const comparePreviewCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const state = useAnnotatorState(baseImgRef, overlayCacheRef);
  const { doc } = state;

  const mediaRefs = useAnnotatorImageDecoding(doc, isComparePreview, clearComparePreview, {
    baseImgRef,
    beforeImgRef,
    overlayCacheRef,
    comparePreviewCanvasRef,
  });

  const deck = useSnapDeck({
    doc: state.doc,
    docTitle: state.docTitle,
    baseImgRef,
    beforeImgRef,
    overlayCacheRef,
    savedFrameConfig: state.savedFrameConfig,
    savedSpotlightConfig: state.savedSpotlightConfig,
    loadExternalDocument: state.loadExternalDocument,
    setSuppressHistory: state.setSuppressHistory,
    replaceBaseImageWithMode: state.replaceBaseImageWithMode,
    updateCompareConfig: state.updateCompareConfig,
    setBaseAndCompare: state.setBaseAndCompare,
    clearDocument: state.clearDocument,
    addToast,
  });

  const readyNotifiedRef = useRef(false);
  useEffect(() => {
    if (readyNotifiedRef.current || !onAppReady || !state.isHistoryLoaded) return;
    readyNotifiedRef.current = true;
    let raf1 = 0;
    let raf2 = 0;
    raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => onAppReady());
    });
    return () => {
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
    };
  }, [state.isHistoryLoaded, onAppReady]);

  useEffect(() => {
    if (!isActive && presentationState.open) {
      setPresentationState({ open: false, startIndex: 0 });
    }
  }, [isActive, presentationState.open]);

  const interaction = useAnnotatorCanvasInteraction({
    isActive: isActive && !presentationState.open,
    doc,
    baseImgRef: mediaRefs.baseImgRef,
    overlayCacheRef: mediaRefs.overlayCacheRef,
    baseImgVersion: mediaRefs.baseImgVersion,
    tool: state.tool,
    style: state.style,
    selectedId: state.selectedId,
    setSelectedId: state.setSelectedId,
    setTool: state.setTool,
    onAddAnnotation: state.addAnnotation,
    onUpdateAnnotation: state.updateAnnotation,
    onAddCutout: state.addCutout,
    onSetCropRect: state.setCropRect,
  });

  const pasteFnRef = useRef<
    (customTarget?: (img: IncomingSnapImage) => Promise<void>) => Promise<boolean>
  >(async () => false);
  const triggerSdbRef = useRef<() => void>(() => {});

  const actions = useAnnotatorDeckActions({
    doc,
    baseImgRef: mediaRefs.baseImgRef,
    state,
    deck,
    pendingIncoming,
    setPendingIncoming,
    setIsComparePreview,
    setIsHistoryOpen,
    setPresentationState,
    pendingFileTargetRef,
    fileInputRef,
    pasteFromClipboard: useCallback((target) => pasteFnRef.current(target), []),
    triggerSdbCapture: useCallback(() => triggerSdbRef.current(), []),
    addToast,
  });

  const mediaIO = useAnnotatorMediaIO({
    isActive,
    isPresentationOpen: presentationState.open,
    isEditingText: Boolean(interaction.editingText),
    doc,
    baseImgRef: mediaRefs.baseImgRef,
    beforeImgRef: mediaRefs.beforeImgRef,
    overlayCacheRef: mediaRefs.overlayCacheRef,
    onIncomingImage: actions.handleIncomingImage,
    onIncomingImagesBulk: deck.appendSlidesBulk,
    onImportDeckPackageText: actions.handleImportDeckPackageText,
    onPersistSingleHistory: () => {
      if (!deck.isDeckMode) void state.persistCurrentToHistory();
    },
    setIsDraggingFile,
    addToast,
  });
  pasteFnRef.current = mediaIO.handlePasteFromClipboard;

  const sdbCapture = useAnnotatorSdbCapture({
    onCaptured: actions.handleSdbCaptured,
    addToast,
    onCaptureError: () => setIsSdbPopoverOpen(true),
  });
  triggerSdbRef.current = sdbCapture.triggerCapture;

  const isSdbAvailable =
    isTauriEnvironment() || typeof window.electronAPI?.captureSdbScreen === 'function';

  const sdbTargetLabel = useMemo(() => {
    if (sdbCapture.settings.deviceId.trim()) return sdbCapture.settings.deviceId.trim();
    if (sdbCapture.settings.autoConnectIp.trim()) return sdbCapture.settings.autoConnectIp.trim();
    return 'Auto-detect';
  }, [sdbCapture.settings.deviceId, sdbCapture.settings.autoConnectIp]);

  const canPresent = deck.isDeckMode ? deck.slides.length > 0 : Boolean(doc);

  // Stable UI callbacks so React.memo panels & global shortcut listeners do not re-render/re-bind
  const activeSlideIdRef = useRef(deck.activeSlideId);
  activeSlideIdRef.current = deck.activeSlideId;
  const isDeckModeRef = useRef(deck.isDeckMode);
  isDeckModeRef.current = deck.isDeckMode;
  const docRef = useRef(doc);
  docRef.current = doc;
  const docTitleRef = useRef(state.docTitle);
  docTitleRef.current = state.docTitle;

  const handleCloseFramePopover = useCallback(() => setIsFrameOpen(false), []);
  const handleCloseSdbPopover = useCallback(() => setIsSdbPopoverOpen(false), []);
  const handleOpenExportModal = useCallback(() => setIsExportModalOpen(true), []);
  const handleOpenFilePicker = useCallback(() => {
    pendingFileTargetRef.current = null;
    fileInputRef.current?.click();
  }, []);
  const handleOpenDeckPackagePicker = useCallback(() => {
    deckPackageInputRef.current?.click();
  }, []);
  const handleOpenDeckFromPanel = useCallback(
    (deckId: string) => void deck.openDeck(deckId, 0),
    [deck.openDeck]
  );
  const handleToggleHistoryDrawer = useCallback(() => {
    setIsHistoryOpen((prev) => {
      if (!prev && isDeckModeRef.current) {
        setDrawerTab('decks');
      }
      return !prev;
    });
  }, []);
  const handleCancelPendingTarget = useCallback(() => {
    deck.setPendingReplaceSlideId(null);
    deck.setPendingCompareSlideId(null);
  }, [deck.setPendingReplaceSlideId, deck.setPendingCompareSlideId]);
  const handleToggleSlides = useCallback(() => {
    if (!isDeckModeRef.current) void deck.promoteCurrentDocToDeck(docRef.current, docTitleRef.current);
    else deck.setIsDeckPanelOpen((v) => !v);
  }, [deck.promoteCurrentDocToDeck, deck.setIsDeckPanelOpen]);
  const handlePresentFromStart = useCallback(() => {
    void actions.handleStartPresentation(false);
  }, [actions.handleStartPresentation]);
  const handlePasteFromUi = useCallback(() => {
    void mediaIO.handlePasteFromClipboard();
  }, [mediaIO.handlePasteFromClipboard]);
  const handleReplaceActiveSlideShortcut = useCallback(() => {
    if (activeSlideIdRef.current) actions.handleReplaceSlideFromClipboard(activeSlideIdRef.current);
  }, [actions.handleReplaceSlideFromClipboard]);
  const handleMoveActiveSlideShortcut = useCallback(
    (delta: -1 | 1) => {
      if (activeSlideIdRef.current) void deck.moveSlideByOffset(activeSlideIdRef.current, delta);
    },
    [deck.moveSlideByOffset]
  );

  useAnnotatorShortcuts({
    isActive,
    isPresentationOpen: presentationState.open,
    isExportModalOpen,
    hasPendingIncoming: Boolean(pendingIncoming),
    isEditingText: Boolean(interaction.editingText),
    doc,
    selectedId: state.selectedId,
    isFrameOpen,
    isSdbPopoverOpen,
    isSdbAvailable,
    isDeckMode: deck.isDeckMode,
    hasActiveSlide: Boolean(deck.activeSlideId),
    canPresent,
    onUndo: state.undo,
    onRedo: state.redo,
    onCopyImage: mediaIO.handleCopyImage,
    onSaveImage: mediaIO.handleSaveImage,
    onTriggerSdbCapture: sdbCapture.triggerCapture,
    onAddAnnotation: state.addAnnotation,
    onSetSelectedId: state.setSelectedId,
    onDeleteAnnotation: state.deleteAnnotation,
    onSetTool: state.setTool,
    onFitToViewport: interaction.fitToViewport,
    onCloseFramePopover: handleCloseFramePopover,
    onCloseSdbPopover: handleCloseSdbPopover,
    onStartPresentation: actions.handleStartPresentation,
    onReplaceActiveSlideFromClipboard: handleReplaceActiveSlideShortcut,
    onMoveActiveSlide: handleMoveActiveSlideShortcut,
    onNavigateSlide: deck.navigateSlideByOffset,
  });

  const layoutDimensionsLabel = useMemo(() => {
    if (!doc) return '';
    const layout = computeDocumentLayout(doc);
    return `${layout.outputWidth} × ${layout.outputHeight}`;
  }, [doc]);

  const selectedAnnotation = useMemo(() => {
    if (!doc || !state.selectedId) return null;
    return doc.annotations.find((a) => a.id === state.selectedId) ?? null;
  }, [doc, state.selectedId]);

  const effectiveStyle = useMemo(() => {
    if (!selectedAnnotation) return state.style;
    return {
      ...state.style,
      color: selectedAnnotation.color,
      strokeWidth: selectedAnnotation.strokeWidth,
      ...(selectedAnnotation.type === 'rect' || selectedAnnotation.type === 'ellipse'
        ? { fillOpacity: selectedAnnotation.fillOpacity }
        : {}),
      ...(selectedAnnotation.type === 'arrow'
        ? { arrowCurved: selectedAnnotation.curved, arrowHead: selectedAnnotation.arrowHead ?? 'end' }
        : {}),
      ...(selectedAnnotation.type === 'text'
        ? { textVariant: selectedAnnotation.variant, fontSize: selectedAnnotation.fontSize }
        : {}),
      ...(selectedAnnotation.type === 'mosaic'
        ? { mosaicMode: selectedAnnotation.mode, mosaicBlockSize: selectedAnnotation.blockSize }
        : {}),
      ...(selectedAnnotation.type === 'spotlight'
        ? { spotlightShape: selectedAnnotation.shape }
        : {}),
    };
  }, [selectedAnnotation, state.style]);

  const effectiveTool: AnnotatorTool = interaction.isCtrlSelectHeld ? 'select' : state.tool;

  return (
    <div
      className="flex flex-col h-full w-full bg-[#080d1a] text-slate-200 relative overflow-hidden"
      onDragOver={(e) => {
        if (!isActive || presentationState.open) return;
        e.preventDefault();
        setIsDraggingFile(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDraggingFile(false);
      }}
      onDrop={async (e) => {
        if (!isActive || presentationState.open) return;
        e.preventDefault();
        setIsDraggingFile(false);
        if (e.dataTransfer.files?.length) {
          await mediaIO.handleFilesSelected(e.dataTransfer.files);
        }
      }}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*,.json,.snapdeck.json"
        multiple
        className="hidden"
        onChange={(e) => {
          const files = e.target.files;
          const customTarget = pendingFileTargetRef.current ?? undefined;
          pendingFileTargetRef.current = null;
          if (files && files.length > 0) void mediaIO.handleFilesSelected(files, customTarget);
          e.target.value = '';
        }}
      />

      <input
        ref={deckPackageInputRef}
        type="file"
        accept=".json,.snapdeck.json"
        className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (f) await actions.handleImportDeckPackageText(await f.text());
          e.target.value = '';
        }}
      />

      <AnnotatorHeader
        hasDocument={!!doc}
        dimensionsLabel={layoutDimensionsLabel}
        canUndo={state.canUndo}
        canRedo={state.canRedo}
        frameEnabled={!!doc?.frameConfig.enabled}
        isFrameOpen={isFrameOpen}
        isHistoryOpen={isHistoryOpen}
        historyCount={state.historyMeta.length}
        isDeckMode={deck.isDeckMode}
        isDeckPanelOpen={deck.isDeckPanelOpen}
        slideCount={deck.slides.length}
        deckCount={deck.deckList.length}
        canPresent={canPresent}
        showSdbCapture={isSdbAvailable}
        isSdbPopoverOpen={isSdbPopoverOpen}
        isSdbCapturing={sdbCapture.isCapturing}
        sdbCountdownSec={sdbCapture.countdownSec}
        sdbTargetLabel={sdbTargetLabel}
        onUndo={state.undo}
        onRedo={state.redo}
        onRotateClockwise={state.rotateDocument90CW}
        onToggleFramePopover={() => {
          setIsSdbPopoverOpen(false);
          setIsFrameOpen((v) => !v);
        }}
        onToggleSlides={handleToggleSlides}
        onStartPresentation={handlePresentFromStart}
        onOpenExportDeck={handleOpenExportModal}
        onToggleHistory={handleToggleHistoryDrawer}
        onTriggerSdbCapture={sdbCapture.triggerCapture}
        onToggleSdbPopover={() => {
          setIsFrameOpen(false);
          setIsSdbPopoverOpen((v) => !v);
        }}
        onPasteClipboard={handlePasteFromUi}
        onOpenFile={handleOpenFilePicker}
        onCopyImage={mediaIO.handleCopyImage}
        onSaveImage={mediaIO.handleSaveImage}
        onClearCanvas={() => {
          setIsFrameOpen(false);
          if (deck.isDeckMode && deck.activeSlideId) void deck.deleteSlide(deck.activeSlideId);
          else state.clearDocument();
        }}
        onOpenApps={onOpenApps}
      />

      {doc && (
        <AnnotatorStyleBar
          tool={state.selectedId ? effectiveTool : state.tool}
          style={effectiveStyle}
          hasSelection={!!state.selectedId}
          selectedType={selectedAnnotation?.type ?? null}
          nextStepNumber={doc.nextStepNumber}
          cutoutCount={doc.cutouts.length}
          hasCrop={!!doc.cropRect}
          spotlightDimOpacity={doc.spotlightConfig.dimOpacity}
          zoomDisplay={interaction.zoomDisplay}
          onChangeStyle={state.updateSelectedStyle}
          onResetStepNumber={() => state.resetStepNumber(1)}
          onClearCutouts={state.clearCutouts}
          onResetCrop={() => state.setCropRect(null)}
          onChangeSpotlightDim={(opacity) => state.updateSpotlightConfig({ dimOpacity: opacity })}
          onDeleteSelected={() => {
            if (state.selectedId) state.deleteAnnotation(state.selectedId);
          }}
          onZoomChange={interaction.setZoomPercent}
          onFitViewport={interaction.fitToViewport}
        />
      )}

      <div className="flex-1 flex min-h-0 relative overflow-hidden">
        {deck.isDeckMode && deck.isDeckPanelOpen && deck.activeDeck && (
          <SnapDeckPanel
            deck={deck.activeDeck}
            deckList={deck.deckList}
            slides={deck.slides}
            activeSlideId={deck.activeSlideId}
            pasteMode={deck.pasteMode}
            replaceKeepAnnotations={deck.replaceKeepAnnotations}
            pendingReplaceSlideId={deck.pendingReplaceSlideId}
            pendingCompareSlideId={deck.pendingCompareSlideId}
            lastSavedAt={deck.lastSavedAt}
            isBusy={deck.isBusy}
            showSdbCapture={isSdbAvailable}
            onRenameDeck={deck.renameDeck}
            onSaveDeck={deck.saveDeckNow}
            onOpenExportModal={handleOpenExportModal}
            onNewDeck={deck.createEmptyDeck}
            onOpenDeck={handleOpenDeckFromPanel}
            onPresentDeck={actions.handleOpenAndPresentDeck}
            onImportDeckFile={handleOpenDeckPackagePicker}
            onDuplicateDeck={deck.duplicateSavedDeck}
            onDeleteDeck={deck.deleteSavedDeck}
            onCloseDeck={deck.closeDeckMode}
            onChangePasteMode={deck.setPasteMode}
            onToggleKeepAnnotations={deck.setReplaceKeepAnnotations}
            onStartPresentation={actions.handleStartPresentation}
            onSelectSlide={deck.selectSlide}
            onReorderSlides={deck.reorderSlides}
            onRenameSlide={deck.renameSlide}
            onReplaceFromClipboard={actions.handleReplaceSlideFromClipboard}
            onStartReplaceWithFile={actions.handleStartReplaceWithFile}
            onStartReplaceWithSdb={actions.handleStartReplaceWithSdb}
            onCancelPendingTarget={handleCancelPendingTarget}
            onCompareFromClipboard={actions.handleCompareSlideFromClipboard}
            onCompareWithPrevious={deck.compareWithPreviousSlide}
            onStartCompareWithFile={actions.handleStartCompareWithFile}
            onDuplicateSlide={deck.duplicateSlide}
            onDeleteSlide={deck.deleteSlide}
            onPasteSlide={handlePasteFromUi}
            onAddFiles={handleOpenFilePicker}
          />
        )}

        {doc ? (
          <div className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
            {doc.compare && (
              <SnapCompareControlBar
                compare={doc.compare}
                isPreviewSplit={isComparePreview}
                onTogglePreviewSplit={() => setIsComparePreview((v) => !v)}
                onUpdateCompare={(next) => state.updateCompareConfig(next)}
                onSwapImages={deck.swapCompareImages}
                onReplaceBeforeFromClipboard={() => {
                  if (deck.activeSlideId) {
                    actions.handleCompareSlideFromClipboard(deck.activeSlideId);
                  } else {
                    void mediaIO.handlePasteFromClipboard(async (img) => {
                      state.updateCompareConfig({
                        ...doc.compare!,
                        beforeDataUrl: img.dataUrl,
                        beforeWidth: img.width,
                        beforeHeight: img.height,
                      });
                    });
                  }
                }}
                onRemoveCompare={() => state.updateCompareConfig(undefined)}
              />
            )}

            <div className="flex-1 flex min-h-0 relative overflow-hidden">
              <AnnotatorToolRail activeTool={effectiveTool} onSelectTool={state.setTool} />
              <div className="flex-1 flex min-w-0 min-h-0 relative overflow-hidden">
                <AnnotatorCanvasStage
                  containerRef={interaction.containerRef}
                  canvasRef={interaction.canvasRef}
                  tool={effectiveTool}
                  isSpaceHeld={interaction.isSpaceHeld}
                  isDuplicateCursor={interaction.isDuplicateCursor}
                  editingText={interaction.editingText}
                  textColor={state.style.color}
                  textFontSize={state.style.fontSize}
                  imagePointToClientOffset={interaction.imagePointToClientOffset}
                  onCommitText={interaction.commitInlineText}
                  onCancelText={() => interaction.setEditingText(null)}
                  onPointerDown={interaction.handlePointerDown}
                  onPointerMove={interaction.handlePointerMove}
                  onPointerUp={interaction.handlePointerUp}
                  onDoubleClick={interaction.handleDoubleClick}
                />
                {isComparePreview && doc.compare && (
                  <div className="absolute inset-0 z-20 bg-[#080d1a] flex items-center justify-center p-6">
                    <canvas
                      ref={mediaRefs.comparePreviewCanvasRef}
                      className="max-w-full max-h-full object-contain border border-slate-800 rounded"
                    />
                  </div>
                )}
              </div>
            </div>
          </div>
        ) : (
          <AnnotatorEmptyState
            recentHistory={state.historyMeta}
            recentDecks={deck.deckList}
            isDeckMode={deck.isDeckMode}
            isDragging={isDraggingFile}
            showSdbCapture={isSdbAvailable}
            isSdbCapturing={sdbCapture.isCapturing}
            sdbCountdownSec={sdbCapture.countdownSec}
            onCaptureSdb={sdbCapture.triggerCapture}
            onPasteClipboard={() => void mediaIO.handlePasteFromClipboard()}
            onOpenFile={() => {
              pendingFileTargetRef.current = null;
              fileInputRef.current?.click();
            }}
            onLoadSample={actions.handleLoadSample}
            onNewDeck={() => void deck.createEmptyDeck()}
            onImportDeckFile={() => deckPackageInputRef.current?.click()}
            onRestoreHistory={async (id) => {
              if (deck.isDeckMode) await deck.closeDeckMode();
              const ok = await state.restoreHistoryItem(id);
              if (ok) addToast('Restored capture with vector layers', 'success');
            }}
            onOpenDeck={(deckId) => void deck.openDeck(deckId, 0)}
            onPresentDeck={(deckId) => void actions.handleOpenAndPresentDeck(deckId)}
          />
        )}

        <AnnotatorHistoryDrawer
          isOpen={isHistoryOpen}
          activeTab={drawerTab}
          onChangeTab={setDrawerTab}
          items={state.historyMeta}
          activeId={deck.isDeckMode ? null : state.docId}
          decks={deck.deckList}
          activeDeckId={deck.activeDeck?.id ?? null}
          onRestore={async (id) => {
            if (deck.isDeckMode) await deck.closeDeckMode();
            const ok = await state.restoreHistoryItem(id);
            if (ok) addToast('Restored capture from history', 'success');
          }}
          onAddHistoryToDeck={(id, title) => void deck.addHistoryItemToDeck(id, title)}
          onDelete={state.deleteHistoryItem}
          onClearAll={async () => {
            await state.clearHistory();
            addToast('History cleared', 'info');
          }}
          onOpenDeck={(deckId) => {
            void deck.openDeck(deckId, 0);
            setIsHistoryOpen(false);
          }}
          onPresentDeck={(deckId) => void actions.handleOpenAndPresentDeck(deckId)}
          onNewDeck={() => {
            void deck.createEmptyDeck();
            setIsHistoryOpen(false);
          }}
          onImportDeckFile={() => deckPackageInputRef.current?.click()}
          onDuplicateDeck={(deckId) => void deck.duplicateSavedDeck(deckId)}
          onDeleteDeck={(deckId) => void deck.deleteSavedDeck(deckId)}
          onClose={() => setIsHistoryOpen(false)}
        />
      </div>

      {doc && (
        <AnnotatorFramePopover
          isOpen={isFrameOpen}
          config={doc.frameConfig}
          onChange={state.updateFrameConfig}
          onClose={() => setIsFrameOpen(false)}
        />
      )}

      {isSdbAvailable && (
        <AnnotatorSdbPopover
          isOpen={isSdbPopoverOpen}
          settings={sdbCapture.settings}
          devices={sdbCapture.devices}
          isScanning={sdbCapture.isScanning}
          isCapturing={sdbCapture.isCapturing}
          countdownSec={sdbCapture.countdownSec}
          lastError={sdbCapture.lastError}
          onUpdateSettings={sdbCapture.updateSettings}
          onRefreshDevices={sdbCapture.refreshDevices}
          onCaptureNow={sdbCapture.triggerCapture}
          onClose={() => setIsSdbPopoverOpen(false)}
        />
      )}

      <AnnotatorStitchModal
        pendingImage={pendingIncoming}
        onChoose={actions.handleStitchChoice}
        onCancel={() => setPendingIncoming(null)}
      />

      <SnapDeckExportModal
        isOpen={isExportModalOpen}
        deck={deck.activeDeck}
        slides={deck.slides}
        onFlushBeforeExport={deck.flushActiveSlide}
        onClose={() => setIsExportModalOpen(false)}
        addToast={addToast}
      />

      {presentationState.open && (
        <SnapPresentationViewer
          deckTitle={deck.activeDeck?.title || state.docTitle || 'Snap Studio'}
          slides={deck.isDeckMode ? deck.slides : []}
          initialIndex={presentationState.startIndex}
          singleDoc={deck.isDeckMode ? null : doc}
          onClose={() => setPresentationState({ open: false, startIndex: 0 })}
          onJumpToEditSlide={(slideId) => void deck.selectSlide(slideId)}
        />
      )}

      {isDraggingFile && (
        <div className="absolute inset-0 z-50 bg-[#050814]/80 border-2 border-dashed border-rose-400 flex items-center justify-center pointer-events-none">
          <div className="px-6 py-4 rounded-2xl bg-[#0f172a] border border-rose-400/50 text-sm font-bold text-rose-200">
            Drop images to{' '}
            {deck.isDeckMode
              ? 'append to slide deck'
              : doc
                ? 'stitch, deck, or replace'
                : 'annotate or create deck'}
          </div>
        </div>
      )}
    </div>
  );
};

export default ScreenshotAnnotator;
