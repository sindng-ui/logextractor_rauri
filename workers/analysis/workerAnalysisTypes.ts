import { LogRule, LogWorkerResponse } from '../../types';

export interface WorkerContext {
    currentFile: File | null;
    lineOffsets: BigInt64Array | null;
    filteredIndices: Int32Array | null;
    isIdentityView?: boolean;
    identityTotalLines?: number;
    isStreamMode: boolean;
    isLocalFileMode?: boolean;
    hasNativeEngine?: boolean;
    localFilePath?: string | null;
    localFileSize?: number;
    rpcCall?: (method: string, args: any) => Promise<any>;
    // ✅ Added binary storage member
    logBuffer?: Uint8Array;
    lineOffsetsStream?: Uint32Array;
    lineLengthsStream?: Uint32Array;
    respond: (response: LogWorkerResponse) => void;
    currentRule: LogRule | null;
}
