/**
 * Flourishes: short (about one second) edits for mid-sized moments, built
 * from interchangeable parts the way editors stack effects:
 *
 *   camera move × light × color grade × transition × word × caption style × sound kit
 *
 * Every slot is picked through the novelty memory, so consecutive moves
 * never reuse the same part, and the combinations number in the hundreds of
 * thousands.
 */
import { E, pick, rand } from '../tween.ts';
import { C } from '../palette.ts';
import type { CaptionStyle, GradeName } from '../kit.ts';
import type { EditCtx, EditEvent } from './types.ts';
import { novelty } from './novelty.ts';

type Part = (c: EditCtx) => Promise<void> | void;

/**
 * Roll for a shot on `sq`: smaller when the square sits near the board's edge,
 * so the hero can't roll out of the frame (or under a cinematic bar).
 */
function roll(c: EditCtx, sq: string, rot: number): number {
  const L = c.fx.stage.layout;
  const p = c.fx.center(sq);
  const off = Math.max(Math.abs(p.x - (L.boardX + L.boardSize / 2)), Math.abs(p.y - (L.boardY + L.boardSize / 2))) / (L.boardSize / 2);
  return rot * Math.min(1, Math.max(0.3, 1.15 - off));
}

/**
 * Tilt around the hero. The tilt works on the rendered screen, so its pivot is
 * the hero's screen point (the camera may already be zoomed in on the landing),
 * and its zoom tops the camera's up to about `total`, not on top of it.
 */
function tiltOnHero(c: EditCtx, pose: { rx: number; rz: number }, total: number, dur: number, ease = E.outCubic): Promise<void> {
  const { fx } = c;
  const zoom = Math.max(1.05, total / Math.max(1, fx.stage.camera.zoom));
  return fx.tiltIn({ ...pose, zoom, focus: fx.toScreen(fx.center(c.to)) }, dur, ease);
}

const CAMERA: Record<string, Part> = {
  crashZoom: async ({ fx, to }) => {
    const p = fx.center(to);
    await fx.focus(p, 1.65, 110, E.outExpo, { rot: rand(-0.05, 0.05) });
    void fx.focus(p, 1.25, 500, E.outCubic);
  },
  dutchSnap: async (c) => {
    const { fx, to } = c;
    // The roll rides on the push-in: a separate Fx.dutch tween would fight the
    // focus (which also writes the roll) for the camera.
    await fx.focus(fx.center(to), 1.3, 220, E.outExpo, { rot: roll(c, to, pick([-1, 1]) * rand(0.08, 0.13)) });
  },
  beatPump: async ({ fx, to }) => {
    // The pumps start once the push-in has landed, so each one reads as a beat.
    await fx.focus(fx.center(to), 1.2, 240, E.outExpo);
    for (let i = 0; i < 3; i++) {
      void fx.bump(0.045, 160);
      fx.sfx('kick', { gain: 0.35 });
      await fx.wait(190);
    }
  },
  whipIn: async ({ fx, from, to }) => {
    const a = fx.center(from);
    const b = fx.center(to);
    void fx.whip((b.x - a.x) * 0.15, (b.y - a.y) * 0.15, 160);
    await fx.focus(b, 1.35, 240, E.outExpo);
  },
  microTilt: async (c) => {
    await tiltOnHero(c, { rx: rand(0.3, 0.45), rz: rand(-0.15, 0.15) }, 1.4, 320);
  },
  orbitLite: async (c) => {
    await tiltOnHero(c, { rx: 0.5, rz: -0.2 }, 1.4, 300);
    await tiltOnHero(c, { rx: 0.5, rz: 0.2 }, 1.45, 700, E.inOutSine);
  },
  pullBack: async ({ fx, to }) => {
    await fx.focus(fx.center(to), 1.7, 0);
    void fx.focus(fx.center(to), 1.15, 500, E.outCubic);
  },
  spinSnap: async (c) => {
    const { fx, to } = c;
    void fx.focus(fx.center(to), 1.25, 250, E.outExpo, { rot: roll(c, to, pick([-1, 1]) * rand(0.12, 0.18)) });
    await fx.wait(120);
  },
  hold: async ({ fx, to }) => {
    await fx.focus(fx.center(to), 1.18, 420, E.outCubic);
  },
};

const LIGHT: Record<string, (c: EditCtx) => () => void> = {
  eyes: ({ fx, hero, eye }) => (hero && !hero.destroyed ? fx.eyeGlow(hero, eye, { intensity: 1 }) : () => {}),
  squareLamp: ({ fx, hero, accent }) => (hero && !hero.destroyed ? fx.squareLight(hero, accent, { intensity: 1.1 }) : () => {}),
  lampAndEyes: ({ fx, hero, accent, eye }) => {
    if (!hero || hero.destroyed) return () => {};
    const a = fx.squareLight(hero, accent, { intensity: 0.9 });
    const b = fx.eyeGlow(hero, eye, { intensity: 0.9 });
    return () => {
      a();
      b();
    };
  },
  godrays: ({ fx, to }) => {
    void fx.godrays(fx.center(to), 1100, 0.45, rand(-35, 35));
    return () => {};
  },
  pillar: ({ fx, to, accent }) => {
    void fx.pillar(fx.center(to), accent, 1000, 1.1);
    return () => {};
  },
  spotlight: ({ fx, to }) => {
    void fx.spotlightOn(fx.center(to), 0.8, 1.6);
    return () => void fx.spotlightOff(260);
  },
  policeStrobe: ({ fx }) => {
    if (fx.safe) return () => {};
    void (async () => {
      for (let i = 0; i < 4; i++) {
        void fx.flash(i % 2 ? 0x2a5bff : 0xff2a2a, 0.22, 90);
        await fx.wait(110);
      }
    })();
    return () => {};
  },
  shine: ({ fx, accent }) => {
    void fx.sweep(accent, 700, 0.4);
    return () => {};
  },
};

const GRADES: GradeName[] = ['tealkeep', 'redkeep', 'goldkeep', 'duoRed', 'duoCyan', 'duoViolet', 'duoGold', 'duoBlue', 'duoNoir', 'mono', 'tealorange', 'night', 'cold', 'warm', 'bleach', 'technicolor'];

const TRANSITIONS: Record<string, Part> = {
  flash: ({ fx, accent }) => void fx.flash(pick([0xffffff, accent]), 0.6, 120),
  impactFrames: ({ fx }) => void fx.impactFrames(2),
  rgbSplit: ({ fx }) => void fx.rgbSplit(12, 220),
  glitch: ({ fx }) => void fx.glitch(200, 0.8),
  zoomBlur: ({ fx, to }) => void fx.zoomBlur(fx.center(to), 0.3, 220),
  dipBlack: async ({ fx }) => {
    await fx.flash(0x000000, 0.85, 150, E.inQuad);
  },
  shockwave: ({ fx, to }) => void fx.shockwave(fx.center(to), { amplitude: fx.sq * 0.26, wavelength: fx.sq * 1.65, dur: 520 }),
  none: () => {},
};

const STYLES: CaptionStyle[] = ['slam', 'impact', 'split', 'stack', 'glitch', 'words', 'stamp', 'pop', 'type', 'whisper', 'subtitle', 'trailer', 'outline'];

/** Sound kits: [opening, accent] categories. */
const KITS: Record<string, [string, string]> = {
  aura: ['sub-drop', 'sparkle'],
  phonk: ['cowbell', 'kick'],
  cinematic: ['braam', 'impact'],
  blade: ['whip', 'shing'],
  energy: ['charge', 'zap'],
  heavy: ['boom', 'slam'],
  clean: ['whoosh', 'chime'],
};

/** One-to-three-word lines, English and Turkish. */
const WORDS: Partial<Record<EditEvent, [string, string][]>> = {
  check: [['CHECK.', 'ŞAH.'], ['RUN.', 'KAÇ.'], ['FOUND YOU', 'BULDUM SENİ'], ['TARGET: KING', 'HEDEF: ŞAH'], ['NOWHERE SAFE', 'GÜVENLİ YER YOK'], ['KNOCK KNOCK', 'TIK TIK'], ['EYES ON THE KING', 'GÖZLER ŞAHTA']],
  discovered: [['SURPRISE.', 'SÜRPRİZ.'], ['FROM THE SHADOWS', 'GÖLGELERDEN'], ['UNVEILED', 'PERDE AÇILDI'], ['TWO THREATS', 'İKİ TEHDİT']],
  fork: [['FORK.', 'ÇATAL.'], ['TWO TARGETS', 'İKİ HEDEF'], ['PICK ONE', 'BİRİNİ SEÇ'], ['DOUBLE ATTACK', 'ÇİFTE SALDIRI'], ['BOTH OF YOU', 'İKİNİZ DE']],
  royalFork: [['ROYAL FORK', 'KRALİYET ÇATALI'], ['THE CROWN SPLITS', 'TAÇ BÖLÜNDÜ'], ['KING AND QUEEN', 'ŞAH VE VEZİR'], ['FAMILY DINNER', 'AİLE YEMEĞİ']],
  sacrifice: [['TAKE IT.', 'AL BAKALIM.'], ['A GIFT', 'BİR HEDİYE'], ['WORTH IT', 'DEĞER'], ['NO FEAR', 'KORKU YOK'], ['ALL IN', 'HER ŞEY ORTADA']],
  queenCapture: [['THE QUEEN FALLS', 'VEZİR DÜŞTÜ'], ['DETHRONED', 'TAHTTAN İNDİ'], ['NOT HER', 'O OLMAZ'], ['GOODBYE, QUEEN', 'ELVEDA VEZİR']],
  bigCapture: [['GONE.', 'GİTTİ.'], ['DELETED', 'SİLİNDİ'], ['ONE LESS', 'BİR EKSİK'], ['TAKEN.', 'ALINDI.'], ['CLEAN.', 'TERTEMİZ.']],
  capture: [['MINE.', 'BENİM.'], ['SNATCHED', 'KAPILDI'], ['TAKEN', 'ALINDI']],
  promotion: [['ASCEND', 'YÜKSEL'], ['REBORN', 'YENİDEN DOĞDU'], ['LEVEL UP', 'SEVİYE ATLADI'], ['CROWNED', 'TAÇLANDI']],
  castle: [['FORTIFIED', 'SURLAR KALKTI'], ['SAFE HOUSE', 'GÜVENLİ EV'], ['TUCKED IN', 'KÖŞEYE ÇEKİLDİ']],
  enPassant: [['EN PASSANT', 'GEÇERKEN ALMA'], ['HOLY HELL', 'HAY AKSİ'], ['GHOSTED', 'HAYALET']],
  pin: [['PINNED.', 'AÇMAZ.'], ['FROZEN', 'DONDU'], ['DON’T MOVE', 'KIPIRDAMA']],
  skewer: [['SKEWERED', 'ŞİŞLENDİ'], ['THROUGH YOU', 'İÇİNDEN GEÇTİ'], ['STEP ASIDE', 'KENARA ÇEKİL']],
  brilliant: [['BRILLIANT.', 'MUHTEŞEM.'], ['GENIUS', 'DAHİ'], ['SEE IT?', 'GÖRDÜN MÜ?'], ['ART.', 'SANAT.']],
  great: [['GREAT MOVE', 'HARİKA HAMLE'], ['SHARP', 'KESKİN'], ['PRECISE', 'KUSURSUZ']],
  blunder: [['WHY?', 'NEDEN?'], ['OH NO', 'EYVAH'], ['THAT HURT', 'ACITTI'], ['MISTAKE.', 'HATA.']],
  comeback: [['NOT OVER', 'BİTMEDİ'], ['RISE', 'YÜKSEL'], ['THE TIDE TURNS', 'RÜZGÂR DÖNDÜ']],
  mate: [['CHECKMATE', 'ŞAH MAT'], ['IT IS DONE', 'BİTTİ'], ['GAME OVER', 'OYUN BİTTİ']],
  quiet: [['FOCUS', 'ODAK'], ['PATIENCE', 'SABIR'], ['SETTING UP', 'HAZIRLIK']],
};

function wordFor(c: EditCtx): string {
  const list = WORDS[c.event] ?? WORDS.quiet!;
  const pair = novelty.pickItem(`word-${c.event}`, list);
  const lang = c.fx.captionLang;
  return lang === 'tr' ? pair[1] : lang === 'en' ? pair[0] : pick(pair);
}

/**
 * Caption height away from the hero. Every camera part ends with the hero
 * framed near the middle (a tilt pivots it to the very center), so the words
 * go to the upper or lower third, whichever side of the hero has more room.
 */
function captionY(c: EditCtx): number {
  const { fx } = c;
  const H = fx.H;
  const y = fx.tilted ? H / 2 : fx.toScreen(fx.center(c.to)).y;
  return y < H * 0.46 ? H * 0.72 : y > H * 0.54 ? H * 0.28 : H * 0.74;
}

/** Plays one flourish for the moment (about a second). */
export async function playFlourish(c: EditCtx): Promise<void> {
  const { fx } = c;
  const cam = novelty.pickOf('fl-camera', Object.keys(CAMERA));
  const light = novelty.pickOf('fl-light', Object.keys(LIGHT));
  const grade = novelty.pickOf('fl-grade', GRADES);
  const trans = novelty.pickOf('fl-transition', Object.keys(TRANSITIONS));
  const style = novelty.pickOf('fl-style', STYLES);
  const kit = KITS[novelty.pickOf('fl-kit', Object.keys(KITS))];
  const stopLight = LIGHT[light](c);
  try {
    fx.sfx(kit[0], { gain: 0.6 });
    await TRANSITIONS[trans](c);
    if (fx.on.colorGrade) void fx.grade(grade, 1300, 0.85);
    const camP = CAMERA[cam](c);
    await fx.wait(140);
    fx.sfx(kit[1], { gain: 0.55 });
    const text = c.card?.title && Math.random() < 0.35 ? c.card.title : wordFor(c);
    await fx.caption(text, style, { color: C.bone, accent: c.accent, hold: 520, size: 0.85, y: captionY(c) });
    await camP;
  } finally {
    stopLight();
  }
}

/** How many distinct flourish combinations exist (for the notes and the tests). */
export function flourishCombos(): number {
  return Object.keys(CAMERA).length * Object.keys(LIGHT).length * GRADES.length * Object.keys(TRANSITIONS).length * STYLES.length * Object.keys(KITS).length;
}
