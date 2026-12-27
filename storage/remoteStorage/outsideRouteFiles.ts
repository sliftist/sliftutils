import fs from "fs";
import { delay, runInParallel } from "socket-function/src/batching";
import { formatNumber, formatTime } from "socket-function/src/formatting/format";
import { blue, magenta } from "socket-function/src/formatting/logColors";
import { timeInWeek } from "socket-function/src/misc";
import { writeFileAtomic } from "../../misc/fs";
import type { ArchiveFileInfo } from "../IArchives";
import { ROUTING_FILE, getRoute } from "./remoteConfig";
import { logStorageError } from "./storageLogs";

const DELETE_AFTER_NOTICED = timeInWeek;
const PARALLEL_DELETES = 8;
const ROUTE_CHECK_BATCH = 2000;

type NoticedTimes = { [path: string]: number };

export class OutsideRouteFiles {
    constructor(private config: {
        filePath: string;
        folder: string;
        isInRoute: (route: number) => boolean;
        describeRoutes: () => string;
        deleteFile: (path: string) => Promise<void>;
        stopped: { stop: boolean };
    }) { }

    private running = false;

    public async update(files: ArchiveFileInfo[]): Promise<void> {
        if (this.running) return;
        this.running = true;
        try {
            await this.updateBase(files);
        } finally {
            this.running = false;
        }
    }

    private async updateBase(files: ArchiveFileInfo[]): Promise<void> {
        let { folder, isInRoute, describeRoutes, deleteFile, stopped } = this.config;
        let previous = await this.readNoticed();
        let now = Date.now();
        let noticed: NoticedTimes = Object.create(null);
        let sizes = new Map<string, number>();
        let expired: string[] = [];
        let added = 0;
        let addedBytes = 0;
        for (let i = 0; i < files.length; i++) {
            if (i && i % ROUTE_CHECK_BATCH === 0) {
                await delay(0);
                if (stopped.stop) return;
            }
            let { path, size } = files[i];
            if (path === ROUTING_FILE || isInRoute(getRoute(path))) continue;
            let noticedTime = previous[path];
            if (!noticedTime) {
                noticedTime = now;
                added++;
                addedBytes += size;
            }
            noticed[path] = noticedTime;
            sizes.set(path, size);
            if (now - noticedTime > DELETE_AFTER_NOTICED) {
                expired.push(path);
            }
        }
        let forgotten = Object.keys(previous).filter(x => !noticed[x]).length;
        if (added || forgotten) {
            await this.writeNoticed(noticed);
        }
        if (added) {
            console.warn(`Noticed ${formatNumber(added)} files (${formatNumber(addedBytes)}B) outside the route of store ${folder}, which holds ${describeRoutes()}. They are deleted ${formatTime(DELETE_AFTER_NOTICED)} from now (${new Date(now + DELETE_AFTER_NOTICED).toISOString()}), unless its route includes them again before then`);
        }
        if (forgotten) {
            console.log(magenta(`${formatNumber(forgotten)} files previously outside the route of store ${folder}, which holds ${describeRoutes()}, are gone or inside it again, so they are no longer tracked`));
        }
        if (!expired.length) return;

        let expiredBytes = expired.reduce((sum, path) => sum + (sizes.get(path) || 0), 0);
        console.log(blue(`Deleting ${formatNumber(expired.length)} files (${formatNumber(expiredBytes)}B) that have been outside the route of store ${folder} for over ${formatTime(DELETE_AFTER_NOTICED)}. It holds ${describeRoutes()}`));
        let deleted = 0;
        let backInRoute = 0;
        let failed = 0;
        let deleteExpired = runInParallel({ parallelCount: PARALLEL_DELETES }, async (path: string) => {
            if (stopped.stop) return;
            if (isInRoute(getRoute(path))) {
                backInRoute++;
                return;
            }
            try {
                await deleteFile(path);
                delete noticed[path];
                deleted++;
            } catch (e) {
                failed++;
                if (failed === 1) {
                    logStorageError(`Deleting ${JSON.stringify(path)}, which is outside the route of store ${folder}, failed. It is tried again after the next scan: ${(e as Error).stack ?? e}`);
                }
            }
        });
        await Promise.all(expired.map(deleteExpired));
        await this.writeNoticed(noticed);
        console.log(blue(`Deleted ${formatNumber(deleted)} of ${formatNumber(expired.length)} files outside the route of store ${folder} in ${formatTime(Date.now() - now)}, ${formatNumber(failed)} failed, ${formatNumber(backInRoute)} were inside it again`));
    }

    private async readNoticed(): Promise<NoticedTimes> {
        let contents: string;
        try {
            contents = await fs.promises.readFile(this.config.filePath, "utf8");
        } catch (e) {
            if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
            return {};
        }
        return JSON.parse(contents) as NoticedTimes;
    }

    private async writeNoticed(noticed: NoticedTimes): Promise<void> {
        await writeFileAtomic({ filePath: this.config.filePath, data: JSON.stringify(noticed) });
    }
}
