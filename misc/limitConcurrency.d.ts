export declare function limitConcurrency<T extends object>(getLimit: (instance: T) => number): (target: unknown, key: string, descriptor: PropertyDescriptor) => void;
