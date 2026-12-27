import type { ArchiveFileInfo } from "../IArchives";
export declare class OutsideRouteFiles {
    private config;
    constructor(config: {
        filePath: string;
        folder: string;
        isInRoute: (route: number) => boolean;
        describeRoutes: () => string;
        deleteFile: (path: string) => Promise<void>;
        stopped: {
            stop: boolean;
        };
    });
    private running;
    update(files: ArchiveFileInfo[]): Promise<void>;
    private updateBase;
    private readNoticed;
    private writeNoticed;
}
