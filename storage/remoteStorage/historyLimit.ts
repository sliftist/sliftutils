import { runInParallel } from "socket-function/src/batching";
import { formatNumber, formatTime } from "socket-function/src/formatting/format";
import { blue } from "socket-function/src/formatting/logColors";
import { sort } from "socket-function/src/misc";
import type { BlobStore } from "./blobStore";
import { logStorageError } from "./storageLogs";

export const DEFAULT_HISTORY_LIMIT_BYTES = 10 * 1024 * 1024 * 1024;
const PARALLEL_DROPS = 8;

export async function enforceHistoryLimit(config: { stores: BlobStore[]; limitBytes: number }): Promise<void> {
    let { limitBytes } = config;
    let stores = config.stores.filter(x => x.syncStarted && !x.stopped.stop);
    let marked: { store: BlobStore; key: string; size: number; deleteTime: number }[] = [];
    let totalBytes = 0;
    for (let store of stores) {
        for (let [key, entry] of store.markedEntries()) {
            marked.push({ store, key, size: entry.size, deleteTime: entry.deleteTime });
            totalBytes += entry.size;
        }
    }
    if (totalBytes <= limitBytes) return;
    let start = Date.now();
    sort(marked, x => x.deleteTime);
    let toDrop: typeof marked = [];
    let remainingBytes = totalBytes;
    for (let entry of marked) {
        if (remainingBytes <= limitBytes) break;
        toDrop.push(entry);
        remainingBytes -= entry.size;
    }
    let failed = 0;
    let drop = runInParallel({ parallelCount: PARALLEL_DROPS }, async (entry: typeof marked[number]) => {
        let { store, key, deleteTime } = entry;
        if (store.stopped.stop) return;
        if (store.getMarkedEntry(key)?.deleteTime !== deleteTime) return;
        try {
            await store.dropMarkedHistory(key);
        } catch (e) {
            failed++;
            if (failed === 1) {
                logStorageError(`Dropping ${JSON.stringify(key)} from the deletion history of store ${store.folder} failed. It is tried again on the next pass: ${(e as Error).stack ?? e}`);
            }
        }
    });
    await Promise.all(toDrop.map(drop));
    let oldestKept = marked[toDrop.length];
    console.log(blue(`Deletion history of ${stores.length} stores was ${formatNumber(totalBytes)}B, over the limit of ${formatNumber(limitBytes)}B: dropped the ${formatNumber(toDrop.length)} oldest of ${formatNumber(marked.length)} files (${formatNumber(totalBytes - remainingBytes)}B) in ${formatTime(Date.now() - start)}, ${formatNumber(failed)} failed. It now goes back to ${oldestKept && new Date(oldestKept.deleteTime).toISOString() || "now"}`));
}
