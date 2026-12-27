export declare class LocalStorageParam<T> {
    readonly storageKey: string;
    private defaultValue;
    private state;
    constructor(storageKey: string, defaultValue: T);
    get(): T;
    set(value: T): void;
    reset(): void;
    get value(): T;
    set value(value: T);
}
export declare class LocalStorageParamStr {
    readonly storageKey: string;
    private defaultValue;
    private state;
    lastSetValue: string;
    constructor(storageKey: string, defaultValue?: string);
    forceUpdate(): void;
    get(): string;
    set(value: string): void;
    get value(): string;
    set value(value: string);
}
