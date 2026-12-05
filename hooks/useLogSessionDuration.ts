import React from 'react';

interface UseLogSessionDurationParams {
    selectedIndicesLeft: Set<number>;
    selectedIndicesRight: Set<number>;
    isDualView: boolean;
    requestLeftLines: (start: number, count: number) => Promise<any[]>;
    requestRightLines: (start: number, count: number) => Promise<any[]>;
}

/**
 * Calculates timestamp duration between first and last selected log lines per pane.
 */
export function useLogSessionDuration({
    selectedIndicesLeft,
    selectedIndicesRight,
    isDualView,
    requestLeftLines,
    requestRightLines,
}: UseLogSessionDurationParams) {
    const [leftSelectionDuration, setLeftSelectionDuration] = React.useState<string | null>(null);
    const [rightSelectionDuration, setRightSelectionDuration] = React.useState<string | null>(null);

    React.useEffect(() => {
        const calculateDuration = async () => {
            const calc = async (indices: Set<number>, requestFn: (start: number, count: number) => Promise<any[]>) => {
                if (!indices || indices.size < 2) return null;

                const sorted = Array.from(indices).sort((a, b) => a - b);
                const firstIdx = sorted[0];
                const lastIdx = sorted[sorted.length - 1];

                try {
                    const [firstLine, lastLine] = await Promise.all([
                        requestFn(firstIdx, 1),
                        requestFn(lastIdx, 1)
                    ]);

                    if (firstLine && firstLine.length > 0 && lastLine && lastLine.length > 0) {
                        const { extractTimestamp, formatDuration } = await import('../utils/logTime');
                        const startTime = extractTimestamp(firstLine[0].content);
                        const endTime = extractTimestamp(lastLine[0].content);

                        if (startTime !== null && endTime !== null) {
                            const diff = Math.abs(endTime - startTime);
                            return formatDuration(diff);
                        }
                    }
                } catch (e) {
                    console.warn('Failed to calculate time difference', e);
                }
                return null;
            };

            // Left Pane
            if (selectedIndicesLeft && selectedIndicesLeft.size > 1) {
                setLeftSelectionDuration(await calc(selectedIndicesLeft, requestLeftLines));
            } else {
                setLeftSelectionDuration(null);
            }

            // Right Pane
            if (isDualView && selectedIndicesRight && selectedIndicesRight.size > 1) {
                setRightSelectionDuration(await calc(selectedIndicesRight, requestRightLines));
            } else {
                setRightSelectionDuration(null);
            }
        };

        const timer = setTimeout(calculateDuration, 200); // Debounce
        return () => clearTimeout(timer);
    }, [selectedIndicesLeft, selectedIndicesRight, isDualView, requestLeftLines, requestRightLines]);

    return { leftSelectionDuration, rightSelectionDuration };
}
