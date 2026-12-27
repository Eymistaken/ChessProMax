/**
 * The New Year season on the canvas: falling snow in depth, snow on the
 * board and on the pieces, lights on the frame, a winter night behind it.
 * Built when the season starts and torn down completely when it ends, so
 * nothing of it costs a frame the rest of the year.
 *
 * Graphics quality scales all of it (flake counts, the board snow's
 * resolution and refresh rate, sparkles, light glows, the bokeh behind the
 * board); the photosensitive mode calms the lights and the twinkle; turning
 * particles off stops the falling snow but keeps the board dressed (the snow
 * on it then stops getting deeper). Effects that hit the board blow its snow
 * away and melt it; hot ones (sparks, glows, lasers, lightning) melt it too.
 */
import type { Stage } from '../../render/stage.ts';
import type { BoardView } from '../../render/board.ts';
import type { Fx, Pt } from '../kit.ts';
import { clock } from '../tween.ts';
import { Snowfall } from './snowfall.ts';
import { BoardSnow } from './boardSnow.ts';
import { BokehLights, Garland } from './decor.ts';
import { winterBackdrop } from './art.ts';

export class Winter {
  active = false;
  private snow: Snowfall | null = null;
  private boardSnow: BoardSnow | null = null;
  private garland: Garland | null = null;
  private bokeh: BokehLights | null = null;
  private quality: 0 | 1 | 2 = 2;
  private particles = true;
  private gentle = false;
  private amount = 1;
  private offResize: (() => void) | null = null;
  /** Screen size and turn the falling snow was laid out for. */
  private view = { w: 0, h: 0, rotated: false };

  constructor(
    private stage: Stage,
    private board: BoardView,
    private fx: Fx,
  ) {}

  setActive(on: boolean): void {
    if (on === this.active) return;
    this.active = on;
    if (on) this.build();
    else this.teardown();
  }

  private build(): void {
    const { stage, board, fx } = this;
    stage.setAmbience({ backdrop: winterBackdrop(), glow: 0x6d8fd0, glowAlpha: 0.17, beams: 0xcfe0ff });
    this.bokeh = new BokehLights(stage);
    this.bokeh.setQuality(this.quality);
    // Behind everything on the backdrop, before the far snow.
    stage.bg.addChildAt(this.bokeh.root, Math.min(2, stage.bg.children.length));
    this.boardSnow = new BoardSnow(stage, board, fx.wp);
    board.overlay.addChild(this.boardSnow.root);
    this.boardSnow.setQuality(this.quality);
    this.garland = new Garland(stage);
    board.overlay.addChild(this.garland.root);
    this.garland.setQuality(this.quality);
    this.snow = new Snowfall(stage, {
      onLand: (x, y) => this.boardSnow?.deposit(x, y),
      canLand: () => !fx.tilted,
    });
    this.snow.attach(stage.bg, stage.screenFx);
    this.applyOptions();
    this.snow.setQuality(this.quality);
    this.view = { w: stage.layout.w, h: stage.layout.h, rotated: stage.rotated };
    this.offResize = stage.onResize(() => this.relayout());
    fx.onImpulse = (p, s, r) => this.impulse(p, s, r);
    fx.onHeat = (p, power, r, to) => this.heat(p, power, r, to);
  }

  private teardown(): void {
    this.offResize?.();
    this.offResize = null;
    this.fx.onImpulse = null;
    this.fx.onHeat = null;
    this.snow?.destroy();
    this.boardSnow?.destroy();
    this.garland?.destroy();
    this.bokeh?.destroy();
    this.snow = null;
    this.boardSnow = null;
    this.garland = null;
    this.bokeh = null;
    this.stage.setAmbience();
  }

  setQuality(q: 0 | 1 | 2): void {
    this.quality = q;
    if (!this.active) return;
    this.snow?.setQuality(q);
    this.boardSnow?.setQuality(q);
    this.garland?.setQuality(q);
    this.bokeh?.setQuality(q);
  }

  /** Effect settings: particles on/off, photosensitive mode, intensity (0..1). */
  setOptions(o: { particles: boolean; gentle: boolean; intensity: number }): void {
    this.particles = o.particles;
    this.gentle = o.gentle;
    // Even the calmest preset keeps a light snowfall; the busiest one a real one.
    this.amount = 0.55 + 0.45 * Math.max(0, Math.min(1, o.intensity));
    if (this.active) this.applyOptions();
  }

  private applyOptions(): void {
    if (this.snow) {
      this.snow.enabled = this.particles;
      this.snow.front.visible = this.particles;
      this.snow.back.visible = this.particles;
      this.snow.gentle = this.gentle;
      this.snow.setAmount(this.amount);
    }
    if (this.boardSnow) {
      this.boardSnow.gentle = this.gentle;
      // The snow on the board deepens only while flakes fall, faster in a heavier snowfall.
      this.boardSnow.snowRate = this.particles ? this.amount : 0;
    }
    if (this.garland) this.garland.gentle = this.gentle;
  }

  private relayout(): void {
    this.boardSnow?.placeSprite();
    this.garland?.layout();
    const { layout: L, rotated } = this.stage;
    const was = this.view;
    this.view = { w: L.w, h: L.h, rotated };
    // The flakes in the air belong to the screen: only a new size starts them over.
    if (was.w !== L.w || was.h !== L.h) this.snow?.rebuild();
    else if (was.rotated !== rotated) this.snow?.turn();
  }

  /** Fresh snow on the board (a new game), as deep as it has built up this season. */
  freshSnow(): void {
    this.boardSnow?.build();
  }

  /** An effect hit the board: blow the lying snow off, melt it around the hit and push the flakes. */
  private impulse(p: Pt, strength: number, radiusSq: number): void {
    if (radiusSq > 0) this.boardSnow?.impact(p.x, p.y, strength, radiusSq);
    if (this.snow) {
      const s = this.fx.toScreen(p);
      const L = this.stage.layout;
      this.snow.impulse(s.x, s.y, Math.min(L.w, L.h) * (0.25 + strength * 0.25), 160 + strength * 260);
    }
  }

  /** A hot effect on the board (sparks, a glow, a laser, lightning): the lying snow melts there. */
  private heat(p: Pt, power: number, radiusSq: number, to?: Pt): void {
    if (radiusSq > 0) this.boardSnow?.melt(p.x, p.y, power, radiusSq, to?.x, to?.y);
  }

  update(realDtMs: number): void {
    if (!this.active) return;
    // Snow follows slow motion (a cinematic beat hangs in the air) but never races ahead.
    const scaled = Math.min(clock.lastScaledDt, realDtMs * 1.5);
    this.snow?.update(scaled);
    this.boardSnow?.update(scaled, realDtMs);
    this.garland?.update(realDtMs);
    this.bokeh?.update(realDtMs);
  }
}
