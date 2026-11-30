/// <reference types="node" />
/// <reference types="node" />
export declare function getAllFiles(folder: string): AsyncIterableIterator<string>;
export declare function writeFileAtomic(config: {
    filePath: string;
    data: Buffer | string;
    tempFolder?: string;
    mtime?: number;
}): Promise<void>;
