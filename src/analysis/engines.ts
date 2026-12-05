/**
 * Stockfish models: the built-in Stockfish 19 Lite, plus full-size and
 * older builds the player can download from inside the game.
 *
 * The builds are the WebAssembly ports from github.com/nmrugg/stockfish.js
 * (the same files as its GitHub releases). GitHub release downloads carry no
 * CORS headers, so a browser or WebView cannot fetch them; the game takes the
 * identical files from the project's npm package on unpkg instead, and checks
 * every file's size and SHA-256 before it is stored or run.
 *
 * Storage: in the apps (Tauri desktop and Android) the files go to the app's
 * data directory through Rust commands, sent in base64 pieces of a few MB
 * (Android's WebView cannot pass raw bytes to the app, and one JSON array of a
 * 100 MB file runs a phone out of memory); on the website they go to IndexedDB.
 *
 * Running a downloaded build: the worker is started from a blob: copy of the
 * engine script with a small prelude that answers the script's own fetch of
 * its .wasm with the stored bytes, so the engine never needs a URL for them
 * (custom app schemes and blob: URLs are not fetchable everywhere).
 */

import { createWorkerTransport, type EngineTransport } from './engine.ts';

export type EngineId = 'sf19-lite' | 'sf19' | 'sf18-lite' | 'sf18';

export interface EngineFile {
  name: string;
  url: string;
  size: number;
  sha256: string;
}

export interface EngineModel {
  id: EngineId;
  /** Short display name. */
  name: string;
  version: string;
  /** Lite: small network, fast to load, a little weaker. Full: the big network, strongest. */
  kind: 'lite' | 'full';
  /** Ships with the game (nothing to download). */
  bundled: boolean;
  /** Download size in bytes (script + WASM). */
  bytes: number;
  js?: EngineFile;
  wasm?: EngineFile;
}

const UNPKG = 'https://unpkg.com/stockfish';

function file(pkg: string, name: string, size: number, sha256: string): EngineFile {
  return { name, url: `${UNPKG}@${pkg}/bin/${name}`, size, sha256 };
}

export const DEFAULT_ENGINE: EngineId = 'sf19-lite';

export const ENGINE_MODELS: readonly EngineModel[] = [
  { id: 'sf19-lite', name: 'Stockfish 19 Lite', version: '19', kind: 'lite', bundled: true, bytes: 0 },
  {
    id: 'sf19',
    name: 'Stockfish 19',
    version: '19',
    kind: 'full',
    bundled: false,
    bytes: 28130 + 99169054,
    js: file('19.0.1', 'stockfish-19-single.js', 28130, '8071dee87312f74805a859de933e1a1ef465579ab1a51fbd597388cdce9d444d'),
    wasm: file('19.0.1', 'stockfish-19-single.wasm', 99169054, '991bede2f253ebb08ff01fcc48270f4b9c8e66b12d5bd5f8d6f52eb3e3b3a740'),
  },
  {
    id: 'sf18-lite',
    name: 'Stockfish 18 Lite',
    version: '18',
    kind: 'lite',
    bundled: false,
    bytes: 21429 + 7295411,
    js: file('18.0.8', 'stockfish-18-lite-single.js', 21429, '5243fd9b276cab7dfe3ad1d43ab9ead73568fac76468c614242977a210c4a391'),
    wasm: file('18.0.8', 'stockfish-18-lite-single.wasm', 7295411, 'a8fbc05ec6920b56d7485826dcb02c5ffd2826bcbf751cf973046f237a9096f1'),
  },
  {
    id: 'sf18',
    name: 'Stockfish 18',
    version: '18',
    kind: 'full',
    bundled: false,
    bytes: 21330 + 112992459,
    js: file('18.0.8', 'stockfish-18-single.js', 21330, 'ce07b916870473a837b598b9b558c125e24568624e47dabc3381474558ee201d'),
    wasm: file('18.0.8', 'stockfish-18-single.wasm', 112992459, 'f611ac05ddb248fe975a4f180ac9fec7f7fb650f8f17f5fe4230fcc0fe6419c7'),
  },
];

/** How long a model may take to load and answer `uciok` (big networks compile slowly on phones). */
export function engineInitTimeoutMs(id: EngineId): number {
  const m = engineModel(id);
  return m.bundled ? 15000 : m.kind === 'full' ? 120000 : 30000;
}

export function engineModel(id: string | undefined | null): EngineModel {
  return ENGINE_MODELS.find((m) => m.id === id) ?? ENGINE_MODELS[0];
}

export function isEngineId(id: unknown): id is EngineId {
  return typeof id === 'string' && ENGINE_MODELS.some((m) => m.id === id);
}

// ---------------------------------------------------------------------------
// Storage
// ---------------------------------------------------------------------------

interface FileStore {
  /** Stores a file; `onSaved` is told how many bytes went in so far. */
  put(name: string, bytes: Uint8Array, onSaved?: (n: number) => void, signal?: AbortSignal): Promise<void>;
  get(name: string): Promise<ArrayBuffer | null>;
  list(): Promise<Map<string, number>>;
  remove(name: string): Promise<void>;
}

type Invoke = <T>(cmd: string, args?: unknown, opts?: { headers?: Record<string, string> }) => Promise<T>;

const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

/** Size of one piece sent to the app (2 MB of bytes, about 2.7 MB of base64 text). */
const STORE_CHUNK = 2 * 1024 * 1024;

async function toBase64(bytes: Uint8Array): Promise<string> {
  const native = (bytes as Uint8Array & { toBase64?: () => string }).toBase64;
  if (typeof native === 'function') return native.call(bytes);
  const url = await new Promise<string>((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result));
    r.onerror = () => rej(r.error ?? new Error('could not encode the engine file'));
    r.readAsDataURL(new Blob([bytes as BlobPart]));
  });
  return url.slice(url.indexOf(',') + 1);
}

function tauriStore(): FileStore {
  let inv: Promise<Invoke> | null = null;
  const invoke = (): Promise<Invoke> => (inv ??= import('@tauri-apps/api/core').then((m) => m.invoke as unknown as Invoke));
  return {
    async put(name, bytes, onSaved, signal) {
      const call = await invoke();
      for (let offset = 0; offset < bytes.length; offset += STORE_CHUNK) {
        if (signal?.aborted) throw new DOMException('aborted', 'AbortError');
        const piece = bytes.subarray(offset, Math.min(bytes.length, offset + STORE_CHUNK));
        await call('engine_store_chunk', { name, offset, data: await toBase64(piece) });
        onSaved?.(offset + piece.length);
      }
      await call('engine_store_finish', { name, size: bytes.length });
    },
    async get(name) {
      try {
        const r = await (await invoke())<ArrayBuffer | number[]>('engine_read', { name });
        if (r instanceof ArrayBuffer) return r;
        if (ArrayBuffer.isView(r)) return (r as unknown as Uint8Array).slice().buffer as ArrayBuffer;
        return Array.isArray(r) ? new Uint8Array(r).buffer : null;
      } catch {
        return null;
      }
    },
    async list() {
      try {
        const rows = await (await invoke())<[string, number][]>('engine_list');
        return new Map(rows);
      } catch {
        return new Map();
      }
    },
    async remove(name) {
      await (await invoke())('engine_delete', { name });
    },
  };
}

const IDB_NAME = 'chesspromax-engines';
const IDB_STORE = 'files';

function idbStore(): FileStore {
  let dbp: Promise<IDBDatabase> | null = null;
  const db = (): Promise<IDBDatabase> =>
    (dbp ??= new Promise((res, rej) => {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(IDB_STORE);
      req.onsuccess = () => res(req.result);
      req.onerror = () => rej(req.error);
    }));
  const tx = async <T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> => {
    const d = await db();
    return new Promise((res, rej) => {
      const t = d.transaction(IDB_STORE, mode);
      const r = fn(t.objectStore(IDB_STORE));
      t.oncomplete = () => res(r.result);
      t.onerror = () => rej(t.error ?? r.error);
      t.onabort = () => rej(t.error ?? new Error('aborted'));
    });
  };
  return {
    async put(name, bytes, onSaved) {
      await tx('readwrite', (s) => s.put(new Blob([bytes as BlobPart]), name));
      onSaved?.(bytes.length);
    },
    async get(name) {
      const v = await tx<unknown>('readonly', (s) => s.get(name)).catch(() => null);
      if (v instanceof Blob) return v.arrayBuffer();
      if (v instanceof ArrayBuffer) return v;
      return null;
    },
    async list() {
      const out = new Map<string, number>();
      const d = await db().catch(() => null);
      if (!d) return out;
      await new Promise<void>((res) => {
        const t = d.transaction(IDB_STORE, 'readonly');
        const req = t.objectStore(IDB_STORE).openCursor();
        req.onsuccess = () => {
          const c = req.result;
          if (!c) return res();
          const v = c.value as Blob | ArrayBuffer;
          out.set(String(c.key), v instanceof Blob ? v.size : v.byteLength);
          c.continue();
        };
        req.onerror = () => res();
      });
      return out;
    },
    async remove(name) {
      await tx('readwrite', (s) => s.delete(name));
    },
  };
}

let storeInstance: FileStore | null = null;
function store(): FileStore {
  return (storeInstance ??= isTauri ? tauriStore() : idbStore());
}

/** Can this device keep downloaded engines at all? */
export function canDownloadEngines(): boolean {
  if (isTauri) return true;
  return typeof indexedDB !== 'undefined' && typeof fetch === 'function';
}

/** Ids of the models whose files are stored and complete. */
export async function installedEngines(): Promise<Set<EngineId>> {
  const out = new Set<EngineId>(['sf19-lite']);
  if (!canDownloadEngines()) return out;
  const files = await store().list();
  for (const m of ENGINE_MODELS) {
    if (m.bundled || !m.js || !m.wasm) continue;
    if (files.get(m.js.name) === m.js.size && files.get(m.wasm.name) === m.wasm.size) out.add(m.id);
  }
  return out;
}

export async function deleteEngine(id: EngineId): Promise<void> {
  const m = engineModel(id);
  if (m.bundled || !m.js || !m.wasm) return;
  loaded.delete(id);
  await store().remove(m.js.name);
  await store().remove(m.wasm.name);
}

// ---------------------------------------------------------------------------
// Download
// ---------------------------------------------------------------------------

export interface DownloadProgress {
  loaded: number;
  total: number;
  /** The files are downloaded and being written to the device; loaded/total count that step. */
  saving?: boolean;
}

async function sha256Hex(bytes: Uint8Array): Promise<string | null> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return null;
  const d = await subtle.digest('SHA-256', bytes as BufferSource);
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, '0')).join('');
}

async function fetchFile(f: EngineFile, onBytes: (n: number) => void, signal?: AbortSignal): Promise<Uint8Array> {
  let lastErr: unknown = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (signal?.aborted) throw new DOMException('aborted', 'AbortError');
    let got = 0;
    try {
      const res = await fetch(f.url, { signal, cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const out = new Uint8Array(f.size);
      const reader = res.body?.getReader();
      if (!reader) {
        const buf = new Uint8Array(await res.arrayBuffer());
        if (buf.length !== f.size) throw new Error('size mismatch');
        onBytes(buf.length);
        out.set(buf);
      } else {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          if (got + value.length > f.size) throw new Error('file larger than expected');
          out.set(value, got);
          got += value.length;
          onBytes(value.length);
        }
        if (got !== f.size) throw new Error(`incomplete download (${got} of ${f.size} bytes)`);
      }
      const hash = await sha256Hex(out);
      if (hash !== null && hash !== f.sha256) throw new Error('checksum mismatch');
      return out;
    } catch (err) {
      lastErr = err;
      onBytes(-got);
      if ((err as Error)?.name === 'AbortError') throw err;
      await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

const downloads = new Map<EngineId, Promise<void>>();

/** Downloads, verifies and stores a model. Concurrent calls share one download. */
export function downloadEngine(id: EngineId, onProgress?: (p: DownloadProgress) => void, signal?: AbortSignal): Promise<void> {
  const m = engineModel(id);
  if (m.bundled || !m.js || !m.wasm) return Promise.resolve();
  const running = downloads.get(id);
  if (running) return running;
  const js = m.js;
  const wasm = m.wasm;
  const total = js.size + wasm.size;
  let loadedBytes = 0;
  const tick = (n: number) => {
    loadedBytes = Math.max(0, loadedBytes + n);
    onProgress?.({ loaded: Math.min(total, loadedBytes), total });
  };
  const p = (async () => {
    const jsBytes = await fetchFile(js, tick, signal);
    const wasmBytes = await fetchFile(wasm, tick, signal);
    const saved = (base: number) => (n: number) => onProgress?.({ loaded: Math.min(total, base + n), total, saving: true });
    // WASM first: a model counts as installed once both files are there.
    await store().put(wasm.name, wasmBytes, saved(0), signal);
    await store().put(js.name, jsBytes, saved(wasm.size), signal);
  })().finally(() => downloads.delete(id));
  downloads.set(id, p);
  return p;
}

export function isDownloading(id: EngineId): boolean {
  return downloads.has(id);
}

// ---------------------------------------------------------------------------
// Running a model
// ---------------------------------------------------------------------------

/** Stored script text + WASM bytes, kept in memory once read (shared by every worker of that model). */
const loaded = new Map<EngineId, Promise<{ code: string; wasm: ArrayBuffer } | null>>();

function loadFiles(m: EngineModel): Promise<{ code: string; wasm: ArrayBuffer } | null> {
  let p = loaded.get(m.id);
  if (!p) {
    p = (async () => {
      if (!m.js || !m.wasm) return null;
      const [js, wasm] = await Promise.all([store().get(m.js.name), store().get(m.wasm.name)]);
      if (!js || !wasm || wasm.byteLength !== m.wasm.size) return null;
      return { code: new TextDecoder().decode(js), wasm };
    })();
    p.then((r) => {
      if (!r) loaded.delete(m.id);
    });
    loaded.set(m.id, p);
  }
  return p;
}

/** Name the prelude answers; matched by suffix so a relative resolution still hits. */
const WASM_TOKEN = 'cpm-engine.wasm';

/**
 * Prepended to the engine script. It must not assign `onmessage`: the
 * Stockfish 18 loader only installs its own handler when none is set.
 */
const PRELUDE = `;(function(){
  var realFetch = self.fetch ? self.fetch.bind(self) : null;
  var give; var wasm = new Promise(function (r) { give = r; });
  self.addEventListener('message', function (e) {
    if (e.data && e.data.cpmWasm) { e.stopImmediatePropagation(); give(e.data.cpmWasm); }
  });
  self.fetch = function (u, o) {
    if (String(u && u.url ? u.url : u).slice(-${WASM_TOKEN.length}) === '${WASM_TOKEN}') {
      return wasm.then(function (b) { return new Response(b, { status: 200, headers: { 'Content-Type': 'application/wasm' } }); });
    }
    return realFetch(u, o);
  };
})();
`;

/**
 * Engine transport for a model. The built-in model uses the bundled worker
 * script; downloaded models run from their stored files. Commands sent before
 * the files are read are queued. If the files are missing the transport
 * reports an error (the UCI wrapper then marks the engine failed).
 */
export function engineTransport(id: EngineId): EngineTransport {
  const m = engineModel(id);
  if (m.bundled) return createWorkerTransport();
  let lineCb: (line: string) => void = () => {};
  let errorCb: (err: unknown) => void = () => {};
  let worker: Worker | null = null;
  let terminated = false;
  const queue: string[] = [];
  void loadFiles(m).then(
    (files) => {
      if (terminated) return;
      if (!files) {
        errorCb(new Error(`${m.name} is not downloaded`));
        return;
      }
      try {
        const url = URL.createObjectURL(new Blob([PRELUDE, files.code], { type: 'text/javascript' }));
        const w = new Worker(url + '#' + WASM_TOKEN);
        w.onmessage = (ev: MessageEvent) => {
          if (typeof ev.data === 'string') lineCb(ev.data);
        };
        w.onerror = (ev: ErrorEvent) => {
          ev.preventDefault?.();
          errorCb(new Error(`engine worker error: ${ev.message || 'unknown'}`));
        };
        // A copy per worker: the buffer stays usable for the next worker.
        w.postMessage({ cpmWasm: files.wasm.slice(0) });
        worker = w;
        for (const cmd of queue.splice(0)) w.postMessage(cmd);
      } catch (err) {
        errorCb(err);
      }
    },
    (err) => errorCb(err),
  );
  return {
    send(cmd) {
      if (worker) worker.postMessage(cmd);
      else queue.push(cmd);
    },
    onLine(cb) {
      lineCb = cb;
    },
    onError(cb) {
      errorCb = cb;
    },
    terminate() {
      terminated = true;
      try {
        worker?.terminate();
      } catch {
        /* ignore */
      }
      worker = null;
    },
  };
}
