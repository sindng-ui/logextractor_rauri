import React from 'react';
import * as Lucide from 'lucide-react';
import { extractTransactionIds } from '../utils/transactionAnalysis';

interface UseLogSessionContextMenuParams {
    leftWorkerReady: boolean;
    rightWorkerReady: boolean;
    leftFilteredCount: number;
    rightFilteredCount: number;
    tizenSocket: any;
    leftFileName: string | null | undefined;
    rightFileName: string | null | undefined;
    isDualView: boolean;
    nativeSelection: { text: string } | null;
    selectedIndicesLeft: Set<number>;
    selectedIndicesRight: Set<number>;
    activeLineIndexLeft: number;
    activeLineIndexRight: number;
    requestLeftLines: (start: number, count: number) => Promise<any[]>;
    requestRightLines: (start: number, count: number) => Promise<any[]>;
    openSaveDialog: (data: {
        content: string;
        sourceFile?: string;
        startLine?: number;
        endLine?: number;
    }) => void;
    onAddTab?: (title: string, content: string) => void;
    addToast: (message: string, type?: any) => void;
    showContextMenu: (e: React.MouseEvent, items: any[]) => void;
    analyzeTransactionAction: (id: any, pane: 'left' | 'right') => void;
}

const MAX_ARCHIVE_LINES = 300_000; // ~30MB @ ~100 bytes/line

export function useLogSessionContextMenu({
    leftWorkerReady,
    rightWorkerReady,
    leftFilteredCount,
    rightFilteredCount,
    tizenSocket,
    leftFileName,
    rightFileName,
    isDualView,
    nativeSelection,
    selectedIndicesLeft,
    selectedIndicesRight,
    activeLineIndexLeft,
    activeLineIndexRight,
    requestLeftLines,
    requestRightLines,
    openSaveDialog,
    onAddTab,
    addToast,
    showContextMenu,
    analyzeTransactionAction,
}: UseLogSessionContextMenuParams) {
    // === ARCHIVE SAVE (full file) === //
    const isLeftArchiveEnabled = leftWorkerReady && leftFilteredCount > 0 && leftFilteredCount <= MAX_ARCHIVE_LINES && !tizenSocket;
    const isRightArchiveEnabled = rightWorkerReady && rightFilteredCount > 0 && rightFilteredCount <= MAX_ARCHIVE_LINES;

    const onArchiveSaveLeft = React.useCallback(async () => {
        if (!leftWorkerReady || leftFilteredCount === 0) return;
        try {
            const lines = await requestLeftLines(0, leftFilteredCount);
            const content = lines.map(l => l.content).join('\n');
            openSaveDialog({
                content,
                sourceFile: leftFileName || undefined,
                startLine: 1,
                endLine: leftFilteredCount,
            });
        } catch (e) {
            console.error('[LogSession] Failed to fetch lines for archive', e);
        }
    }, [leftWorkerReady, leftFilteredCount, requestLeftLines, leftFileName, openSaveDialog]);

    const onArchiveSaveRight = React.useCallback(async () => {
        if (!rightWorkerReady || rightFilteredCount === 0) return;
        try {
            const lines = await requestRightLines(0, rightFilteredCount);
            const content = lines.map(l => l.content).join('\n');
            openSaveDialog({
                content,
                sourceFile: rightFileName || undefined,
                startLine: 1,
                endLine: rightFilteredCount,
            });
        } catch (e) {
            console.error('[LogSession] Failed to fetch lines for archive', e);
        }
    }, [rightWorkerReady, rightFilteredCount, requestRightLines, rightFileName, openSaveDialog]);

    // === NEW CONTEXT MENU LOGIC === //
    const handleUnifiedSave = async () => {
        // 1. Check the browser's current text selection first (handles Alt+Drag)
        const currentSel = window.getSelection();
        const browserText = currentSel && !currentSel.isCollapsed ? currentSel.toString().trim() : null;

        if (browserText || nativeSelection) {
            const content = browserText || nativeSelection?.text || '';
            const sourceFile = isDualView ? undefined : (leftFileName || undefined);

            openSaveDialog({
                content,
                sourceFile,
                // Keep as undefined since exact line numbers are hard to determine for text selection
                startLine: undefined,
                endLine: undefined,
            });
        } else {
            // 2. Line-based selection (click/drag) save logic
            const targetIsLeft = (selectedIndicesLeft && selectedIndicesLeft.size > 0);
            const indices = targetIsLeft ? selectedIndicesLeft : selectedIndicesRight;
            const requestFn = targetIsLeft ? requestLeftLines : requestRightLines;
            const fName = targetIsLeft ? leftFileName : rightFileName;

            if (!indices || indices.size === 0) return;

            const sorted = Array.from(indices).sort((a, b) => a - b);
            const min = sorted[0];
            const max = sorted[sorted.length - 1];
            const count = max - min + 1;

            try {
                const lines = await requestFn(min, count);
                const content = lines
                    .filter((_, idx) => indices.has(min + idx))
                    .map(l => l.content)
                    .join('\n');

                if (content) {
                    openSaveDialog({
                        content,
                        sourceFile: fName || undefined,
                        startLine: min + 1,
                        endLine: max + 1
                    });
                }
            } catch (e) {
                console.error('[LogSession] Failed to retrieve selected lines', e);
            }
        }
    };

    const handleOpenInNewTab = async () => {
        // Extract text selection or line selection
        const currentSel = window.getSelection();
        const browserText = currentSel && !currentSel.isCollapsed ? currentSel.toString().trim() : null;

        let content = '';
        let title = 'Selection';

        if (browserText || nativeSelection) {
            content = browserText || nativeSelection?.text || '';
        } else {
            const targetIsLeft = (selectedIndicesLeft && selectedIndicesLeft.size > 0);
            const indices = targetIsLeft ? selectedIndicesLeft : selectedIndicesRight;
            const requestFn = targetIsLeft ? requestLeftLines : requestRightLines;

            if (!indices || indices.size === 0) return;

            const sorted = Array.from(indices).sort((a, b) => a - b);
            const min = sorted[0];
            const max = sorted[sorted.length - 1];
            const count = max - min + 1;

            try {
                const lines = await requestFn(min, count);
                content = lines
                    .filter((_, idx) => indices.has(min + idx))
                    .map(l => l.content)
                    .join('\n');
                title = `Lines ${min + 1}-${max + 1}`;
            } catch (e) {
                console.error('[LogSession] Failed to retrieve selected lines for new tab', e);
                return;
            }
        }

        if (content && onAddTab) {
            onAddTab(title, content);
            addToast('Opened in new tab', 'success');
        }
    };

    const handleContextMenu = React.useCallback(async (e: React.MouseEvent) => {
        if (e.altKey) {
            e.preventDefault();
            return;
        }
        // ✅ Prevent default immediately to ensure custom menu works correctly even with async logic
        e.preventDefault();

        // Check the browser's real-time selection area.
        const currentSelection = window.getSelection();
        const hasTextSelection = currentSelection && !currentSelection.isCollapsed && currentSelection.toString().trim().length > 0;

        const hasNative = !!nativeSelection || hasTextSelection;
        const hasLeftLine = selectedIndicesLeft && selectedIndicesLeft.size > 0;
        const hasRightLine = isDualView && selectedIndicesRight && selectedIndicesRight.size > 0;

        const menuItems: any[] = [];

        // Determine which pane we are clicking on (best effort)
        const targetPane: 'left' | 'right' = (e.currentTarget as HTMLElement).closest('[data-pane-id="right"]') ? 'right' : 'left';

        if (hasNative || hasLeftLine || hasRightLine) {
            menuItems.push({
                label: 'Save Selection to Archive',
                icon: <Lucide.Archive size={16} />,
                action: handleUnifiedSave
            });

            menuItems.push({
                label: 'Open in New Tab',
                icon: <Lucide.ExternalLink size={16} />,
                action: handleOpenInNewTab
            });
        }

        // --- Transaction Analysis Entry Point ---
        try {
            const indices = targetPane === 'left' ? selectedIndicesLeft : selectedIndicesRight;
            console.log(`[ContextMenu] Checking selection for ${targetPane}:`, {
                indicesCount: indices?.size || 0,
                indices: Array.from(indices || [])
            });

            if (indices && indices.size >= 1) {
                const activeIdx = targetPane === 'left' ? activeLineIndexLeft : activeLineIndexRight;
                const lineIdx = indices.has(activeIdx) ? activeIdx : Array.from(indices)[0];
                const requestFn = targetPane === 'left' ? requestLeftLines : requestRightLines;

                const lines = await requestFn(lineIdx, 1);
                console.log(`[ContextMenu] Requested line content for idx ${lineIdx}:`, lines?.[0]?.content);

                if (lines && lines.length > 0) {
                    const content = lines[0].content;
                    const extractedIds = extractTransactionIds(content);
                    console.log(`[ContextMenu] IDs extracted from line:`, extractedIds);

                    if (extractedIds.length > 0) {
                        menuItems.push({ type: 'separator' });
                        extractedIds.forEach(id => {
                            const label = id.type === 'tag' ? `Analyze TAG: ${id.value}` :
                                id.type === 'pid' ? `Analyze PID: ${id.value}` :
                                    `Analyze TID: ${id.value}`;
                            menuItems.push({
                                label,
                                icon: <Lucide.Activity size={16} />,
                                action: () => analyzeTransactionAction(id, targetPane)
                            });
                        });
                    }
                }
            }
        } catch (err) {
            console.error('[LogSession] Context menu analysis check failed', err);
        }

        if (menuItems.length > 0) {
            showContextMenu(e, menuItems);
        }
    }, [nativeSelection, selectedIndicesLeft, selectedIndicesRight, activeLineIndexLeft, activeLineIndexRight, isDualView, showContextMenu, requestLeftLines, requestRightLines, analyzeTransactionAction]);

    return {
        isLeftArchiveEnabled,
        isRightArchiveEnabled,
        onArchiveSaveLeft,
        onArchiveSaveRight,
        handleContextMenu,
    };
}
