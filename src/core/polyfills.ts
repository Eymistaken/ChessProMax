/**
 * Small runtime gaps in older Android System WebViews (Chrome 87–97) that the
 * build cannot fill by rewriting syntax. Imported first, before anything else.
 */

if (!Array.prototype.at) {
  Object.defineProperty(Array.prototype, 'at', {
    value(this: unknown[], index: number) {
      let i = Math.trunc(index) || 0;
      if (i < 0) i += this.length;
      return i < 0 || i >= this.length ? undefined : this[i];
    },
    writable: true,
    configurable: true,
  });
}

if (typeof globalThis.structuredClone !== 'function') {
  // Only plain data (settings presets, saved games) is cloned in this app.
  (globalThis as { structuredClone: <T>(v: T) => T }).structuredClone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
}

if (!AbortSignal.timeout) {
  AbortSignal.timeout = (ms: number) => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(), ms);
    return controller.signal;
  };
}

export {};
