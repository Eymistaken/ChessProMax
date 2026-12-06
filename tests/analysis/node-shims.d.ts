/**
 * Minimal ambient declarations for the Node built-ins used by the analysis
 * tests, so `tsc --noEmit` passes without @types/node (the project's
 * tsconfig only loads vite/client types). If @types/node is ever added,
 * delete this file.
 */
declare module 'node:test' {
  type Fn = (t?: unknown) => unknown;
  interface TestFn {
    (name: string, fn: Fn): Promise<void>;
    (name: string, opts: Record<string, unknown>, fn: Fn): Promise<void>;
  }
  const test: TestFn;
  export default test;
  export const describe: TestFn;
  export const it: TestFn;
  export function before(fn: Fn, opts?: Record<string, unknown>): void;
  export function after(fn: Fn, opts?: Record<string, unknown>): void;
}

declare module 'node:assert/strict' {
  interface Assert {
    (value: unknown, message?: string): asserts value;
    ok(value: unknown, message?: string): asserts value;
    equal(actual: unknown, expected: unknown, message?: string): void;
    notEqual(actual: unknown, expected: unknown, message?: string): void;
    deepEqual(actual: unknown, expected: unknown, message?: string): void;
    match(value: string, re: RegExp, message?: string): void;
    throws(fn: () => unknown, expected?: RegExp | string): void;
  }
  const assert: Assert;
  export default assert;
}

declare module 'node:worker_threads' {
  export class Worker {
    constructor(url: URL | string, opts?: Record<string, unknown>);
    on(event: string, cb: (arg: any) => void): this;
    postMessage(msg: unknown): void;
    terminate(): Promise<number>;
  }
}

declare module 'node:fs' {
  export function readFileSync(path: string | URL, encoding: 'utf8'): string;
}
