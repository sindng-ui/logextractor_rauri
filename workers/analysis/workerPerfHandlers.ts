import { LogRule } from '../../types';
import { extractTimestamp } from '../../utils/logTime';
import { analyzePerfSegments } from '../../utils/perfAnalysis';
import { decodePackedLinesBinary, getOriginalAt, getViewLength } from '../workerIndexView';
import { WorkerContext } from './workerAnalysisTypes';

// --- Handler: Analyze Performance ---
export const analyzePerformance = async (
    ctx: WorkerContext,
    payload: { targetTime: number, updatedRule?: LogRule },
    requestId: string
) => {
    let { currentRule, filteredIndices, currentFile, lineOffsets, isStreamMode, logBuffer, lineOffsetsStream, lineLengthsStream, respond } = ctx;

    if (payload.updatedRule) {
        currentRule = payload.updatedRule;
    }

    if (!filteredIndices || !currentRule) {
        respond({ type: 'PERF_ANALYSIS_RESULT', payload: null, requestId });
        return;
    }

    respond({ type: 'STATUS_UPDATE', payload: { status: 'analyzing', progress: 0 } });

    const results: string[] = [];
    const lineIndices: number[] = [];
    const isFile = !!currentFile && !!lineOffsets;
    const isLocal = !!ctx.isLocalFileMode && !!lineOffsets;
    const isHappyCS = !!currentRule.happyCombosCaseSensitive;
    const decoder = new TextDecoder();

    const MAX_ANALYSIS_LINES = 100000;
    let limit = filteredIndices.length;

    if (limit > MAX_ANALYSIS_LINES) {
        console.warn(`[Worker] Performance analysis limited to first ${MAX_ANALYSIS_LINES} lines to prevent OOM.`);
        limit = MAX_ANALYSIS_LINES;
        respond({ type: 'STATUS_UPDATE', payload: { status: 'analyzing', progress: 0, message: 'Analysis limited to 100k lines' } });
    }

    if (isStreamMode) {
        if (!logBuffer || !lineOffsetsStream || !lineLengthsStream) {
            respond({ type: 'PERF_ANALYSIS_RESULT', payload: null, requestId });
            return;
        }
        for (let idx = 0; idx < limit; idx++) {
            const i = filteredIndices[idx];
            const start = lineOffsetsStream[i];
            const len = lineLengthsStream[i];
            // ✅ Create copy via .slice() because SharedArrayBuffer cannot be decoded directly 🐧💎
            results.push(decoder.decode(logBuffer.subarray(start, start + len).slice()));
            lineIndices.push(idx);
        }
    } else if (isFile || isLocal) {
        const reader = new FileReaderSync();
        const BATCH_SIZE = 5000;

        for (let idx = 0; idx < limit; idx += BATCH_SIZE) {
            const maxBatch = Math.min(idx + BATCH_SIZE, limit);
            let minByte = -1n;
            let maxByte = -1n;

            for (let k = idx; k < maxBatch; k++) {
                const i = filteredIndices[k];
                const start = lineOffsets![i];
                const fileSize = isLocal ? ctx.localFileSize! : currentFile!.size;
                const end = (i < lineOffsets!.length - 1) ? lineOffsets![i + 1] : BigInt(fileSize);
                if (minByte === -1n || start < minByte) minByte = start;
                if (maxByte === -1n || end > maxByte) maxByte = end;
            }

            if (minByte !== -1n) {
                let uint8View: Uint8Array;
                if (isLocal) {
                    const chunkBuffer = await ctx.rpcCall!('readFileSegment', { path: ctx.localFilePath, start: Number(minByte), end: Number(maxByte) });
                    uint8View = chunkBuffer;
                } else {
                    const fullBlob = currentFile!.slice(Number(minByte), Number(maxByte));
                    const arrayBuf = reader.readAsArrayBuffer(fullBlob);
                    uint8View = new Uint8Array(arrayBuf);
                }

                for (let k = idx; k < maxBatch; k++) {
                    const i = filteredIndices[k];
                    const lineStart = lineOffsets![i];
                    const fileSize = isLocal ? ctx.localFileSize! : currentFile!.size;
                    const lineEnd = (i < lineOffsets!.length - 1) ? lineOffsets![i + 1] : BigInt(fileSize);

                    const relStart = Number(lineStart - minByte);
                    const relEnd = Number(lineEnd - minByte);
                    const text = decoder.decode(uint8View.subarray(relStart, relEnd)).replace(/\r?\n$/, '');

                    results.push(text);
                    lineIndices.push(k);
                }
            }

            if (idx % (BATCH_SIZE * 2) === 0) {
                respond({ type: 'STATUS_UPDATE', payload: { status: 'analyzing', progress: (idx / limit) * 100 } });
            }
        }
    }

    const targetThreshold = currentRule.perfThreshold ?? payload.targetTime ?? 1000;
    const segments = analyzePerfSegments(results, lineIndices, currentRule, targetThreshold, isHappyCS);

    if (filteredIndices) {
        segments.forEach(s => {
            s.originalStartLine = (filteredIndices![s.startLine] ?? 0) + 1;
            s.originalEndLine = (filteredIndices![s.endLine] ?? 0) + 1;
        });
    }

    const hasSegments = segments.length > 0;
    const firstTs = hasSegments ? Math.min(...segments.map(s => s.startTime)) : 0;
    const lastTs = hasSegments ? Math.max(...segments.map(s => s.endTime)) : 0;

    const bottlenecks = [...segments]
        .sort((a, b) => b.duration - a.duration)
        .slice(0, 100);

    const analysisResult = {
        fileName: isFile ? currentFile!.name : 'Live Stream',
        totalDuration: lastTs - firstTs,
        segments: segments.sort((a, b) => a.startTime - b.startTime),
        startTime: firstTs,
        endTime: lastTs,
        logCount: results.length,
        passCount: segments.filter(s => s.status === 'pass').length,
        failCount: segments.filter(s => s.status === 'fail').length,
        bottlenecks,
        perfThreshold: targetThreshold
    };

    respond({ type: 'PERF_ANALYSIS_RESULT', payload: analysisResult, requestId });
    respond({ type: 'STATUS_UPDATE', payload: { status: 'ready' } });

    // Clean up to free memory
    results.length = 0;
    lineIndices.length = 0;
    segments.length = 0;
};

// --- Handler: Get Performance Heatmap ---
export const getPerformanceHeatmap = async (
    ctx: WorkerContext,
    points: number = 500,
    requestId: string,
    isCalculatingHeatmapRef: { current: boolean }
) => {
    const { filteredIndices, isStreamMode, logBuffer, lineOffsetsStream, lineLengthsStream, currentFile, lineOffsets, respond } = ctx;
    const view = {
        isIdentity: !!ctx.isIdentityView,
        totalLines: ctx.identityTotalLines ?? 0,
        indices: filteredIndices,
    };
    const totalLines = getViewLength(view);

    if (isCalculatingHeatmapRef.current) {
        console.log(`[Worker] Heatmap calculation skipped: Already calculating. (req: ${requestId})`);
        return;
    }

    const hasNativeLocal = !isStreamMode && !!ctx.isLocalFileMode && !!ctx.hasNativeEngine && !!ctx.localFilePath && !!ctx.rpcCall;
    const hasFileData = hasNativeLocal || (!isStreamMode && currentFile && lineOffsets) || (ctx.isLocalFileMode && lineOffsets);
    const hasStreamData = isStreamMode && logBuffer && lineOffsetsStream && lineLengthsStream;

    if ((!view.isIdentity && !filteredIndices) || (!hasFileData && !hasStreamData)) {
        return;
    }

    if (totalLines < 2) {
        respond({ type: 'HEATMAP_DATA', payload: { heatmap: [] }, requestId });
        return;
    }

    isCalculatingHeatmapRef.current = true;
    try {
        const heatmap = new Float32Array(points);
        const sampleSize = Math.max(1, Math.floor(totalLines / points));
        const decoder = new TextDecoder();

        if (hasNativeLocal) {
            const sampleIndices: number[] = [];
            const pairSlots: Array<{ slot: number; idx1: number; idx2: number }> = [];
            for (let i = 0; i < points; i++) {
                const startIdx = i * sampleSize;
                if (startIdx >= totalLines - 1) break;
                const idx1 = getOriginalAt(view, startIdx);
                const idx2 = getOriginalAt(view, startIdx + 1);
                if (idx1 !== -1 && idx2 !== -1) {
                    sampleIndices.push(idx1, idx2);
                    pairSlots.push({ slot: i, idx1, idx2 });
                }
            }
            if (sampleIndices.length > 0) {
                const raw: Uint8Array = await ctx.rpcCall!('readLocalLinesByIndices', {
                    path: ctx.localFilePath,
                    indices: sampleIndices,
                    stripAnsi: false,
                });
                const decoded = decodePackedLinesBinary(raw, decoder);
                const tsMap = new Map<number, number | null>();
                for (const row of decoded) {
                    if (!tsMap.has(row.lineIdx)) {
                        tsMap.set(row.lineIdx, extractTimestamp(row.content));
                    }
                }
                for (const p of pairSlots) {
                    const t1 = tsMap.get(p.idx1) ?? null;
                    const t2 = tsMap.get(p.idx2) ?? null;
                    if (t1 !== null && t2 !== null) {
                        heatmap[p.slot] = Math.min(1.0, Math.abs(t2 - t1) / 1000);
                    }
                }
            }
            respond({ type: 'HEATMAP_DATA', payload: { heatmap: Array.from(heatmap) }, requestId });
            return;
        }

        for (let i = 0; i < points; i++) {
            if (i > 0 && i % 50 === 0) {
                await new Promise(resolve => setTimeout(resolve, 0));
            }
            const startIdx = i * sampleSize;
            if (startIdx >= totalLines - 1) break;

            try {
                const idx1 = getOriginalAt(view, startIdx);
                const idx2 = getOriginalAt(view, startIdx + 1);

                let t1: number | null = null;
                let t2: number | null = null;

                if (isStreamMode && logBuffer && lineOffsetsStream && lineLengthsStream) {
                    const s1 = lineOffsetsStream[idx1];
                    const l1 = lineLengthsStream[idx1];
                    const s2 = lineOffsetsStream[idx2];
                    const l2 = lineLengthsStream[idx2];
                    t1 = extractTimestamp(decoder.decode(logBuffer.subarray(s1, s1 + l1)));
                    t2 = extractTimestamp(decoder.decode(logBuffer.subarray(s2, s2 + l2)));
                } else if ((currentFile || ctx.isLocalFileMode) && lineOffsets) {
                    const startByte1 = lineOffsets[idx1];
                    const fileSize = ctx.isLocalFileMode ? ctx.localFileSize! : currentFile!.size;
                    const endByte1 = idx1 < lineOffsets.length - 1 ? lineOffsets[idx1 + 1] : BigInt(fileSize);
                    const startByte2 = lineOffsets[idx2];
                    const endByte2 = idx2 < lineOffsets.length - 1 ? lineOffsets[idx2 + 1] : BigInt(fileSize);

                    const minByte = startByte1;
                    const maxByte = endByte2;

                    if (maxByte - minByte > 1024 * 1024) {
                        heatmap[i] = 0;
                        continue;
                    }

                    let uint8View: Uint8Array;
                    if (ctx.isLocalFileMode) {
                        uint8View = await ctx.rpcCall!('readFileSegment', { path: ctx.localFilePath, start: Number(minByte), end: Number(maxByte) });
                    } else {
                        const chunkBlob = currentFile!.slice(Number(minByte), Number(maxByte));
                        const buffer = await chunkBlob.arrayBuffer();
                        uint8View = new Uint8Array(buffer);
                    }

                    const relEnd1 = Number(endByte1 - minByte);
                    const relStart2 = Number(startByte2 - minByte);

                    const text1 = decoder.decode(uint8View.subarray(0, relEnd1)).replace(/\r?\n$/, '');
                    const text2 = decoder.decode(uint8View.subarray(relStart2)).replace(/\r?\n$/, '');

                    t1 = extractTimestamp(text1);
                    t2 = extractTimestamp(text2);
                }

                if (t1 !== null && t2 !== null) {
                    const diff = Math.abs(t2 - t1);
                    heatmap[i] = Math.min(1.0, diff / 1000);
                }
            } catch (e) { }
        }

        respond({ type: 'HEATMAP_DATA', payload: { heatmap: Array.from(heatmap) }, requestId });
    } finally {
        isCalculatingHeatmapRef.current = false;
    }
};
