import { limitConcurrency } from "../../misc/limitConcurrency";
import { IArchives, ArchiveFileInfo, ArchivesConfig, ArchivesSyncStatus, ChangesAfterConfig, DelConfig, FindConfig, GetConfig, GetInfoConfig, MoveFileConfig, SetConfig, SetLargeFileConfig } from "../IArchives";

const throttled = limitConcurrency<ArchivesThrottled>(x => x.concurrentRequests);

export class ArchivesThrottled implements IArchives {
    constructor(public inner: IArchives, public concurrentRequests: number) { }

    public getDebugName(): string {
        return this.inner.getDebugName();
    }
    @throttled
    public async hasWriteAccess(): Promise<boolean> {
        return await this.inner.hasWriteAccess();
    }
    @throttled
    public async get(fileName: string, config?: GetConfig): Promise<Buffer | undefined> {
        return await this.inner.get(fileName, config);
    }
    @throttled
    public async get2(fileName: string, config?: GetConfig): Promise<{ data: Buffer; writeTime: number; size: number; url?: string } | { data?: undefined; writeTime?: undefined; size?: undefined; url: string } | undefined> {
        return await this.inner.get2(fileName, config);
    }
    @throttled
    public async set(fileName: string, data: Buffer, config?: SetConfig): Promise<string> {
        return await this.inner.set(fileName, data, config);
    }
    @throttled
    public async del(fileName: string, config?: DelConfig): Promise<void> {
        await this.inner.del(fileName, config);
    }
    @throttled
    public async move(config: MoveFileConfig): Promise<void> {
        if (!this.inner.move) {
            throw new Error(`move is not supported: ${this.inner.getDebugName()} does not implement it`);
        }
        await this.inner.move(config);
    }
    @throttled
    public async setLargeFile(config: SetLargeFileConfig): Promise<void> {
        await this.inner.setLargeFile(config);
    }
    @throttled
    public async getInfo(fileName: string, config?: GetInfoConfig): Promise<{ writeTime: number; size: number; url?: string } | undefined> {
        return await this.inner.getInfo(fileName, config);
    }
    @throttled
    public async find(prefix: string, config?: FindConfig): Promise<string[]> {
        return await this.inner.find(prefix, config);
    }
    @throttled
    public async findInfo(prefix: string, config?: FindConfig): Promise<ArchiveFileInfo[]> {
        return await this.inner.findInfo(prefix, config);
    }
    @throttled
    public async getURL(path: string): Promise<string> {
        return await this.inner.getURL(path);
    }
    @throttled
    public async getConfig(): Promise<ArchivesConfig> {
        return await this.inner.getConfig();
    }
    @throttled
    public async getChangesAfter2(config: ChangesAfterConfig): Promise<ArchiveFileInfo[]> {
        return await this.inner.getChangesAfter2(config);
    }
    @throttled
    public async getSyncStatus(): Promise<ArchivesSyncStatus> {
        if (!this.inner.getSyncStatus) {
            throw new Error(`getSyncStatus is not supported: ${this.inner.getDebugName()} does not implement it`);
        }
        return await this.inner.getSyncStatus();
    }
}

export function unwrapThrottled(source: IArchives): IArchives {
    if (source instanceof ArchivesThrottled) return source.inner;
    return source;
}
