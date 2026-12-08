/**
 * Snow lying on the interface in the New Year season: on the title's
 * letters, the menu entries, the main buttons, the cards and the panels.
 *
 * Each snowy element gets a small canvas of its own as its last child, so
 * the snow scrolls, fades, clips and animates together with it. The snow is
 * a height field over the element's top surface: the outline of the letters
 * (read from the rendered glyphs) or the box's top edge with its rounded
 * corners. It drifts unevenly, thins out on slopes, ends in rounded lips at
 * the edges and is shaded like a snow cap seen from the front.
 *
 * It reacts. The pointer wipes it off (moving slowly it pushes a small
 * ridge along, quickly it flings the snow away); a press knocks the
 * element's snow loose; the wheel and fast scrolling jolt it off, and it
 * flies on with the motion it had. Every clump that comes off falls and
 * settles on whatever snow lies below it. Flakes then drift down onto the
 * bare spots and the snow builds up again.
 *
 * Built when the season starts and removed completely when it ends.
 */

type Kind = 'glyph' | 'box';

interface Spec {
  sel: string;
  kind: Kind;
  /** Snow depth: a fraction of the font size for glyphs, CSS px for boxes. */
  depth: number;
  /** The element scrolls its content: the snow sits in its parent, on its top edge. */
  outer?: boolean;
}

const SPECS: Spec[] = [
  { sel: '.brand-title .b1, .brand-title .b2', kind: 'glyph', depth: 0.075 },
  { sel: '.menu-item .mi-label', kind: 'glyph', depth: 0.11 },
  { sel: '.btn.primary', kind: 'box', depth: 9 },
  { sel: '.preset-card', kind: 'box', depth: 6 },
  { sel: 'section.card', kind: 'box', depth: 7 },
  { sel: '.modal, .sheet', kind: 'box', depth: 11 },
  { sel: '.composer-inner, .review', kind: 'box', depth: 11, outer: true },
];

/** What a press knocks loose: the snow of the pressed thing and of what it contains. */
const PRESS_ROOTS = '.menu-item, .btn, .preset-card, .card, .brand-title, .modal, .sheet';

/** Gravity on flung snow (CSS px/s²). */
const GRAVITY = 1500;
/** Time constant of the snow building up again (s). */
const REGROW_S = 26;
/** Screen acceleration (px/s²) above which snow starts to come loose, and the span to full loss. */
const SHAKE_A0 = 9000;
const SHAKE_A1 = 150000;
/** Volume of one flung clump (local px²): sets how many clumps a wipe throws. */
const CLUMP_VOL = 7;

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

/** Smooth 1D noise in about 0..1 (a sum of three random waves). */
function wave(): (x: number) => number {
  const a = Math.random() * 100;
  const b = Math.random() * 100;
  const c = Math.random() * 100;
  return (x) => 0.5 + 0.25 * Math.sin(x / 29 + a) + 0.16 * Math.sin(x / 11.3 + b) + 0.09 * Math.sin(x / 4.7 + c);
}

/** A border radius in px (percentages of the width, the first value of an elliptical radius). */
function radiusPx(v: string, w: number, h: number): number {
  const first = v.split(' ')[0] ?? '0';
  const n = parseFloat(first) || 0;
  return Math.min(first.endsWith('%') ? (w * n) / 100 : n, w / 2, h);
}

class Cap {
  canvas = document.createElement('canvas');
  ctx = this.canvas.getContext('2d')!;
  /** Column width (local px), count and the left edge of column 0. */
  res = 2;
  n = 0;
  x0 = 0;
  /** Top of the surface per column (local px, y down); NaN where there is none. */
  base = new Float32Array(0);
  h = new Float32Array(0);
  target = new Float32Array(0);
  /** How far the snow hangs over the front, per column (0..1). */
  hang = new Float32Array(0);
  /**
   * 1 where the surface breaks between column i and i + 1: a gap, or a step
   * too tall for snow to bridge (the notch of an H). Snow on either side
   * lies apart, each piece with its own edges.
   */
  cut = new Uint8Array(0);
  /** The canvas box in the element's local px (relative to its border box). */
  cx = 0;
  cy = 0;
  cw = 0;
  ch = 0;
  /** Canvas pixels per local px. */
  k = 1;
  depth = 0;
  needsMeasure = true;
  /** No room for snow here (a clipped box): nothing is drawn. */
  off = false;
  dirty = true;
  drawnAt = 0;
  unsettled = false;
  shown = false;
  /** Screen geometry this frame: the canvas's top left and local px -> screen px. */
  sx = 0;
  sy = 0;
  sw = 0;
  sh = 0;
  scale = 1;
  onScreen = false;
  hasPrev = false;
  px = 0;
  py = 0;
  vx = 0;
  vy = 0;
  settleUntil = 0;
  /** Share of the snow missing (0..1), for the flakes that bring it back. */
  deficit = 0;
  sparkles: { i: number; f: number; ph: number }[] = [];
  /** Canvas offset of the element inside its host (outer caps), to notice it moving. */
  ox = 0;
  oy = 0;
  scrollAt = 0;

  constructor(
    public el: HTMLElement,
    public host: HTMLElement,
    public spec: Spec,
  ) {
    this.canvas.className = 'ui-snow';
    this.canvas.setAttribute('aria-hidden', 'true');
    const s = this.canvas.style;
    s.position = 'absolute';
    s.display = 'block';
    s.margin = '0';
    s.padding = '0';
    s.border = '0';
    s.maxWidth = 'none';
    s.pointerEvents = 'none';
    s.zIndex = '1';
  }

  /** Local x of column i's center. */
  colX(i: number): number {
    return this.x0 + (i + 0.5) * this.res;
  }
}

interface Clump {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  life: number;
  born: number;
  from: Cap | null;
  /** The snow a drifting flake is falling toward: it goes when that snow goes out of sight. */
  to?: Cap | null;
  /** A drifting flake (slow, swaying) rather than a thrown clump. */
  flake: boolean;
  ph: number;
}

export class UiSnow {
  private active = false;
  private quality: 0 | 1 | 2 = 2;
  private gentle = false;
  private particles = true;
  private caps = new Map<HTMLElement, Cap>();
  /** Hosts given `position: relative` here, with how many caps use them. */
  private hosts = new Map<HTMLElement, number>();
  private overlay: HTMLCanvasElement | null = null;
  private octx: CanvasRenderingContext2D | null = null;
  private ok = 1;
  private overlayDirty = false;
  private dot: HTMLCanvasElement | null = null;
  private clumps: Clump[] = [];
  private raf = 0;
  private last = 0;
  private mo: MutationObserver | null = null;
  private ro: ResizeObserver | null = null;
  private scanTimer = 0;
  private shownAt = 0;
  private regrowAt = 0;
  private flakeAt = 0;
  private twinkleAt = 0;
  private wheelAt = 0;
  private ptr = { x: 0, y: 0, t: -1e9 };
  private scrollPos = new WeakMap<Element, number>();
  private moveAnim = new WeakMap<Animation, boolean>();
  private visible: Cap[] = [];
  private scratch: CanvasRenderingContext2D | null = null;
  private reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)') ?? null;

  setActive(on: boolean): void {
    if (on === this.active) return;
    this.active = on;
    if (on) this.start();
    else this.stop();
  }

  setQuality(q: 0 | 1 | 2): void {
    if (q === this.quality) return;
    this.quality = q;
    for (const cap of this.caps.values()) cap.needsMeasure = true;
    this.sizeOverlay();
  }

  setOptions(o: { gentle: boolean; particles: boolean }): void {
    this.gentle = o.gentle;
    this.particles = o.particles;
    if (!o.particles) this.clumps.length = 0;
    for (const cap of this.caps.values()) cap.dirty = true;
  }

  private get calm(): boolean {
    return this.gentle || !!this.reduced?.matches;
  }

  // ------------------------------------------------------------------
  // Life cycle
  // ------------------------------------------------------------------

  private start(): void {
    const o = document.createElement('canvas');
    o.className = 'ui-snow-fall';
    o.setAttribute('aria-hidden', 'true');
    o.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:2147483000;contain:strict;display:block';
    document.body.appendChild(o);
    this.overlay = o;
    this.octx = o.getContext('2d');
    this.sizeOverlay();
    this.dot = this.makeDot();
    this.mo = new MutationObserver(() => this.queueScan());
    this.mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
    this.ro = new ResizeObserver((entries) => {
      for (const e of entries) {
        const cap = this.caps.get(e.target as HTMLElement);
        if (cap) cap.needsMeasure = true;
      }
    });
    window.addEventListener('pointermove', this.onMove, { capture: true, passive: true });
    window.addEventListener('pointerdown', this.onDown, { capture: true, passive: true });
    window.addEventListener('wheel', this.onWheel, { capture: true, passive: true });
    document.addEventListener('scroll', this.onScroll, { capture: true, passive: true });
    window.addEventListener('resize', this.onResize);
    document.fonts?.addEventListener?.('loadingdone', this.onFonts);
    this.scan();
    void document.fonts?.ready.then(() => this.onFonts());
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  private stop(): void {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    window.clearTimeout(this.scanTimer);
    this.mo?.disconnect();
    this.ro?.disconnect();
    this.mo = null;
    this.ro = null;
    window.removeEventListener('pointermove', this.onMove, { capture: true });
    window.removeEventListener('pointerdown', this.onDown, { capture: true });
    window.removeEventListener('wheel', this.onWheel, { capture: true });
    document.removeEventListener('scroll', this.onScroll, { capture: true });
    window.removeEventListener('resize', this.onResize);
    document.fonts?.removeEventListener?.('loadingdone', this.onFonts);
    for (const cap of [...this.caps.values()]) this.dropCap(cap);
    this.overlay?.remove();
    this.overlay = null;
    this.octx = null;
    this.clumps.length = 0;
    this.visible.length = 0;
  }

  private onResize = () => {
    this.sizeOverlay();
    for (const cap of this.caps.values()) cap.needsMeasure = true;
  };

  private onFonts = () => {
    for (const cap of this.caps.values()) if (cap.spec.kind === 'glyph') cap.needsMeasure = true;
  };

  private queueScan(): void {
    if (this.scanTimer) return;
    this.scanTimer = window.setTimeout(() => {
      this.scanTimer = 0;
      if (this.active) this.scan();
    }, 120);
  }

  /** Finds the snowy elements: new ones get a cap, gone ones lose theirs. */
  private scan(): void {
    const seen = new Set<HTMLElement>();
    for (const spec of SPECS) {
      for (const el of document.querySelectorAll<HTMLElement>(spec.sel)) {
        if (seen.has(el)) continue;
        seen.add(el);
        if (!this.caps.has(el)) this.addCap(el, spec);
      }
    }
    for (const [el, cap] of this.caps) if (!seen.has(el) || !el.isConnected) this.dropCap(cap);
  }

  private addCap(el: HTMLElement, spec: Spec): void {
    const host = spec.outer ? el.parentElement : el;
    if (!host) return;
    const cap = new Cap(el, host, spec);
    this.caps.set(el, cap);
    this.holdHost(host);
    host.appendChild(cap.canvas);
    this.ro?.observe(el);
  }

  private dropCap(cap: Cap): void {
    cap.canvas.remove();
    this.ro?.unobserve(cap.el);
    this.releaseHost(cap.host);
    this.caps.delete(cap.el);
    for (const c of this.clumps) {
      if (c.from === cap) c.from = null;
      if (c.to === cap) c.life = 0;
    }
  }

  /** The canvas is placed against its host: a static host becomes `position: relative`. */
  private holdHost(host: HTMLElement): void {
    const n = this.hosts.get(host);
    if (n !== undefined) {
      this.hosts.set(host, n + 1);
      return;
    }
    if (getComputedStyle(host).position === 'static' && !host.style.position) {
      host.style.position = 'relative';
      this.hosts.set(host, 1);
    }
  }

  private releaseHost(host: HTMLElement): void {
    const n = this.hosts.get(host);
    if (n === undefined) return;
    if (n > 1) {
      this.hosts.set(host, n - 1);
      return;
    }
    this.hosts.delete(host);
    host.style.position = '';
  }

  // ------------------------------------------------------------------
  // Measuring: the surface the snow lies on
  // ------------------------------------------------------------------

  private measure(cap: Cap, now: number): void {
    cap.needsMeasure = false;
    const el = cap.el;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || !el.offsetWidth) {
      cap.needsMeasure = true;
      return;
    }
    const scale = r.width / el.offsetWidth || 1;
    cap.res = this.quality === 0 ? 3 : 2;
    const ok = cap.spec.kind === 'glyph' ? this.measureGlyph(cap, r, scale) : this.measureBox(cap, r, scale);
    cap.off = !ok;
    if (!ok) {
      cap.canvas.style.display = 'none';
      return;
    }
    cap.canvas.style.display = 'block';
    this.shape(cap);
    cap.k = Math.min(window.devicePixelRatio || 1, this.quality === 2 ? 2 : this.quality === 1 ? 1.5 : 1) * scale;
    cap.canvas.width = Math.max(1, Math.ceil(cap.cw * cap.k));
    cap.canvas.height = Math.max(1, Math.ceil(cap.ch * cap.k));
    cap.canvas.style.width = `${cap.cw}px`;
    cap.canvas.style.height = `${cap.ch}px`;
    cap.canvas.style.left = `${cap.ox + cap.cx}px`;
    cap.canvas.style.top = `${cap.oy + cap.cy}px`;
    cap.hasPrev = false;
    cap.settleUntil = now + 600;
    cap.dirty = true;
    cap.drawnAt = 0;
  }

  /** Where the element's border box sits in its host (local px). */
  private offsetInHost(cap: Cap, r: DOMRect, scale: number): void {
    const { el, host } = cap;
    if (host === el) {
      cap.ox = -el.clientLeft;
      cap.oy = -el.clientTop;
      return;
    }
    const hr = host.getBoundingClientRect();
    cap.ox = (r.left - hr.left) / scale - host.clientLeft + host.scrollLeft;
    cap.oy = (r.top - hr.top) / scale - host.clientTop + host.scrollTop;
  }

  /** The letters' top outline, read from the glyphs drawn as the page draws them. */
  private measureGlyph(cap: Cap, r: DOMRect, scale: number): boolean {
    const el = cap.el;
    const sc = this.scratchCtx();
    const range = document.createRange();
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const boxes: { ch: string; x: number; top: number; w: number; h: number; font: string; asc: number }[] = [];
    let fontPx = 0;
    for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
      const parent = node.parentElement;
      const text = node.data;
      if (!parent || !text.trim()) continue;
      const cs = getComputedStyle(parent);
      const size = parseFloat(cs.fontSize) || 16;
      const font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      sc.font = font;
      const asc = sc.measureText('H').fontBoundingBoxAscent || size * 0.9;
      fontPx = Math.max(fontPx, size);
      const lang = parent.closest('[lang]')?.getAttribute('lang') || undefined;
      const tt = cs.textTransform;
      for (let i = 0; i < text.length; i++) {
        const c = text[i]!;
        if (/\s/.test(c)) continue;
        range.setStart(node, i);
        range.setEnd(node, i + 1);
        const rr = range.getClientRects()[0];
        if (!rr || rr.width < 0.5) continue;
        const ch = tt === 'uppercase' ? c.toLocaleUpperCase(lang) : tt === 'lowercase' ? c.toLocaleLowerCase(lang) : c;
        boxes.push({ ch, x: (rr.left - r.left) / scale, top: (rr.top - r.top) / scale, w: rr.width / scale, h: rr.height / scale, font, asc });
      }
    }
    if (!boxes.length) return false;
    const m = Math.ceil(fontPx * 0.25) + 2;
    let minX = Infinity;
    let maxX = -Infinity;
    let minT = Infinity;
    let maxB = -Infinity;
    for (const b of boxes) {
      minX = Math.min(minX, b.x - m);
      maxX = Math.max(maxX, b.x + b.w + m);
      minT = Math.min(minT, b.top - 2);
      maxB = Math.max(maxB, b.top + b.h + 2);
    }
    const W = Math.min(4096, Math.ceil(maxX - minX));
    const H = Math.min(2048, Math.ceil(maxB - minT));
    sc.canvas.width = W;
    sc.canvas.height = H;
    sc.fillStyle = '#000';
    sc.textBaseline = 'alphabetic';
    for (const b of boxes) {
      sc.font = b.font;
      sc.fillText(b.ch, b.x - minX, b.top - minT + b.asc);
    }
    const data = sc.getImageData(0, 0, W, H).data;
    // Top of the ink in every pixel column.
    const top = new Float32Array(W).fill(NaN);
    for (let x = 0; x < W; x++) {
      for (let y = 0; y < H; y++) {
        if (data[(y * W + x) * 4 + 3]! > 100) {
          top[x] = y;
          break;
        }
      }
    }
    const d = cap.spec.depth * fontPx;
    cap.depth = d;
    const pad = Math.ceil(d + 3);
    const res = cap.res;
    cap.x0 = Math.floor(minX) - pad;
    cap.n = Math.ceil((W + pad * 2) / res);
    this.alloc(cap);
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i < cap.n; i++) {
      const xc = cap.colX(i) - minX;
      const a = Math.max(0, Math.floor(xc - res / 2));
      const b = Math.min(W - 1, Math.ceil(xc + res / 2) - 1);
      let best = NaN;
      for (let x = a; x <= b; x++) {
        const t = top[x]!;
        if (!Number.isNaN(t) && !(t >= best)) best = t;
      }
      cap.base[i] = Number.isNaN(best) ? NaN : minT + best;
      if (!Number.isNaN(best)) {
        lo = Math.min(lo, cap.base[i]!);
        hi = Math.max(hi, cap.base[i]!);
      }
    }
    if (!Number.isFinite(lo)) return false;
    this.offsetInHost(cap, r, scale);
    cap.cx = cap.x0;
    cap.cw = cap.n * res;
    cap.cy = Math.floor(lo - d * 2.3 - 2);
    cap.ch = Math.ceil(hi + d * 0.7 + 6 - cap.cy);
    return true;
  }

  /** A box's top edge with its rounded corners. */
  private measureBox(cap: Cap, r: DOMRect, scale: number): boolean {
    const el = cap.el;
    const cs = getComputedStyle(el);
    const W = el.offsetWidth;
    const H = el.offsetHeight;
    const d = cap.spec.depth;
    cap.depth = d;
    this.offsetInHost(cap, r, scale);
    // Snow rises above the edge: a host that clips would cut it off.
    const clips = (s: CSSStyleDeclaration) => s.overflowX !== 'visible' || s.overflowY !== 'visible';
    if (cap.host === el ? clips(cs) : clips(getComputedStyle(cap.host)) && cap.oy < d * 2.4) return false;
    const rl = radiusPx(cs.borderTopLeftRadius, W, H);
    const rr = radiusPx(cs.borderTopRightRadius, W, H);
    const res = cap.res;
    const pad = Math.ceil(Math.min(d * 0.6, 6) + 2);
    cap.x0 = -pad;
    cap.n = Math.ceil((W + pad * 2) / res);
    this.alloc(cap);
    for (let i = 0; i < cap.n; i++) {
      const x = cap.colX(i);
      let y: number;
      if (x < 0 || x > W) y = NaN;
      else if (x < rl) y = rl - Math.sqrt(Math.max(0, rl * rl - (rl - x) * (rl - x)));
      else if (x > W - rr) y = rr - Math.sqrt(Math.max(0, rr * rr - (x - (W - rr)) * (x - (W - rr))));
      else y = 0;
      cap.base[i] = y;
    }
    cap.cx = cap.x0;
    cap.cw = cap.n * res;
    cap.cy = Math.floor(-d * 2.4 - 2);
    cap.ch = Math.ceil(Math.max(rl, rr, d) * 0.7 + 6 - cap.cy);
    return true;
  }

  private alloc(cap: Cap): void {
    const n = cap.n;
    cap.base = new Float32Array(n);
    cap.h = new Float32Array(n);
    cap.target = new Float32Array(n);
    cap.hang = new Float32Array(n);
    cap.cut = new Uint8Array(n);
  }

  /**
   * Lays the snow: deeper and shallower drifts, thin on slopes, rounding off
   * toward the edges, then settled so nothing is steeper than snow can hold.
   */
  private shape(cap: Cap): void {
    const { n, base, target, hang, res, cut } = cap;
    const d = cap.depth;
    const drift = wave();
    const lip = wave();
    const jump = Math.max(res * 2.2, d * 0.6);
    for (let i = 0; i < n; i++) {
      const a = base[i]!;
      const b = i + 1 < n ? base[i + 1]! : NaN;
      cut[i] = Number.isNaN(a) || Number.isNaN(b) || Math.abs(b - a) > jump ? 1 : 0;
    }
    // Columns to the nearest edge on either side.
    const left = new Float32Array(n);
    const right = new Float32Array(n);
    for (let i = 0, run = 0; i < n; i++) {
      run = Number.isNaN(base[i]!) ? 0 : i > 0 && cut[i - 1] ? 1 : run + 1;
      left[i] = run;
    }
    for (let i = n - 1, run = 0; i >= 0; i--) {
      run = Number.isNaN(base[i]!) ? 0 : cut[i] ? 1 : run + 1;
      right[i] = run;
    }
    for (let i = 0; i < n; i++) {
      const b = base[i]!;
      if (Number.isNaN(b)) {
        target[i] = 0;
        continue;
      }
      const x = cap.colX(i);
      const bl = i > 0 && !cut[i - 1] ? base[i - 1]! : b;
      const br = !cut[i] ? base[i + 1]! : b;
      const slope = Math.abs(br - bl) / (2 * res);
      const onSlope = clamp(1.3 - slope * 0.8, 0, 1);
      const edge = (Math.min(left[i]!, right[i]!) - 0.5) * res;
      const round = Math.sqrt(clamp(edge / (d * 0.95), 0, 1));
      target[i] = d * (0.66 + 0.62 * drift(x)) * onSlope * round;
      hang[i] = 0.35 + 0.65 * lip(x * 2.3);
    }
    cap.h.set(target);
    for (let p = 0; p < 40; p++) if (this.relax(cap, false) < 0.001) break;
    target.set(cap.h);
    cap.deficit = 0;
    cap.unsettled = false;
    // A few glints in the snow.
    cap.sparkles = [];
    const want = Math.round((n * res) / 26);
    for (let s = 0; s < want; s++) {
      const i = Math.floor(Math.random() * n);
      if (target[i]! > 1.5) cap.sparkles.push({ i, f: 0.1 + Math.random() * 0.5, ph: Math.random() * Math.PI * 2 });
    }
  }

  /**
   * One pass of slumping: snow steeper than its angle of repose slides to
   * the lower neighbor. With `spill`, what piles past a lip falls off.
   * Returns how much moved.
   */
  private relax(cap: Cap, spill: boolean): number {
    const { n, base, h, res, cut } = cap;
    const step = res * 1.35;
    let moved = 0;
    for (let i = 0; i < n - 1; i++) {
      if (cut[i]) continue;
      const bi = base[i]!;
      const bj = base[i + 1]!;
      const diff = bj - h[i + 1]! - (bi - h[i]!);
      if (diff > step) {
        const m = Math.min(h[i]!, (diff - step) * 0.5);
        h[i] = h[i]! - m;
        h[i + 1] = h[i + 1]! + m;
        moved += m;
      } else if (diff < -step) {
        const m = Math.min(h[i + 1]!, (-diff - step) * 0.5);
        h[i + 1] = h[i + 1]! - m;
        h[i] = h[i]! + m;
        moved += m;
      }
    }
    if (spill) {
      // An edge column holds only so much: the rest drops off the lip.
      for (let i = 0; i < n; i++) {
        if (Number.isNaN(base[i]!)) continue;
        const edge = i === 0 || cut[i - 1] || cut[i];
        if (!edge) continue;
        const hold = cap.target[i]! * 1.5 + 1.2;
        if (h[i]! > hold) {
          const m = h[i]! - hold;
          h[i] = hold;
          moved += m;
          this.fling(cap, i, m * res, 0, 40, 30, 1);
        }
      }
    }
    if (moved > 0) cap.dirty = true;
    return moved;
  }

  // ------------------------------------------------------------------
  // The frame
  // ------------------------------------------------------------------

  private frame = (now: number) => {
    this.raf = requestAnimationFrame(this.frame);
    const dt = clamp((now - this.last) / 1000, 0.001, 0.05);
    this.last = now;
    if (now - this.shownAt > 200) {
      this.shownAt = now;
      for (const cap of this.caps.values()) {
        // Out of sight also when a panel or a drawer lies over it: its canvas can sit
        // above a panel that hides the element's own text (a full-screen sheet on phones).
        const shown = this.isShown(cap.el) && !this.covered(cap.el);
        if (shown !== cap.shown) cap.canvas.style.visibility = shown ? '' : 'hidden';
        cap.shown = shown;
      }
    }
    const moving = this.movingElements();
    const vis = this.visible;
    vis.length = 0;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let measured = 0;
    for (const cap of this.caps.values()) {
      if (!cap.el.isConnected) continue;
      if (cap.canvas.parentElement !== cap.host) {
        // The element's content was replaced, and the canvas with it.
        cap.host.appendChild(cap.canvas);
        cap.needsMeasure = true;
      }
      if (!cap.shown) {
        cap.onScreen = false;
        cap.hasPrev = false;
        continue;
      }
      if (cap.needsMeasure && measured < 4) {
        measured++;
        this.measure(cap, now);
      }
      if (cap.off || cap.needsMeasure) continue;
      const r = cap.canvas.getBoundingClientRect();
      if (r.width < 1 || r.bottom < 0 || r.top > vh || r.right < 0 || r.left > vw) {
        cap.onScreen = false;
        cap.hasPrev = false;
        continue;
      }
      cap.onScreen = true;
      cap.sx = r.left;
      cap.sy = r.top;
      cap.sw = r.width;
      cap.sh = r.height;
      cap.scale = r.width / cap.cw || 1;
      if (cap.host !== cap.el && this.hostShifted(cap, r)) {
        cap.needsMeasure = true;
        continue;
      }
      this.motion(cap, now, dt, moving);
      vis.push(cap);
    }
    for (const cap of vis) {
      if (cap.unsettled) cap.unsettled = this.relax(cap, true) + this.relax(cap, true) > 0.002;
    }
    if (now - this.regrowAt > 250) {
      this.regrow((now - this.regrowAt) / 1000);
      this.regrowAt = now;
    }
    this.flakes(now);
    this.stepClumps(now, dt);
    if (this.quality === 2 && !this.calm && now - this.twinkleAt > 110) {
      this.twinkleAt = now;
      for (const cap of vis) if (cap.sparkles.length) cap.dirty = true;
    }
    const every = this.quality === 2 ? 16 : this.quality === 1 ? 33 : 66;
    for (const cap of vis) {
      if (cap.dirty && now - cap.drawnAt >= every) this.draw(cap, now);
    }
    this.drawOverlay();
  };

  /** An outer cap's element moved inside its host (layout changed): place the snow again. */
  private hostShifted(cap: Cap, canvasRect: DOMRect): boolean {
    const er = cap.el.getBoundingClientRect();
    const ex = canvasRect.left - cap.cx * cap.scale;
    const ey = canvasRect.top - cap.cy * cap.scale;
    return Math.abs(er.left - ex) > 1.5 || Math.abs(er.top - ey) > 1.5;
  }

  /** Whether the element can be seen at all (rendered, not hidden, not fully transparent). */
  private isShown(el: HTMLElement): boolean {
    const check = (el as HTMLElement & { checkVisibility?: (o?: object) => boolean }).checkVisibility;
    if (check) return check.call(el, { opacityProperty: true, visibilityProperty: true, checkOpacity: true, checkVisibilityCSS: true });
    if (!el.getClientRects().length) return false;
    for (let e: Element | null = el; e; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (cs.opacity === '0' || cs.visibility === 'hidden') return false;
    }
    return true;
  }

  /** Something else is drawn over the element where its snow lies (a panel, a drawer, a dialog). */
  private covered(el: HTMLElement): boolean {
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return false;
    const x = r.left + r.width / 2;
    const y = r.top + Math.min(r.height / 2, 10);
    if (x < 0 || y < 0 || x >= window.innerWidth || y >= window.innerHeight) return false;
    const hit = document.elementFromPoint(x, y);
    return !!hit && !el.contains(hit) && !hit.contains(el);
  }

  /** Elements moved by a running animation or transition (their snow rides along, it does not fly off). */
  private movingElements(): Set<Element> | null {
    const all = document.getAnimations?.();
    if (!all?.length) return null;
    let set: Set<Element> | null = null;
    for (const a of all) {
      if (a.playState !== 'running') continue;
      const eff = a.effect as KeyframeEffect | null;
      const t = eff?.target;
      if (!t || eff.pseudoElement) continue;
      let moves = this.moveAnim.get(a);
      if (moves === undefined) {
        moves = false;
        try {
          for (const kf of eff.getKeyframes()) {
            for (const p in kf) {
              if (/^(transform|translate|scale|rotate|top|left|right|bottom|inset|margin)/.test(p)) moves = true;
            }
          }
        } catch {
          moves = true;
        }
        this.moveAnim.set(a, moves);
      }
      if (moves) (set ??= new Set()).add(t);
    }
    return set;
  }

  /**
   * The element's motion on screen: a sharp start, stop or turn leaves the
   * snow behind (it keeps the velocity it had and comes off).
   */
  private motion(cap: Cap, now: number, dt: number, moving: Set<Element> | null): void {
    const x = cap.sx;
    const y = cap.sy;
    let animated = false;
    if (moving) for (let e: Element | null = cap.el; e && !animated; e = e.parentElement) animated = moving.has(e);
    if (!cap.hasPrev || now < cap.settleUntil || animated || Math.hypot(x - cap.px, y - cap.py) > 200) {
      cap.hasPrev = true;
      cap.px = x;
      cap.py = y;
      cap.vx = 0;
      cap.vy = 0;
      return;
    }
    const vx = (x - cap.px) / dt;
    const vy = (y - cap.py) / dt;
    const a = Math.hypot(vx - cap.vx, vy - cap.vy) / dt;
    if (a > SHAKE_A0) {
      const frac = Math.min(0.22, (a - SHAKE_A0) / SHAKE_A1);
      this.shed(cap, frac, cap.vx, cap.vy, 40, 0.95);
    }
    cap.px = x;
    cap.py = y;
    cap.vx = vx;
    cap.vy = vy;
  }

  /** Snow builds back up toward its drifts; landing flakes do the visible part. */
  private regrow(dt: number): void {
    const f = 1 - Math.exp(-dt / REGROW_S);
    for (const cap of this.caps.values()) {
      if (cap.off || cap.needsMeasure) continue;
      const { h, target } = cap;
      let miss = 0;
      let all = 0;
      let changed = false;
      for (let i = 0; i < cap.n; i++) {
        const t = target[i]!;
        all += t;
        const gap = t - h[i]!;
        if (gap <= 0) continue;
        if (gap < 0.05) {
          h[i] = t;
          changed = true;
          continue;
        }
        h[i] = h[i]! + gap * f;
        miss += gap;
        changed = true;
      }
      cap.deficit = all > 0 ? miss / all : 0;
      if (changed) cap.dirty = true;
    }
  }

  /** Now and then a flake drifts down onto snow that was wiped away. */
  private flakes(now: number): void {
    if (!this.particles || this.quality === 0) return;
    const every = this.quality === 2 ? 140 : 300;
    if (now - this.flakeAt < every) return;
    this.flakeAt = now;
    const want = this.visible.filter((c) => c.deficit > 0.12);
    if (!want.length) return;
    const cap = want[Math.floor(Math.random() * want.length)]!;
    const x = cap.sx + Math.random() * cap.sw;
    const y = cap.sy - 20 - Math.random() * 120;
    if (y < -10) return;
    this.spawn({ x, y, vx: (Math.random() - 0.5) * 20, vy: 40 + Math.random() * 35, r: 1 + Math.random() * 0.9, life: 8, born: now, from: null, to: cap, flake: true, ph: Math.random() * 6.28 });
  }

  // ------------------------------------------------------------------
  // Reactions
  // ------------------------------------------------------------------

  private onMove = (e: PointerEvent) => {
    if (!this.active) return;
    const now = performance.now();
    const p = this.ptr;
    const fresh = now - p.t > 120;
    const dt = Math.max(0.004, (now - p.t) / 1000);
    const x0 = fresh ? e.clientX : p.x;
    const y0 = fresh ? e.clientY : p.y;
    p.x = e.clientX;
    p.y = e.clientY;
    p.t = now;
    if (fresh) return;
    const vx = (e.clientX - x0) / dt;
    const vy = (e.clientY - y0) / dt;
    const radius = e.pointerType === 'touch' ? 22 : e.pointerType === 'pen' ? 10 : 13;
    this.brush(x0, y0, e.clientX, e.clientY, vx, vy, radius, now);
  };

  /** The pointer sweeps through the snow from one point to the next. */
  private brush(x0: number, y0: number, x1: number, y1: number, vx: number, vy: number, radius: number, now: number): void {
    const minX = Math.min(x0, x1) - radius * 2;
    const maxX = Math.max(x0, x1) + radius * 2;
    const minY = Math.min(y0, y1) - radius * 2;
    const maxY = Math.max(y0, y1) + radius * 2;
    let hit: Element | null | undefined;
    for (const cap of this.visible) {
      if (maxX < cap.sx || minX > cap.sx + cap.sw || maxY < cap.sy || minY > cap.sy + cap.sh) continue;
      // Only snow the pointer can reach: not under a panel that covers it.
      if (hit === undefined) hit = document.elementFromPoint(x1, y1);
      if (hit && !(cap.el.contains(hit) || hit.contains(cap.el) || cap.host.contains(hit))) continue;
      const len = Math.hypot(x1 - x0, y1 - y0);
      const steps = clamp(Math.ceil(len / (radius * 0.6)), 1, 24);
      const speed = Math.hypot(vx, vy);
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        this.sweep(cap, x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, vx, vy, speed, radius, now);
      }
    }
  }

  private sweep(cap: Cap, X: number, Y: number, vx: number, vy: number, speed: number, radius: number, now: number): void {
    const lx = cap.cx + (X - cap.sx) / cap.scale;
    const ly = cap.cy + (Y - cap.sy) / cap.scale;
    const rx = radius / cap.scale;
    const ry = rx * (cap.spec.kind === 'glyph' ? 1.6 : 1.25);
    const { res, base, h } = cap;
    const i0 = Math.max(0, Math.floor((lx - rx - cap.x0) / res));
    const i1 = Math.min(cap.n - 1, Math.ceil((lx + rx - cap.x0) / res));
    // Slow strokes push the snow along, fast ones throw it.
    const k = clamp(speed / 520, 0.22, 1);
    const push = 0.5 - 0.35 * k;
    let removed = 0;
    let firstI = -1;
    let lastI = -1;
    for (let i = i0; i <= i1; i++) {
      const b = base[i]!;
      const hv = h[i]!;
      if (Number.isNaN(b) || hv < 0.05) continue;
      const dx = (cap.colX(i) - lx) / rx;
      if (dx <= -1 || dx >= 1) continue;
      const half = ry * Math.sqrt(1 - dx * dx);
      if (ly - half > b + 1 || ly + half < b - hv) continue;
      const keep = clamp(b - (ly + half), 0, hv);
      const cut = (hv - keep) * k;
      if (cut <= 0.01) continue;
      h[i] = hv - cut;
      removed += cut * res;
      if (firstI < 0) firstI = i;
      lastI = i;
      if (Math.random() < 0.35) this.fling(cap, i, cut * res * (1 - push) * 2.8, vx, vy - 140, 50, 0.6, now);
    }
    if (removed <= 0) return;
    cap.dirty = true;
    cap.unsettled = true;
    // The pushed part piles up just ahead of the stroke.
    const dir = vx > 40 ? 1 : vx < -40 ? -1 : 0;
    const amount = removed * push;
    if (dir === 0) {
      this.pile(cap, firstI - 1, -1, amount / 2);
      this.pile(cap, lastI + 1, 1, amount / 2);
    } else this.pile(cap, dir > 0 ? lastI + 1 : firstI - 1, dir, amount);
  }

  /** Lays `vol` (local px²) on a few columns from `start` in direction `dir`, as far as the surface goes. */
  private pile(cap: Cap, start: number, dir: number, vol: number): void {
    const span = Math.max(2, Math.round(cap.depth / cap.res));
    let w = 0;
    const cols: number[] = [];
    for (let s = 0, i = start; s < span && i >= 0 && i < cap.n; s++, i += dir) {
      if (Number.isNaN(cap.base[i]!)) break;
      cols.push(i);
      if (cap.cut[dir > 0 ? i : i - 1]) break;
      w += span - s;
    }
    if (!cols.length) return;
    cols.forEach((i, s) => {
      cap.h[i] = Math.min(cap.target[i]! * 2 + 2, cap.h[i]! + (vol * (span - s)) / w / cap.res);
    });
  }

  private onDown = (e: PointerEvent) => {
    if (!this.active || !(e.target instanceof Element)) return;
    const root = e.target.closest(PRESS_ROOTS);
    if (!root) return;
    for (const cap of this.visible) {
      if (root.contains(cap.el)) this.shed(cap, 0.3, 0, -300, 130);
      else if (cap.el.contains(root)) this.shed(cap, 0.07, 0, -200, 80);
    }
  };

  private onWheel = (e: WheelEvent) => {
    if (!this.active) return;
    const now = performance.now();
    if (now - this.wheelAt < 90) return;
    this.wheelAt = now;
    const dy = Math.abs(e.deltaMode === 1 ? e.deltaY * 40 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY);
    const amt = clamp(dy / 350, 0.1, 1);
    for (const cap of this.visible) this.shed(cap, 0.03 + 0.09 * amt, 0, e.deltaY > 0 ? -(110 + 220 * amt) : 60, 70 + 90 * amt);
  };

  /** A panel scrolled: its own snow shivers off (what scrolls inside it moves and sheds by itself). */
  private onScroll = (e: Event) => {
    if (!this.active) return;
    const t = e.target instanceof Element ? e.target : document.scrollingElement;
    if (!t) return;
    const prev = this.scrollPos.get(t);
    this.scrollPos.set(t, t.scrollTop);
    if (prev === undefined) return;
    const d = Math.abs(t.scrollTop - prev);
    if (d < 2) return;
    const now = performance.now();
    for (const cap of this.visible) {
      if (cap.el !== t) continue;
      if (now - cap.scrollAt < 80) continue;
      cap.scrollAt = now;
      this.shed(cap, Math.min(0.12, d / 900), 0, -120, 60);
    }
  };

  /**
   * Knocks a share of the snow loose all along the element, thrown with
   * (vx, vy) in screen px/s (`carry` of it) plus a random toss of up to `kick`.
   */
  private shed(cap: Cap, frac: number, vx: number, vy: number, kick: number, carry = 1): void {
    const { h, res, base } = cap;
    let any = false;
    for (let i = 0; i < cap.n; i++) {
      if (Number.isNaN(base[i]!) || h[i]! < 0.1) continue;
      const cut = h[i]! * frac * (0.6 + Math.random() * 0.8);
      h[i] = Math.max(0, h[i]! - cut);
      any = true;
      if (Math.random() < 0.3) this.fling(cap, i, cut * res * 3.3, vx, vy, kick, carry);
    }
    if (any) {
      cap.dirty = true;
      cap.unsettled = true;
    }
  }

  /**
   * Throws `vol` (local px²) of snow from column i as clumps: `carry` of the
   * velocity (vx, vy) in screen px/s, plus a random toss of up to `kick`.
   */
  private fling(cap: Cap, i: number, vol: number, vx: number, vy: number, kick: number, carry: number, now = performance.now()): void {
    if (!this.particles || !cap.onScreen) return;
    const count = Math.min(6, Math.floor(vol / CLUMP_VOL + Math.random()));
    if (!count) return;
    const sp = Math.hypot(vx, vy);
    const lim = sp > 1600 ? 1600 / sp : 1;
    for (let c = 0; c < count; c++) {
      const lx = cap.colX(i) + (Math.random() - 0.5) * cap.res;
      const ly = cap.base[i]! - cap.h[i]! * Math.random() - 0.5;
      const ang = Math.random() * Math.PI * 2;
      const kr = Math.random() * kick;
      this.spawn({
        x: cap.sx + (lx - cap.cx) * cap.scale,
        y: cap.sy + (ly - cap.cy) * cap.scale,
        vx: vx * lim * carry * (0.75 + Math.random() * 0.5) + Math.cos(ang) * kr + (Math.random() - 0.5) * 50,
        vy: vy * lim * carry * (0.75 + Math.random() * 0.5) + Math.sin(ang) * kr * 0.6,
        r: (0.8 + Math.random() * 1.6) * Math.max(0.6, cap.scale),
        life: 4,
        born: now,
        from: cap,
        flake: false,
        ph: 0,
      });
    }
  }

  private spawn(c: Clump): void {
    const max = this.quality === 2 ? 320 : this.quality === 1 ? 170 : 70;
    if (this.clumps.length >= max) return;
    this.clumps.push(c);
  }

  /** Clumps fly, fall and land on the snow below (where it can be seen). */
  private stepClumps(now: number, dt: number): void {
    const list = this.clumps;
    if (!list.length) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let w = 0;
    for (let n = 0; n < list.length; n++) {
      const c = list[n]!;
      const py = c.y;
      if (c.flake) {
        c.ph += dt * 2.2;
        c.vx = Math.sin(c.ph) * 18;
        c.x += c.vx * dt;
        c.y += c.vy * dt;
      } else {
        c.vy = Math.min(1400, c.vy + GRAVITY * dt);
        const drag = Math.exp(-1.4 * dt);
        c.vx *= drag;
        c.x += c.vx * dt;
        c.y += c.vy * dt;
      }
      c.life -= dt;
      let gone = c.life <= 0 || c.y > vh + 30 || c.x < -60 || c.x > vw + 60 || (!!c.to && !c.to.shown);
      if (!gone && c.vy > 0) gone = this.land(c, py, now);
      if (!gone) list[w++] = c;
    }
    list.length = w;
    this.overlayDirty = true;
  }

  private land(c: Clump, prevY: number, now: number): boolean {
    for (const cap of this.visible) {
      if (c.x < cap.sx || c.x > cap.sx + cap.sw || c.y < cap.sy || prevY > cap.sy + cap.sh) continue;
      if (c.from === cap && now - c.born < 160) continue;
      const i = Math.floor((cap.cx + (c.x - cap.sx) / cap.scale - cap.x0) / cap.res);
      if (i < 0 || i >= cap.n) continue;
      const b = cap.base[i]!;
      if (Number.isNaN(b)) continue;
      const surf = cap.sy + (b - cap.h[i]! - cap.cy) * cap.scale;
      if (prevY > surf + 2 || c.y < surf) continue;
      const hit = document.elementFromPoint(c.x, Math.min(window.innerHeight - 1, surf + 2));
      if (hit && !(cap.el.contains(hit) || hit.contains(cap.el) || cap.host.contains(hit))) continue;
      const vol = (Math.PI * c.r * c.r * (c.flake ? 1.6 : 1)) / (cap.scale * cap.scale);
      for (let d = -1; d <= 1; d++) {
        const j = i + d;
        if (j < 0 || j >= cap.n || Number.isNaN(cap.base[j]!)) continue;
        cap.h[j] = Math.min(cap.target[j]! * 1.8 + 2, cap.h[j]! + (vol * (d === 0 ? 0.5 : 0.25)) / cap.res);
      }
      cap.dirty = true;
      cap.unsettled = true;
      return true;
    }
    return false;
  }

  // ------------------------------------------------------------------
  // Drawing
  // ------------------------------------------------------------------

  /** The snow as seen from the front: a soft white cap with a cool underside, a bright rim and a few glints. */
  private draw(cap: Cap, now: number): void {
    cap.dirty = false;
    cap.drawnAt = now;
    const ctx = cap.ctx;
    const { n, base, h, hang, res } = cap;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cap.canvas.width, cap.canvas.height);
    ctx.setTransform(cap.k, 0, 0, cap.k, -cap.cx * cap.k, -cap.cy * cap.k);
    const shape = new Path2D();
    const rim = new Path2D();
    const under = new Path2D();
    let lo = Infinity;
    let hi = -Infinity;
    let drawn = false;
    // Displayed height: lightly smoothed so the edge reads soft.
    const cut = cap.cut;
    const sm = (i: number) => {
      const c = h[i]!;
      const l = i > 0 && !cut[i - 1] ? h[i - 1]! : c;
      const r = !cut[i] ? h[i + 1]! : c;
      return c * 0.5 + (l + r) * 0.25;
    };
    let i = 0;
    while (i < n) {
      if (Number.isNaN(base[i]!)) {
        i++;
        continue;
      }
      let j = i;
      let peak = 0;
      while (j + 1 < n && !cut[j]) j++;
      for (let q = i; q <= j; q++) peak = Math.max(peak, h[q]!);
      if (peak < 0.3) {
        i = j + 1;
        continue;
      }
      drawn = true;
      const top = (q: number) => base[q]! - sm(q);
      const bot = (q: number) => base[q]! + Math.min(sm(q) * 0.34, 2.4) * hang[q]!;
      const ha = sm(i);
      const hb = sm(j);
      const xa = cap.colX(i) - res / 2;
      const xb = cap.colX(j) + res / 2;
      const ea = Math.min(ha * 0.45, 2.6);
      const eb = Math.min(hb * 0.45, 2.6);
      // Left lip: from the underside, round over the edge, onto the top.
      shape.moveTo(xa + 0.6, bot(i));
      shape.bezierCurveTo(xa - ea, bot(i) - 0.2, xa - ea * 1.1, base[i]! - ha * 0.7, cap.colX(i), top(i));
      rim.moveTo(xa - ea * 0.6, base[i]! - ha * 0.6);
      rim.quadraticCurveTo(xa - ea * 0.3, top(i) + 0.3, cap.colX(i), top(i) + 0.6);
      for (let q = i + 1; q <= j; q++) {
        const x = cap.colX(q);
        const xm = x - res / 2;
        const ym = (top(q - 1) + top(q)) / 2;
        shape.quadraticCurveTo(cap.colX(q - 1), top(q - 1), xm, ym);
        rim.quadraticCurveTo(cap.colX(q - 1), top(q - 1) + 0.6, xm, ym + 0.6);
        lo = Math.min(lo, top(q));
      }
      shape.lineTo(cap.colX(j), top(j));
      rim.lineTo(cap.colX(j), top(j) + 0.6);
      rim.quadraticCurveTo(xb + eb * 0.3, top(j) + 0.3, xb + eb * 0.6, base[j]! - hb * 0.6);
      // Right lip down to the underside, then back along the underside.
      shape.bezierCurveTo(xb + eb * 1.1, base[j]! - hb * 0.7, xb + eb, bot(j) - 0.2, xb - 0.6, bot(j));
      under.moveTo(xb - 0.6, bot(j));
      for (let q = j; q >= i; q--) {
        shape.lineTo(cap.colX(q), bot(q));
        under.lineTo(cap.colX(q), bot(q));
        hi = Math.max(hi, bot(q));
      }
      shape.lineTo(xa + 0.6, bot(i));
      under.lineTo(xa + 0.6, bot(i));
      shape.closePath();
      lo = Math.min(lo, top(i), top(j));
      i = j + 1;
    }
    if (!drawn) return;
    const g = ctx.createLinearGradient(0, lo, 0, Math.max(hi, lo + 1));
    g.addColorStop(0, '#fbfdff');
    g.addColorStop(0.55, '#eef3fa');
    g.addColorStop(1, '#cfdbeb');
    ctx.fillStyle = g;
    if (this.quality >= 1) {
      ctx.shadowColor = 'rgba(4, 10, 26, 0.5)';
      ctx.shadowBlur = 3.5 * cap.k;
      ctx.shadowOffsetY = 1.4 * cap.k;
    }
    ctx.fill(shape);
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.save();
    ctx.clip(shape);
    // Cool underside where the cap meets what it lies on, bright rim where the light catches it.
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(122, 146, 190, 0.5)';
    ctx.lineWidth = 2.6;
    ctx.stroke(under);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.95)';
    ctx.lineWidth = 1.3;
    ctx.stroke(rim);
    if (this.quality >= 1 && cap.sparkles.length) {
      const t = now / 1000;
      const still = this.quality < 2 || this.calm;
      ctx.fillStyle = '#ffffff';
      for (const s of cap.sparkles) {
        const hv = h[s.i]!;
        if (hv < 1.2) continue;
        const a = still ? 0.55 : 0.15 + 0.85 * Math.pow(Math.max(0, Math.sin(t * 1.7 + s.ph)), 14);
        if (a < 0.08) continue;
        ctx.globalAlpha = a;
        const x = cap.colX(s.i);
        const y = base[s.i]! - hv * (1 - s.f);
        ctx.fillRect(x - 0.6, y - 0.6, 1.2, 1.2);
      }
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }

  private sizeOverlay(): void {
    const o = this.overlay;
    if (!o) return;
    this.ok = Math.min(window.devicePixelRatio || 1, this.quality === 2 ? 1.5 : 1);
    o.width = Math.max(1, Math.round(window.innerWidth * this.ok));
    o.height = Math.max(1, Math.round(window.innerHeight * this.ok));
    this.overlayDirty = true;
  }

  private drawOverlay(): void {
    const ctx = this.octx;
    const dot = this.dot;
    if (!ctx || !dot || !this.overlayDirty) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    this.overlayDirty = this.clumps.length > 0;
    if (!this.clumps.length) return;
    const k = this.ok;
    ctx.setTransform(k, 0, 0, k, 0, 0);
    for (const c of this.clumps) {
      const r = c.r * 1.7;
      ctx.globalAlpha = c.flake ? 0.85 : Math.min(1, c.life * 2);
      ctx.drawImage(dot, c.x - r, c.y - r, r * 2, r * 2);
    }
    ctx.globalAlpha = 1;
  }

  /** A soft round clump of snow: a bright core, a slightly cool rim. */
  private makeDot(): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = c.height = 24;
    const g = c.getContext('2d')!;
    const grad = g.createRadialGradient(10, 10, 0, 12, 12, 12);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.45, 'rgba(246,250,255,0.95)');
    grad.addColorStop(0.7, 'rgba(214,226,244,0.55)');
    grad.addColorStop(1, 'rgba(214,226,244,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 24, 24);
    return c;
  }

  private scratchCtx(): CanvasRenderingContext2D {
    if (!this.scratch) this.scratch = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
    return this.scratch;
  }
}
