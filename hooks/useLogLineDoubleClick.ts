import { useCallback } from 'react';

interface UseLogLineDoubleClickParams {
    requestLeftLines: (start: number, count: number) => Promise<any[]>;
    requestRightLines: (start: number, count: number) => Promise<any[]>;
    leftSegmentIndex: number;
    rightSegmentIndex: number;
    maxSegmentSize: number;
    setRawViewHighlightRange: (range: any) => void;
    setRawContextTargetLine: (line: any) => void;
    setRawContextSourcePane: (pane: 'left' | 'right') => void;
    setRawContextOpen: (open: boolean) => void;
    showToast: (message: string, type?: any) => void;
}

/**
 * Handles double-clicking a filtered log line to load and display its raw context.
 */
export function useLogLineDoubleClick({
    requestLeftLines,
    requestRightLines,
    leftSegmentIndex,
    rightSegmentIndex,
    maxSegmentSize,
    setRawViewHighlightRange,
    setRawContextTargetLine,
    setRawContextSourcePane,
    setRawContextOpen,
    showToast,
}: UseLogLineDoubleClickParams) {
    return useCallback(async (index: number, paneId: 'left' | 'right' = 'left') => {
        console.log(`[Double Click Debug] Clicked Index (Filtered Global): ${index}`);

        const requestLines = paneId === 'left' ? requestLeftLines : requestRightLines;
        const currentSegmentIndex = paneId === 'left' ? leftSegmentIndex : rightSegmentIndex;

        // Index is Global. requestLines expects Relative Index (because it adds offset itself).
        // Apply segment adjustment for both panes.
        const relativeIndex = index % maxSegmentSize;
        console.log(`[Double Click Debug] Relative Index: ${relativeIndex}, Current Segment: ${currentSegmentIndex}`);

        try {
            const lines = await requestLines(relativeIndex, 1);
            if (lines && lines.length > 0) {
                console.log(`[Double Click Debug] Worker Returned Original Line Num: ${lines[0].lineNum}`);
                setRawViewHighlightRange(null); // Clear range when viewing single line
                setRawContextTargetLine({ ...lines[0], formattedLineIndex: index + 1 } as any);
                setRawContextSourcePane(paneId);
                setRawContextOpen(true);
            } else {
                console.warn(`[Double Click Debug] Worker returned NO lines for index ${relativeIndex}`);
                // Retry once with a small delay in case of race condition in stream mode
                setTimeout(async () => {
                    try {
                        const retryLines = await requestLines(relativeIndex, 1);
                        if (retryLines && retryLines.length > 0) {
                            setRawContextTargetLine({ ...retryLines[0], formattedLineIndex: index + 1 } as any);
                            setRawContextSourcePane(paneId);
                            setRawContextOpen(true);
                        } else {
                            showToast('Failed to load raw line details (empty response)', 'error');
                        }
                    } catch (retryErr) {
                        console.error('Retry failed', retryErr);
                    }
                }, 100);
            }
        } catch (error) {
            console.error('[Double Click] Error requesting lines:', error);
            showToast('Failed to open raw view', 'error');
        }
    }, [requestLeftLines, requestRightLines, leftSegmentIndex, rightSegmentIndex, maxSegmentSize]);
}
