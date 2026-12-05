import { LogWorkerResponse, LogMetadata } from '../../types';
import { extractTimestamp } from '../../utils/logTime';
import { extractSourceMetadata, extractLogIds } from '../../utils/perfAnalysis';
import { extractSingleMetadata, PointMetrics, isSignificant, extractAliasFromLine, AliasEvent, SequenceItem, getFormattedSig } from '../SplitAnalysisUtils';
import { WorkerContext } from './workerAnalysisTypes';

// --- Handler: Extract All Metadata for Split Analysis ---
export const extractAllMetadata = async (
    ctx: WorkerContext,
    requestId: string
) => {
    const { filteredIndices, isStreamMode, logBuffer, lineOffsetsStream, lineLengthsStream, currentFile, lineOffsets, respond } = ctx;
    const results: LogMetadata[] = [];
    const isFile = (!!currentFile || !!ctx.isLocalFileMode) && !!lineOffsets;
    const decoder = new TextDecoder();

    respond({ type: 'STATUS_UPDATE', payload: { status: 'analyzing', progress: 0 } });

    if (!filteredIndices || filteredIndices.length === 0) {
        respond({ type: 'ALL_METADATA_RESULT', payload: { metadata: [] }, requestId });
        respond({ type: 'STATUS_UPDATE', payload: { status: 'ready' } });
        return;
    }

    const MAX_RESULTS = 500000; // Hard limit to avoid OOM for metadata extraction (500k logs = ~50MB array)
    const totalLines = Math.min(filteredIndices.length, MAX_RESULTS);

    if (filteredIndices.length > MAX_RESULTS) {
        console.warn(`[Worker] Extract metadata limited to first ${MAX_RESULTS} lines to prevent OOM.`);
        respond({ type: 'STATUS_UPDATE', payload: { status: 'analyzing', progress: 0, message: `Analysis limited to ${MAX_RESULTS} lines` } });
    }

    const processLine = (text: string, originalIdx: number, visualIdx: number) => {
        const { fileName, functionName, codeLineNum } = extractSourceMetadata(text);
        const timestamp = extractTimestamp(text);
        const { tid } = extractLogIds(text);

        // Simple Level Detection via common patterns
        const textUpper = text.toUpperCase();
        let isError = textUpper.includes(' ERROR ') || textUpper.includes(' E/') || textUpper.includes('[ERROR]') || textUpper.includes(' FATAL ');
        let isWarn = !isError && (textUpper.includes(' WARN ') || textUpper.includes(' W/') || textUpper.includes('[WARN]') || textUpper.includes(' WARNING '));

        results.push({
            fileName: fileName || '',
            functionName: functionName || '',
            codeLineNum, // ✅ NEW: Store extracted code line number
            timestamp,
            tid,
            lineNum: originalIdx + 1,
            visualIndex: visualIdx,
            isError,
            isWarn,
            preview: text.substring(0, 150) // Small preview string to show diff inline
        });
    };

    if (isStreamMode && logBuffer && lineOffsetsStream && lineLengthsStream) {
        for (let idx = 0; idx < totalLines; idx++) {
            const i = filteredIndices[idx];
            const start = lineOffsetsStream[i];
            const len = lineLengthsStream[i];
            const line = decoder.decode(logBuffer.subarray(start, start + len));
            processLine(line, i, idx);

            if (idx % 20000 === 0) {
                respond({ type: 'STATUS_UPDATE', payload: { status: 'analyzing', progress: (idx / totalLines) * 100 } });
            }
        }
    } else if (isFile) {
        const reader = new FileReaderSync();
        const BATCH_SIZE = 5000;

        for (let idx = 0; idx < totalLines; idx += BATCH_SIZE) {
            const maxBatch = Math.min(idx + BATCH_SIZE, totalLines);
            let minByte = -1n;
            let maxByte = -1n;
            for (let k = idx; k < maxBatch; k++) {
                const i = filteredIndices[k];
                const start = lineOffsets![i];
                const fileSize = ctx.isLocalFileMode ? ctx.localFileSize! : currentFile!.size;
                const end = (i < lineOffsets!.length - 1) ? lineOffsets![i + 1] : BigInt(fileSize);
                if (minByte === -1n || start < minByte) minByte = start;
                if (maxByte === -1n || end > maxByte) maxByte = end;
            }

            if (minByte !== -1n) {
                let buffer: ArrayBuffer;
                if (ctx.isLocalFileMode) {
                    const chunkBuffer = await ctx.rpcCall!('readFileSegment', { path: ctx.localFilePath, start: Number(minByte), end: Number(maxByte) });
                    buffer = chunkBuffer.buffer;
                } else {
                    const fullBlob = currentFile!.slice(Number(minByte), Number(maxByte));
                    buffer = reader.readAsArrayBuffer(fullBlob);
                }

                for (let k = idx; k < maxBatch; k++) {
                    const i = filteredIndices[k];
                    const lineStart = lineOffsets![i];
                    const fileSize = ctx.isLocalFileMode ? ctx.localFileSize! : currentFile!.size;
                    const lineEnd = (i < lineOffsets!.length - 1) ? lineOffsets![i + 1] : BigInt(fileSize);

                    const relStart = Number(lineStart - minByte);
                    const relEnd = Number(lineEnd - minByte);
                    const lineBuffer = buffer.slice(relStart, relEnd);
                    const text = decoder.decode(lineBuffer).replace(/\r?\n$/, '');

                    processLine(text, i, k);
                }
            }

            if (idx % (BATCH_SIZE * 2) === 0) {
                respond({ type: 'STATUS_UPDATE', payload: { status: 'analyzing', progress: (idx / totalLines) * 100 } });
            }
        }
    }

    respond({ type: 'ALL_METADATA_RESULT', payload: { metadata: results }, requestId });
    respond({ type: 'STATUS_UPDATE', payload: { status: 'ready' } });
};

/**
 * [OPTIMIZED] 🐧⚡
 * Extracts metadata and immediately aggregates it into Metrics to avoid freezing Main Thread.
 * This returns a summary (AggregateMetrics) instead of raw list of metadata.
 */
export const extractAnalysisMetrics = async (
    ctx: any,
    payload: any,
    requestId: string,
    respond: (msg: LogWorkerResponse) => void
) => {
    const side = payload?.side || 'left';
    console.log(`[SplitWorker] extractAnalysisMetrics started.side: ${side} `);
    const { filteredIndices, lineOffsets, lineOffsetsStream, lineLengthsStream, logBuffer, currentFile, currentRule } = ctx;
    const isStreamMode = !!(logBuffer && lineOffsetsStream && lineLengthsStream);
    const isFile = !!(currentFile || ctx.isLocalFileMode);

    if (!filteredIndices) {
        console.warn(`[SplitWorker] extractAnalysisMetrics: filteredIndices is null!`);
        respond({ type: 'ANALYSIS_METRICS_RESULT', payload: { sequence: [], pointMetrics: {} }, requestId });
        return;
    }

    const totalLines = filteredIndices.length;
    respond({ type: 'STATUS_UPDATE', payload: { status: 'analyzing', progress: 0, message: `[Worker][${side}] Starting metrics extraction for ${totalLines} lines` } });

    // 🐧⚡ Lowercase Happy Combo tag dictionary (Performance Optimization)
    if (currentRule?.happyGroups) {
        for (const group of currentRule.happyGroups) {
            if (group.tags && !(group as any)._lowercasedTags) {
                (group as any)._lowercasedTags = group.tags.map((t: string) => t.toLowerCase());
            }
        }
    }

    const decoder = new TextDecoder();
    let sequence: SequenceItem[] = [];
    let pointMetrics: PointMetrics = {};
    let pointMetricsCount = { val: 0 };
    let sequenceCount = { val: 0 };
    const processLineAndAggregate = (text: string, originalIdx: number, visualIdx: number) => {
        const item = extractSingleMetadata(text, originalIdx, visualIdx, currentRule);

        // 1. Generate signature
        if (!item.signature) {
            if (item.alias) {
                item.signature = `[Alias] ${item.alias}|${getFormattedSig(item.fileName, item.functionName, item.codeLineNum, item.preview)}`;
            } else if (isSignificant(item)) {
                item.signature = getFormattedSig(item.fileName, item.functionName, item.codeLineNum, item.preview);
            } else {
                return; // Do not include in sequence if not significant (for pure LCS matching)
            }
        }

        const currentSig = item.signature;

        // [POINT METRICS] Single point metrics update
        if (pointMetricsCount.val < 50000) {
            if (!pointMetrics[currentSig]) {
                pointMetrics[currentSig] = {
                    count: 0,
                    fileName: item.fileName || (item.alias ? `[Alias]` : ''),
                    functionName: item.functionName || item.alias || '',
                    codeLineNum: item.codeLineNum || null,
                    preview: item.preview,
                    tids: [],
                    visualIndices: [],
                    originalLineNums: []
                };
                pointMetricsCount.val++;
            }
            const pm = pointMetrics[currentSig];
            pm.count++;
            if (item.tid && !pm.tids.includes(item.tid)) {
                if (pm.tids.length < 10) pm.tids.push(item.tid);
            }
            if (pm.visualIndices.length < 5000) {
                pm.visualIndices.push(item.visualIndex);
                pm.originalLineNums.push(item.lineNum);
            }
        }

        // [SEQUENCE ITEM Addition] (For LCS)
        if (sequenceCount.val < 150000) {
            sequence.push({
                sig: currentSig,
                timestamp: item.timestamp,
                tid: item.tid,
                preview: item.preview,
                fileName: item.fileName || '',
                functionName: item.functionName || '',
                codeLineNum: item.codeLineNum,
                isError: item.isError,
                isWarn: item.isWarn,
                lineNum: item.visualIndex,
                originalLineNum: item.lineNum,
                alias: item.alias || null
            });
            sequenceCount.val++;
        }
    };

    if (isStreamMode && logBuffer && lineOffsetsStream && lineLengthsStream) {
        for (let idx = 0; idx < totalLines; idx++) {
            const i = filteredIndices[idx];
            const start = lineOffsetsStream[i];
            const len = lineLengthsStream[i];
            const line = decoder.decode(logBuffer.subarray(start, start + len));
            processLineAndAggregate(line, i, idx);

            if (idx % 20000 === 0) {
                respond({ type: 'STATUS_UPDATE', payload: { status: 'analyzing', progress: (idx / totalLines) * 100 } });
            }
        }
    } else if (isFile) {
        const reader = new FileReaderSync();
        const BATCH_SIZE = 5000;

        for (let idx = 0; idx < totalLines; idx += BATCH_SIZE) {
            const maxBatch = Math.min(idx + BATCH_SIZE, totalLines);
            let minByte = -1n;
            let maxByte = -1n;
            for (let k = idx; k < maxBatch; k++) {
                const i = filteredIndices[k];
                const start = lineOffsets![i];
                const fileSize = ctx.isLocalFileMode ? ctx.localFileSize! : currentFile!.size;
                const end = (i < lineOffsets!.length - 1) ? lineOffsets![i + 1] : BigInt(fileSize);
                if (minByte === -1n || start < minByte) minByte = start;
                if (maxByte === -1n || end > maxByte) maxByte = end;
            }

            if (minByte !== -1n) {
                let buffer: ArrayBuffer;
                if (ctx.isLocalFileMode) {
                    const chunkBuffer = await ctx.rpcCall!('readFileSegment', { path: ctx.localFilePath, start: Number(minByte), end: Number(maxByte) });
                    buffer = chunkBuffer.buffer;
                } else {
                    const fullBlob = currentFile!.slice(Number(minByte), Number(maxByte));
                    buffer = reader.readAsArrayBuffer(fullBlob);
                }

                for (let k = idx; k < maxBatch; k++) {
                    const i = filteredIndices[k];
                    const lineStart = lineOffsets![i];
                    const fileSize = ctx.isLocalFileMode ? ctx.localFileSize! : currentFile!.size;
                    const lineEnd = (i < lineOffsets!.length - 1) ? lineOffsets![i + 1] : BigInt(fileSize);

                    const relStart = Number(lineStart - minByte);
                    const relEnd = Number(lineEnd - minByte);
                    const lineBuffer = buffer.slice(relStart, relEnd);
                    const text = decoder.decode(lineBuffer).replace(/\r?\n$/, '');

                    processLineAndAggregate(text, i, k);
                }
            }

            if (idx % (BATCH_SIZE * 2) === 0) {
                respond({ type: 'STATUS_UPDATE', payload: { status: 'analyzing', progress: (idx / totalLines) * 100 } });
            }
        }
    }

    respond({ type: 'STATUS_UPDATE', payload: { status: 'analyzing', progress: 100, message: `[Worker][${side}] Extraction finished. Seq: ${sequence.length}, Pts: ${Object.keys(pointMetrics).length}` } });
    respond({ type: 'ANALYSIS_METRICS_RESULT', payload: { sequence, pointMetrics }, requestId });
    respond({ type: 'STATUS_UPDATE', payload: { status: 'ready' } });
};

/**
 * 🐧⚡ [NEW] Extracts all Happy Combo Alias events.
 */
export const extractAliasEvents = async (
    ctx: WorkerContext,
    requestId: string
) => {
    const { filteredIndices, lineOffsets, lineOffsetsStream, lineLengthsStream, logBuffer, currentFile, currentRule, respond } = ctx;

    if (!filteredIndices || !currentRule) {
        respond({ type: 'ALIAS_EVENTS_RESULT', payload: { events: [] }, requestId });
        return;
    }

    respond({ type: 'STATUS_UPDATE', payload: { status: 'analyzing', progress: 0, message: 'Extracting Alias Events...' } });

    // 🐧⚡ Lowercase Happy Combo tag dictionary (Performance Optimization)
    if (currentRule.happyGroups) {
        for (const group of currentRule.happyGroups) {
            if (group.tags && !(group as any)._lowercasedTags) {
                (group as any)._lowercasedTags = group.tags.map((t: string) => t.toLowerCase());
            }
        }
    }

    const events: AliasEvent[] = [];
    const decoder = new TextDecoder();
    const totalLines = filteredIndices.length;
    const isStreamMode = !!(logBuffer && lineOffsetsStream && lineLengthsStream);

    const processLine = (text: string, originalIdx: number, visualIdx: number) => {
        const alias = extractAliasFromLine(text, currentRule);
        if (alias) {
            const timestamp = extractTimestamp(text);
            const { fileName, functionName, codeLineNum } = extractSourceMetadata(text);
            events.push({
                alias,
                timestamp,
                visualIndex: visualIdx,
                lineNum: originalIdx + 1,
                preview: text.length > 200 ? text.substring(0, 200) : text,
                fileName: fileName || undefined,
                functionName: functionName || undefined,
                codeLineNum: codeLineNum || undefined
            });
        }
    };

    if (isStreamMode && logBuffer && lineOffsetsStream && lineLengthsStream) {
        for (let idx = 0; idx < totalLines; idx++) {
            const i = filteredIndices[idx];
            const start = lineOffsetsStream[i];
            const len = lineLengthsStream[i];
            const line = decoder.decode(logBuffer.subarray(start, start + len).slice());
            processLine(line, i, idx);

            if (idx % 50000 === 0) {
                respond({ type: 'STATUS_UPDATE', payload: { status: 'analyzing', progress: (idx / totalLines) * 100 } });
            }
        }
    } else if (currentFile || ctx.isLocalFileMode) {
        const reader = new FileReaderSync();
        const BATCH_SIZE = 10000;
        for (let idx = 0; idx < totalLines; idx += BATCH_SIZE) {
            const maxBatch = Math.min(idx + BATCH_SIZE, totalLines);
            let minByte = -1n;
            let maxByte = -1n;
            for (let k = idx; k < maxBatch; k++) {
                const i = filteredIndices[k];
                const start = lineOffsets![i];
                const fileSize = ctx.isLocalFileMode ? ctx.localFileSize! : currentFile!.size;
                const end = (i < lineOffsets!.length - 1) ? lineOffsets![i + 1] : BigInt(fileSize);
                if (minByte === -1n || start < minByte) minByte = start;
                if (maxByte === -1n || end > maxByte) maxByte = end;
            }

            if (minByte !== -1n) {
                let uint8View: Uint8Array;
                if (ctx.isLocalFileMode) {
                    uint8View = await ctx.rpcCall!('readFileSegment', { path: ctx.localFilePath, start: Number(minByte), end: Number(maxByte) });
                } else {
                    const fullBlob = currentFile!.slice(Number(minByte), Number(maxByte));
                    uint8View = new Uint8Array(reader.readAsArrayBuffer(fullBlob));
                }

                for (let k = idx; k < maxBatch; k++) {
                    const i = filteredIndices[k];
                    const lineStart = lineOffsets![i];
                    const fileSize = ctx.isLocalFileMode ? ctx.localFileSize! : currentFile!.size;
                    const lineEnd = (i < lineOffsets!.length - 1) ? lineOffsets![i + 1] : BigInt(fileSize);

                    const relStart = Number(lineStart - minByte);
                    const relEnd = Number(lineEnd - minByte);
                    const text = decoder.decode(uint8View.subarray(relStart, relEnd)).replace(/\r?\n$/, '');
                    processLine(text, i, k);
                }
            }
            respond({ type: 'STATUS_UPDATE', payload: { status: 'analyzing', progress: (idx / totalLines) * 100 } });
        }
    }

    respond({ type: 'ALIAS_EVENTS_RESULT', payload: { events }, requestId });
    respond({ type: 'STATUS_UPDATE', payload: { status: 'ready' } });
};
