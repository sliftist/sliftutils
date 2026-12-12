import { isBrowserMainThread } from "../misc/environment";
import { observable } from "./mobxTyped";
import { createSingleton } from "socket-function/src/createSingleton";
import { niceParse, niceStringify } from "./niceStringify";

const WRITE_THROTTLE = 1000 * 3;
const READ_CACHE_TIME = 1000 * 60;

type KeyState = {
    storageKey: string;
    seqNum: { value: number };
    cache?: { value: unknown; isDefault: boolean; raw: string | undefined; readTime: number };
    pendingWrite?: { value: unknown; isDefault: boolean };
    writeTimer?: ReturnType<typeof setTimeout>;
    lastWriteTime: number;
};

const shared = createSingleton("sliftutils.LocalStorageParam", 1, () => ({
    keyStates: new Map<string, KeyState>(),
    listenersAdded: false,
})).get();

function getKeyState(storageKey: string): KeyState {
    let state = shared.keyStates.get(storageKey);
    if (!state) {
        state = { storageKey, seqNum: observable({ value: 1 }), lastWriteTime: 0 };
        shared.keyStates.set(storageKey, state);
    }
    return state;
}

function readCached(state: KeyState) {
    let now = Date.now();
    let cache = state.cache;
    if (cache && (state.pendingWrite || now - cache.readTime < READ_CACHE_TIME)) return cache;
    let raw = localStorage.getItem(state.storageKey) ?? undefined;
    if (cache && cache.raw === raw) {
        cache.readTime = now;
        return cache;
    }
    cache = { value: niceParse(raw), isDefault: raw === undefined, raw, readTime: now };
    state.cache = cache;
    return cache;
}

function flushWrite(state: KeyState) {
    clearTimeout(state.writeTimer);
    state.writeTimer = undefined;
    let pending = state.pendingWrite;
    if (!pending) return;
    state.pendingWrite = undefined;
    state.lastWriteTime = Date.now();
    let raw = pending.isDefault ? undefined : niceStringify(pending.value);
    if (raw === undefined) {
        localStorage.removeItem(state.storageKey);
    } else {
        localStorage.setItem(state.storageKey, raw);
    }
    state.cache = { ...pending, raw, readTime: Date.now() };
}

function flushAllWrites() {
    for (let state of shared.keyStates.values()) {
        try {
            flushWrite(state);
        } catch (e) {
            console.error(`Writing ${state.storageKey} to localStorage failed: ${(e as Error).stack ?? e}`);
        }
    }
}

export class LocalStorageParam<T> {
    private state: KeyState;
    constructor(public readonly storageKey: string, private defaultValue: T) {
        this.state = getKeyState(storageKey);
    }

    public get(): T {
        this.state.seqNum.value;
        if (!isBrowserMainThread()) return this.defaultValue;
        let cache = readCached(this.state);
        if (cache.isDefault) return this.defaultValue;
        return cache.value as T;
    }
    public set(value: T) {
        if (!isBrowserMainThread()) return;
        let state = this.state;
        let changed = typeof value === "object" || !Object.is(this.get(), value);
        let isDefault = value === this.defaultValue;
        state.cache = { value, isDefault, raw: state.cache?.raw, readTime: Date.now() };
        state.pendingWrite = { value, isDefault };
        if (changed) {
            state.seqNum.value++;
        }
        if (state.writeTimer) return;
        let wait = state.lastWriteTime + WRITE_THROTTLE - Date.now();
        if (wait <= 0) {
            flushWrite(state);
            return;
        }
        state.writeTimer = setTimeout(() => flushWrite(state), wait);
    }
    public reset() {
        this.set(this.defaultValue);
    }

    public get value() {
        return this.get();
    }
    public set value(value: T) {
        this.set(value);
    }
}

if (isBrowserMainThread() && !shared.listenersAdded) {
    shared.listenersAdded = true;
    window.addEventListener("storage", (e) => {
        if (e.storageArea !== localStorage) return;
        for (let state of shared.keyStates.values()) {
            if (e.key !== null && e.key !== state.storageKey) continue;
            if (state.pendingWrite) continue;
            if (state.cache) {
                state.cache.readTime = 0;
            }
            state.seqNum.value++;
        }
    });
    window.addEventListener("pagehide", flushAllWrites);
    document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "hidden") {
            flushAllWrites();
        }
    });
}

let allParams: LocalStorageParamStr[] = [];

// Legacy, use LocalStorageParam instead
export class LocalStorageParamStr {
    private state = observable({
        seqNum: 0
    });
    public lastSetValue = "";
    constructor(public readonly storageKey: string, private defaultValue: string = "") {
        allParams.push(this);
    }
    public forceUpdate() {
        this.state.seqNum++;
    }

    public get() {
        this.state.seqNum;
        if (!isBrowserMainThread()) return "";
        return localStorage.getItem(this.storageKey) || "";
    }
    public set(value: string) {
        let prev = this.get();
        this.lastSetValue = value;
        if (isBrowserMainThread()) {
            if (value === "") {
                localStorage.removeItem(this.storageKey);
            } else {
                localStorage.setItem(this.storageKey, value);
            }
        }
        let after = this.get();
        if (prev !== after) {
            this.state.seqNum++;
        }
    }

    public get value() {
        return this.get() || this.defaultValue;
    }
    public set value(value: string) {
        this.set(value);
    }
}

if (isBrowserMainThread()) {
    // Watch for storage events from other tabs/windows
    window.addEventListener("storage", (e) => {
        for (let param of allParams) {
            if (e.key === param.storageKey) {
                param.forceUpdate();
            }
        }
    });
}
