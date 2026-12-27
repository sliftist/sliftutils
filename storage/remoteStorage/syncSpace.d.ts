export declare function isSyncRefused(folder: string): boolean;
export declare function reserveSyncSpace(config: {
    folder: string;
    source: string;
    getRemainingBytes: () => number;
}): Promise<(() => void) | undefined>;
