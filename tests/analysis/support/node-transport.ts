/**
 * EngineTransport backed by a Node worker thread running the Stockfish npm
 * package (same lite single-threaded WASM engine as public/engine/).
 */
import { Worker } from 'node:worker_threads';
import type { EngineTransport } from '../../../src/analysis/engine.ts';

export function createNodeTransport(): EngineTransport {
  const worker = new Worker(new URL('./sf-worker.cjs', import.meta.url));
  let lineCb: (line: string) => void = () => {};
  let errorCb: (err: unknown) => void = () => {};
  worker.on('message', (msg: unknown) => {
    if (typeof msg === 'string') lineCb(msg);
  });
  worker.on('error', (err: unknown) => errorCb(err));
  return {
    send(cmd: string) {
      worker.postMessage(cmd);
    },
    onLine(cb) {
      lineCb = cb;
    },
    onError(cb) {
      errorCb = cb;
    },
    terminate() {
      void worker.terminate();
    },
  };
}

/** A transport that never answers (to exercise the failure path). */
export function createDeadTransport(): EngineTransport & { sent: string[] } {
  const sent: string[] = [];
  return {
    sent,
    send(cmd: string) {
      sent.push(cmd);
    },
    onLine() {},
    onError() {},
    terminate() {},
  };
}
