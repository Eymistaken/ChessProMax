import './core/polyfills.ts';
import '@fontsource/anton/400.css';
import '@fontsource/bebas-neue/400.css';
import '@fontsource/cinzel/700.css';
import '@fontsource/cinzel/900.css';
import '@fontsource-variable/oswald/index.css';
import '@fontsource-variable/inter-tight/index.css';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/700.css';
import './styles/main.css';
import './styles/platform.css';
import './styles/xmas.css';
import './styles/lichess.css';
import './styles/gpt.css';
import './styles/evil.css';
import { App } from './app.ts';
import { markDocument } from './core/platform.ts';

async function loadFonts(): Promise<void> {
  const faces = [
    '400 64px Anton',
    '400 64px "Bebas Neue"',
    '900 64px Cinzel',
    '700 64px Cinzel',
    '400 32px "Oswald Variable"',
    '600 32px "Oswald Variable"',
    '700 16px "Inter Tight Variable"',
    '700 32px "JetBrains Mono"',
  ];
  // Include Turkish glyphs so the latin-ext subsets load too.
  await Promise.race([
    Promise.all(faces.map((f) => document.fonts.load(f, 'AaŞşĞğİıÖöÜüÇç0123456789').catch(() => []))),
    new Promise((r) => setTimeout(r, 2500)),
  ]);
}

async function main(): Promise<void> {
  markDocument();
  await loadFonts();
  const app = new App();
  // Debug/test hooks (used by the automated smoke tests).
  (window as any).__app = app;
  (window as any).__settings = await import('./core/settings.ts');
  (window as any).__chess = await import('chess.js');
  try {
    await app.boot();
    if (import.meta.env.VITE_SELFTEST === 'engine') void engineSelfTest(app);
    else if (import.meta.env.DEV && import.meta.env.VITE_SELFTEST && '__TAURI_INTERNALS__' in window) void devSnapshots(app);
  } catch (err) {
    console.error(err);
    const boot = document.getElementById('boot');
    if (boot) boot.innerHTML = `<div class="boot-error">ChessProMax could not start.<pre>${String((err as Error)?.stack ?? err)}</pre></div>`;
  }
}

void main();

/** Dev-only: dump canvas snapshots from inside the Tauri webview. */
async function devSnapshots(app: App): Promise<void> {
  const { invoke } = await import('@tauri-apps/api/core');
  const snap = async (name: string) => {
    const r = app.stage.app.renderer;
    const url = await r.extract.base64({ target: app.stage.app.stage, frame: r.screen });
    const bin = atob(url.split(',')[1]);
    const bytes = Array.from(bin, (c) => c.charCodeAt(0));
    const path = await invoke<string>('debug_snapshot', { name, bytes });
    console.info('[snapshot]', path, (r as any).name ?? '', (r as any).gl ? 'webgl' : '');
  };
  const fps = async (ms: number) => {
    const t = app.stage.app.ticker;
    let frames = 0;
    let worst = 0;
    const cb = () => {
      frames++;
      worst = Math.max(worst, t.deltaMS);
    };
    t.add(cb);
    await new Promise((r) => setTimeout(r, ms));
    t.remove(cb);
    return `${((frames * 1000) / ms).toFixed(1)} fps, worst ${worst.toFixed(1)} ms`;
  };
  await new Promise((r) => setTimeout(r, 5000));
  console.info('[perf] menu', await fps(3000));
  await snap('snap-menu');
  const a = app as any;
  await app.startGame(null, { w: 'Test', b: 'Bench' });
  const { Chess } = await import('chess.js');
  const sans = ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6', 'Ng5', 'd5', 'exd5', 'Nxd5', 'Nxf7', 'Kxf7', 'Qf3+'];
  for (const san of sans) {
    while (app.director.busy || a.moveBusy > 0) await new Promise((r) => setTimeout(r, 50));
    const c = new Chess(app.game!.fen);
    const m = c.move(san);
    const last = san === 'Qf3+';
    const p = a.applyMove({ from: m.from, to: m.to, promotion: m.promotion });
    if (last) {
      const perf = fps(2500);
      await new Promise((r) => setTimeout(r, 900));
      await snap('snap-fx');
      console.info('[perf] effects', await perf);
    }
    await p;
  }
}

/** Self-test build only: engine, audio decoding and music streaming under the app protocol. */
async function engineSelfTest(app: App): Promise<void> {
  const log = (...a: unknown[]) => console.info('[selftest]', ...a);
  log('origin', location.href, 'renderer', app.stage.app.renderer.name);
  await app.analyzer.ready;
  log('engine failed =', app.analyzer.failed);
  const f = app.analyzer.facts('r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4', 'h5h4');
  const t0 = performance.now();
  const v = await app.analyzer.verdict(f, { timeMs: 700 });
  log('verdict', v.classification, 'basis', v.basis, 'depth', v.depth, 'mate', v.mateFound, Math.round(performance.now() - t0), 'ms');
  try {
    const ctx = new AudioContext();
    const buf = await fetch('./assets/sfx/impact/impact-1.ogg').then((r) => r.arrayBuffer());
    const ab = await ctx.decodeAudioData(buf);
    log('ogg decode ok', ab.duration.toFixed(2));
  } catch (e) {
    log('ogg decode FAILED', String(e));
  }
  const { audio } = await import('./audio/audio.ts');
  audio.unlock();
  audio.setVolumes({ master: 0.0001, music: 0.0001, sfx: 0.0001, ui: 0.0001 });
  audio.music.play('intense', { force: true, fadeMs: 200 });
  await new Promise((r) => setTimeout(r, 4000));
  const deck = (audio.music as any).decks.find((d: any) => d.entry);
  log('audio ctx', audio.ctx?.state, 'track', deck?.entry?.id, 'time', deck?.el.currentTime.toFixed(2), 'routed', !!deck?.src, 'err', deck?.el.error?.code ?? 'none');
  audio.play('impact');
  log('sfx played');
}
