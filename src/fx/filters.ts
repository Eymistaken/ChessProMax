import { BlurFilter, ColorMatrixFilter, Container, Filter, GlProgram, RenderTexture, defaultFilterVert, Rectangle, Sprite, Texture } from 'pixi.js';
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
  GlowFilter,
  OutlineFilter,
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

function makeFilter(name: string, frag: string, uniforms: Record<string, { value: unknown; type: string }>, precision: 'mediump' | 'highp' = 'mediump'): Filter {
  return new Filter({
    glProgram: GlProgram.from({ vertex: defaultFilterVert, fragment: HEADER + frag, name, preferredFragmentPrecision: precision }),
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

/**
 * A blow on the board: the picture quivers like jelly in rings around the hit
 * (strongest there, gone a few squares out) and bulges toward the viewer for a
 * moment. Works in pixels, so it needs high precision on phones.
 */
export function joltFilter(): Filter {
  return makeFilter(
    'jolt',
    `
uniform vec2 uHit;
uniform float uUnit;
uniform float uWave;
uniform float uPhase;
uniform float uPunch;
uniform float uSplit;
void main(){
  vec2 px = vTextureCoord * uInputSize.xy;
  vec2 d = px - uHit;
  float r = length(d) / uUnit;
  vec2 dir = d / max(1.0, length(d));
  // The quiver runs outward and weakens; the spot under the piece stays put.
  float quiver = sin(r * 2.1 - uPhase) * exp(-r * 0.34) * smoothstep(0.1, 1.1, r) * uWave;
  float swell = exp(-r * r / 14.0) * uPunch;
  vec2 hi = uOutputFrame.zw - 1.0;
  vec2 src = px - dir * quiver * uUnit - d * swell;
  vec4 c = texture(uTexture, clamp(src, vec2(1.0), hi) * uInputSize.zw);
  if (uSplit > 0.001) {
    vec2 o = dir * uSplit * uUnit * min(1.0, r * 0.4);
    c.r = texture(uTexture, clamp(src + o, vec2(1.0), hi) * uInputSize.zw).r;
    c.b = texture(uTexture, clamp(src - o, vec2(1.0), hi) * uInputSize.zw).b;
  }
  finalColor = c;
}`,
    {
      uHit: { value: new Float32Array([0, 0]), type: 'vec2<f32>' },
      uUnit: { value: 64, type: 'f32' },
      uWave: { value: 0, type: 'f32' },
      uPhase: { value: 0, type: 'f32' },
      uPunch: { value: 0, type: 'f32' },
      uSplit: { value: 0, type: 'f32' },
    },
    'highp',
  );
}

/**
 * Night over the board while a piece is in the air: everything that stands
 * there sinks into the dark, loses its color and goes out of focus. A pool of
 * the piece's own light follows it over the squares.
 */
export function nightFilter(): Filter {
  return makeFilter(
    'night',
    `
uniform float uAmount;
uniform float uBlur;
uniform float uKeep;
uniform vec2 uAt;
uniform float uUnit;
uniform float uPool;
uniform vec3 uColor;
void main(){
  vec2 px = vTextureCoord * uInputSize.xy;
  vec2 hi = uOutputFrame.zw - 1.0;
  float r = uBlur * uAmount;
  vec4 c = texture(uTexture, vTextureCoord);
  if (r > 0.3) {
    for (int i = 1; i < 13; i++) {
      float a = float(i) * 2.39996;
      vec2 o = vec2(cos(a), sin(a)) * sqrt(float(i) / 12.0) * r;
      c += texture(uTexture, clamp(px + o, vec2(1.0), hi) * uInputSize.zw);
    }
    c /= 13.0;
  }
  float l = luma(c.rgb);
  vec3 dark = mix(vec3(l), c.rgb, 0.3) * vec3(0.93, 0.97, 1.08);
  // White pieces must not stay lamps in the night: the bright end comes down further.
  dark *= uKeep / (1.0 + 0.8 * l);
  float d = length(px - uAt) / uUnit;
  float pool = exp(-d * d * 0.16) * uPool;
  dark += (l * 0.75 + 0.03 * c.a) * uColor * pool;
  finalColor = vec4(mix(c.rgb, dark, uAmount), c.a);
}`,
    {
      uAmount: { value: 0, type: 'f32' },
      uBlur: { value: 3, type: 'f32' },
      uKeep: { value: 0.2, type: 'f32' },
      uAt: { value: new Float32Array([0, 0]), type: 'vec2<f32>' },
      uUnit: { value: 64, type: 'f32' },
      uPool: { value: 0, type: 'f32' },
      uColor: { value: new Float32Array([1, 1, 1]), type: 'vec3<f32>' },
    },
    'highp',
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
  // The time term stays small: at medium precision a large argument overflows
  // (the lines vanished a few minutes after the app started on phones).
  float n = noise1(a * uDensity + mod(floor(uTime * 24.0), 61.0) * 13.0);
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
    'highp',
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
  col += (hash(floor(suv * 500.0) * 0.013 + fract(uTime * 0.37) * 17.0) - 0.5) * 0.08 * uAmount;
  vec4 c = texture(uTexture, vTextureCoord);
  finalColor = vec4(mix(c.rgb, col, uAmount), c.a);
}`,
    {
      uAmount: { value: 0, type: 'f32' },
      uTime: { value: 0, type: 'f32' },
    },
    'highp',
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
  // Grain from a small hash argument: suv * 900 overflowed medium precision
  // and turned the whole frame black.
  l += (hash(floor(suv * 900.0) * 0.013 + fract(uTime * 0.0137) * 17.0) - 0.5) * 0.07;
  finalColor = vec4(mix(c.rgb, vec3(clamp(l, 0.0, 1.0)) * c.a, uAmount), c.a);
}`,
    {
      uAmount: { value: 0, type: 'f32' },
      uLevels: { value: 3, type: 'f32' },
      uTime: { value: 0, type: 'f32' },
    },
    'highp',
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

/**
 * Point light that falls ON a piece: a colored lamp hovering in front of the
 * sprite (usually at its glowing eyes). A height field is guessed from the
 * blurred alpha (the silhouette swells toward its middle) plus the drawn
 * shading lines (luma as a bump), which gives every flat piece a believable
 * curved surface: parts that face the lamp catch colored light and a small
 * specular sheen, the rest falls off into the ambient level. Black pieces
 * still pick up a colored wash so the light reads on them too.
 *
 * uLight is in global (render target) pixels, uRadius/uHeight in pixels.
 */
export function pieceLightFilter(): Filter {
  return makeFilter(
    'piece-light',
    `
uniform vec2 uLight;
uniform vec2 uLight2;
uniform float uTwo;
uniform vec3 uColor;
uniform float uIntensity;
uniform float uRadius;
uniform float uHeight;
uniform float uBevel;
uniform float uAmbient;
uniform float uSpec;
float h(vec2 uv, vec2 px) {
  // Blurred alpha: a dome that is high inside the silhouette and low at its edges.
  float a = texture(uTexture, uv).a * 0.28;
  a += texture(uTexture, uv + vec2(uBevel, 0.0) * px).a * 0.09;
  a += texture(uTexture, uv - vec2(uBevel, 0.0) * px).a * 0.09;
  a += texture(uTexture, uv + vec2(0.0, uBevel) * px).a * 0.09;
  a += texture(uTexture, uv - vec2(0.0, uBevel) * px).a * 0.09;
  a += texture(uTexture, uv + vec2(uBevel, uBevel) * 1.6 * px).a * 0.09;
  a += texture(uTexture, uv - vec2(uBevel, uBevel) * 1.6 * px).a * 0.09;
  a += texture(uTexture, uv + vec2(uBevel, -uBevel) * 1.6 * px).a * 0.09;
  a += texture(uTexture, uv - vec2(uBevel, -uBevel) * 1.6 * px).a * 0.09;
  vec4 c = texture(uTexture, uv);
  return a + 0.18 * luma(c.rgb / max(c.a, 0.001)) * c.a;
}
void main(){
  vec4 c = texture(uTexture, vTextureCoord);
  if (c.a < 0.003) { finalColor = c; return; }
  vec2 px = uInputSize.zw;
  float e = max(1.0, uBevel * 0.5);
  float dx = h(vTextureCoord + vec2(e, 0.0) * px, px) - h(vTextureCoord - vec2(e, 0.0) * px, px);
  float dy = h(vTextureCoord + vec2(0.0, e) * px, px) - h(vTextureCoord - vec2(0.0, e) * px, px);
  vec3 n = normalize(vec3(-dx * 2.4, -dy * 2.4, 1.0));
  vec2 sp = uOutputFrame.xy + vTextureCoord * uInputSize.xy;
  // One lamp per eye; the nearer one dominates the direction. Distances are
  // measured in lamp radii before squaring: pixel distances squared overflow
  // 16-bit floats (mediump on mobile GPUs) on screen-sized pieces.
  vec2 d1 = (uLight - sp) / uRadius;
  vec2 d2 = (uLight2 - sp) / uRadius;
  float hz = uHeight / uRadius;
  float f1 = 1.0 / (1.0 + dot(d1, d1));
  float f2 = uTwo / (1.0 + dot(d2, d2));
  vec3 l1 = normalize(vec3(d1, hz));
  vec3 l2 = normalize(vec3(d2, hz));
  float fall = min(1.0, f1 + f2);
  float lam = (max(dot(n, l1), 0.0) * f1 + max(dot(n, l2), 0.0) * f2) / max(f1 + f2, 1e-4);
  vec3 hv1 = normalize(l1 + vec3(0.0, 0.0, 1.0));
  vec3 hv2 = normalize(l2 + vec3(0.0, 0.0, 1.0));
  float spec = (pow(max(dot(n, hv1), 0.0), 24.0) * f1 + pow(max(dot(n, hv2), 0.0), 24.0) * f2) / max(f1 + f2, 1e-4);
  vec3 base = c.rgb / c.a;
  float lum = luma(base);
  float k = clamp(fall * uIntensity, 0.0, 1.4);
  // Colored illumination: near the lamp the surface takes the light's hue
  // (a white piece turns the light's color instead of staying white), shaded
  // by how much each part faces the lamp.
  vec3 tint = mix(vec3(1.0), uColor * 1.15, clamp(k * 0.7, 0.0, 0.8));
  float shade = mix(1.0, 0.5 + 0.7 * lam, clamp(k * 1.3, 0.0, 1.0));
  vec3 lit = base * tint * shade * (1.0 - uAmbient * (1.0 - fall));
  // Glow wash (reads on black pieces too) and a specular sheen on the curves.
  lit += uColor * k * (0.1 + 0.22 * lam) * (1.0 - 0.5 * lum);
  lit += mix(uColor, vec3(1.0), 0.5) * spec * k * uSpec * (0.3 + 0.7 * lum);
  finalColor = vec4(min(lit, vec3(1.0)) * c.a, c.a);
}`,
    {
      uLight: { value: new Float32Array([0, 0]), type: 'vec2<f32>' },
      uLight2: { value: new Float32Array([0, 0]), type: 'vec2<f32>' },
      uTwo: { value: 0, type: 'f32' },
      uColor: { value: new Float32Array([1, 1, 1]), type: 'vec3<f32>' },
      uIntensity: { value: 0, type: 'f32' },
      uRadius: { value: 60, type: 'f32' },
      uHeight: { value: 30, type: 'f32' },
      uBevel: { value: 4, type: 'f32' },
      uAmbient: { value: 0, type: 'f32' },
      uSpec: { value: 0.8, type: 'f32' },
    },
    'highp',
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
  | 'jolt'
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
  'jolt',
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
  /** Bumped when holds are dropped wholesale, so releases from before are ignored. */
  private gens = new Map<FilterName, number>();
  private epoch = 0;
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
      case 'jolt':
        return joltFilter();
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

  /**
   * One step per shader the cinematics use: each draws a few pixels through it
   * out of sight, which makes the browser compile it. Left to its first real
   * use, that happens in the middle of a scene and stops the picture (tens of
   * milliseconds on a computer, more on a phone).
   */
  warmSteps(): (() => void)[] {
    const holder = new Container();
    const dot = new Sprite(Texture.WHITE);
    dot.width = dot.height = 16;
    dot.position.set(8);
    holder.addChild(dot);
    let target: RenderTexture | null = null;
    const draw = (f: Filter) => {
      target ??= RenderTexture.create({ width: 32, height: 32 });
      dot.filters = [f];
      this.stage.app.renderer.render({ container: holder, target, clear: true });
      dot.filters = null;
    };
    const own = ORDER.filter((n) => this.allowHeavy || !HEAVY.includes(n)).map((n) => () => draw(this.get(n)));
    // Those the scenes put on single pieces; every distance and quality is a shader of its own.
    const single: (() => Filter)[] = [
      pieceLightFilter,
      rimLightFilter,
      () => new GlowFilter({ distance: 10, quality: 0.25 }),
      () => new GlowFilter({ distance: 10, quality: 0.2 }),
      () => new GlowFilter({ distance: 10, quality: 0.15 }),
      () => new GlowFilter({ distance: 12, quality: 0.2 }),
      () => new OutlineFilter({ thickness: 3, quality: 0.2 }),
      () => new BlurFilter({ strength: 6 }),
    ];
    const others = single.map((make) => () => {
      const f = make();
      draw(f);
      f.destroy();
    });
    return [...own, ...others, () => {
      holder.destroy({ children: true });
      target?.destroy(true);
    }];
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

  /** Identifies the current set of holds of a filter (see drop/releaseAll). */
  generation(name: FilterName): number {
    return this.epoch * 100000 + (this.gens.get(name) ?? 0);
  }

  /** Removes a filter now, whoever holds it; their later releases are ignored. */
  drop(name: FilterName): void {
    if (!this.holds.has(name)) return;
    this.gens.set(name, (this.gens.get(name) ?? 0) + 1);
    this.holds.delete(name);
    this.apply();
  }

  releaseAll(): void {
    this.epoch++;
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
    // Shaders get a wrapped time: a value that grows for as long as the app is
    // open loses precision on phone GPUs.
    const t = time % 600;
    if (this.isActive('speedLines')) (this.get('speedLines').resources.fx as any).uniforms.uTime = t;
    if (this.isActive('vhs')) (this.get('vhs').resources.fx as any).uniforms.uTime = t;
    if (this.isActive('ink')) (this.get('ink').resources.fx as any).uniforms.uTime = Math.floor(t * 12);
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
