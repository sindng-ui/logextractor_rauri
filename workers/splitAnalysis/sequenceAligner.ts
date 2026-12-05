import { SequenceItem, SplitAnalysisResult } from './types';

/**
 * 🐧⚡ [NEW DP ALGORITHM] Global sequence alignment based on Needleman-Wunsch 
 * Sorts two giant sequences with O(N*M) optimization to overcome N-gram window limits. 
 */
export const alignSequences = (
    leftSeq: SequenceItem[],
    rightSeq: SequenceItem[]
): SplitAnalysisResult[] => {
    // 1. Find Anchors: Select signatures that appear exactly 1:1 or with the same frequency as anchor candidates 🐧⚡
    const leftCounts = new Map<string, number>();
    const rightCounts = new Map<string, number>();
    
    for (const item of leftSeq) leftCounts.set(item.sig, (leftCounts.get(item.sig) || 0) + 1);
    for (const item of rightSeq) rightCounts.set(item.sig, (rightCounts.get(item.sig) || 0) + 1);
    
    // 1:1 Unique anchors (legacy method)
    const uniqueSigs = new Set<string>();
    for (const [sig, count] of leftCounts) {
        if (count === 1 && rightCounts.get(sig) === 1) {
            uniqueSigs.add(sig);
        }
    }
    
    // 🐧⚡ Repeated anchors: Pair signatures appearing 2+ times on both sides while preserving order (N:M matching)
    // Ex: If OnError is 7 left, 9 right, create 7 1:1 anchors from the front (min(7,9)=7)
    //     -> Remaining 2 on the right stay as unmatched gaps
    //     -> This prevents gap DP from matching with wrong positions
    const repeatedSigLeftIndices = new Map<string, number[]>(); // sig -> leftSeq index array
    const repeatedSigRightIndices = new Map<string, number[]>(); // sig -> rightSeq index array
    for (const [sig, leftCount] of leftCounts) {
        const rightCount = rightCounts.get(sig) ?? 0;
        // 1:1 is handled by uniqueSigs, so exclude (leftCount > 1 && rightCount > 1)
        // Support up to 100 aliases (performance protection)
        if (leftCount > 1 && rightCount > 1 && Math.max(leftCount, rightCount) <= 100) {
            repeatedSigLeftIndices.set(sig, []);
            repeatedSigRightIndices.set(sig, []);
        }
    }
    for (let i = 0; i < leftSeq.length; i++) {
        const sig = leftSeq[i].sig;
        if (repeatedSigLeftIndices.has(sig)) repeatedSigLeftIndices.get(sig)!.push(i);
    }
    for (let j = 0; j < rightSeq.length; j++) {
        const sig = rightSeq[j].sig;
        if (repeatedSigRightIndices.has(sig)) repeatedSigRightIndices.get(sig)!.push(j);
    }
    
    // Extract indices of uniqueSigs from leftSeq (sig -> index map)
    const leftUniqueIdx = new Map<string, number>();
    for (let i = 0; i < leftSeq.length; i++) {
        if (uniqueSigs.has(leftSeq[i].sig)) {
            leftUniqueIdx.set(leftSeq[i].sig, i);
        }
    }
    
    // Traverse rightSeq to map leftIdx (Unique anchor search)
    const matches: { leftIdx: number, rightIdx: number }[] = [];
    for (let j = 0; j < rightSeq.length; j++) {
        const sig = rightSeq[j].sig;
        if (uniqueSigs.has(sig) && leftUniqueIdx.has(sig)) {
            matches.push({ leftIdx: leftUniqueIdx.get(sig)!, rightIdx: j });
        }
    }
    // 🐧⚡ Added repeated anchor pairing (Preserving N:M matching order)
    for (const [sig, leftIdxArr] of repeatedSigLeftIndices) {
        const rightIdxArr = repeatedSigRightIndices.get(sig)!;
        const pairCount = Math.min(leftIdxArr.length, rightIdxArr.length);
        for (let k = 0; k < pairCount; k++) {
            matches.push({ leftIdx: leftIdxArr[k], rightIdx: rightIdxArr[k] });
        }
    }
    
    // 🐧⚡ Must sort by rightIdx before LIS calculation (since repeated anchors were added randomly at the end)
    // Originally unique anchors were sorted by traversing rightSeq, but order broke as repeated anchors were added
    matches.sort((a, b) => a.rightIdx - b.rightIdx);
    
    // Extract the longest non-intersecting anchor sequence via LIS algorithm (based on leftIdx)
    const anchors = computeLIS(matches);
    
    const aggregatedMatches: { left: SequenceItem, right: SequenceItem }[] = [];
    
    // Add virtual start/end anchors
    anchors.unshift({ leftIdx: -1, rightIdx: -1 });
    anchors.push({ leftIdx: leftSeq.length, rightIdx: rightSeq.length });
    
    // Fills gaps between anchors with O(N*M) DP and merges them.
    for (let i = 0; i < anchors.length - 1; i++) {
        const startAnchor = anchors[i];
        const endAnchor = anchors[i + 1];
        
        if (startAnchor.leftIdx !== -1) {
            aggregatedMatches.push({ left: leftSeq[startAnchor.leftIdx], right: rightSeq[startAnchor.rightIdx] });
        }
        
        const L_start = startAnchor.leftIdx + 1;
        const L_end = endAnchor.leftIdx - 1;
        const R_start = startAnchor.rightIdx + 1;
        const R_end = endAnchor.rightIdx - 1;
        
        if (L_start <= L_end || R_start <= R_end) {
            const gapMatches = alignGapDP(leftSeq, rightSeq, L_start, L_end, R_start, R_end);
            for (const gm of gapMatches) {
                aggregatedMatches.push(gm);
            }
        }
    }
    
    // 2-1. Generate order-guaranteed result list (Based on aggregatedMatches order) 🐧⚡
    const rawResults: SplitAnalysisResult[] = [];
    for (let i = 1; i < aggregatedMatches.length; i++) {
        const prev = aggregatedMatches[i-1];
        const curr = aggregatedMatches[i];
        const key = `${prev.left.sig} ➔ ${curr.left.sig}`;
        
        // Push metrics info at that point in order (skip if key is already accumulated in metrics object)
        // However, since 'consecutive' identical intervals must be grouped, handle separately if positions differ even if keys match
        // Therefore, instead of metrics object access, create Result objects on the fly here to build the raw list
        
        let leftDelta = 0;
        let rightDelta = 0;
        if (curr.left.timestamp !== null && prev.left.timestamp !== null) {
            leftDelta = curr.left.timestamp - prev.left.timestamp;
            if (leftDelta < 0 || leftDelta > 3600000) leftDelta = 0;
        }
        if (curr.right.timestamp !== null && prev.right.timestamp !== null) {
            rightDelta = curr.right.timestamp - prev.right.timestamp;
            if (rightDelta < 0 || rightDelta > 3600000) rightDelta = 0;
        }

        rawResults.push({
            key,
            fileName: curr.right.fileName || curr.left.fileName,
            functionName: curr.right.functionName || curr.left.functionName,
            preview: curr.right.preview || curr.left.preview,
            leftCount: 1,
            rightCount: 1,
            countDiff: 0,
            leftAvgDelta: leftDelta,
            rightAvgDelta: rightDelta,
            deltaDiff: rightDelta - leftDelta,
            isNewError: false,
            isError: curr.left.isError || curr.right.isError,
            isWarn: curr.left.isWarn || curr.right.isWarn,
            
            leftLineNum: curr.left.lineNum,
            rightLineNum: curr.right.lineNum,
            leftPrevLineNum: prev.left.lineNum,
            rightPrevLineNum: prev.right.lineNum,
            leftOrigLineNum: curr.left.originalLineNum,
            rightOrigLineNum: curr.right.originalLineNum,
            leftPrevOrigLineNum: prev.left.originalLineNum,
            rightPrevOrigLineNum: prev.right.originalLineNum,
            
            leftCodeLineNum: curr.left.codeLineNum,
            rightCodeLineNum: curr.right.codeLineNum,
            leftPrevCodeLineNum: prev.left.codeLineNum,
            rightPrevCodeLineNum: prev.right.codeLineNum,
            
            prevFileName: prev.right.fileName || prev.left.fileName,
            prevFunctionName: prev.right.functionName || prev.left.functionName
        });
    }
    
    // 3. Extract Unmatched NEW ERRORS from rightSeq
    const matchedRightSet = new Set<number>();
    for (const m of aggregatedMatches) matchedRightSet.add(m.right.lineNum);
    
    for (const rItem of rightSeq) {
        if (!matchedRightSet.has(rItem.lineNum) && rItem.isError) {
            const key = `NEW_ERROR_${rItem.sig}_${rItem.lineNum}`;
            rawResults.push({
                key,
                fileName: rItem.fileName,
                functionName: rItem.functionName,
                preview: rItem.preview,
                leftCount: 0,
                rightCount: 1,
                countDiff: 1,
                leftAvgDelta: 0,
                rightAvgDelta: 0,
                deltaDiff: 0,
                isNewError: true,
                isError: true,
                isWarn: false,
                leftLineNum: -1,
                rightLineNum: rItem.lineNum,
                leftPrevLineNum: -1,
                rightPrevLineNum: Math.max(0, rItem.lineNum - 1),
                leftOrigLineNum: -1,
                rightOrigLineNum: rItem.originalLineNum,
                leftPrevOrigLineNum: -1,
                rightPrevOrigLineNum: Math.max(0, rItem.originalLineNum - 1),
                prevFileName: '',
                prevFunctionName: ''
            });
        }
    }

    // 4. Post-processing: Group consecutive identical signature matching results (Burst/N-repeats) 🐧⚡
    const finalizedResults: SplitAnalysisResult[] = [];
    if (rawResults.length > 0) {
        let currentGroup: SplitAnalysisResult | null = null;
        let groupCount = 0;

        for (let i = 0; i < rawResults.length; i++) {
            const res = rawResults[i];
            
            // Try merging if it is an Interval match and has the same signature (Key) as the previous group
            // (Merge only regular DP matching sections without touching AliasMatch or NewError)
            const canGroup = currentGroup && 
                             !res.isAliasMatch && !res.isAliasInterval && !res.isNewError &&
                             !currentGroup.isAliasMatch && !currentGroup.isAliasInterval && !currentGroup.isNewError &&
                             res.key === currentGroup.key;

            if (canGroup && currentGroup) {
                groupCount++;
                currentGroup.isBurst = true;
                currentGroup.burstCount = groupCount;
                
                // Accumulate duration and counts
                currentGroup.leftAvgDelta += res.leftAvgDelta;
                currentGroup.rightAvgDelta += res.rightAvgDelta;
                currentGroup.deltaDiff = currentGroup.rightAvgDelta - currentGroup.leftAvgDelta;
                currentGroup.leftCount += res.leftCount;
                currentGroup.rightCount += res.rightCount;
                currentGroup.countDiff = currentGroup.rightCount - currentGroup.leftCount;
                
                // 🐧⚡ Jump position (lineNum) maintains the first occurrence position!
                // Burst end position is stored in a separate field
                currentGroup.burstEndLineNum = res.rightLineNum;
                currentGroup.burstEndOrigLineNum = res.rightOrigLineNum;
                currentGroup.burstEndLeftLineNum = res.leftLineNum;
                currentGroup.burstEndLeftOrigLineNum = res.leftOrigLineNum;
            } else {
                if (currentGroup) {
                    finalizedResults.push(currentGroup);
                }
                currentGroup = { ...res };
                groupCount = 1;
            }
        }
        if (currentGroup) {
            finalizedResults.push(currentGroup);
        }
    }

    return finalizedResults;
};

// --- HELPERS ---

function computeLIS(matches: { leftIdx: number, rightIdx: number }[]): { leftIdx: number, rightIdx: number }[] {
    const n = matches.length;
    if (n === 0) return [];
    
    const dp = new Int32Array(n);
    const prev = new Int32Array(n);
    let len = 0;
    
    for (let i = 0; i < n; i++) {
        const val = matches[i].leftIdx;
        let low = 0, high = len - 1;
        while (low <= high) {
            const mid = (low + high) >> 1;
            if (matches[dp[mid]].leftIdx < val) {
                low = mid + 1;
            } else {
                high = mid - 1;
            }
        }
        const pos = low;
        prev[i] = pos > 0 ? dp[pos - 1] : -1;
        dp[pos] = i;
        if (pos === len) len++;
    }
    
    const result: { leftIdx: number, rightIdx: number }[] = [];
    let curr = dp[len - 1];
    while (curr !== -1) {
        result.push(matches[curr]);
        curr = prev[curr];
    }
    return result.reverse();
}

function alignGapDP(
    leftSeq: SequenceItem[], rightSeq: SequenceItem[],
    ls: number, le: number, rs: number, re: number
): { left: SequenceItem, right: SequenceItem }[] {
    const results: { left: SequenceItem, right: SequenceItem }[] = [];
    
    // Simple optimization: common prefix matching
    while (ls <= le && rs <= re && leftSeq[ls].sig === rightSeq[rs].sig) {
        results.push({ left: leftSeq[ls], right: rightSeq[rs] });
        ls++; rs++;
    }
    // Simple optimization: common suffix matching
    const suffixes: { left: SequenceItem, right: SequenceItem }[] = [];
    while (ls <= le && rs <= re && leftSeq[le].sig === rightSeq[re].sig) {
        suffixes.unshift({ left: leftSeq[le], right: rightSeq[re] });
        le--; re--;
    }
    
    const N = le - ls + 1;
    const M = re - rs + 1;
    
    if (N > 0 && M > 0) {
        // [LIMIT CAP] DP too long will cause OOM. Hard cap
        if (N * M > 25000000) {
            console.warn(`[SplitAnalysis] Gap too large for DP (${N}x${M}). Falling back to greedy matching.`);
            let currR = rs;
            for (let i = ls; i <= le; i++) {
                for (let j = currR; j <= re; j++) {
                    if (leftSeq[i].sig === rightSeq[j].sig) {
                        results.push({ left: leftSeq[i], right: rightSeq[j] });
                        currR = j + 1;
                        break;
                    }
                }
            }
        } else {
            // Needleman-Wunsch / LCS (Only Matches)
            const dp = new Int32Array((N + 1) * (M + 1));
            
            for (let i = 1; i <= N; i++) {
                for (let j = 1; j <= M; j++) {
                    if (leftSeq[ls + i - 1].sig === rightSeq[rs + j - 1].sig) {
                        dp[i * (M + 1) + j] = dp[(i - 1) * (M + 1) + (j - 1)] + 1;
                    } else {
                        dp[i * (M + 1) + j] = Math.max(dp[(i - 1) * (M + 1) + j], dp[i * (M + 1) + (j - 1)]);
                    }
                }
            }
            
            // Backtrack
            let i = N;
            let j = M;
            const dpResults: { left: SequenceItem, right: SequenceItem }[] = [];
            while (i > 0 && j > 0) {
                // 🐧⚡ (Core Fix) Skip actual match adoption if DP table value is the same as the previous value
                // Since backtracking from the end, "skipping if possible"
                // Forces matching with the first A instead of the second in [A] vs [A, A] scenarios
                if (dp[i * (M + 1) + j] === dp[(i - 1) * (M + 1) + j]) {
                    i--;
                } else if (dp[i * (M + 1) + j] === dp[i * (M + 1) + (j - 1)]) {
                    j--;
                } else {
                    // Only pair at the point where DP value decreases (the one that actually added +1 to the common length)
                    dpResults.unshift({ left: leftSeq[ls + i - 1], right: rightSeq[rs + j - 1] });
                    i--; j--;
                }
            }
            for (const dpR of dpResults) results.push(dpR);
        }
    }
    
    for (const suf of suffixes) results.push(suf);
    return results;
};
