import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, renderHook, act, fireEvent, cleanup } from '@testing-library/react';

vi.mock('../../utils/annotatorImageOps', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../utils/annotatorImageOps')>();
  return {
    ...actual,
    loadImageElement: vi.fn(async () => ({
      complete: true,
      naturalWidth: 1200,
      naturalHeight: 700,
    }) as unknown as HTMLImageElement),
    createThumbnailDataUrl: vi.fn(() => 'data:image/jpeg;base64,thumb'),
  };
});

vi.mock('../../utils/snapDeckMediaExporter', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../utils/snapDeckMediaExporter')>();
  return {
    ...actual,
    exportDeckAsPngFolder: vi.fn(async () => ({
      status: 'success' as const,
      folderPath: 'C:\\Exports\\Demo',
      count: 2,
    })),
  };
});

import { HappyToolProvider } from '../../contexts/HappyToolContext';
import { useAnnotatorState } from '../../components/ScreenshotAnnotator/hooks/useAnnotatorState';
import { useSnapDeck } from '../../components/ScreenshotAnnotator/hooks/useSnapDeck';
import SnapPresentationViewer from '../../components/ScreenshotAnnotator/components/SnapPresentationViewer';
import SnapDeckExportModal from '../../components/ScreenshotAnnotator/components/SnapDeckExportModal';
import SnapDeckPanel from '../../components/ScreenshotAnnotator/components/SnapDeckPanel';
import { db } from '../../utils/db';
import { loadDeckIndex, loadSlideDocument, saveSlideDocument } from '../../utils/snapDeckStorage';
import {
  AnnotatorDocument,
  DEFAULT_FRAME_CONFIG,
  DEFAULT_SPOTLIGHT_CONFIG,
} from '../../types/screenshotAnnotator';
import { SnapSlideMeta } from '../../types/snapDeck';

function makeDoc(tag: string): AnnotatorDocument {
  return {
    baseDataUrl: `data:image/png;base64,iVBORw0KGgo=${tag}`,
    width: 1000,
    height: 600,
    annotations: [
      {
        id: `ann-${tag}`,
        type: 'rect',
        x: 10,
        y: 10,
        w: 80,
        h: 40,
        color: '#ef4444',
        strokeWidth: 4,
        fillOpacity: 0,
        borderRadius: 4,
      },
    ],
    cutouts: [],
    cropRect: null,
    frameConfig: { ...DEFAULT_FRAME_CONFIG },
    spotlightConfig: { ...DEFAULT_SPOTLIGHT_CONFIG },
    nextStepNumber: 1,
  };
}

describe('Snap Studio Slide Deck & Presentation Viewer Workflows', () => {
  beforeEach(async () => {
    await db.appState.clear();
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it('appends sequential slides, reorders manually, replaces cleanly or keeping annotations with Undo, and saves title', async () => {
    const addToast = vi.fn();

    const { result } = renderHook(() => {
      const baseImgRef = React.useRef<HTMLImageElement | null>(null);
      const beforeImgRef = React.useRef<HTMLImageElement | null>(null);
      const overlayCacheRef = React.useRef<Map<string, HTMLImageElement>>(new Map());
      const state = useAnnotatorState(baseImgRef, overlayCacheRef);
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
      return { state, deck };
    });

    // 1. Sequential append builds slides 1 -> 2 -> 3 without modal
    await act(async () => {
      await result.current.deck.createEmptyDeck('Q4 Release Walkthrough');
      await result.current.deck.appendSlideFromImage({
        dataUrl: 'data:image/png;base64,SLIDE1',
        width: 1200,
        height: 700,
        title: 'Step 1',
      });
      await result.current.deck.appendSlideFromImage({
        dataUrl: 'data:image/png;base64,SLIDE2',
        width: 1200,
        height: 700,
        title: 'Step 2',
      });
      await result.current.deck.appendSlideFromImage({
        dataUrl: 'data:image/png;base64,SLIDE3',
        width: 1200,
        height: 700,
        title: 'Step 3',
      });
    });

    expect(result.current.deck.slides.map((s) => s.title)).toEqual(['Step 1', 'Step 2', 'Step 3']);
    const slide3Id = result.current.deck.slides[2].id;
    expect(result.current.deck.activeSlideId).toBe(slide3Id);

    // 2. Manual reorder moves Slide 3 up to index 1 while preserving activeSlideId
    await act(async () => {
      await result.current.deck.moveSlideByOffset(slide3Id, -1);
    });
    expect(result.current.deck.slides.map((s) => s.title)).toEqual(['Step 1', 'Step 3', 'Step 2']);
    expect(result.current.deck.activeSlideId).toBe(slide3Id);

    // 3. Add annotation on active slide, replace keeping annotations, then clean replace, then Undo
    act(() => {
      result.current.state.addAnnotation({
        id: 'box-1',
        type: 'rect',
        x: 20,
        y: 20,
        w: 100,
        h: 50,
        color: '#ef4444',
        strokeWidth: 4,
        fillOpacity: 0,
        borderRadius: 6,
      });
    });
    expect(result.current.state.doc?.annotations).toHaveLength(1);

    await act(async () => {
      await result.current.deck.replaceSlideFromImage(
        slide3Id,
        { dataUrl: 'data:image/png;base64,REPLACED_KEEP', width: 1280, height: 720 },
        true
      );
    });
    expect(result.current.state.doc?.baseDataUrl).toBe('data:image/png;base64,REPLACED_KEEP');
    expect(result.current.state.doc?.annotations).toHaveLength(1);

    await act(async () => {
      await result.current.deck.replaceSlideFromImage(
        slide3Id,
        { dataUrl: 'data:image/png;base64,REPLACED_CLEAN', width: 1280, height: 720 },
        false
      );
    });
    expect(result.current.state.doc?.baseDataUrl).toBe('data:image/png;base64,REPLACED_CLEAN');
    expect(result.current.state.doc?.annotations).toHaveLength(0);

    // Undo restores previous image + kept annotation
    act(() => {
      result.current.state.undo();
    });
    expect(result.current.state.doc?.baseDataUrl).toBe('data:image/png;base64,REPLACED_KEEP');
    expect(result.current.state.doc?.annotations).toHaveLength(1);

    // 4. Attach Before/After compare, swap images, and verify SINGLE undo restores both atomically
    await act(async () => {
      await result.current.deck.setSlideCompareImage(slide3Id, {
        dataUrl: 'data:image/png;base64,BEFORE_IMG',
        width: 1280,
        height: 720,
      });
    });
    expect(result.current.state.doc?.compare?.beforeDataUrl).toBe('data:image/png;base64,BEFORE_IMG');
    act(() => {
      result.current.deck.swapCompareImages();
    });
    expect(result.current.state.doc?.baseDataUrl).toBe('data:image/png;base64,BEFORE_IMG');
    expect(result.current.state.doc?.compare?.beforeDataUrl).toBe('data:image/png;base64,REPLACED_KEEP');

    // Single Ctrl+Z must atomically restore BOTH baseDataUrl and beforeDataUrl
    act(() => {
      result.current.state.undo();
    });
    expect(result.current.state.doc?.baseDataUrl).toBe('data:image/png;base64,REPLACED_KEEP');
    expect(result.current.state.doc?.compare?.beforeDataUrl).toBe('data:image/png;base64,BEFORE_IMG');

    // Redo swap before persisting
    act(() => {
      result.current.state.redo();
    });
    expect(result.current.state.doc?.baseDataUrl).toBe('data:image/png;base64,BEFORE_IMG');

    // 5. Rename & save deck, verify persisted index and slide document
    await act(async () => {
      await result.current.deck.renameDeck('Saved Tizen Demo');
      await result.current.deck.saveDeckNow();
    });

    // 6. Clean slide switching performs ZERO extra IndexedDB writes
    const putSpy = vi.spyOn(db.appState, 'put');
    const slide1Id = result.current.deck.slides[0].id;
    await act(async () => {
      await result.current.deck.selectSlide(slide1Id);
      await result.current.deck.selectSlide(slide3Id);
    });
    expect(putSpy).not.toHaveBeenCalled();
    putSpy.mockRestore();

    const savedDecks = await loadDeckIndex();
    expect(savedDecks).toHaveLength(1);
    expect(savedDecks[0].title).toBe('Saved Tizen Demo');
    expect(savedDecks[0].slideCount).toBe(3);
    const persistedSlide = await loadSlideDocument(slide3Id);
    expect(persistedSlide?.baseDataUrl).toBe('data:image/png;base64,BEFORE_IMG');
    expect(persistedSlide?.compare?.beforeDataUrl).toBe('data:image/png;base64,REPLACED_KEEP');
  });

  it('controls SnapPresentationViewer keyboard navigation, blackout, overview grid, and restores focus mode on Esc', async () => {
    const slides: SnapSlideMeta[] = [
      { id: 'p1', title: 'Opening', width: 1000, height: 600, annotationCount: 1, thumbnailDataUrl: '', updatedAt: 1 },
      { id: 'p2', title: 'Root Cause', width: 1000, height: 600, annotationCount: 1, thumbnailDataUrl: '', updatedAt: 2 },
      { id: 'p3', title: 'Fix Verified', width: 1000, height: 600, annotationCount: 1, thumbnailDataUrl: '', updatedAt: 3 },
    ];
    await saveSlideDocument('p1', makeDoc('1'));
    await saveSlideDocument('p2', makeDoc('2'));
    await saveSlideDocument('p3', makeDoc('3'));

    const setFocusMode = vi.fn();
    const onClose = vi.fn();

    const mockContextValue = {
      isFocusMode: false,
      toggleFocusMode: vi.fn(),
      setFocusMode,
    } as any;

    const { getByTestId, queryByTestId, unmount } = render(
      <HappyToolProvider value={mockContextValue}>
        <SnapPresentationViewer
          deckTitle="Demo Presentation"
          slides={slides}
          initialIndex={0}
          onClose={onClose}
        />
      </HappyToolProvider>
    );

    // Enters fullscreen focus mode on mount
    expect(setFocusMode).toHaveBeenCalledWith(true);
    expect(getByTestId('presentation-slide-counter').textContent).toBe('1 / 3');

    // ArrowRight -> slide 2, ArrowLeft -> slide 1
    fireEvent.keyDown(window, { key: 'ArrowRight', code: 'ArrowRight' });
    expect(getByTestId('presentation-slide-counter').textContent).toBe('2 / 3');

    fireEvent.keyDown(window, { key: 'ArrowLeft', code: 'ArrowLeft' });
    expect(getByTestId('presentation-slide-counter').textContent).toBe('1 / 3');

    // 'B' toggles blackout; Esc exits blackout without closing viewer
    fireEvent.keyDown(window, { key: 'b', code: 'KeyB' });
    expect(getByTestId('snap-blackout-overlay')).toBeTruthy();
    fireEvent.keyDown(window, { key: 'Escape', code: 'Escape' });
    expect(queryByTestId('snap-blackout-overlay')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();

    // 'G' opens overview grid and jumping selects Slide 3
    fireEvent.keyDown(window, { key: 'g', code: 'KeyG' });
    const grid = getByTestId('snap-overview-grid');
    expect(grid).toBeTruthy();
    fireEvent.click(grid.querySelectorAll('button')[3]); // [0] is Close, [1..3] are slides 1..3
    expect(getByTestId('presentation-slide-counter').textContent).toBe('3 / 3');

    // Final Esc closes presentation viewer
    fireEvent.keyDown(window, { key: 'Escape', code: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);

    // Unmount restores previous focus mode (false)
    unmount();
    expect(setFocusMode).toHaveBeenLastCalledWith(false);
  });

  it('keeps the PNG folder completion banner and Open Folder action visible after export finishes', async () => {
    const openExternal = vi.fn().mockResolvedValue({ status: 'success' });
    const prevApi = window.electronAPI;
    window.electronAPI = { ...(prevApi as any), openExternal };

    try {
      const addToast = vi.fn();
      const onClose = vi.fn();
      const onFlushBeforeExport = vi.fn().mockResolvedValue(undefined);
      const { getByText, findByText } = render(
        <SnapDeckExportModal
          isOpen
          deck={{
            id: 'd1',
            title: 'Demo',
            createdAt: 1,
            updatedAt: 1,
            slideCount: 2,
            coverThumbnailDataUrl: '',
            slideOrder: ['s1', 's2'],
          }}
          slides={[
            { id: 's1', title: 'One', width: 800, height: 600, annotationCount: 0, thumbnailDataUrl: '', updatedAt: 1 },
            { id: 's2', title: 'Two', width: 800, height: 600, annotationCount: 0, thumbnailDataUrl: '', updatedAt: 2 },
          ]}
          onFlushBeforeExport={onFlushBeforeExport}
          onClose={onClose}
          addToast={addToast}
        />
      );

      await act(async () => {
        fireEvent.click(getByText('Choose Folder'));
      });

      expect(await findByText('C:\\Exports\\Demo')).toBeTruthy();
      const openBtn = await findByText('Open Folder');
      fireEvent.click(openBtn);
      expect(openExternal).toHaveBeenCalledWith('C:\\Exports\\Demo');
      expect(onClose).not.toHaveBeenCalled();
    } finally {
      window.electronAPI = prevApi;
    }
  });

  it('switches between Slides and saved Decks directly inside the left SnapDeckPanel', () => {
    const deckA = {
      id: 'deck-a',
      title: 'Alpha Bug Flow',
      createdAt: 1,
      updatedAt: 2000,
      slideCount: 1,
      coverThumbnailDataUrl: '',
      slideOrder: ['sa1'],
    };
    const deckB = {
      id: 'deck-b',
      title: 'Beta Release Demo',
      createdAt: 1,
      updatedAt: 3000,
      slideCount: 2,
      coverThumbnailDataUrl: '',
      slideOrder: ['sb1', 'sb2'],
    };
    const onOpenDeck = vi.fn();
    const onNewDeck = vi.fn();

    const { getByTestId, getByText, queryByText, getByPlaceholderText } = render(
      <SnapDeckPanel
        deck={deckA}
        deckList={[deckA, deckB]}
        slides={[
          { id: 'sa1', title: 'Alpha Slide 1', width: 800, height: 600, annotationCount: 0, thumbnailDataUrl: '', updatedAt: 1 },
        ]}
        activeSlideId="sa1"
        pasteMode="append"
        replaceKeepAnnotations={false}
        pendingReplaceSlideId={null}
        pendingCompareSlideId={null}
        lastSavedAt={null}
        isBusy={false}
        showSdbCapture={false}
        onRenameDeck={vi.fn()}
        onSaveDeck={vi.fn()}
        onOpenExportModal={vi.fn()}
        onNewDeck={onNewDeck}
        onOpenDeck={onOpenDeck}
        onPresentDeck={vi.fn()}
        onImportDeckFile={vi.fn()}
        onDuplicateDeck={vi.fn()}
        onDeleteDeck={vi.fn()}
        onCloseDeck={vi.fn()}
        onChangePasteMode={vi.fn()}
        onToggleKeepAnnotations={vi.fn()}
        onStartPresentation={vi.fn()}
        onSelectSlide={vi.fn()}
        onReorderSlides={vi.fn()}
        onRenameSlide={vi.fn()}
        onReplaceFromClipboard={vi.fn()}
        onStartReplaceWithFile={vi.fn()}
        onStartReplaceWithSdb={vi.fn()}
        onCancelPendingTarget={vi.fn()}
        onCompareFromClipboard={vi.fn()}
        onCompareWithPrevious={vi.fn()}
        onStartCompareWithFile={vi.fn()}
        onDuplicateSlide={vi.fn()}
        onDeleteSlide={vi.fn()}
        onPasteSlide={vi.fn()}
        onAddFiles={vi.fn()}
      />
    );

    // Starts on Slides tab showing current slide
    expect(getByText('Alpha Slide 1')).toBeTruthy();

    // 1-click switch to Decks tab inside left rail shows all saved decks
    fireEvent.click(getByTestId('deck-panel-tab-decks'));
    expect(getByText('Alpha Bug Flow')).toBeTruthy();
    expect(getByText('Beta Release Demo')).toBeTruthy();

    // Search filters saved decks cleanly
    fireEvent.change(getByPlaceholderText('Search saved decks…'), { target: { value: 'Beta' } });
    expect(queryByText('Alpha Bug Flow')).toBeNull();
    expect(getByText('Beta Release Demo')).toBeTruthy();

    // Clicking another saved deck opens it and returns to Slides tab automatically
    fireEvent.click(getByText('Beta Release Demo'));
    expect(onOpenDeck).toHaveBeenCalledWith('deck-b');
    expect(getByText('Alpha Slide 1')).toBeTruthy();

    // Clicking '+' triggers onNewDeck
    fireEvent.click(getByTestId('deck-panel-tab-decks'));
    fireEvent.click(getByText('New Deck'));
    expect(onNewDeck).toHaveBeenCalledTimes(1);
  });
});
