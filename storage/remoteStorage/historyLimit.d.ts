import type { BlobStore } from "./blobStore";
export declare const DEFAULT_HISTORY_LIMIT_BYTES: number;
export declare function enforceHistoryLimit(config: {
    stores: BlobStore[];
    limitBytes: number;
}): Promise<void>;
