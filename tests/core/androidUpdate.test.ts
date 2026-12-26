import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { androidBusy, androidView, type AndroidStatus } from '../../src/core/androidUpdate.ts';

const status = (patch: Partial<AndroidStatus>): AndroidStatus => ({
  state: 'idle',
  version: '',
  received: 0,
  total: 0,
  waiting: false,
  error: null,
  note: null,
  auto: false,
  autoBlocker: 'none',
  ...patch,
});

test('a newer release is offered, an equal or older one is not', () => {
  assert.equal(androidView(status({}), '1.17.0', '1.16.1').phase, 'available');
  assert.equal(androidView(status({}), '1.16.1', '1.16.1').phase, 'idle');
  assert.equal(androidView(status({}), '1.15.0', '1.16.1').phase, 'idle');
  assert.equal(androidView(status({}), null, '1.16.1').phase, 'idle');
});

test('a finished download is offered again after a restart, with or without a connection', () => {
  const here = status({ state: 'downloaded', version: '1.17.0' });
  for (const latest of [null, '1.17.0']) {
    const view = androidView(here, latest, '1.16.1');
    assert.equal(view.phase, 'downloaded');
    assert.equal(view.version, '1.17.0');
    assert.equal(view.stale, false);
  }
  assert.equal(androidBusy(here), false, 'waits for the player');
  assert.equal(androidBusy({ ...here, auto: true }), true, 'the player asked for it in this run');
});

test('a release newer than the download replaces it', () => {
  for (const state of ['downloaded', 'downloading', 'error'] as const) {
    const view = androidView(status({ state, version: '1.17.0', note: 'aborted' }), '1.18.0', '1.16.1');
    assert.deepEqual([view.phase, view.version, view.stale, view.note], ['available', '1.18.0', true, null]);
  }
  // Android's own screen is up: leave that install alone.
  const view = androidView(status({ state: 'confirm', version: '1.17.0' }), '1.18.0', '1.16.1');
  assert.deepEqual([view.phase, view.version, view.stale], ['installing', '1.17.0', false]);
});

test('an install the player closed is not an error', () => {
  const view = androidView(status({ state: 'downloaded', version: '1.17.0', note: 'aborted' }), '1.17.0', '1.16.1');
  assert.deepEqual([view.phase, view.note, view.error], ['downloaded', 'aborted', null]);
});

test('download progress, with an unknown size and without a connection', () => {
  const half = androidView(status({ state: 'downloading', version: '1.17.0', received: 50, total: 100 }), '1.17.0', '1.16.1');
  assert.equal(half.progress, 0.5);
  assert.equal(androidView(status({ state: 'downloading', version: '1.17.0', received: 50 }), null, '1.16.1').progress, null);
  assert.equal(androidView(status({ state: 'downloading', version: '1.17.0', waiting: true }), null, '1.16.1').waiting, true);
});

test('every state and note of the Android plugin is known to the page', () => {
  const plugin = readFileSync('src-tauri/gen/android/app/src/main/java/app/chesspromax/game/UpdatePlugin.kt', 'utf8');
  const states = new Set([...plugin.matchAll(/state = "(\w+)"/g)].map((m) => m[1]));
  assert.ok(states.size >= 7, `found ${states.size}`);
  const known = ['idle', 'permission', 'downloading', 'downloaded', 'installing', 'confirm', 'done', 'error'];
  assert.deepEqual([...states].filter((s) => !known.includes(s)), []);
  // The commands the page calls exist on the Rust side, and Rust calls ones the plugin has.
  const rust = readFileSync('src-tauri/src/update.rs', 'utf8');
  const lib = readFileSync('src-tauri/src/lib.rs', 'utf8');
  const page = readFileSync('src/core/updater.ts', 'utf8');
  for (const [, cmd] of page.matchAll(/invoke(?:<[^(]*>)?\('(update_\w+)'/g)) {
    assert.ok(rust.includes(`fn ${cmd}(`), `${cmd} in update.rs`);
    assert.ok(lib.includes(`update::${cmd},`), `${cmd} registered`);
  }
  for (const [, cmd] of rust.matchAll(/android_command\(app, "(\w+)"\)/g)) assert.ok(plugin.includes(`fun ${cmd}(invoke: Invoke)`), cmd);
});
