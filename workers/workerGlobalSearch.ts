import { LogRule, LogWorkerResponse } from '../types';
import { checkIsMatch } from '../utils/logFiltering';
import { decodePackedLinesBinary } from './workerIndexView';

export interface GlobalSearchContext {
    isStreamMode: boolean;
    isLocalFileMode: boolean;
    hasNativeEngine: boolean;
    localFilePath: string | null;
    localFileSize: number;
    currentFile: File | null;
    lineOffsets: BigInt64Array | null;
    logBuffer?: Uint8Array;
    lineOffsetsStream?: Uint32Array;
    lineLengthsStream?: Uint32Array;
    sharedDecoder: TextDecoder;
    getEffectiveTotalLines: () => number;
    rpcCall: (method: string, args: any) => Promise<any>;
    respond: (response: LogWorkerResponse) => void;
}

/**
 * Executes a read-only Global Mission search (Find in All / Current Tab) without mutating worker filter state.
 */
export const searchGlobalMission = async (
    ctx: GlobalSearchContext,
    rule: LogRule,
    requestId?: string
) => {
    const {
        isStreamMode,
        isLocalFileMode,
        hasNativeEngine,
        localFilePath,
        localFileSize,
        currentFile,
        lineOffsets,
        logBuffer,
        lineOffsetsStream,
        lineLengthsStream,
        sharedDecoder,
        getEffectiveTotalLines,
        rpcCall,
        respond,
    } = ctx;

    try {
        const isHappyCase = !!rule.happyCombosCaseSensitive;
        const isBlockCase = !!rule.blockListCaseSensitive;
        const normalizedRule: LogRule = {
            ...rule,
            excludes: rule.excludes.map(e => e.trim()).filter(e => e !== '').map(e => isBlockCase ? e : e.toLowerCase()),
            includeGroups: rule.includeGroups.map(group =>
                group.map(t => isHappyCase ? t.trim() : t.trim().toLowerCase()).filter(t => t !== '')
            ).filter(g => g.length > 0)
        };

        // Safeguard: If no active filters are provided, return empty immediately to prevent match-all scan
        const hasHappy = normalizedRule.includeGroups && normalizedRule.includeGroups.length > 0;
        const hasBlock = normalizedRule.excludes && normalizedRule.excludes.length > 0;
        if (!hasHappy && !hasBlock) {
            respond({ type: 'SEARCH_GLOBAL_MISSION_RESULT', payload: { results: [] }, requestId } as any);
            return;
        }

        const maxMatches = 3000;
        if (isLocalFileMode && hasNativeEngine && localFilePath && !isStreamMode) {
            const globalKey = `__global_mission__${JSON.stringify({
                hc: isHappyCase,
                bc: isBlockCase,
                ex: normalizedRule.excludes,
                inc: normalizedRule.includeGroups,
            })}`;
            const rawMatches: Uint8Array = await rpcCall('filterLogFile', {
                path: localFilePath,
                rule: {
                    quickFilter: 'none',
                    happyCombosCaseSensitive: isHappyCase,
                    blockListCaseSensitive: isBlockCase,
                    excludes: normalizedRule.excludes,
                    includeGroups: normalizedRule.includeGroups,
                },
                snapshotKey: globalKey,
                parentKey: null,
            });
            const count = Math.min(maxMatches, Math.floor(rawMatches.byteLength / 4));
            const dv = new DataView(rawMatches.buffer, rawMatches.byteOffset, rawMatches.byteLength);
            const topIndices: number[] = new Array(count);
            for (let k = 0; k < count; k++) {
                topIndices[k] = dv.getUint32(k * 4, true);
            }
            const packed: Uint8Array = count > 0
                ? await rpcCall('readLocalLinesByIndices', {
                    path: localFilePath,
                    indices: topIndices,
                    stripAnsi: true,
                })
                : new Uint8Array(0);
            const decoded = decodePackedLinesBinary(packed, sharedDecoder);
            const nativeResults = decoded.map(r => ({ lineNum: r.lineIdx, content: r.content }));
            respond({ type: 'SEARCH_GLOBAL_MISSION_RESULT', payload: { results: nativeResults }, requestId } as any);
            return;
        }

        const totalLines = getEffectiveTotalLines();
        const results: Array<{ lineNum: number; content: string }> = [];
        let matchCount = 0;

        const decoder = new TextDecoder();
        const searchChunkSize = 20000;

        for (let start = 0; start < totalLines; start += searchChunkSize) {
            if (matchCount >= maxMatches) break;
            const end = Math.min(start + searchChunkSize, totalLines);

            if (isStreamMode) {
                if (logBuffer && lineOffsetsStream && lineLengthsStream) {
                    for (let j = start; j < end; j++) {
                        if (matchCount >= maxMatches) break;
                        const s = lineOffsetsStream[j];
                        const l = lineLengthsStream[j];
                        const lineBytes = logBuffer.subarray(s, s + l);
                        const lineContent = decoder.decode(lineBytes).replace(/\x1B\[[0-9;]*[a-zA-Z]/g, '');

                        if (checkIsMatch(lineContent, normalizedRule, false, 'none', undefined, undefined, undefined)) {
                            results.push({ lineNum: j, content: lineContent });
                            matchCount++;
                        }
                    }
                }
            } else if (isLocalFileMode && localFilePath) {
                const startByte = Number(lineOffsets![start]);
                const endByte = Number(end < lineOffsets!.length ? lineOffsets![end] : localFileSize);
                const chunkBuffer: Uint8Array = await rpcCall('readFileSegment', { path: localFilePath, start: startByte, end: endByte });

                for (let j = start; j < end; j++) {
                    if (matchCount >= maxMatches) break;
                    const offsetInChunk = Number(lineOffsets![j]) - startByte;
                    const nextOffsetInChunk = Number(j < lineOffsets!.length - 1 ? lineOffsets![j + 1] : BigInt(localFileSize)) - startByte;

                    if (offsetInChunk >= 0 && nextOffsetInChunk <= chunkBuffer.length && offsetInChunk < nextOffsetInChunk) {
                        const lineBytes = chunkBuffer.subarray(offsetInChunk, nextOffsetInChunk);
                        const lineContent = decoder.decode(lineBytes).replace(/\r?\n$/, '').replace(/\x1B\[[0-9;]*[a-zA-Z]/g, '');

                        if (checkIsMatch(lineContent, normalizedRule, false, 'none', undefined, undefined, undefined)) {
                            results.push({ lineNum: j, content: lineContent });
                            matchCount++;
                        }
                    }
                }
            } else if (currentFile && lineOffsets) {
                const startByte = Number(lineOffsets[start]);
                const endByte = Number(end < lineOffsets.length ? lineOffsets[end] : currentFile.size);
                const chunkBlob = currentFile.slice(startByte, endByte);
                const arrayBuf = await chunkBlob.arrayBuffer();
                const chunkBuffer = new Uint8Array(arrayBuf);

                for (let j = start; j < end; j++) {
                    if (matchCount >= maxMatches) break;
                    const offsetInChunk = Number(lineOffsets[j]) - startByte;
                    const nextOffsetInChunk = Number(j < lineOffsets.length - 1 ? lineOffsets[j + 1] : BigInt(currentFile.size)) - startByte;

                    if (offsetInChunk >= 0 && nextOffsetInChunk <= chunkBuffer.length && offsetInChunk < nextOffsetInChunk) {
                        const lineBytes = chunkBuffer.subarray(offsetInChunk, nextOffsetInChunk);
                        const lineContent = decoder.decode(lineBytes).replace(/\r?\n$/, '').replace(/\x1B\[[0-9;]*[a-zA-Z]/g, '');

                        if (checkIsMatch(lineContent, normalizedRule, false, 'none', undefined, undefined, undefined)) {
                            results.push({ lineNum: j, content: lineContent });
                            matchCount++;
                        }
                    }
                }
            }

            if (start % 100000 === 0 && !isLocalFileMode) {
                await new Promise(resolve => setTimeout(resolve, 0));
            }
        }

        respond({ type: 'SEARCH_GLOBAL_MISSION_RESULT', payload: { results }, requestId } as any);
    } catch (e) {
        console.error('[Worker] SEARCH_GLOBAL_MISSION failed', e);
        respond({ type: 'SEARCH_GLOBAL_MISSION_RESULT', payload: { results: [] }, requestId } as any);
    }
};
