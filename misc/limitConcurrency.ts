import { runInParallel } from "socket-function/src/batching";

export function limitConcurrency<T extends object>(getLimit: (instance: T) => number) {
    return function (target: unknown, key: string, descriptor: PropertyDescriptor): void {
        let original = descriptor.value as (...args: unknown[]) => Promise<unknown>;
        let runners = new WeakMap<T, (...args: unknown[]) => Promise<unknown>>();
        descriptor.value = function (this: T, ...args: unknown[]): Promise<unknown> {
            let runner = runners.get(this);
            if (!runner) {
                runner = runInParallel({ parallelCount: getLimit(this) }, (...callArgs: unknown[]) => original.apply(this, callArgs));
                runners.set(this, runner);
            }
            return runner(...args);
        };
    };
}
