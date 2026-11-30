import fs from "fs";
import path from "path";
import { formatDateTimeDetailed, formatTime } from "socket-function/src/formatting/format";
import { delay } from "socket-function/src/batching";

const ZOMBIE_TEMP_AGE = 1000 * 60 * 60 * 24;
const RENAME_RETRY_TIMEOUT = 1000 * 10;
const RENAME_RETRY_START_DELAY = 10;
const RENAME_RETRY_MAX_DELAY = 1000;
const RENAME_HELD_CODES = ["EPERM", "EACCES", "EBUSY"];
const ZOMBIE_CLEANUP_INTERVAL = 1000 * 60 * 60;
const TEMP_NAME_BASE_LIMIT = 100;
const TEMP_FOLDER_NAME = ".tmp";

export async function* getAllFiles(folder: string): AsyncIterableIterator<string> {
    const files = await fs.promises.readdir(folder);
    for (const file of files) {
        const filePath = path.join(folder, file);
        try {
            const stats = await fs.promises.stat(filePath);
            if (stats.isDirectory()) {
                yield* getAllFiles(filePath);
            } else {
                yield filePath;
            }
        } catch (error) {
            console.warn(`Failed while accessing path, skipping: ${filePath}`, error);
        }
    }
}

let nextTempId = 1;
const lastZombieCleanup = new Map<string, number>();

export async function writeFileAtomic(config: { filePath: string; data: Buffer | string; tempFolder?: string; mtime?: number }): Promise<void> {
    const { filePath, data, mtime } = config;
    const tempFolder = config.tempFolder || path.join(path.dirname(filePath), TEMP_FOLDER_NAME);
    await fs.promises.mkdir(tempFolder, { recursive: true });
    const tempPath = path.join(tempFolder, `${process.pid}_${Date.now()}_${nextTempId++}_${path.basename(filePath).slice(0, TEMP_NAME_BASE_LIMIT)}.tmp`);
    try {
        const handle = await fs.promises.open(tempPath, "w");
        try {
            await handle.writeFile(data);
            if (mtime) {
                await handle.utimes(new Date(mtime), new Date(mtime));
            }
            await handle.sync();
        } finally {
            await handle.close();
        }
        await fs.promises.mkdir(path.dirname(filePath), { recursive: true });
        await renameWithRetry(tempPath, filePath);
    } catch (e) {
        await fs.promises.rm(tempPath, { force: true });
        throw e;
    }
    void cleanupZombieTempFiles(tempFolder).catch((e: Error) => console.error(`[pid ${process.pid}] Cleaning up zombie temp files in ${tempFolder} failed: ${e.stack ?? e}`));
}

async function renameWithRetry(fromPath: string, toPath: string): Promise<void> {
    const start = Date.now();
    let wait = RENAME_RETRY_START_DELAY;
    let attempts = 0;
    while (true) {
        attempts++;
        try {
            await fs.promises.rename(fromPath, toPath);
            if (attempts > 1) {
                console.log(`[pid ${process.pid}] Renaming ${fromPath} over ${toPath} succeeded on attempt ${attempts}, after ${formatTime(Date.now() - start)} of the target being held open`);
            }
            return;
        } catch (e) {
            const text = String((e as Error)?.stack ?? e);
            const held = RENAME_HELD_CODES.some(code => text.includes(code));
            if (!held || Date.now() - start + wait > RENAME_RETRY_TIMEOUT) throw e;
        }
        await delay(wait);
        wait = Math.min(wait * 2, RENAME_RETRY_MAX_DELAY);
    }
}

async function cleanupZombieTempFiles(tempFolder: string): Promise<void> {
    const now = Date.now();
    if (now - (lastZombieCleanup.get(tempFolder) || 0) < ZOMBIE_CLEANUP_INTERVAL) return;
    lastZombieCleanup.set(tempFolder, now);
    const cutoff = now - ZOMBIE_TEMP_AGE;
    const names = await fs.promises.readdir(tempFolder);
    await Promise.all(names.map(async name => {
        const tempPath = path.join(tempFolder, name);
        let stats: fs.Stats;
        try {
            stats = await fs.promises.stat(tempPath);
        } catch (e) {
            if (String((e as Error)?.stack ?? e).includes("ENOENT")) return;
            throw e;
        }
        if (!stats.isFile() || stats.ctimeMs > cutoff) return;
        console.log(`[pid ${process.pid}] Deleting zombie temp file ${tempPath} (last changed ${formatDateTimeDetailed(stats.ctimeMs)}, cutoff ${formatDateTimeDetailed(cutoff)})`);
        await fs.promises.rm(tempPath, { force: true });
    }));
}
