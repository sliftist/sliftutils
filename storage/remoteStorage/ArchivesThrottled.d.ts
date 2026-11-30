/// <reference types="node" />
/// <reference types="node" />
import { IArchives, ArchiveFileInfo, ArchivesConfig, ArchivesSyncStatus, ChangesAfterConfig, DelConfig, FindConfig, GetConfig, GetInfoConfig, MoveFileConfig, SetConfig, SetLargeFileConfig } from "../IArchives";
export declare class ArchivesThrottled implements IArchives {
    inner: IArchives;
    concurrentRequests: number;
    constructor(inner: IArchives, concurrentRequests: number);
    getDebugName(): string;
    hasWriteAccess(): Promise<boolean>;
    get(fileName: string, config?: GetConfig): Promise<Buffer | undefined>;
    get2(fileName: string, config?: GetConfig): Promise<{
        data: Buffer;
        writeTime: number;
        size: number;
        url?: string;
    } | {
        data?: undefined;
        writeTime?: undefined;
        size?: undefined;
        url: string;
    } | undefined>;
    set(fileName: string, data: Buffer, config?: SetConfig): Promise<string>;
    del(fileName: string, config?: DelConfig): Promise<void>;
    move(config: MoveFileConfig): Promise<void>;
    setLargeFile(config: SetLargeFileConfig): Promise<void>;
    getInfo(fileName: string, config?: GetInfoConfig): Promise<{
        writeTime: number;
        size: number;
        url?: string;
    } | undefined>;
    find(prefix: string, config?: FindConfig): Promise<string[]>;
    findInfo(prefix: string, config?: FindConfig): Promise<ArchiveFileInfo[]>;
    getURL(path: string): Promise<string>;
    getConfig(): Promise<ArchivesConfig>;
    getChangesAfter2(config: ChangesAfterConfig): Promise<ArchiveFileInfo[]>;
    getSyncStatus(): Promise<ArchivesSyncStatus>;
}
export declare function unwrapThrottled(source: IArchives): IArchives;
