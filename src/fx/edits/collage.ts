import { Container, Graphics, Text } from 'pixi.js';
import { OutlineFilter } from 'pixi-filters';
import type { Fx } from '../kit.ts';
import { clock, E } from '../tween.ts';
import { canvasTex, cutRoot, fullRect, heroSprite, heroUnit, rng } from './craft.ts';
import { globe, hasCollage, print, spiralClock } from './collageArt.ts';
import { cutTiming } from './cues.ts';
import type { EditCtx, Signature } from './types.ts';

const ink = 0x090909, ivory = 0xf3f1ea, gold = 0xd4af37;
const clamp = (v: number) => Math.min(1, Math.max(0, v));

function type(parent: Container, text: string, height: number, color = ivory, family = 'Anton') {
  const s = parent.addChild(new Text({ text, style: { fontFamily: family, fontSize: 96, fill: color } }));
  s.anchor.set(0.5);
  s.scale.set(height / s.height);
  return s;
}

function caption(c: EditCtx, parent: Container, en: string, tr: string) {
  const u = heroUnit(c.fx);
  const strip = parent.addChild(new Container());
  strip.visible = c.fx.on.captions;
  const title = type(strip, c.fx.captionLang === 'tr' ? tr : en, u * 0.067, ink);
  const w = title.width + u * 0.035;
  strip.addChildAt(new Graphics().rect(-w / 2, -u * 0.037, w, u * 0.074).fill(ivory), 0);
  strip.y = Math.min(0.38 * c.fx.H, u * 0.47);
  return strip;
}

function dust(parent: Container, fx: Fx) {
  const s = parent.addChild(new Graphics());
  const random = rng(831);
  if (fx.on.particles) {
    for (let i = 0; i < 125 * (fx.quality + 1); i++) {
      s.circle((random() - 0.5) * fx.W * 1.2, (random() - 0.5) * fx.H * 1.2, 0.2 + random() ** 3 * 1.45)
        .fill({ color: ivory, alpha: 0.17 + random() * 0.73 });
    }
  }
  return s;
}

/** Each scene has a short lead-in. Beat zero is the first hard cut. */
type Scene = (c: EditCtx, stage: Container, u: number) => (beat: number) => void;
function film(id: string, event: EditCtx['event'], sounds: string[], scene: Scene): Signature {
  return {
    id, events: { [event]: 5 }, when: (c) => !c.fx.safe && hasCollage(),
    async run(c) {
      const { fx } = c;
      if (!hasCollage()) return;
      const { root, done } = cutRoot(fx);
      try {
        root.addChild(fullRect(fx, ink));
        const stage = root.addChild(new Container());
        stage.position.set(fx.W / 2, fx.H / 2);
        const update = scene(c, stage, heroUnit(fx));
        const music = fx.audio.music.beatPosition();
        const { intro, beat } = cutTiming(music?.bpm, music?.positionMs);
        const duration = intro + sounds.length * beat;
        let last = -1;
        update(-1);
        fx.sfx('reverse', { gain: 0.42, rate: 1.2, hitIn: intro });
        await clock.anim(duration, (t) => {
          if (root.destroyed) return;
          const ms = t * duration;
          const b = ms < intro ? ms / intro - 1 : (ms - intro) / beat;
          const i = Math.floor(b);
          if (i > last && i < sounds.length && !clock.skipping) {
            last = i;
            fx.sfx(sounds[i], { gain: i === 0 ? 0.78 : 0.54 });
          }
          update(b);
          root.alpha = clamp((duration - ms) / 150);
        }, E.linear);
      } finally {
        done();
      }
    },
  };
}

const worldMate: Scene = (c, stage, u) => {
  const { fx } = c;
  const stars = dust(stage, fx);
  const eye = stage.addChild(heroSprite(print('eye'), u));
  eye.anchor.set(0.514, 0.545);
  const reflection = type(stage, '#', u * 0.08);
  const baseScale = reflection.scale.x;
  const wall = stage.addChild(new Container());
  if (fx.on.captions) {
    const text = fx.captionLang === 'tr' ? 'ŞAH MAT ' : 'CHECKMATE ';
    const tile = canvasTex('wall-' + text, 1024, 1024, (g) => {
      g.font = '116px Anton, sans-serif';
      g.fillStyle = '#fff';
      for (let row = 0; row < 8; row++) {
        for (let col = -1; col <= 2; col++) g.fillText(text, 512 * col + (row % 2) * 256, row * 128 + 116, 496);
      }
    });
    const size = u * 1.46;
    for (let i = 0; i <= Math.ceil(fx.W / size); i++) {
      for (let j = 0; j <= Math.ceil(fx.H / size); j++) {
        wall.addChild(heroSprite(tile, size)).position.set(-fx.W / 2 + size * i, -fx.H / 2 + size * j);
      }
    }
  }
  const king = stage.addChild(heroSprite(print('king'), u));
  const turn = globe(stage);
  const title = caption(c, stage, 'CHECKMATE', 'ŞAH MAT');
  const san = type(stage, c.facts.san, u * 0.065);
  return (b) => {
    const zoom = 1 + 2.4 * clamp(b + 1) ** 3;
    eye.visible = reflection.visible = b < 0;
    eye.scale.set(zoom * u / eye.texture.height);
    reflection.scale.set(zoom * baseScale);
    reflection.alpha = fx.on.captions ? 0.56 : 0;
    const reveal = E.outExpo(clamp(b - 1));
    const push = clamp((b - 1) / 2);
    wall.alpha = reveal * 0.2;
    wall.position.set(-u * push * 0.18, -u * push * 0.085);
    stars.scale.set(1 + clamp(b / 3) * 0.18);
    stars.alpha = 1 - reveal * 0.76;
    const h = u * (0.84 + 0.062 * push);
    king.visible = b >= 1;
    king.scale.set(h / king.texture.height);
    king.y = u * ((1 - reveal) * 0.52 - 0.012);
    king.tint = b < 2 ? 0xffffff : 0xfff3e5;
    // The globe meets the palms on the second cut and floats just above them.
    const r = b < 1 ? 0.15 + 0.055 * b + 0.12 * clamp(b) ** 6 : 0.175 - 0.036 * reveal + 0.012 * push;
    const y = b < 1 ? 0 : h * 0.263 - u * r - u * 0.013 * Math.sin(4 * b);
    turn(clamp(b / 3), 0, y, b < 0 ? 0 : u * r);
    title.visible = fx.on.captions && b >= 1;
    san.visible = fx.on.captions && b >= 0 && b < 1;
    san.y = 0.355 * u;
  };
};

const freeFall: Scene = (c, stage, u) => {
  const { fx } = c;
  const dial = stage.addChild(heroSprite(spiralClock(), u));
  const trail = Array.from({ length: fx.quality + 1 }, () => stage.addChild(heroSprite(print('knight'), u)));
  const actor = stage.addChild(heroSprite(print('knight'), u));
  const pieces = [c.heroTex, c.enemyKingTex, c.board.texHi(c.mover, 'p'), c.lovedTex, c.board.texHi(c.mover, 'r'), c.heroTex]
    .map((tex) => stage.addChild(heroSprite(tex, u)));
  const title = caption(c, stage, 'BLUNDER', 'BÜYÜK HATA');
  const mark = type(stage, c.facts.san + '??', u * 0.14);
  return (b) => {
    const fall = clamp(b / 3);
    const snap = E.outExpo(clamp(2 * b));
    dial.scale.set(u / dial.texture.height * (1.1 + 1.15 * snap + 0.56 * fall));
    dial.rotation = -0.55 + b * 0.52 + snap * 0.55;
    dial.alpha = b < 0 ? 0.34 : 0.94 - fall ** 6;
    mark.visible = fx.on.captions && b < 0;
    mark.rotation = -0.12;
    const drop = (s: typeof actor, t: number) => {
      s.visible = b >= 0;
      s.scale.set(u / s.texture.height * (0.77 - 0.24 * snap - 0.15 * t));
      s.position.set(u * (0.06 - t * 0.12), u * (-0.12 + t ** 2 * 0.27 + 0.6 * t ** 8));
      s.rotation = -0.33 + t * 0.98;
    };
    trail.forEach((s, i) => {
      drop(s, fall - (i + 1) * 0.023);
      s.alpha = (0.28 - i * 0.08) * (0.25 + fall);
    });
    drop(actor, fall);
    pieces.forEach((s, i) => {
      const a = i * Math.PI / 3 + fall * 0.7 - 0.44;
      const z = (fall * 1.3 + i * 0.37) % 1;
      const radius = (0.32 + z ** 3 * 0.52) * u;
      s.visible = b >= 0;
      s.alpha = Math.min(1, z * 6, (1 - z) * 7);
      s.position.set(radius * Math.cos(a), radius * Math.sin(a));
      s.rotation = a + b * (i % 2 ? 1 : -1);
      s.scale.set(u * (0.07 + z ** 3 * 0.31) / s.texture.height);
    });
    title.visible = fx.on.captions && b >= 0.45;
  };
};

/** Project the squares onto a plane receding toward the center of the image. */
function floor(stage: Container, u: number) {
  const g = stage.addChild(new Graphics());
  const point = (x: number, z: number) => [u * x / z, 1.35 * u / z];
  for (let z = 1; z < 16; z++) {
    for (let x = -12; x < 12; x++) {
      if ((x + z) % 2) continue;
      g.poly([...point(x, z), ...point(x + 1, z), ...point(x + 1, z + 1), ...point(x, z + 1)])
        .fill({ color: ivory, alpha: (1 - z / 16) ** 2 });
    }
  }
  return g;
}

// Double exposure of the position just played, with the actual move traced in ink.
function diagram(c: EditCtx, stage: Container, u: number) {
  const layer = stage.addChild(new Container());
  const g = layer.addChild(new Graphics());
  const sq = u * 0.122;
  const point = (s: string) => [(s.charCodeAt(0) - 100.5) * sq, (4.5 - Number(s[1])) * sq] as const;
  for (let row = 0; row < 8; row++) {
    for (let file = 0; file < 8; file++) {
      if ((row + file) % 2) g.rect((file - 4) * sq, (row - 4) * sq, sq, sq).fill(ivory);
    }
  }
  for (const [square, view] of c.board.pieces) {
    layer.addChild(heroSprite(c.board.texHi(view.color, view.type), sq)).position.set(...point(square));
  }
  const [x, y] = point(c.facts.to);
  layer.addChild(new Graphics().moveTo(...point(c.facts.from)).lineTo(x, y).stroke({ color: ivory, width: 3 })
    .ellipse(x, y, sq * 0.64, sq * 0.54).stroke({ color: ivory, width: 3 }));
  return layer;
}

const command: Scene = (c, stage, u) => {
  const { fx } = c;
  const stars = dust(stage, fx);
  const board = floor(stage, u);
  const eye = stage.addChild(heroSprite(print('eye'), u));
  const notes = diagram(c, stage, u);
  const san = type(stage, c.facts.san, u * 0.19, ivory, 'Georgia, serif');
  const armWidth = Math.max(u * 0.88, (fx.W / 2 + 0.21 * u) / 0.69);
  if (san.width > fx.W * 0.4) san.scale.set(san.scale.x * fx.W * 0.4 / san.width);
  const hand = stage.addChild(heroSprite(print('hand'), Math.min(u * 0.59, armWidth * 210 / 612)));
  hand.width = armWidth;
  hand.anchor.set(0.27, 0.66);
  const small = stage.addChild(heroSprite(c.enemyKingTex, u));
  small.filters = [new OutlineFilter({ thickness: Math.max(2, u * 0.004), color: ivory, quality: 0.2 })];
  const title = caption(c, stage, 'IN CONTROL', 'ÜSTÜNLÜK');
  return (b) => {
    const pan = E.outExpo(clamp(b));
    const lean = clamp(b / 3);
    board.scale.set(1 + lean * 0.28);
    board.rotation = (pan - 1) * 0.15;
    stars.x = -lean * 0.05 * u;
    eye.position.set(u * (0.43 - pan * 0.2 - lean * 0.09), -0.17 * u);
    eye.scale.set(u * (0.52 + lean * 0.16) / eye.texture.height);
    eye.alpha = pan * 0.89;
    notes.rotation = -0.24 + b * 0.08;
    notes.x = -u * (0.12 + pan * 0.25);
    notes.alpha = b < 0 ? 0.36 : 0.13;
    san.visible = b >= 1 && fx.on.captions;
    san.position.set(-Math.min(0.27 * u, 0.25 * fx.W), -0.3 * u);
    san.rotation = -0.18;
    san.alpha = 0.75;
    hand.position.set(u * (-0.16 + 0.31 * (1 - pan)), u * (0.18 - 0.05 * lean));
    hand.alpha = pan;
    const h = u * (0.56 - 0.34 * pan);
    small.scale.set(h / small.texture.height);
    small.position.set(-u * 0.16 * pan, hand.y - h * 0.38);
    title.visible = fx.on.captions && b >= 1;
  };
};

const goldPortrait: Scene = (c, stage, u) => {
  const { fx } = c;
  const board = floor(stage, u);
  const photo = stage.addChild(new Container());
  photo.addChild(new Graphics().rect(-0.227 * u, -0.299 * u, 0.454 * u, 0.598 * u).fill(ink)
    .stroke({ width: u * 0.004, color: gold }));
  const eye = photo.addChild(heroSprite(print('eye'), 0.399 * u));
  eye.y = -0.045 * u;
  eye.alpha = 0.62;
  const hero = photo.addChild(heroSprite(c.heroTex, 0.29 * u));
  hero.y = -0.023 * u;
  if (c.mover === 'b') hero.filters = [new OutlineFilter({ color: gold, thickness: 2, quality: 0.2 })];
  const note = type(photo, c.facts.san + '!!', u * 0.076, gold, 'Georgia, serif');
  note.visible = fx.on.captions;
  note.y = 0.211 * u;
  note.rotation = -0.095;
  const king = stage.addChild(heroSprite(print('king'), u * 0.71));
  const title = caption(c, stage, 'BRILLIANT', 'MUHTEŞEM');
  return (b) => {
    const push = E.outExpo(clamp(b + 1));
    const lift = E.inOutCubic(clamp(b - 0.84));
    photo.scale.set(1.62 - 0.62 * push - lift * 0.49);
    photo.position.set(-lift * u * 0.17, -u * (0.025 + 0.198 * lift));
    photo.rotation = (push - 1) * 0.22;
    hero.tint = b < 0 ? 0xffffff : 0xffdf94;
    board.alpha = lift;
    board.y = u * 0.4 * (1 - lift);
    board.scale.set(1 + 0.15 * b);
    king.tint = 0xffe4c8;
    king.visible = b >= 1;
    king.position.set(u * (0.2 - b * 0.02), u * (0.19 + (1 - lift) * 0.68));
    title.visible = fx.on.captions && b >= 0;
  };
};

export const COLLAGES = [
  film('worldMate', 'mate', ['bass-drop', 'slam', 'choir'], worldMate),
  film('freeFall', 'blunder', ['glass', 'tick-tock', 'whoosh'], freeFall),
  film('goldPortrait', 'brilliant', ['shutter', 'whoosh', 'chime'], goldPortrait),
  film('command', 'pressure', ['impact', 'braam', 'tick'], command),
];

/** Lives outside the playing area. No input lock, camera movement, or clock pause. */
export async function clockMargin(fx: Fx, bottom: boolean) {
  const { boardX, boardY, boardSize } = fx.stage.layout;
  const { root, done } = cutRoot(fx);
  try {
    const dial = root.addChild(heroSprite(spiralClock(), boardSize));
    const wide = boardX > boardY;
    const edge = wide ? boardX : boardY;
    const span = Math.min(boardSize * 0.87, 2 * edge);
    const x = wide ? (bottom ? fx.W : 0) : fx.W / 2;
    const y = wide ? fx.H / 2 : (bottom ? fx.H : 0);
    await clock.anim(1100, (t) => {
      if (root.destroyed) return;
      const shake = fx.on.shake ? Math.sin(t * 78) * 3 * (1 - t) : 0;
      dial.position.set(x + shake, y);
      dial.scale.set(span / dial.texture.height * (0.72 + E.outExpo(t) * 0.28));
      dial.alpha = Math.sin(Math.PI * t) * 0.62 * fx.I;
      dial.rotation = E.outCubic(t) * 2.5 + t;
    }, E.linear, { scaled: false });
  } finally {
    done();
  }
}
