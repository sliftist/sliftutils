import { formatNumber } from "socket-function/src/formatting/format";
import { timeInHour } from "socket-function/src/misc";
import { getDiskInfo } from "./bucketDisk";
import { logStorageError } from "./storageLogs";

const MIN_FREE_FRACTION_AFTER_SYNC = 0.05;
const REFUSAL_LOG_INTERVAL = timeInHour;

let runningSyncs = new Set<{ getRemainingBytes: () => number }>();
let refusals = new Map<string, { sources: Set<string>; lastLogged: number }>();

export function isSyncRefused(folder: string): boolean {
    return refusals.has(folder);
}

export async function reserveSyncSpace(config: {
    folder: string;
    source: string;
    getRemainingBytes: () => number;
}): Promise<(() => void) | undefined> {
    let { folder, source, getRemainingBytes } = config;
    let { totalBytes, freeBytes } = await getDiskInfo(folder);
    let bytes = getRemainingBytes();
    let reservedBytes = 0;
    for (let sync of runningSyncs) {
        reservedBytes += sync.getRemainingBytes();
    }
    let freeAfter = freeBytes - reservedBytes - bytes;
    let minFree = totalBytes * MIN_FREE_FRACTION_AFTER_SYNC;
    let refusal = refusals.get(folder);
    if (freeAfter < minFree) {
        if (!refusal) {
            refusal = { sources: new Set(), lastLogged: 0 };
            refusals.set(folder, refusal);
        }
        refusal.sources.add(source);
        if (Date.now() - refusal.lastLogged > REFUSAL_LOG_INTERVAL) {
            refusal.lastLogged = Date.now();
            logStorageError(`Refusing to copy ${formatNumber(bytes)}B from ${source} into store ${folder}, as it doesn't fit: that would leave ${formatNumber(freeAfter)}B free, and at least ${formatNumber(minFree)}B (${MIN_FREE_FRACTION_AFTER_SYNC * 100}% of ${formatNumber(totalBytes)}B) has to stay free. The disk has ${formatNumber(freeBytes)}B free, of which ${formatNumber(reservedBytes)}B is needed by copies already running. The store passes reads on to the other servers instead`);
        }
        return undefined;
    }
    if (refusal) {
        refusal.sources.delete(source);
        if (!refusal.sources.size) {
            refusals.delete(folder);
            console.log(`Copying into store ${folder} is allowed again: ${formatNumber(bytes)}B from ${source} would leave ${formatNumber(freeAfter)}B free, and at least ${formatNumber(minFree)}B has to stay free`);
        }
    }
    let sync = { getRemainingBytes };
    runningSyncs.add(sync);
    return () => {
        runningSyncs.delete(sync);
    };
}
