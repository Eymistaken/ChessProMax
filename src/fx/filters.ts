import { ColorMatrixFilter, Filter, GlProgram, defaultFilterVert, Rectangle } from 'pixi.js';
import {
  RGBSplitFilter,
  GlitchFilter,
  ZoomBlurFilter,
  ShockwaveFilter,
  BulgePinchFilter,
  GodrayFilter,
  AdvancedBloomFilter,
  CRTFilter,
  OldFilmFilter,
  PixelateFilter,
  DotFilter,
  CrossHatchFilter,
  TwistFilter,
  MotionBlurFilter,
  AdjustmentFilter,
} from 'pixi-filters';
import type { Stage } from '../render/stage.ts';

/* ------------------------------------------------------------------ */
/* Custom GLSL filters (WebGL renderer is forced in Stage.init).       */
/* ------------------------------------------------------------------ */

const HEADER = `
in vec2 vTextureCoord;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform highp vec4 uInputSize;
uniform highp vec4 uOutputFrame;
vec2 screenUV() { return (vTextureCoord * uInputSize.xy) / uOutputFrame.zw; }
vec2 toTex(vec2 suv) { return suv * uOutputFrame.zw * uInputSize.zw; }
float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
`;

function makeFilter(name: string, frag: string, uniforms: Record<string, { value: unknown; type: string }>): Filter {
  return new Filter({
    glProgram: GlProgram.from({ vertex: defaultFilterVert, fragment: HEADER + frag, name }),
    resources: { fx: uniforms },
  });
}

/** Black & white except one hue (Sin City look). */
export function selectiveColorFilter(): Filter {
  return makeFilter(
    'selective-color',
    `
uniform float uAmount;
uniform float uHue;
uniform float uRange;
uniform float uContrast;
vec3 rgb2hsv(vec3 c){
  vec4 K = vec4(0.0, -1.0/3.0, 2.0/3.0, -1.0);
  vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g));
  vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r));
  float d = q.x - min(q.w, q.y);
  float e = 1.0e-10;
  return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + e)), d / (q.x + e), q.x);
}
void main(){
  vec4 c = texture(uTexture, vTextureCoord);
  vec3 hsv = rgb2hsv(c.rgb);
  float dh = abs(hsv.x - uHue); dh = min(dh, 1.0 - dh);
  float keep = (1.0 - smoothstep(uRange * 0.5, uRange, dh)) * smoothstep(0.18, 0.4, hsv.y);
  float l = luma(c.rgb);
  l = clamp((l - 0.5) * uContrast + 0.5, 0.0, 1.0);
  vec3 gray = vec3(l);
  vec3 col = mix(gray, c.rgb * 1.15, keep);
  finalColor = vec4(mix(c.rgb, col, uAmount), c.a);
}`,
    {
      uAmount: { value: 0, type: 'f32' },
      uHue: { value: 0.0, type: 'f32' },
      uRange: { value: 0.08, type: 'f32' },
      uContrast: { value: 1.35, type: 'f32' },
    },
  );
}

/** Anime "impact frame": hard black/white threshold, optionally inverted. */
export function impactFrameFilter(): Filter {
  return makeFilter(
    'impact-frame',
    `
uniform float uMix;
uniform float uThreshold;
uniform float uInvert;
uniform vec3 uTint;
void main(){
  vec4 c = texture(uTexture, vTextureCoord);
  float l = step(uThreshold, luma(c.rgb));
  l = mix(l, 1.0 - l, uInvert);
  vec3 col = mix(vec3(0.0), uTint, l);
  finalColor = vec4(mix(c.rgb, col, uMix), c.a);
}`,
    {
      uMix: { value: 0, type: 'f32' },
      uThreshold: { value: 0.45, type: 'f32' },
      uInvert: { value: 0, type: 'f32' },
      uTint: { value: new Float32Array([1, 1, 1]), type: 'vec3<f32>' },
    },
  );
}

/** Radial chromatic aberration growing toward the edges + lens vignette. */
export function lensFilter(): Filter {
  return makeFilter(
    'lens',
    `
uniform float uAmount;
uniform vec2 uCenter;
uniform float uVignette;
void main(){
  vec2 suv = screenUV();
  vec2 d = suv - uCenter;
  float r = length(d);
  vec2 off = d * r * uAmount;
  float cr = texture(uTexture, toTex(suv + off)).r;
  vec4 cg = texture(uTexture, vTextureCoord);
  float cb = texture(uTexture, toTex(suv - off)).b;
  vec3 col = vec3(cr, cg.g, cb);
  float v = 1.0 - smoothstep(0.35, 0.95, r) * uVignette;
  finalColor = vec4(col * v, cg.a);
}`,
    {
      uAmount: { value: 0, type: 'f32' },
      uCenter: { value: new Float32Array([0.5, 0.5]), type: 'vec2<f32>' },
      uVignette: { value: 0, type: 'f32' },
    },
  );
}

/** Procedural anime speed lines radiating from a center. */
export function speedLinesFilter(): Filter {
  return makeFilter(
    'speed-lines',
    `
uniform float uAmount;
uniform vec2 uCenter;
uniform float uTime;
uniform float uDensity;
uniform vec3 uColor;
uniform float uInner;
uniform float uAspect;
float hash(float n){ return fract(sin(n) * 43758.5453123); }
float noise1(float x){ float i = floor(x); float f = fract(x); return mix(hash(i), hash(i + 1.0), smoothstep(0.0, 1.0, f)); }
void main(){
  vec4 c = texture(uTexture, vTextureCoord);
  vec2 suv = screenUV();
  vec2 d = suv - uCenter;
  d.x *= uAspect;
  float r = length(d);
  float a = atan(d.y, d.x) / 6.2831853 + 0.5;
  float n = noise1(a * uDensity + floor(uTime * 24.0) * 13.0);
  float line = smoothstep(0.62, 0.9, n);
  float radial = smoothstep(uInner, uInner + 0.35, r);
  float m = line * radial * uAmount;
  finalColor = vec4(mix(c.rgb, uColor, m), c.a);
}`,
    {
      uAmount: { value: 0, type: 'f32' },
      uCenter: { value: new Float32Array([0.5, 0.5]), type: 'vec2<f32>' },
      uTime: { value: 0, type: 'f32' },
      uDensity: { value: 180, type: 'f32' },
      uColor: { value: new Float32Array([1, 1, 1]), type: 'vec3<f32>' },
      uInner: { value: 0.18, type: 'f32' },
      uAspect: { value: 1.6, type: 'f32' },
    },
  );
}

/** Teal & orange / custom split-tone color grade with strength. */
export function splitToneFilter(): Filter {
  return makeFilter(
    'split-tone',
    `
uniform float uAmount;
uniform vec3 uShadow;
uniform vec3 uHighlight;
uniform float uContrast;
uniform float uSaturation;
void main(){
  vec4 c = texture(uTexture, vTextureCoord);
  float l = luma(c.rgb);
  vec3 col = mix(vec3(l), c.rgb, uSaturation);
  col = (col - 0.5) * uContrast + 0.5;
  vec3 tone = mix(uShadow, uHighlight, smoothstep(0.15, 0.85, l));
  col = col * mix(vec3(1.0), tone * 1.6, 0.55);
  finalColor = vec4(mix(c.rgb, clamp(col, 0.0, 1.0), uAmount), c.a);
}`,
    {
      uAmount: { value: 0, type: 'f32' },
      uShadow: { value: new Float32Array([0.1, 0.45, 0.5]), type: 'vec3<f32>' },
      uHighlight: { value: new Float32Array([1.0, 0.62, 0.3]), type: 'vec3<f32>' },
      uContrast: { value: 1.15, type: 'f32' },
      uSaturation: { value: 1.1, type: 'f32' },
    },
  );
}

/** VHS-style scan offset + color bleed. */
export function vhsFilter(): Filter {
  return makeFilter(
    'vhs',
    `
uniform float uAmount;
uniform float uTime;
float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main(){
  vec2 suv = screenUV();
  float band = step(0.985, hash(vec2(floor(suv.y * 60.0), floor(uTime * 20.0))));
  float wob = sin(suv.y * 240.0 + uTime * 30.0) * 0.0015 + band * 0.03 * (hash(vec2(uTime, suv.y)) - 0.5);
  vec2 uv = suv + vec2(wob * uAmount * 3.0, 0.0);
  vec3 col;
  col.r = texture(uTexture, toTex(uv + vec2(0.004 * uAmount, 0.0))).r;
  col.g = texture(uTexture, toTex(uv)).g;
  col.b = texture(uTexture, toTex(uv - vec2(0.004 * uAmount, 0.0))).b;
  float scan = 0.92 + 0.08 * sin(suv.y * 900.0);
  col *= mix(1.0, scan, uAmount);
  col += (hash(suv * 500.0 + uTime) - 0.5) * 0.08 * uAmount;
  vec4 c = texture(uTexture, vTextureCoord);
  finalColor = vec4(mix(c.rgb, col, uAmount), c.a);
}`,
    {
      uAmount: { value: 0, type: 'f32' },
      uTime: { value: 0, type: 'f32' },
    },
  );
}

/** Three-stop duotone/tritone: luminance mapped onto a color ramp. */
export function duotoneFilter(): Filter {
  return makeFilter(
    'duotone',
    `
uniform float uAmount;
uniform vec3 uC0;
uniform vec3 uC1;
uniform vec3 uC2;
uniform float uContrast;
void main(){
  vec4 c = texture(uTexture, vTextureCoord);
  float l = luma(c.rgb);
  l = clamp((l - 0.5) * uContrast + 0.5, 0.0, 1.0);
  vec3 ramp = mix(mix(uC0, uC1, smoothstep(0.0, 0.55, l)), uC2, smoothstep(0.55, 1.0, l));
  finalColor = vec4(mix(c.rgb, ramp * c.a, uAmount), c.a);
}`,
    {
      uAmount: { value: 0, type: 'f32' },
      uC0: { value: new Float32Array([0.02, 0.0, 0.0]), type: 'vec3<f32>' },
      uC1: { value: new Float32Array([0.62, 0.02, 0.02]), type: 'vec3<f32>' },
      uC2: { value: new Float32Array([1.0, 0.55, 0.5]), type: 'vec3<f32>' },
      uContrast: { value: 1.25, type: 'f32' },
    },
  );
}

/** Graphic-novel ink: hard contrast, few gray levels, paper grain. */
export function inkFilter(): Filter {
  return makeFilter(
    'ink',
    `
uniform float uAmount;
uniform float uLevels;
uniform float uTime;
float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main(){
  vec4 c = texture(uTexture, vTextureCoord);
  vec2 suv = screenUV();
  float l = luma(c.rgb);
  l = smoothstep(0.18, 0.82, l);
  l = floor(l * uLevels + 0.5) / uLevels;
  l += (hash(suv * 900.0 + uTime) - 0.5) * 0.07;
  finalColor = vec4(mix(c.rgb, vec3(clamp(l, 0.0, 1.0)) * c.a, uAmount), c.a);
}`,
    {
      uAmount: { value: 0, type: 'f32' },
      uLevels: { value: 3, type: 'f32' },
      uTime: { value: 0, type: 'f32' },
    },
  );
}

/**
 * Sprite filter: dark silhouette shading with a bright rim on the edge that
 * faces the light (cinematic close-up of a piece in darkness).
 */
export function rimLightFilter(): Filter {
  return makeFilter(
    'rim-light',
    `
uniform vec2 uDir;
uniform float uDist;
uniform vec3 uRim;
uniform float uRimStrength;
uniform vec3 uBase;
uniform float uFalloff;
void main(){
  vec4 c = texture(uTexture, vTextureCoord);
  if (c.a < 0.002) { finalColor = vec4(0.0); return; }
  vec2 px = uInputSize.zw;
  float a1 = texture(uTexture, vTextureCoord + uDir * uDist * px).a;
  float a2 = texture(uTexture, vTextureCoord + uDir * uDist * 0.45 * px).a;
  float rim = c.a * (1.0 - min(a1, a2));
  vec2 uv = screenUV();
  float shade = clamp(0.32 + dot(uv - 0.5, uDir) * uFalloff, 0.05, 1.0);
  float l = luma(c.rgb / max(c.a, 0.001));
  vec3 base = uBase * mix(0.35, 1.0, l) * shade;
  vec3 col = base + uRim * rim * uRimStrength;
  finalColor = vec4(col * c.a, c.a);
}`,
    {
      uDir: { value: new Float32Array([-0.8, -0.6]), type: 'vec2<f32>' },
      uDist: { value: 14, type: 'f32' },
      uRim: { value: new Float32Array([1, 1, 1]), type: 'vec3<f32>' },
      uRimStrength: { value: 1.6, type: 'f32' },
      uBase: { value: new Float32Array([0.55, 0.55, 0.58]), type: 'vec3<f32>' },
      uFalloff: { value: 1.6, type: 'f32' },
    },
  );
}

/* ------------------------------------------------------------------ */
/* Filter bank: lazily constructed, ordered, reference counted.        */
/* ------------------------------------------------------------------ */

export type FilterName =
  | 'grade'
  | 'adjust'
  | 'splitTone'
  | 'selective'
  | 'bulge'
  | 'twist'
  | 'shockwave'
  | 'zoomBlur'
  | 'motionBlur'
  | 'godray'
  | 'bloom'
  | 'lens'
  | 'speedLines'
  | 'rgbSplit'
  | 'glitch'
  | 'vhs'
  | 'pixelate'
  | 'dot'
  | 'crossHatch'
  | 'crt'
  | 'oldFilm'
  | 'impact'
  | 'duotone'
  | 'ink';

const ORDER: FilterName[] = [
  'bulge',
  'twist',
  'shockwave',
  'zoomBlur',
  'motionBlur',
  'godray',
  'bloom',
  'grade',
  'adjust',
  'splitTone',
  'selective',
  'duotone',
  'ink',
  'speedLines',
  'lens',
  'rgbSplit',
  'glitch',
  'vhs',
  'pixelate',
  'dot',
  'crossHatch',
  'crt',
  'oldFilm',
  'impact',
];

/** Filters too heavy for the low quality tier. */
const HEAVY: FilterName[] = ['bloom', 'godray', 'zoomBlur', 'motionBlur', 'crt', 'oldFilm', 'crossHatch'];

export class FilterBank {
  private made = new Map<FilterName, Filter>();
  private holds = new Map<FilterName, number>();
  private stage: Stage;
  private area = new Rectangle();
  allowHeavy = true;

  constructor(stage: Stage) {
    this.stage = stage;
    stage.onResize((l) => {
      this.area.width = l.w;
      this.area.height = l.h;
    });
    this.area.width = stage.layout.w;
    this.area.height = stage.layout.h;
    stage.scene.filterArea = this.area;
  }

  isHeavy(name: FilterName): boolean {
    return HEAVY.includes(name);
  }

  get<T extends Filter = Filter>(name: FilterName): T {
    let f = this.made.get(name);
    if (!f) {
      f = this.create(name);
      this.made.set(name, f);
    }
    return f as T;
  }

  private create(name: FilterName): Filter {
    switch (name) {
      case 'grade':
        return new ColorMatrixFilter();
      case 'adjust':
        return new AdjustmentFilter();
      case 'splitTone':
        return splitToneFilter();
      case 'selective':
        return selectiveColorFilter();
      case 'bulge':
        return new BulgePinchFilter({ radius: 200, strength: 0 });
      case 'twist':
        return new TwistFilter({ radius: 200, angle: 0 });
      case 'shockwave':
        return new ShockwaveFilter({ amplitude: 30, wavelength: 160, speed: 900, brightness: 1.15, radius: -1 });
      case 'zoomBlur':
        return new ZoomBlurFilter({ strength: 0, innerRadius: 60 });
      case 'motionBlur':
        return new MotionBlurFilter({ velocity: { x: 0, y: 0 }, kernelSize: 9 });
      case 'godray':
        return new GodrayFilter({ angle: 25, gain: 0.55, lacunarity: 2.6, alpha: 0, parallel: false });
      case 'bloom': {
        const f = new AdvancedBloomFilter({ threshold: 0.55, bloomScale: 0, brightness: 1, blur: 6, quality: 4 });
        f.resolution = 0.5;
        return f;
      }
      case 'lens':
        return lensFilter();
      case 'speedLines':
        return speedLinesFilter();
      case 'rgbSplit':
        return new RGBSplitFilter({ red: { x: 0, y: 0 }, green: { x: 0, y: 0 }, blue: { x: 0, y: 0 } });
      case 'glitch':
        return new GlitchFilter({ slices: 8, offset: 40, fillMode: 2, average: false });
      case 'vhs':
        return vhsFilter();
      case 'pixelate':
        return new PixelateFilter(8);
      case 'dot':
        return new DotFilter({ scale: 1, angle: 5, grayscale: false });
      case 'crossHatch':
        return new CrossHatchFilter();
      case 'crt':
        return new CRTFilter({ curvature: 2, lineWidth: 2, lineContrast: 0.3, noise: 0.15, vignetting: 0.35 });
      case 'oldFilm':
        return new OldFilmFilter({ sepia: 0.5, noise: 0.25, scratch: 0.5, scratchDensity: 0.4, vignetting: 0.35 });
      case 'impact':
        return impactFrameFilter();
      case 'duotone':
        return duotoneFilter();
      case 'ink':
        return inkFilter();
    }
  }

  /** Add a filter to the scene (ref-counted). Returns null if not allowed. */
  acquire<T extends Filter = Filter>(name: FilterName): T | null {
    if (!this.allowHeavy && HEAVY.includes(name)) return null;
    const f = this.get<T>(name);
    this.holds.set(name, (this.holds.get(name) ?? 0) + 1);
    this.apply();
    return f;
  }

  release(name: FilterName): void {
    const n = (this.holds.get(name) ?? 0) - 1;
    if (n <= 0) this.holds.delete(name);
    else this.holds.set(name, n);
    this.apply();
  }

  isActive(name: FilterName): boolean {
    return (this.holds.get(name) ?? 0) > 0;
  }

  releaseAll(): void {
    this.holds.clear();
    this.apply();
  }

  private apply(): void {
    const list: Filter[] = [];
    for (const n of ORDER) if ((this.holds.get(n) ?? 0) > 0) list.push(this.get(n));
    this.stage.setFilters(list);
  }

  /** Per-frame uniform updates for time-driven filters. */
  update(time: number, dtMs: number): void {
    if (this.isActive('speedLines')) (this.get('speedLines').resources.fx as any).uniforms.uTime = time;
    if (this.isActive('vhs')) (this.get('vhs').resources.fx as any).uniforms.uTime = time;
    if (this.isActive('ink')) (this.get('ink').resources.fx as any).uniforms.uTime = Math.floor(time * 12);
    if (this.isActive('godray')) (this.get<GodrayFilter>('godray')).time += dtMs / 1000 * 0.6;
    if (this.isActive('crt')) {
      const crt = this.get<CRTFilter>('crt');
      crt.time += dtMs / 1000 * 2;
      crt.seed = Math.random();
    }
    if (this.isActive('oldFilm')) this.get<OldFilmFilter>('oldFilm').seed = Math.random();
  }
}

export function uniforms(f: Filter): Record<string, any> {
  return (f.resources.fx as any).uniforms;
}
