import { LogRule } from '../../types';
import { AliasEvent, SplitAnalysisResult } from './types';
import { getFormattedSig } from './metadataUtils';

/**
 * 🐧⚡ Extracts only the Happy Combo Alias from a specific line.
 */
export const extractAliasFromLine = (text: string, currentRule: LogRule | null): string | null => {
    if (!currentRule?.happyGroups) return null;
    const caseSensitive = currentRule.happyCombosCaseSensitive ?? false;
    const lowerText = caseSensitive ? text : text.toLowerCase();

    for (const group of currentRule.happyGroups) {
        if (!group.enabled || !group.alias || !group.tags.length) continue;

        const allMatched = group.tags.every(tag => {
            const searchTag = caseSensitive ? tag : tag.toLowerCase();
            return lowerText.includes(searchTag);
        });

        if (allMatched) return group.alias;
    }
    return null;
};

/**
 * 🐧⚡ Matches Alias events and returns results.
 */
export const matchAliasEvents = (
    leftAliasEvents: AliasEvent[],
    rightAliasEvents: AliasEvent[]
): SplitAnalysisResult[] => {
    const results: SplitAnalysisResult[] = [];
    const getEventSig = (ev: AliasEvent) => {
        const normalizedPreview = (ev.preview || '').replace(/\s+/g, ' ').trim();
        return `${ev.alias}|${ev.fileName || ''}|${ev.functionName || ''}|${normalizedPreview}`;
    };
    const getFormattedEventSig = (ev: AliasEvent) => getFormattedSig(ev.fileName, ev.functionName || ev.alias, ev.codeLineNum, ev.preview);

    const leftAliasMap = new Map<string, AliasEvent[]>();
    leftAliasEvents.forEach(ev => {
        const sig = getEventSig(ev);
        const list = leftAliasMap.get(sig) || [];
        list.push(ev);
        leftAliasMap.set(sig, list);
    });

    const rightAliasCounts = new Map<string, number>();
    rightAliasEvents.forEach(rev => {
        const sig = getEventSig(rev);
        const count = rightAliasCounts.get(sig) || 0;
        const leftEvents = leftAliasMap.get(sig);
        const lev = leftEvents ? leftEvents[count] : null;

        if (lev) {
            const leftTs = lev.timestamp || 0;
            const rightTs = rev.timestamp || 0;
            const delta = leftTs > 0 && rightTs > 0 ? (rightTs - leftTs) : 0;

            results.push({
                key: `${getFormattedEventSig(rev)} (#${count + 1})`,
                fileName: rev.fileName || lev.fileName || '',
                functionName: rev.functionName || lev.functionName || rev.alias,
                preview: rev.preview,
                leftCount: 1,
                rightCount: 1,
                countDiff: 0,
                leftAvgDelta: 0,
                rightAvgDelta: 0,
                deltaDiff: delta,
                isNewError: false,
                isError: false,
                isWarn: false,
                isAliasMatch: true,
                leftLineNum: lev.visualIndex,
                rightLineNum: rev.visualIndex,
                leftPrevLineNum: lev.visualIndex,
                rightPrevLineNum: rev.visualIndex,
                leftOrigLineNum: lev.lineNum,
                rightOrigLineNum: rev.lineNum,
                leftPrevOrigLineNum: lev.lineNum,
                rightPrevOrigLineNum: rev.lineNum,
                leftCodeLineNum: lev.codeLineNum,
                rightCodeLineNum: rev.codeLineNum,
                leftUniqueTids: 1,
                rightUniqueTids: 1
            });
        } else {
            results.push({
                key: `${getFormattedEventSig(rev)} [NEW] (#${count + 1})`,
                fileName: rev.fileName || '',
                functionName: rev.functionName || rev.alias,
                preview: rev.preview,
                leftCount: 0,
                rightCount: 1,
                countDiff: 1,
                leftAvgDelta: 0,
                rightAvgDelta: 0,
                deltaDiff: 0,
                isNewError: false,
                isError: false,
                isWarn: false,
                isAliasMatch: true,
                leftLineNum: 0,
                rightLineNum: rev.visualIndex,
                leftPrevLineNum: 0,
                rightPrevLineNum: rev.visualIndex,
                leftOrigLineNum: 0,
                rightOrigLineNum: rev.lineNum,
                leftPrevOrigLineNum: 0,
                rightPrevOrigLineNum: rev.lineNum,
                rightCodeLineNum: rev.codeLineNum,
                leftUniqueTids: 0,
                rightUniqueTids: 1
            });
        }
        rightAliasCounts.set(sig, count + 1);
    });

    return results;
};

/**
 * 🐧⚡ Analyzes intervals between Aliases.
 */
export const computeAliasIntervals = (
    leftAliasEvents: AliasEvent[],
    rightAliasEvents: AliasEvent[]
): SplitAnalysisResult[] => {
    const results: SplitAnalysisResult[] = [];
    const getFormattedEventSig = (ev: AliasEvent) => getFormattedSig(ev.fileName, ev.functionName || ev.alias, ev.codeLineNum, ev.preview);

    const getIntervals = (events: AliasEvent[]) => {
        const intervals: { start: AliasEvent; end: AliasEvent; duration: number; sig: string }[] = [];
        for (let i = 0; i < events.length - 1; i++) {
            const start = events[i];
            const end = events[i + 1];

            // 🐧⚡ [FIX] Repetition of identical signatures (A ➔ A) is fully covered by Global Batch and LCS Burst Grouping
            // Skip to prevent creating meaningless 1:1 intervals. (However, proceed if signatures differ even if Aliases match)
            if (getFormattedEventSig(start) === getFormattedEventSig(end)) continue;

            if (start.timestamp && end.timestamp) {
                intervals.push({
                    start,
                    end,
                    duration: end.timestamp - start.timestamp,
                    sig: `${getFormattedEventSig(start)} ➔ ${getFormattedEventSig(end)}`
                });
            }
        }
        return intervals;
    };

    const leftIntervals = getIntervals(leftAliasEvents);
    const rightIntervals = getIntervals(rightAliasEvents);

    const leftInvMap = new Map<string, typeof leftIntervals>();
    leftIntervals.forEach(inv => {
        const list = leftInvMap.get(inv.sig) || [];
        list.push(inv);
        leftInvMap.set(inv.sig, list);
    });

    const rightInvCounts = new Map<string, number>();
    rightIntervals.forEach(rinv => {
        const count = rightInvCounts.get(rinv.sig) || 0;
        const linv = leftInvMap.get(rinv.sig)?.[count];

        if (linv) {
            results.push({
                key: `${rinv.sig} (#${count + 1})`,
                fileName: rinv.end.fileName || linv.end.fileName || '',
                functionName: rinv.end.functionName || linv.end.functionName || rinv.end.alias,
                preview: `${rinv.start.alias} ... ${rinv.end.alias}`,
                leftCount: 1,
                rightCount: 1,
                countDiff: 0,
                leftAvgDelta: linv.duration,
                rightAvgDelta: rinv.duration,
                deltaDiff: rinv.duration - linv.duration,
                isNewError: false,
                isError: false,
                isWarn: false,
                isAliasInterval: true,
                leftLineNum: linv.end.visualIndex,
                rightLineNum: rinv.end.visualIndex,
                leftPrevLineNum: linv.start.visualIndex,
                rightPrevLineNum: rinv.start.visualIndex,
                leftOrigLineNum: linv.end.lineNum,
                rightOrigLineNum: rinv.end.lineNum,
                leftPrevOrigLineNum: linv.start.lineNum,
                rightPrevOrigLineNum: rinv.start.lineNum,
                leftCodeLineNum: linv.end.codeLineNum,
                rightCodeLineNum: rinv.end.codeLineNum,
                leftUniqueTids: 1,
                rightUniqueTids: 1
            });
        }
        rightInvCounts.set(rinv.sig, count + 1);
    });

    return results;
};

/**
 * 🐧⚡ Calculates from the first occurrence to the last occurrence of the same Alias as one giant segment.
 */
export const computeGlobalAliasRanges = (
    leftAliasEvents: AliasEvent[],
    rightAliasEvents: AliasEvent[]
): SplitAnalysisResult[] => {
    const results: SplitAnalysisResult[] = [];
    const getFormattedEventSig = (ev: AliasEvent) => getFormattedSig(ev.fileName, ev.functionName || ev.alias, ev.codeLineNum, ev.preview);

    const getRanges = (events: AliasEvent[]) => {
        const groups = new Map<string, AliasEvent[]>();
        events.forEach(ev => {
            const sig = ev.alias; // 🐧⚡ Simply grouped by Alias name (position independent)
            const list = groups.get(sig) || [];
            list.push(ev);
            groups.set(sig, list);
        });

        const ranges: { sig: string; first: AliasEvent; last: AliasEvent; duration: number; count: number }[] = [];
        groups.forEach((list, sig) => {
            if (list.length >= 2) {
                const first = list[0];
                const last = list[list.length - 1];
                if (first.timestamp && last.timestamp) {
                    ranges.push({
                        sig,
                        first,
                        last,
                        duration: last.timestamp - first.timestamp,
                        count: list.length
                    });
                }
            }
        });
        return ranges;
    };

    const leftRanges = getRanges(leftAliasEvents);
    const rightRanges = getRanges(rightAliasEvents);

    const leftRangeMap = new Map<string, typeof leftRanges[0]>();
    leftRanges.forEach(r => leftRangeMap.set(r.sig, r));

    // 🐧⚡ Both-side matching and right-side new batch processing
    rightRanges.forEach(rr => {
        const lr = leftRangeMap.get(rr.sig);
        if (lr) {
            results.push({
                key: `${getFormattedEventSig(rr.first)} ➔ ${getFormattedEventSig(rr.last)}`,
                fileName: rr.last.fileName || lr.last.fileName || '',
                functionName: rr.last.functionName || lr.last.functionName || rr.last.alias,
                prevFileName: rr.first.fileName || lr.first.fileName || '',
                prevFunctionName: rr.first.functionName || lr.first.functionName || rr.first.alias,
                preview: `Global Batch: ${rr.first.alias} (First: line ${rr.first.lineNum}) ➔ ${rr.last.alias} (Last: line ${rr.last.lineNum})`,
                leftCount: lr.count,
                rightCount: rr.count,
                countDiff: rr.count - lr.count,
                leftAvgDelta: lr.duration,
                rightAvgDelta: rr.duration,
                deltaDiff: rr.duration - lr.duration,
                isNewError: false,
                isError: false,
                isWarn: false,
                isAliasMatch: true, // ⚠️ For preventing duplicate removal
                isAliasInterval: true,
                isGlobalBatch: true, // 🐧⚡ Global batch indicator
                leftLineNum: lr.last.visualIndex,
                rightLineNum: rr.last.visualIndex,
                leftPrevLineNum: lr.first.visualIndex,
                rightPrevLineNum: rr.first.visualIndex,
                leftOrigLineNum: lr.last.lineNum,
                rightOrigLineNum: rr.last.lineNum,
                leftPrevOrigLineNum: lr.first.lineNum,
                rightPrevOrigLineNum: rr.first.lineNum,
                leftCodeLineNum: lr.last.codeLineNum,
                rightCodeLineNum: rr.last.codeLineNum,
                leftPrevCodeLineNum: lr.first.codeLineNum,
                rightPrevCodeLineNum: rr.first.codeLineNum,
                leftUniqueTids: 1,
                rightUniqueTids: 1
            });
            leftRangeMap.delete(rr.sig); // Processed
        } else {
            results.push({
                key: `${getFormattedEventSig(rr.first)} ➔ ${getFormattedEventSig(rr.last)} [NEW]`,
                fileName: rr.last.fileName || '',
                functionName: rr.last.functionName || rr.last.alias,
                prevFileName: rr.first.fileName || '',
                prevFunctionName: rr.first.functionName || rr.first.alias,
                preview: `Global New: ${rr.first.alias} (First: line ${rr.first.lineNum}) ➔ ${rr.last.alias} (Last: line ${rr.last.lineNum})`,
                leftCount: 0,
                rightCount: rr.count,
                countDiff: rr.count,
                leftAvgDelta: 0,
                rightAvgDelta: rr.duration,
                deltaDiff: 0,
                isNewError: false,
                isError: false,
                isWarn: false,
                isAliasMatch: true,
                isAliasInterval: true,
                isGlobalBatch: true,
                leftLineNum: 0,
                rightLineNum: rr.last.visualIndex,
                leftPrevLineNum: 0,
                rightPrevLineNum: rr.first.visualIndex,
                leftOrigLineNum: 0,
                rightOrigLineNum: rr.last.lineNum,
                leftPrevOrigLineNum: 0,
                rightPrevOrigLineNum: rr.first.lineNum,
                rightCodeLineNum: rr.last.codeLineNum,
                rightPrevCodeLineNum: rr.first.codeLineNum,
                leftUniqueTids: 0,
                rightUniqueTids: 1
            });
        }
    });

    // 🐧⚡ Left-side only batch processing (Optional)
    leftRangeMap.forEach((lr, sig) => {
        results.push({
            key: `${getFormattedEventSig(lr.first)} ➔ ${getFormattedEventSig(lr.last)} [MISSING]`,
            fileName: lr.last.fileName || '',
            functionName: lr.last.functionName || lr.first.alias || sig,
            prevFileName: lr.first.fileName || '',
            prevFunctionName: lr.first.functionName || lr.first.alias || sig,
            preview: `Global Missing: ${lr.first.alias} (First: line ${lr.first.lineNum}) ➔ ${lr.last.alias} (Last: line ${lr.last.lineNum})`,
            leftCount: lr.count,
            rightCount: 0,
            countDiff: -lr.count,
            leftAvgDelta: lr.duration,
            rightAvgDelta: 0,
            deltaDiff: 0,
            isNewError: false,
            isError: false,
            isWarn: false,
            isAliasMatch: true,
            isAliasInterval: true,
            isGlobalBatch: true,
            leftLineNum: lr.last.visualIndex,
            rightLineNum: 0,
            leftPrevLineNum: lr.first.visualIndex,
            rightPrevLineNum: 0,
            leftOrigLineNum: lr.last.lineNum,
            rightOrigLineNum: 0,
            leftPrevOrigLineNum: lr.first.lineNum,
            rightPrevOrigLineNum: 0,
            leftCodeLineNum: lr.last.codeLineNum,
            leftPrevCodeLineNum: lr.first.codeLineNum,
            leftUniqueTids: 1,
            rightUniqueTids: 0
        });
    });

    return results;
};
