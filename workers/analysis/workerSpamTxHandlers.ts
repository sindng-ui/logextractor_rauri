import { extractSourceMetadata } from '../../utils/perfAnalysis';
import { WorkerContext } from './workerAnalysisTypes';

// --- Handler: Spam Log Analysis ---
export const analyzeSpamLogs = async (
    ctx: WorkerContext,
    requestId: string
) => {
    const { filteredIndices, isStreamMode, logBuffer, lineOffsetsStream, lineLengthsStream, currentFile, lineOffsets, respond } = ctx;

    const indicesSnapshot = filteredIndices ? new Int32Array(filteredIndices) : null;
    const isFile = (!!currentFile || !!ctx.isLocalFileMode) && !!lineOffsets;

    if (!indicesSnapshot || (!isFile && !isStreamMode)) {
        respond({ type: 'SPAM_ANALYSIS_RESULT', payload: { results: [] }, requestId } as any);
        return;
    }

    respond({ type: 'STATUS_UPDATE', payload: { status: 'analyzing', progress: 0 } });

    const spamMap = new Map<string, { count: number, lineContent: string, fileName: string, functionName: string, lineNum: number, indices: number[] }>();

    const processSpamLine = (line: string, lineNum: number, originalIndex: number) => {
        const { fileName, functionName } = extractSourceMetadata(line);
        let key = '';
        let fName = fileName || 'Unknown File';
        let fnName = functionName || 'Unknown Location';

        if (fileName || functionName) {
            key = `${fName}::${fnName} `;
        } else {
            const messagePart = line.split('>').slice(1).join('>').trim() || line;
            const fingerprint = messagePart.replace(/[\d:\-\.\[\]\s]/g, '').substring(0, 60);
            key = fingerprint;
            if (key.length < 10) return;
        }

        const existing = spamMap.get(key);
        if (existing) {
            existing.count++;
            existing.indices.push(originalIndex);
        } else {
            spamMap.set(key, {
                count: 1,
                lineContent: line,
                fileName: fName,
                functionName: fnName,
                lineNum,
                indices: [originalIndex]
            });
        }
    };

    const totalLines = indicesSnapshot.length;
    const decoder = new TextDecoder();

    if (isStreamMode && logBuffer && lineOffsetsStream && lineLengthsStream) {
        for (let i = 0; i < totalLines; i++) {
            const originalIdx = indicesSnapshot[i];
            const start = lineOffsetsStream[originalIdx];
            const len = lineLengthsStream[originalIdx];
            // ✅ Bypass SharedArrayBuffer decoding constraint (.slice()) 🐧🚀
            const line = decoder.decode(logBuffer.subarray(start, start + len).slice());
            processSpamLine(line, originalIdx + 1, originalIdx);

            if (i % 20000 === 0) {
                respond({ type: 'STATUS_UPDATE', payload: { status: 'analyzing', progress: (i / totalLines) * 100 } });
            }
        }
    } else if (isFile) {
        const reader = new FileReaderSync();
        const MAX_SPAM_CHUNK_BYTES = 10 * 1024 * 1024;

        let i = 0;
        while (i < totalLines) {
            let chunkStartIdx = i;
            let minByte = lineOffsets[indicesSnapshot[i]];
            let maxByte = -1n;

            let j = i;
            while (j < totalLines) {
                const idx = indicesSnapshot[j];
                const fileSize = ctx.isLocalFileMode ? ctx.localFileSize! : currentFile!.size;
                const endByte = idx < lineOffsets!.length - 1 ? lineOffsets![idx + 1] : BigInt(fileSize);
                if (maxByte === -1n || endByte > maxByte) maxByte = endByte;

                if (j - i >= 50000) break;
                if (j + 1 < totalLines) {
                    const nextIdx = indicesSnapshot[j + 1];
                    const nextEndByte = nextIdx < lineOffsets!.length - 1 ? lineOffsets![nextIdx + 1] : BigInt(fileSize);
                    if (nextEndByte - minByte > BigInt(MAX_SPAM_CHUNK_BYTES)) break;
                }
                j++;
            }

            const chunkEndIdx = Math.min(j + 1, totalLines);
            if (maxByte > minByte) {
                try {
                    let uint8View: Uint8Array;
                    if (ctx.isLocalFileMode) {
                        uint8View = await ctx.rpcCall!('readFileSegment', { path: ctx.localFilePath, start: Number(minByte), end: Number(maxByte) });
                    } else {
                        const chunkBlob = currentFile!.slice(Number(minByte), Number(maxByte));
                        const buffer = reader.readAsArrayBuffer(chunkBlob);
                        uint8View = new Uint8Array(buffer);
                    }

                    for (let k = chunkStartIdx; k < chunkEndIdx; k++) {
                        const originalIdx = indicesSnapshot[k];
                        const lineStart = lineOffsets![originalIdx];
                        const fileSize = ctx.isLocalFileMode ? ctx.localFileSize! : currentFile!.size;
                        const lineEnd = originalIdx < lineOffsets!.length - 1 ? lineOffsets![originalIdx + 1] : BigInt(fileSize);

                        if (lineStart >= lineEnd) continue;

                        const relStart = Number(lineStart - minByte);
                        const relEnd = Number(lineEnd - minByte);

                        const line = decoder.decode(uint8View.subarray(relStart, relEnd)).replace(/\r?\n$/, '');
                        processSpamLine(line, originalIdx + 1, originalIdx);
                    }
                } catch (err) {
                    console.error('[Worker] Spam chunk processing failed', err);
                }
            }

            i = chunkEndIdx;
            respond({ type: 'STATUS_UPDATE', payload: { status: 'analyzing', progress: (i / totalLines) * 100 } });
        }
    }

    const results = Array.from(spamMap.values())
        .sort((a, b) => b.count - a.count)
        .slice(0, 100);

    respond({ type: 'STATUS_UPDATE', payload: { status: 'ready' } });
    respond({ type: 'SPAM_ANALYSIS_RESULT', payload: { results }, requestId } as any);
};

// --- Handler: Analyze Transaction ---
export const analyzeTransaction = async (
    ctx: WorkerContext,
    identity: { type: 'pid' | 'tid' | 'tag', value: string },
    requestId: string
) => {
    const { filteredIndices, isStreamMode, logBuffer, lineOffsetsStream, lineLengthsStream, currentFile, lineOffsets, respond } = ctx;
    const results: { lineNum: number, content: string, visualIndex: number }[] = [];
    const val = identity.value;
    const isFile = (!!currentFile || !!ctx.isLocalFileMode) && !!lineOffsets;
    const decoder = new TextDecoder();

    respond({ type: 'STATUS_UPDATE', payload: { status: 'analyzing', progress: 0 } });

    if (!filteredIndices) {
        respond({ type: 'LINES_DATA', payload: { lines: [] }, requestId });
        respond({ type: 'STATUS_UPDATE', payload: { status: 'ready' } });
        return;
    }

    const lowerVal = val.toLowerCase();
    let regex: RegExp | null = null;

    if (identity.type === 'pid' || identity.type === 'tid') {
        const regexVal = val.replace(/^(P|T)(\d+)$/i, '$1\\s*$2');
        regex = new RegExp(`(?:^|[^0-9a-zA-Z])${regexVal}(?:$|[^0-9a-zA-Z])`, 'i');
    }

    const MAX_RESULTS = 100000;

    if (isStreamMode && logBuffer && lineOffsetsStream && lineLengthsStream) {
        for (let idx = 0; idx < filteredIndices.length; idx++) {
            if (results.length >= MAX_RESULTS) break;

            const i = filteredIndices[idx];
            const start = lineOffsetsStream[i];
            const len = lineLengthsStream[i];
            const line = decoder.decode(logBuffer.subarray(start, start + len));
            if (!line) continue;

            let match = false;
            if (regex) match = regex.test(line);
            else match = line.toLowerCase().includes(lowerVal);

            if (match) {
                results.push({
                    lineNum: i + 1,
                    content: line,
                    visualIndex: idx
                });
            }
        }
    } else if (isFile) {
        const reader = new FileReaderSync();
        const totalFiltered = filteredIndices.length;
        const BATCH_SIZE = 5000;

        for (let idx = 0; idx < totalFiltered; idx += BATCH_SIZE) {
            if (results.length >= MAX_RESULTS) break;

            const maxBatch = Math.min(idx + BATCH_SIZE, totalFiltered);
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
                    if (results.length >= MAX_RESULTS) break;

                    const i = filteredIndices[k];
                    const lineStart = lineOffsets![i];
                    const fileSize = ctx.isLocalFileMode ? ctx.localFileSize! : currentFile!.size;
                    const lineEnd = (i < lineOffsets!.length - 1) ? lineOffsets![i + 1] : BigInt(fileSize);

                    const relStart = Number(lineStart - minByte);
                    const relEnd = Number(lineEnd - minByte);
                    const lineBuffer = buffer.slice(relStart, relEnd);
                    const text = decoder.decode(lineBuffer).replace(/\r?\n$/, '');

                    let match = false;
                    if (regex) match = regex.test(text);
                    else match = text.toLowerCase().includes(lowerVal);

                    if (match) {
                        results.push({
                            lineNum: i + 1,
                            content: text,
                            visualIndex: k
                        });
                    }
                }
            }

            if (idx % (BATCH_SIZE * 2) === 0) {
                respond({ type: 'STATUS_UPDATE', payload: { status: 'analyzing', progress: (idx / totalFiltered) * 100 } });
            }
        }
    }

    respond({ type: 'LINES_DATA', payload: { lines: results }, requestId });
    respond({ type: 'STATUS_UPDATE', payload: { status: 'ready' } });
};
