/**
 * Audio engine: downloaded SFX (WebAudio buffers), streamed music with DJ-style
 * manipulations (duck, low-pass sweep, tape stop), and synthesized fallbacks
 * for any category that is missing from the asset manifest.
 */

import { RUN_UP, hitLevel, hitTime, startPlan } from './hit.ts';

export interface SfxEntry {
  file: string;
  gain?: number;
  durationMs?: number;
  synthesized?: boolean;
}

export type Mood = 'calm' | 'tense' | 'intense' | 'epic' | 'victory';

export interface MusicEntry {
  id: string;
  file: string;
  title: string;
  artist: string;
  license: string;
  source?: string;
  mood: Mood;
  bpm?: number;
  durationSec?: number;
  loop?: boolean;
  /** Seasonal track: only played while that season runs (see core/season.ts). */
  season?: string;
  /** Belongs to a world of its own (Evil Gotham): only heard there, and nothing else is. */
  world?: string;
}

export interface Manifest {
  version: number;
  pieces: { id: string; name: string; author?: string; license?: string; source?: string; ext?: 'svg' | 'png'; season?: string }[];
  defaultPieces?: string;
  sfx: Record<string, SfxEntry[]>;
  music: MusicEntry[];
  credits: { what: string; author: string; license: string; source?: string }[];
}

export interface PlayOpts {
  gain?: number;
  rate?: number;
  /** Random +/- rate variation. */
  jitter?: number;
  delay?: number;
  pan?: number;
  bus?: 'sfx' | 'ui';
  /** Pick a specific variant index. */
  variant?: number;
  /**
   * The recording's loudest moment must be heard this many ms from now, however
   * long its own run-up is (a swell that ends on a landing). See hit.ts.
   */
  hitIn?: number;
}

type Bus = 'sfx' | 'ui';

const BASE = (import.meta.env.BASE_URL || './') + 'assets/';

/** A sound that repeats until it is stopped (a room tone). */
export interface LoopHandle {
  level(gain: number, ms?: number): void;
  stop(fadeMs?: number): void;
}

export class AudioEngine {
  ctx: AudioContext | null = null;
  manifest: Manifest = { version: 1, pieces: [], sfx: {}, music: [], credits: [] };
  private master!: GainNode;
  private comp!: DynamicsCompressorNode;
  private sfxBus!: GainNode;
  private uiBus!: GainNode;
  private musicBus!: GainNode;
  private musicLP!: BiquadFilterNode;
  private musicDuck!: GainNode;
  private buffers = new Map<string, Promise<AudioBuffer | null>>();
  private lastPick = new Map<string, number>();
  /** When each recording hits (ms), measured the first time it plays. */
  private hits = new WeakMap<AudioBuffer, number>();
  private noiseBuf: AudioBuffer | null = null;
  private vorbisDecoder: Promise<any> | null = null;
  private volumes = { master: 0.9, music: 0.55, sfx: 0.9, ui: 0.6 };
  music = new MusicPlayer(this);

  async init(): Promise<void> {
    try {
      const res = await fetch(BASE + 'manifest.json');
      if (res.ok) {
        const m = (await res.json()) as Manifest;
        this.manifest = { ...this.manifest, ...m, sfx: m.sfx ?? {}, music: m.music ?? [] };
      }
    } catch (err) {
      console.warn('[audio] no manifest', err);
    }
  }

  /** Must be called from a user gesture at least once. */
  unlock(): void {
    if (!this.ctx) {
      try {
        const Ctx = window.AudioContext || (window as any).webkitAudioContext;
        this.ctx = new Ctx({ latencyHint: 'interactive' });
      } catch (err) {
        console.warn('[audio] no AudioContext', err);
        return;
      }
      const ctx = this.ctx;
      this.master = ctx.createGain();
      this.comp = ctx.createDynamicsCompressor();
      this.comp.threshold.value = -10;
      this.comp.knee.value = 8;
      this.comp.ratio.value = 6;
      this.comp.attack.value = 0.003;
      this.comp.release.value = 0.2;
      this.sfxBus = ctx.createGain();
      this.uiBus = ctx.createGain();
      this.musicBus = ctx.createGain();
      this.musicLP = ctx.createBiquadFilter();
      this.musicLP.type = 'lowpass';
      this.musicLP.frequency.value = 20000;
      this.musicLP.Q.value = 0.9;
      this.musicDuck = ctx.createGain();
      this.musicLP.connect(this.musicDuck).connect(this.musicBus).connect(this.comp);
      this.sfxBus.connect(this.comp);
      this.uiBus.connect(this.comp);
      this.comp.connect(this.master).connect(ctx.destination);
      this.applyVolumes();
      this.preload(['move', 'capture', 'check', 'castle', 'select', 'ui-click', 'impact', 'whoosh', 'swoosh', 'boom', 'stage-rubble', 'stage-bolt']);
    }
    if (this.ctx.state === 'suspended' && !this.inBackground) void this.ctx.resume();
  }

  get ready(): boolean {
    return !!this.ctx;
  }

  private inBackground = false;
  private bgPaused: HTMLAudioElement[] = [];

  /** True while the app is hidden (another app, home screen, screen off, minimized). */
  get background(): boolean {
    return this.inBackground;
  }

  /**
   * The app left the screen (or came back). Everything goes silent: the
   * context is suspended and the music elements are paused (on Android the
   * WebView would keep playing them). Coming back resumes the same track.
   */
  setBackground(on: boolean): void {
    if (on === this.inBackground) return;
    this.inBackground = on;
    if (on) {
      this.bgPaused = this.music.pauseAll();
      if (this.ctx && this.ctx.state === 'running') void this.ctx.suspend().catch(() => {});
      return;
    }
    if (this.ctx && this.ctx.state === 'suspended') void this.ctx.resume().catch(() => {});
    for (const el of this.bgPaused) el.play().catch(() => {});
    this.bgPaused = [];
  }

  /** A music element started while hidden: hold it until the app comes back. */
  holdForForeground(el: HTMLAudioElement): void {
    if (!this.inBackground) return;
    el.pause();
    if (!this.bgPaused.includes(el)) this.bgPaused.push(el);
  }

  get musicInput(): AudioNode | null {
    return this.ctx ? this.musicLP : null;
  }

  setVolumes(v: { master: number; music: number; sfx: number; ui: number }): void {
    this.volumes = v;
    this.applyVolumes();
  }

  private applyVolumes(): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this.volumes.master, t, 0.05);
    this.sfxBus.gain.setTargetAtTime(this.volumes.sfx, t, 0.05);
    this.uiBus.gain.setTargetAtTime(this.volumes.ui, t, 0.05);
    this.musicBus.gain.setTargetAtTime(this.volumes.music * 0.8, t, 0.05);
  }

  has(cat: string): boolean {
    return (this.manifest.sfx[cat]?.length ?? 0) > 0;
  }

  preload(cats: string[]): void {
    for (const c of cats) for (const e of this.manifest.sfx[c] ?? []) void this.buffer(e.file);
  }

  preloadAll(): void {
    this.preload(Object.keys(this.manifest.sfx));
  }

  private buffer(file: string): Promise<AudioBuffer | null> {
    let p = this.buffers.get(file);
    if (!p) {
      p = this.load(file);
      this.buffers.set(file, p);
    }
    return p;
  }

  private async load(file: string): Promise<AudioBuffer | null> {
    if (!this.ctx) return null;
    try {
      const res = await fetch(BASE + file);
      if (!res.ok) return null;
      const data = await res.arrayBuffer();
      try {
        return await this.ctx.decodeAudioData(data.slice(0));
      } catch {
        return await this.decodeVorbis(new Uint8Array(data));
      }
    } catch (err) {
      console.warn('[audio] failed', file, err);
      return null;
    }
  }

  /** Pure-JS/WASM fallback when the webview cannot decode Ogg Vorbis itself. */
  private async decodeVorbis(bytes: Uint8Array): Promise<AudioBuffer | null> {
    if (!this.ctx) return null;
    try {
      if (!this.vorbisDecoder) {
        this.vorbisDecoder = import('@wasm-audio-decoders/ogg-vorbis').then(async (m: any) => {
          const d = new m.OggVorbisDecoder();
          await d.ready;
          return d;
        });
      }
      const dec = await this.vorbisDecoder;
      await dec.reset();
      const out = await dec.decodeFile(bytes);
      const chans: Float32Array[] = out.channelData;
      if (!chans?.length || !out.samplesDecoded) return null;
      const buf = this.ctx.createBuffer(chans.length, out.samplesDecoded, out.sampleRate);
      chans.forEach((c, i) => buf.copyToChannel(c as Float32Array<ArrayBuffer>, i));
      return buf;
    } catch (err) {
      console.warn('[audio] vorbis fallback failed', err);
      return null;
    }
  }

  /** The length of each recording of a sound (ms), for pictures that must end with it. */
  lengths(cat: string): number[] {
    return (this.manifest.sfx[cat] ?? []).map((e) => e.durationMs ?? 0);
  }

  /** Play a random variant of a category. Falls back to a synthesized sound. */
  play(cat: string, opts: PlayOpts = {}): void {
    if (!this.ctx) return;
    const list = this.manifest.sfx[cat];
    if (!list?.length) {
      this.synth(cat, opts);
      return;
    }
    let idx = opts.variant ?? Math.floor(Math.random() * list.length);
    if (opts.variant === undefined && list.length > 1 && idx === this.lastPick.get(cat)) idx = (idx + 1) % list.length;
    this.lastPick.set(cat, idx);
    const entry = list[idx];
    const asked = this.ctx.currentTime;
    const when = asked + (opts.delay ?? 0) / 1000;
    void this.buffer(entry.file).then((buf) => {
      if (!buf || !this.ctx) {
        this.synth(cat, opts);
        return;
      }
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      const jitter = opts.jitter ?? 0.04;
      const rate = (opts.rate ?? 1) * (1 + (Math.random() * 2 - 1) * jitter);
      src.playbackRate.value = rate;
      const g = this.ctx.createGain();
      const level = (opts.gain ?? 1) * (entry.gain ?? 1);
      g.gain.value = level;
      let node: AudioNode = src.connect(g);
      if (opts.pan) {
        const p = this.ctx.createStereoPanner();
        p.pan.value = Math.max(-1, Math.min(1, opts.pan));
        node = node.connect(p);
      }
      node.connect(this.busNode(opts.bus ?? 'sfx'));
      // Lined up by its hit: the loading time (usually none) comes off the wait.
      const now = this.ctx.currentTime;
      const plan = startPlan(this.hitOf(buf, cat), rate, opts.hitIn === undefined ? undefined : Math.max(0, opts.hitIn - (now - asked) * 1000), RUN_UP[cat]);
      const at = Math.max(when, now) + plan.delay / 1000;
      if (plan.offset > 0) {
        // Entered in the middle: a short ramp, or the cut is heard as a click.
        g.gain.setValueAtTime(0, at);
        g.gain.linearRampToValueAtTime(level, at + Math.min(0.03, Math.max(0.004, ((opts.hitIn ?? RUN_UP[cat] ?? 0) / 1000) * 0.4)));
      }
      src.start(at, plan.offset / 1000);
    });
  }

  private hitOf(buf: AudioBuffer, cat: string): number {
    let hit = this.hits.get(buf);
    if (hit === undefined) {
      hit = hitTime(buf.getChannelData(0), buf.sampleRate, hitLevel(cat));
      this.hits.set(buf, hit);
    }
    return hit;
  }

  /** Repeats the first sound of a category without a gap, faded in, until `stop()`. */
  loop(cat: string, gain = 1, fadeMs = 1200): LoopHandle {
    const entry = this.manifest.sfx[cat]?.[0];
    let src: AudioBufferSourceNode | null = null;
    let g: GainNode | null = null;
    let level = gain;
    let stopped = false;
    const ramp = (to: number, ms: number) => {
      if (!g || !this.ctx) return;
      const t = this.ctx.currentTime;
      g.gain.cancelScheduledValues(t);
      g.gain.setValueAtTime(g.gain.value, t);
      g.gain.linearRampToValueAtTime(to * (entry?.gain ?? 1), t + Math.max(0.01, ms / 1000));
    };
    if (entry && this.ctx) {
      void this.buffer(entry.file).then((buf) => {
        if (!buf || !this.ctx || stopped) return;
        src = this.ctx.createBufferSource();
        src.buffer = buf;
        src.loop = true;
        g = this.ctx.createGain();
        g.gain.value = 0;
        src.connect(g).connect(this.sfxBus);
        src.start();
        ramp(level, fadeMs);
      });
    }
    return {
      level: (to, ms = 600) => {
        level = to;
        ramp(to, ms);
      },
      stop: (ms = 400) => {
        if (stopped) return;
        stopped = true;
        ramp(0, ms);
        const s = src;
        window.setTimeout(() => {
          try {
            s?.stop();
          } catch {
            /* never started */
          }
        }, ms + 60);
      },
    };
  }

  private busNode(bus: Bus): AudioNode {
    return bus === 'ui' ? this.uiBus : this.sfxBus;
  }

  ui(cat: 'ui-click' | 'ui-hover' | 'ui-toggle' | 'ui-open' | 'ui-close' | 'ui-confirm'): void {
    this.play(cat, { bus: 'ui', jitter: 0.02 });
  }

  // ---------------- music bus manipulations ----------------

  duck(amount: number, ms: number): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.musicDuck.gain.cancelScheduledValues(t);
    this.musicDuck.gain.setValueAtTime(this.musicDuck.gain.value, t);
    this.musicDuck.gain.linearRampToValueAtTime(Math.max(0, 1 - amount), t + ms / 1000);
  }

  unduck(ms: number): void {
    this.duck(0, ms);
  }

  lowpass(hz: number, ms: number): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const f = this.musicLP.frequency;
    f.cancelScheduledValues(t);
    f.setValueAtTime(Math.max(40, f.value), t);
    f.exponentialRampToValueAtTime(Math.max(40, hz), t + Math.max(0.01, ms / 1000));
  }

  openFilter(ms: number): void {
    this.lowpass(20000, ms);
  }

  // ---------------- synthesized fallbacks ----------------

  private noise(): AudioBuffer {
    if (!this.noiseBuf && this.ctx) {
      const len = this.ctx.sampleRate * 2;
      const b = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = b.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.noiseBuf = b;
    }
    return this.noiseBuf!;
  }

  private env(g: GainNode, t: number, a: number, peak: number, d: number): void {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  }

  synth(cat: string, opts: PlayOpts = {}): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime + (opts.delay ?? 0) / 1000;
    const out = ctx.createGain();
    out.gain.value = opts.gain ?? 1;
    out.connect(this.busNode(opts.bus ?? 'sfx'));
    const osc = (type: OscillatorType, f0: number, f1: number, dur: number, peak: number, a = 0.005) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = type;
      o.frequency.setValueAtTime(f0, t);
      o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
      this.env(g, t, a, peak, dur);
      o.connect(g).connect(out);
      o.start(t);
      o.stop(t + a + dur + 0.05);
    };
    const noise = (dur: number, peak: number, type: BiquadFilterType, f0: number, f1: number, a = 0.005, q = 1) => {
      const s = ctx.createBufferSource();
      s.buffer = this.noise();
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.Q.value = q;
      f.frequency.setValueAtTime(f0, t);
      f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + a + dur);
      const g = ctx.createGain();
      this.env(g, t, a, peak, dur);
      s.connect(f).connect(g).connect(out);
      s.start(t, Math.random());
      s.stop(t + a + dur + 0.05);
    };
    switch (cat) {
      case 'move':
      case 'select':
        noise(0.06, 0.7, 'bandpass', 1800, 900, 0.002, 2);
        osc('sine', 320, 180, 0.07, 0.35);
        break;
      case 'capture':
        noise(0.09, 0.9, 'bandpass', 1400, 600, 0.002, 1.5);
        osc('triangle', 220, 90, 0.12, 0.5);
        break;
      case 'boom':
      case 'bass-drop':
        osc('sine', 110, 32, 1.1, 1.0, 0.004);
        osc('triangle', 70, 30, 0.5, 0.4, 0.004);
        break;
      case 'impact':
      case 'slam':
      case 'punch':
        osc('sine', 150, 40, 0.5, 0.9, 0.002);
        noise(0.25, 0.8, 'lowpass', 3000, 200, 0.001);
        break;
      case 'whoosh':
      case 'swoosh':
      case 'fire':
        noise(cat === 'swoosh' ? 0.22 : 0.45, 0.5, 'bandpass', 400, 3200, cat === 'swoosh' ? 0.08 : 0.2, 3);
        break;
      case 'riser':
        noise(2.2, 0.35, 'bandpass', 300, 6000, 2.0, 4);
        osc('sawtooth', 110, 880, 2.2, 0.06, 2.0);
        break;
      case 'reverse':
        noise(0.9, 0.5, 'highpass', 6000, 2000, 0.85, 0.7);
        break;
      case 'heartbeat':
        osc('sine', 70, 45, 0.16, 0.9, 0.004);
        setTimeout(() => this.synth('heartbeat-2', opts), 180);
        break;
      case 'heartbeat-2':
        osc('sine', 60, 40, 0.2, 0.7, 0.004);
        break;
      case 'tick':
      case 'tick-tock':
        osc('square', 2200, 1800, 0.02, 0.15, 0.001);
        break;
      case 'sparkle':
      case 'chime':
        for (let i = 0; i < 5; i++) {
          const o = ctx.createOscillator();
          const g = ctx.createGain();
          const st = t + i * 0.05;
          o.type = 'sine';
          o.frequency.value = 1200 + i * 330;
          g.gain.setValueAtTime(0.0001, st);
          g.gain.exponentialRampToValueAtTime(0.18, st + 0.01);
          g.gain.exponentialRampToValueAtTime(0.0001, st + 0.6);
          o.connect(g).connect(out);
          o.start(st);
          o.stop(st + 0.7);
        }
        break;
      case 'glitch':
      case 'zap':
        for (let i = 0; i < 6; i++) {
          const o = ctx.createOscillator();
          const g = ctx.createGain();
          const st = t + i * 0.03;
          o.type = 'square';
          o.frequency.value = 200 + Math.random() * 2000;
          g.gain.setValueAtTime(0.12, st);
          g.gain.setValueAtTime(0.0001, st + 0.025);
          o.connect(g).connect(out);
          o.start(st);
          o.stop(st + 0.03);
        }
        break;
      case 'braam':
        osc('sawtooth', 55, 52, 2.2, 0.35, 0.05);
        osc('sawtooth', 82.5, 80, 2.2, 0.25, 0.05);
        osc('sine', 41, 40, 2.2, 0.5, 0.05);
        break;
      // ---- Edit kit: designed for the set pieces (all synthesized, no samples) ----
      case 'sub-drop':
        osc('sine', 92, 27, 1.5, 1.0, 0.003);
        osc('sine', 46, 24, 1.2, 0.45, 0.003);
        noise(0.02, 0.5, 'lowpass', 1800, 300, 0.001);
        break;
      case 'kick':
        osc('sine', 160, 42, 0.28, 0.95, 0.002);
        noise(0.015, 0.45, 'highpass', 3000, 1500, 0.001);
        break;
      case 'slash':
        noise(0.2, 0.95, 'bandpass', 7000, 1100, 0.004, 4);
        osc('triangle', 2500, 2250, 0.45, 0.09, 0.003);
        osc('sine', 3720, 3600, 0.35, 0.05, 0.003);
        break;
      case 'shing':
        noise(0.45, 0.4, 'highpass', 3500, 9000, 0.06, 1.2);
        osc('sine', 2900, 2880, 0.9, 0.07, 0.02);
        osc('sine', 4350, 4300, 0.8, 0.05, 0.02);
        osc('sine', 6120, 6100, 0.6, 0.03, 0.02);
        break;
      case 'whip':
        noise(0.16, 0.8, 'bandpass', 700, 5200, 0.1, 2.2);
        noise(0.012, 0.6, 'highpass', 4000, 3000, 0.11);
        break;
      case 'charge':
        osc('sawtooth', 110, 960, 1.05, 0.11, 0.95);
        osc('sine', 55, 220, 1.05, 0.3, 0.95);
        noise(1.05, 0.3, 'bandpass', 400, 4200, 0.95, 3);
        break;
      case 'stamp':
        osc('square', 190, 85, 0.09, 0.25, 0.001);
        noise(0.13, 0.75, 'lowpass', 2200, 260, 0.001);
        break;
      case 'anvil':
        for (const [f, pk] of [[520, 0.22], [1213, 0.16], [1747, 0.12], [2634, 0.09], [3911, 0.05]] as const) osc('sine', f, f * 0.995, 1.3, pk, 0.001);
        noise(0.03, 0.7, 'highpass', 2500, 1800, 0.001);
        break;
      case 'stomp':
        osc('sine', 95, 38, 0.45, 0.95, 0.002);
        noise(0.32, 0.6, 'lowpass', 900, 90, 0.002);
        break;
      case 'implode':
        noise(0.85, 0.55, 'lowpass', 180, 5000, 0.8, 1.2);
        osc('sine', 36, 140, 0.85, 0.5, 0.8);
        break;
      case 'wind':
        noise(2.1, 0.32, 'bandpass', 380, 720, 0.7, 0.8);
        noise(1.6, 0.18, 'bandpass', 900, 500, 0.5, 1.5);
        break;
      case 'lock':
        osc('sine', 1800, 1800, 0.07, 0.25, 0.002);
        setTimeout(() => this.synth('lock-2', opts), 90);
        break;
      case 'lock-2':
        osc('sine', 2400, 2400, 0.1, 0.25, 0.002);
        break;
      case 'glass-crack':
        for (let i = 0; i < 7; i++) {
          const st = t + Math.random() * 0.18;
          const s = ctx.createBufferSource();
          s.buffer = this.noise();
          const f = ctx.createBiquadFilter();
          f.type = 'highpass';
          f.frequency.value = 3000 + Math.random() * 4000;
          const g = ctx.createGain();
          g.gain.setValueAtTime(0.0001, st);
          g.gain.exponentialRampToValueAtTime(0.5, st + 0.002);
          g.gain.exponentialRampToValueAtTime(0.0001, st + 0.03);
          s.connect(f).connect(g).connect(out);
          s.start(st, Math.random());
          s.stop(st + 0.05);
        }
        break;
      case 'laser':
        osc('sawtooth', 1900, 180, 0.55, 0.16, 0.003);
        osc('sine', 950, 60, 0.6, 0.35, 0.003);
        noise(0.5, 0.25, 'bandpass', 3000, 600, 0.01, 2);
        break;
      case 'beep':
        osc('sine', 1000, 1000, 0.12, 0.28, 0.003);
        break;
      case 'flatline': {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = 'sine';
        o.frequency.value = 1000;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.22, t + 0.01);
        g.gain.setValueAtTime(0.22, t + 2.0);
        g.gain.linearRampToValueAtTime(0.0001, t + 2.4);
        o.connect(g).connect(out);
        o.start(t);
        o.stop(t + 2.5);
        break;
      }
      case 'rewind':
        for (let i = 0; i < 4; i++) {
          const o = ctx.createOscillator();
          const g = ctx.createGain();
          const st = t + i * 0.14;
          o.type = 'sawtooth';
          o.frequency.setValueAtTime(260, st);
          o.frequency.exponentialRampToValueAtTime(2200, st + 0.13);
          g.gain.setValueAtTime(0.07, st);
          g.gain.exponentialRampToValueAtTime(0.0001, st + 0.14);
          o.connect(g).connect(out);
          o.start(st);
          o.stop(st + 0.15);
        }
        noise(0.6, 0.2, 'bandpass', 2000, 6000, 0.05, 1);
        break;
      case 'bell':
        for (const [f, pk, d] of [[660, 0.2, 2.6], [1333, 0.12, 2.0], [1961, 0.08, 1.6], [2650, 0.05, 1.2]] as const) osc('sine', f, f, d, pk, 0.002);
        break;
      case 'cowbell': {
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 820;
        bp.Q.value = 1.4;
        const g = ctx.createGain();
        this.env(g, t, 0.002, 0.3, 0.36);
        bp.connect(g).connect(out);
        for (const f of [545, 815]) {
          const o = ctx.createOscillator();
          o.type = 'square';
          o.frequency.value = f;
          o.connect(bp);
          o.start(t);
          o.stop(t + 0.42);
        }
        break;
      }
      case 'shimmer':
        for (let i = 0; i < 7; i++) osc('sine', 2400 + i * 410, 2600 + i * 410, 0.7, 0.05, 0.03 + i * 0.02);
        break;
      // ---- New Year season (synthesized) ----
      case 'jingle': {
        // Sleigh bells: a few shakes, each a cluster of small detuned bells over a metallic hiss.
        const shakes = 4;
        for (let k = 0; k < shakes; k++) {
          const st = t + k * 0.11 + Math.random() * 0.02;
          for (let i = 0; i < 5; i++) {
            const f = 2800 + Math.random() * 2600;
            const o = ctx.createOscillator();
            const g = ctx.createGain();
            o.type = 'sine';
            o.frequency.setValueAtTime(f, st);
            this.env(g, st + i * 0.008, 0.002, 0.05 * (1 - k * 0.12), 0.22 + Math.random() * 0.12);
            o.connect(g).connect(out);
            o.start(st);
            o.stop(st + 0.5);
          }
          const s = ctx.createBufferSource();
          s.buffer = this.noise();
          const f = ctx.createBiquadFilter();
          f.type = 'highpass';
          f.frequency.value = 6500;
          const g = ctx.createGain();
          this.env(g, st, 0.003, 0.09 * (1 - k * 0.12), 0.12);
          s.connect(f).connect(g).connect(out);
          s.start(st, Math.random());
          s.stop(st + 0.2);
        }
        break;
      }
      case 'firework': {
        // Launch whistle, then a dull pop and a crackle of falling sparks.
        osc('sine', 900, 2400, 0.55, 0.05, 0.02);
        const pop = t + 0.6;
        const s = ctx.createBufferSource();
        s.buffer = this.noise();
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(1800, pop);
        lp.frequency.exponentialRampToValueAtTime(120, pop + 0.7);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.setValueAtTime(0.0001, pop);
        g.gain.exponentialRampToValueAtTime(0.7, pop + 0.004);
        g.gain.exponentialRampToValueAtTime(0.0001, pop + 0.8);
        s.connect(lp).connect(g).connect(out);
        s.start(t, Math.random());
        s.stop(pop + 0.9);
        for (let i = 0; i < 26; i++) {
          const ct = pop + 0.12 + Math.random() * 0.9;
          const c = ctx.createBufferSource();
          c.buffer = this.noise();
          const bp = ctx.createBiquadFilter();
          bp.type = 'bandpass';
          bp.frequency.value = 2500 + Math.random() * 4000;
          bp.Q.value = 3;
          const cg = ctx.createGain();
          this.env(cg, ct, 0.001, 0.12 + Math.random() * 0.1, 0.03);
          c.connect(bp).connect(cg).connect(out);
          c.start(ct, Math.random());
          c.stop(ct + 0.06);
        }
        break;
      }
      case 'pop':
        // A cork, a gift lid.
        osc('sine', 520, 140, 0.09, 0.35, 0.001);
        noise(0.05, 0.25, 'bandpass', 1800, 600, 0.001, 2);
        break;
      case 'crunch':
        // Boots in fresh snow: a short band of grainy noise.
        noise(0.16, 0.22, 'bandpass', 900, 2600, 0.01, 0.8);
        noise(0.09, 0.12, 'highpass', 4000, 3000, 0.005, 0.7);
        break;
      case 'frost':
        // Ice spreading: a rising glassy hiss with a few crackles.
        noise(0.9, 0.12, 'highpass', 3000, 9000, 0.3, 1);
        for (let i = 0; i < 9; i++) osc('sine', 3500 + Math.random() * 3000, 2000, 0.08, 0.04, 0.001 + i * 0.09);
        break;
      default:
        noise(0.08, 0.4, 'bandpass', 1200, 800, 0.002, 1.5);
    }
  }
}

/** Two-deck streamed music player with crossfades and tape-stop. */
export class MusicPlayer {
  private decks: { el: HTMLAudioElement; gain: GainNode | null; src: MediaElementAudioSourceNode | null; entry: MusicEntry | null }[] = [];
  private active = 0;
  current: MusicEntry | null = null;
  mood: Mood | null = null;
  private lastSwitch = 0;
  private recent: string[] = [];
  enabled = true;
  private tapeTimer: number | null = null;

  constructor(private engine: AudioEngine) {}

  private ensureDecks(): void {
    if (this.decks.length || !this.engine.ctx) return;
    for (let i = 0; i < 2; i++) {
      const el = new Audio();
      el.preload = 'auto';
      el.crossOrigin = 'anonymous';
      (el as any).preservesPitch = false;
      (el as any).webkitPreservesPitch = false;
      let gain: GainNode | null = null;
      let src: MediaElementAudioSourceNode | null = null;
      try {
        src = this.engine.ctx.createMediaElementSource(el);
        gain = this.engine.ctx.createGain();
        gain.gain.value = 0;
        src.connect(gain).connect(this.engine.musicInput!);
      } catch (err) {
        console.warn('[music] media element routing failed, using element volume', err);
        el.volume = 0;
      }
      this.decks.push({ el, gain, src, entry: null });
    }
  }

  /** The season in effect (set by the app); seasonal tracks play only then. */
  season: string | null = null;
  private world: string | null = null;

  /** Into a world with its own music (null: back out). What was playing stops. */
  setWorld(world: string | null, fadeMs = 600): void {
    if (world === this.world) return;
    this.world = world;
    this.stop(fadeMs);
  }

  private tracksFor(mood: Mood): MusicEntry[] {
    if (this.world) return this.engine.manifest.music.filter((m) => m.world === this.world && m.mood === mood);
    const all = this.engine.manifest.music.filter((m) => !m.world && (!m.season || m.season === this.season));
    // In season, its own tracks take a mood they suit most of the time (always on the title screen's calm).
    const seasonal = this.season ? all.filter((m) => m.season === this.season && m.mood === mood) : [];
    if (seasonal.length && (mood === 'calm' || Math.random() < 0.6)) return seasonal;
    let list = all.filter((m) => m.mood === mood && !m.season);
    if (!list.length) {
      const fallback: Record<Mood, Mood[]> = {
        calm: ['tense', 'epic'],
        tense: ['calm', 'intense'],
        intense: ['epic', 'tense'],
        epic: ['intense', 'tense'],
        victory: ['epic', 'intense'],
      };
      for (const f of fallback[mood]) {
        list = all.filter((m) => m.mood === f && !m.season);
        if (list.length) break;
      }
    }
    return list;
  }

  /** Switch to a mood (crossfade). Ignored if already playing that mood unless forced. */
  play(mood: Mood, opts: { fadeMs?: number; force?: boolean; minHoldMs?: number } = {}): void {
    if (!this.enabled || !this.engine.ctx) return;
    this.ensureDecks();
    const now = performance.now();
    if (!opts.force && this.mood === mood && this.current) return;
    if (!opts.force && this.current && now - this.lastSwitch < (opts.minHoldMs ?? 0)) return;
    const list = this.tracksFor(mood);
    if (!list.length) return;
    const fresh = list.filter((t) => !this.recent.includes(t.id));
    const pool = fresh.length ? fresh : list;
    const entry = pool[Math.floor(Math.random() * pool.length)];
    this.recent = [entry.id, ...this.recent].slice(0, Math.max(1, Math.floor(this.engine.manifest.music.length / 2)));
    this.mood = mood;
    this.lastSwitch = now;
    this.crossfadeTo(entry, opts.fadeMs ?? 2500);
  }

  private blobUrls = new Map<string, Promise<string>>();
  private switchToken = 0;

  /**
   * WebKitGTK cannot stream <audio> from the app's custom URL scheme, so the
   * compressed track is fetched once and played from a blob: URL.
   */
  private srcFor(entry: MusicEntry): Promise<string> {
    const url = (import.meta.env.BASE_URL || './') + 'assets/' + entry.file;
    let p = this.blobUrls.get(entry.file);
    if (!p) {
      p = fetch(url)
        .then((r) => {
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          return r.blob();
        })
        .then((b) => URL.createObjectURL(new Blob([b], { type: 'audio/ogg' })))
        .catch((err) => {
          console.warn('[music] blob fetch failed, streaming directly', err);
          return url;
        });
      this.blobUrls.set(entry.file, p);
    }
    return p;
  }

  private crossfadeTo(entry: MusicEntry, fadeMs: number): void {
    const token = ++this.switchToken;
    this.current = entry;
    void this.srcFor(entry).then((src) => {
      if (token !== this.switchToken || !this.enabled) return;
      this.startDeck(entry, src, fadeMs);
    });
  }

  private startDeck(entry: MusicEntry, src: string, fadeMs: number): void {
    const ctx = this.engine.ctx!;
    const out = this.decks[this.active];
    const inc = this.decks[1 - this.active];
    this.active = 1 - this.active;
    inc.entry = entry;
    inc.el.src = src;
    inc.el.loop = entry.loop !== false;
    inc.el.playbackRate = 1;
    inc.el.currentTime = 0;
    const p = inc.el.play();
    if (p) p.catch((err) => console.warn('[music] play failed', err));
    this.engine.holdForForeground(inc.el);
    const t = ctx.currentTime;
    const f = fadeMs / 1000;
    if (inc.gain) {
      inc.gain.gain.cancelScheduledValues(t);
      inc.gain.gain.setValueAtTime(0.0001, t);
      inc.gain.gain.linearRampToValueAtTime(1, t + f);
    } else {
      this.fadeElement(inc.el, 1, fadeMs);
    }
    if (out.entry) {
      if (out.gain) {
        out.gain.gain.cancelScheduledValues(t);
        out.gain.gain.setValueAtTime(out.gain.gain.value, t);
        out.gain.gain.linearRampToValueAtTime(0.0001, t + f);
      } else {
        this.fadeElement(out.el, 0, fadeMs);
      }
      const el = out.el;
      window.setTimeout(() => {
        if (this.decks[this.active].el !== el) el.pause();
      }, fadeMs + 100);
    }
  }

  private fadeElement(el: HTMLAudioElement, to: number, ms: number): void {
    const from = el.volume;
    const start = performance.now();
    const step = () => {
      const k = Math.min(1, (performance.now() - start) / ms);
      el.volume = Math.max(0, Math.min(1, from + (to - from) * k));
      if (k < 1) requestAnimationFrame(step);
    };
    step();
  }

  /** The actively playing deck supplies the timing grid for cinematic cuts. */
  beatPosition() {
    const deck = this.decks[this.active];
    if (!deck?.entry?.bpm || deck.el.paused || this.tapeTimer) return;
    return { bpm: deck.entry.bpm, positionMs: deck.el.currentTime * 1000 };
  }

  /** Vinyl/tape stop: pitch+speed dive, then silence. */
  tapeStop(ms = 700): void {
    const deck = this.decks[this.active];
    if (!deck?.entry) return;
    const el = deck.el;
    const start = performance.now();
    if (this.tapeTimer) cancelAnimationFrame(this.tapeTimer);
    const step = () => {
      const k = Math.min(1, (performance.now() - start) / ms);
      try {
        el.playbackRate = Math.max(0.07, 1 - k * k * 0.93);
      } catch {
        /* some engines clamp */
      }
      if (k < 1) this.tapeTimer = requestAnimationFrame(step);
      else {
        el.pause();
        this.tapeTimer = null;
      }
    };
    step();
  }

  /** Resume after a tape stop (optionally from a new mood). */
  resume(fadeMs = 600): void {
    const deck = this.decks[this.active];
    if (!deck?.entry) return;
    deck.el.playbackRate = 1;
    const p = deck.el.play();
    if (p) p.catch(() => {});
    this.engine.holdForForeground(deck.el);
    if (deck.gain && this.engine.ctx) {
      const t = this.engine.ctx.currentTime;
      deck.gain.gain.cancelScheduledValues(t);
      deck.gain.gain.setValueAtTime(0.0001, t);
      deck.gain.gain.linearRampToValueAtTime(1, t + fadeMs / 1000);
    }
  }

  stop(fadeMs = 1200): void {
    this.switchToken++;
    const ctx = this.engine.ctx;
    for (const d of this.decks) {
      if (!d.entry) continue;
      if (d.gain && ctx) {
        const t = ctx.currentTime;
        d.gain.gain.cancelScheduledValues(t);
        d.gain.gain.setValueAtTime(d.gain.gain.value, t);
        d.gain.gain.linearRampToValueAtTime(0.0001, t + fadeMs / 1000);
      } else this.fadeElement(d.el, 0, fadeMs);
      const el = d.el;
      // Unless the next track has started on it by then.
      window.setTimeout(() => !d.entry && el.pause(), fadeMs + 80);
      d.entry = null;
    }
    this.current = null;
    this.mood = null;
  }

  /** Pauses every playing deck; returns the elements that were playing. */
  pauseAll(): HTMLAudioElement[] {
    const out: HTMLAudioElement[] = [];
    for (const d of this.decks) {
      if (!d.el.paused) {
        d.el.pause();
        out.push(d.el);
      }
    }
    return out;
  }

  setEnabled(on: boolean): void {
    this.enabled = on;
    if (!on) this.stop(600);
  }
}

export const audio = new AudioEngine();
