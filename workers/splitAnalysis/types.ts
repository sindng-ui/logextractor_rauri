export interface PointAnalysisResult {
    sig: string;
    fileName: string;
    functionName: string;
    codeLineNum: string | null;
    preview: string;
    count: number;
    visualIndices: number[];
    originalLineNums: number[];
}

export interface SequenceItem {
    sig: string;
    timestamp: number | null;
    tid: string | null;
    preview: string;
    fileName: string;
    functionName: string;
    codeLineNum: string | null;
    isError: boolean;
    isWarn: boolean;
    lineNum: number;
    originalLineNum: number;
    alias: string | null;
}

export interface AliasEvent {
    alias: string;
    timestamp: number | null;
    visualIndex: number;
    lineNum: number;
    preview: string;
    fileName?: string;
    functionName?: string;
    codeLineNum?: string | null;
}

export interface SplitAnalysisResult {
    key: string;
    fileName: string;
    functionName: string;
    preview: string;

    leftCount: number;
    rightCount: number;
    countDiff: number;

    leftAvgDelta: number;
    rightAvgDelta: number;
    deltaDiff: number;

    isNewError: boolean;
    isError: boolean;
    isWarn: boolean;
    isAliasMatch?: boolean;
    isAliasInterval?: boolean;
    isGlobalBatch?: boolean; // 🐧⚡ For global batch indicator (top-level exposure)

    prevFileName?: string;
    prevFunctionName?: string;
    prevPreview?: string;

    leftUniqueTids?: number;
    rightUniqueTids?: number;

    leftLineNum: number;
    rightLineNum: number;
    leftPrevLineNum: number;
    rightPrevLineNum: number;

    leftOrigLineNum?: number;
    rightOrigLineNum?: number;
    leftPrevOrigLineNum?: number;
    rightPrevOrigLineNum?: number;

    leftCodeLineNum?: string | null;
    rightCodeLineNum?: string | null;
    leftPrevCodeLineNum?: string | null;
    rightPrevCodeLineNum?: string | null;

    // 🐧⚡ Burst (repeated logs) info
    isBurst?: boolean;
    burstCount?: number;
    // Burst end position (Jump uses burstEndLineNum if present, otherwise uses rightLineNum)
    burstEndLineNum?: number;      // Right visualIndex of last repeat occurrence
    burstEndOrigLineNum?: number;  // Right original line number of last repeat occurrence
    burstEndLeftLineNum?: number;  // Left visualIndex of last repeat occurrence
    burstEndLeftOrigLineNum?: number; // Left original line number of last repeat occurrence
    // burstDuration is removed as it can be replaced by accumulated leftAvgDelta/rightAvgDelta (Interface simplification)
}

export interface AggregateMetrics {
    [key: string]: {
        count: number;
        totalDelta: number;
        deltaSamples: number;
        tids: string[];
        preview: string;
        fileName: string;
        functionName: string;
        prevPreview?: string;
        prevFileName?: string;
        prevFunctionName?: string;
        isError: boolean;
        isWarn: boolean;
        lineNum: number;      // visualIndex (for jump)
        prevLineNum: number;  // visualIndex (for jump)
        originalLineNum: number;     // Original line number for display
        prevOriginalLineNum: number; // Original line number for display
        codeLineNum?: string | null;     // Code line number inside the log (e.g. 350)
        prevCodeLineNum?: string | null; // Code line number inside the log
        directCount?: number;            // Actual consecutive log pairing count
    };
}

export interface PointMetrics {
    [sig: string]: {
        count: number;
        fileName: string;
        functionName: string;
        codeLineNum: string | null;
        preview: string;
        tids: string[];
        visualIndices: number[];     // For detailed navigation (< > buttons)
        originalLineNums: number[];  // For display
    };
}
