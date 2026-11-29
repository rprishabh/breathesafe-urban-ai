/** Ambient Node.js and test runner declarations for TypeScript checkJs without external @types/node. */

declare const process: {
  readonly env: Record<string, string | undefined>;
  exit(code?: number): never;
  cwd(): string;
};

declare class Buffer extends Uint8Array {
  static byteLength(str: string, encoding?: string): number;
  static from(value: string | ArrayLike<number>, encoding?: string): Buffer;
  static isBuffer(obj: unknown): obj is Buffer;
  static concat(list: readonly Uint8Array[], totalLength?: number): Buffer;
  toString(encoding?: string): string;
}

declare module 'node:assert/strict' {
  function equal(actual: unknown, expected: unknown, message?: string): void;
  function deepEqual(actual: unknown, expected: unknown, message?: string): void;
  function ok(value: unknown, message?: string): asserts value;
  function throws(fn: () => unknown, error?: RegExp | Function | Error, message?: string): void;
  function rejects(
    block: Promise<unknown> | (() => Promise<unknown>),
    error?: RegExp | Function,
  ): Promise<void>;
  const strict: {
    equal: typeof equal;
    deepEqual: typeof deepEqual;
    ok: typeof ok;
    throws: typeof throws;
    rejects: typeof rejects;
  };
  export default strict;
  export { equal, deepEqual, ok, throws, rejects };
}

declare module 'node:fs' {
  export function readFileSync(path: string, encoding?: string): any;
  export function readdirSync(path: string, options?: { withFileTypes?: boolean }): any[];
  export function statSync(path: string): { size: number };
  export function existsSync(path: string): boolean;
}

declare module 'node:path' {
  export function join(...paths: string[]): string;
  export function resolve(...paths: string[]): string;
  export function dirname(path: string): string;
  export function extname(path: string): string;
  export function relative(from: string, to: string): string;
}
