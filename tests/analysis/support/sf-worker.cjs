// Runs the same Stockfish build the app ships (lite NNUE, single-threaded
// WASM) inside a Node worker thread and relays UCI lines, mimicking the
// browser Web Worker protocol: strings in via postMessage, strings out.
'use strict';
const { parentPort } = require('node:worker_threads');
const stockfish = require('stockfish');

const engine = stockfish('lite-single', (line) => parentPort.postMessage(String(line)));
parentPort.on('message', (cmd) => {
  if (cmd === 'quit') {
    try { engine.terminate && engine.terminate(); } catch { /* ignore */ }
    process.exit(0);
  }
  engine.processCommand(String(cmd));
});
