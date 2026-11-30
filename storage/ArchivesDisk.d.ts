/// <reference types="node" />
/// <reference types="node" />
import { IArchives, ArchiveFileInfo, ArchivesConfig, ChangesAfterConfig, DelConfig, FindConfig, GetConfig, GetInfoConfig, MoveFileConfig, SetConfig, SetLargeFileConfig } from "./IArchives";
export declare class ArchivesDisk implements IArchives {
    private folder;
    constructor(folder: string);
    private filesDir;
    private uploadsDir;
    private tempDir;
    private handles;
    private largeUploads;
    private nextLargeUploadId;
    init: {
        (): Promise<void>;
        reset(): void;
        set(newValue: Promise<void>): void;
    };
    getDebugName(): string;
    getConfig(): Promise<ArchivesConfig>;
    getChangesAfter2(config: ChangesAfterConfig): Promise<ArchiveFileInfo[]>;
    hasWriteAccess(): Promise<boolean>;
    private filePath;
    set(key: string, data: Buffer, config?: SetConfig): Promise<string>;
    del(key: string, config?: DelConfig): Promise<void>;
    move(config: MoveFileConfig): Promise<void>;
    get(key: string, config?: GetConfig): Promise<Buffer | undefined>;
    get2(key: string, config?: GetConfig): Promise<{
        data: Buffer;
        writeTime: number;
        size: number;
    } | undefined>;
    getInfo(key: string, config?: GetInfoConfig): Promise<{
        writeTime: number;
        size: number;
    } | undefined>;
    find(prefix: string, config?: FindConfig): Promise<string[]>;
    findInfo(prefix: string, config?: FindConfig): Promise<ArchiveFileInfo[]>;
    private collectFiles;
    setLargeFile(config: SetLargeFileConfig): Promise<void>;
    startLargeUpload(): Promise<string>;
    /** offset makes the write POSITIONAL instead of appending: a retried part lands exactly where the failed attempt would have, so part retries are idempotent. One upload must use either appends or offsets throughout, never both - the cached handle keeps its first flags, and O_APPEND ignores the position argument. */
    appendLargeUpload(id: string, data: Buffer, offset?: number): Promise<void>;
    finishLargeUpload(id: string, key: string, lastModified?: number): Promise<void>;
    cancelLargeUpload(id: string): Promise<void>;
    getURL(path: string): Promise<string>;
}
export declare function applyFindInfoShape(files: ArchiveFileInfo[], prefix: string, config?: FindConfig): ArchiveFileInfo[];
