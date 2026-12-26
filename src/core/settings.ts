import { loadJSON, saveJSONSoon } from './storage.ts';

import type { EngineId } from '../analysis/engines.ts';

export type Lang = 'tr' | 'en';
export type FxPreset = 'clean' | 'cinematic' | 'chaos' | 'custom';
export type Quality = 'auto' | 'low' | 'medium' | 'high';
export type VerdictMode = 'live' | 'end' | 'off';
export type FaceToFace = 'auto' | 'on' | 'off';
export type JudgeLevel = 'light' | 'balanced' | 'strong' | 'deep';
export type Opponent = 'human' | 'ai' | 'gpt' | 'evil';

export interface FxToggles {
  camera: boolean;
  shake: boolean;
  flashes: boolean;
  glitch: boolean;
  particles: boolean;
  captions: boolean;
  slowmo: boolean;
  colorGrade: boolean;
  letterbox: boolean;
  lights: boolean;
}

export interface Settings {
  v: 2;
  lang: Lang;
  captionLang: 'tr' | 'en' | 'mix';
  fxPreset: FxPreset;
  /** 0..1: how strong each effect is (zoom depth, shake, flash alpha, particle count). */
  fxIntensity: number;
  /** 0..1: how often cinematic sequences fire (shifts the drama threshold). */
  fxFrequency: number;
  fx: FxToggles;
  /** Caps flashes and removes strobing. */
  photosensitiveSafe: boolean;
  masterVolume: number;
  musicVolume: number;
  sfxVolume: number;
  uiVolume: number;
  showEvalBar: boolean;
  verdicts: VerdictMode;
  /** Do not charge the clock while a long cinematic plays. */
  pauseClockDuringFx: boolean;
  boardTheme: string;
  pieceSet: string;
  coordinates: boolean;
  legalDots: boolean;
  autoQueen: boolean;
  /** Queue a move while the computer thinks (played at once when the turn comes). */
  premove: boolean;
  quality: Quality;
  names: { w: string; b: string };
  lastTimeControl: string;
  /** Remembered window state (restored at launch). */
  fullscreen: boolean;
  /**
   * Two players across a table on one device: the pieces, captions and
   * cinematics turn to face whoever is to move. 'auto' = on for Android.
   */
  faceToFace: FaceToFace;
  /** Search budget of the move judge that drives effects and captions. */
  judge: JudgeLevel;
  /** Last opponent picked in the new-game composer. */
  opponent: Opponent;
  /** Evil Gotham may jump out of the dark (sudden pictures and sounds). */
  evilScares: boolean;
  /** Stockfish level 1-8 when playing the computer. */
  aiLevel: number;
  /** Stockfish model the computer opponent plays with. */
  engineOpponent: EngineId;
  /** Stockfish model behind the move judge, the eval bar and the analysis board. */
  engineAnalysis: EngineId;
  /** Opponent search depth; 0 = the level's own depth. */
  botDepth: number;
  /** The human's color against the computer. */
  aiSide: 'w' | 'b' | 'random';
  /** Last championship position picked. */
  lastChampion: string;
  /** Clock for championship positions ('untimed' or an id like '5+3'). */
  champTc: string;
  /** Desktop apps: download and install new releases in the background. */
  autoUpdate: boolean;
  /** Seasonal theme (New Year, December to early January): on by itself, or turned off. */
  holiday: 'auto' | 'off';
  /**
   * The holiday piece set was put on automatically for this season (the year
   * of its December); `prev` is the set to go back to when the season ends.
   */
  holidayPieces: { season: string; prev: string } | null;
  /** Lichess: the last invite (friend's username, clock id, color, rated) and the last seek. */
  lichessFriend: string;
  lichessTc: string;
  lichessColor: 'random' | 'white' | 'black';
  lichessRated: boolean;
  lichessSeekTc: string;
  lichessSeekRated: boolean;
  /** Lichess TV without any animation: the pieces just move, as on Lichess. */
  lichessTvPlain: boolean;
}

export const PRESETS: Record<Exclude<FxPreset, 'custom'>, Pick<Settings, 'fxIntensity' | 'fxFrequency' | 'fx'>> = {
  clean: {
    fxIntensity: 0.3,
    fxFrequency: 0.25,
    fx: {
      camera: true,
      shake: false,
      flashes: false,
      glitch: false,
      particles: true,
      captions: true,
      slowmo: false,
      colorGrade: false,
      letterbox: false,
      lights: true,
    },
  },
  cinematic: {
    fxIntensity: 0.72,
    fxFrequency: 0.62,
    fx: {
      camera: true,
      shake: true,
      flashes: true,
      glitch: true,
      particles: true,
      captions: true,
      slowmo: true,
      colorGrade: true,
      letterbox: true,
      lights: true,
    },
  },
  chaos: {
    fxIntensity: 1,
    fxFrequency: 1,
    fx: {
      camera: true,
      shake: true,
      flashes: true,
      glitch: true,
      particles: true,
      captions: true,
      slowmo: true,
      colorGrade: true,
      letterbox: true,
      lights: true,
    },
  },
};

export function defaultSettings(): Settings {
  return {
    v: 2,
    lang: 'tr',
    captionLang: 'en',
    fxPreset: 'cinematic',
    ...structuredClone(PRESETS.cinematic),
    photosensitiveSafe: false,
    masterVolume: 0.9,
    musicVolume: 0.55,
    sfxVolume: 0.9,
    uiVolume: 0.6,
    showEvalBar: true,
    verdicts: 'live',
    pauseClockDuringFx: true,
    boardTheme: 'walnut',
    pieceSet: 'cburnett',
    coordinates: true,
    legalDots: true,
    autoQueen: false,
    premove: true,
    quality: 'auto',
    names: { w: '', b: '' },
    lastTimeControl: '5+3',
    fullscreen: false,
    faceToFace: 'auto',
    judge: 'balanced',
    opponent: 'human',
    evilScares: true,
    aiLevel: 3,
    engineOpponent: 'sf19-lite',
    engineAnalysis: 'sf19-lite',
    botDepth: 0,
    aiSide: 'w',
    lastChampion: '',
    champTc: 'untimed',
    autoUpdate: true,
    holiday: 'auto',
    holidayPieces: null,
    lichessFriend: '',
    lichessTc: '5+3',
    lichessColor: 'random',
    lichessRated: false,
    lichessSeekTc: '10+0',
    lichessSeekRated: false,
    lichessTvPlain: false,
  };
}

type Listener = (s: Settings, changed: (keyof Settings)[]) => void;

class SettingsStore {
  value: Settings = defaultSettings();
  private listeners = new Set<Listener>();

  async load(): Promise<Settings> {
    const saved = await loadJSON<Partial<Settings>>('settings');
    if (saved && typeof saved === 'object') {
      const def = defaultSettings();
      this.value = {
        ...def,
        ...saved,
        fx: { ...def.fx, ...(saved.fx ?? {}) },
        names: { ...def.names, ...(saved.names ?? {}) },
        v: 2,
      };
      // v2: cinematic captions are English-first.
      if ((saved.v ?? 1) < 2) this.value.captionLang = 'en';
    }
    return this.value;
  }

  get(): Settings {
    return this.value;
  }

  update(patch: Partial<Settings>): void {
    const changed = Object.keys(patch) as (keyof Settings)[];
    this.value = { ...this.value, ...patch };
    saveJSONSoon('settings', this.value, 250);
    for (const l of this.listeners) l(this.value, changed);
  }

  applyPreset(preset: FxPreset): void {
    if (preset === 'custom') {
      this.update({ fxPreset: 'custom' });
      return;
    }
    this.update({ fxPreset: preset, ...structuredClone(PRESETS[preset]) });
  }

  onChange(l: Listener): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }
}

export const settings = new SettingsStore();
