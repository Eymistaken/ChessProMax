/**
 * Every shader of the 3D stage. Light is linear until the last step; the
 * scene's alpha channel holds how far out of focus a pixel is (0.5 = sharp,
 * less = too near, more = too far).
 */
import { EDGE_RANGE } from './relief.ts';

const HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp sampler2DShadow;
#define PI 3.14159265
#define EDGE ${EDGE_RANGE.toFixed(4)}
float sat(float x){ return clamp(x, 0., 1.); }
vec3 toLin(vec3 c){ return mix(c / 12.92, pow(max((c + .055) / 1.055, vec3(0.)), vec3(2.4)), step(.04045, c)); }
vec3 toSrgb(vec3 c){ c = max(c, vec3(0.)); return mix(c * 12.92, 1.055 * pow(c, vec3(1. / 2.4)) - .055, step(.0031308, c)); }
float luma(vec3 c){ return dot(c, vec3(.2126, .7152, .0722)); }
/** One broken pixel would spread over the whole picture through every blur. */
vec3 sane(vec3 c){ return c.r + c.g + c.b < 1e5 ? max(c, vec3(0.)) : vec3(0.); }
float grit(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
/** Written to the last channel by things that glow (it keeps the smaller value): the brighter, the sharper. */
float sharp(vec3 c){ return 1. - .5 * smoothstep(.01, .16, max(c.r, max(c.g, c.b))); }
vec3 film(vec3 x){ x *= .82; return clamp((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14), 0., 1.); }
`;

/** One triangle over the whole target; vUv runs from 0 to 1. `uTurned` = 1 draws upside down, the way Pixi keeps its pictures. */
export const SCREEN_VERT = `#version 300 es
uniform float uTurned;
out vec2 vUv;
void main(){ vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); vUv = vec2(p.x, mix(p.y, 1. - p.y, uTurned)); gl_Position = vec4(p * 2. - 1., 0., 1.); }`;

/** Light shared by solids and the floor. */
const LIGHT = `
uniform vec3 uEye;
uniform vec3 uKeyPos;
uniform vec3 uKeyDir;
uniform vec3 uKeyCol;
uniform vec2 uKeyCone;
uniform sampler2DShadow uShadow;
uniform mat4 uShadowM;
uniform vec3 uShadowK; // texel, softness, on
uniform vec3 uRimDir[2];
uniform vec3 uRimCol[2];
uniform vec3 uSky;
uniform vec3 uGround;
uniform vec4 uPt[8];
uniform vec3 uPtCol[8];
uniform int uPtN;
uniform vec3 uEnv;
uniform sampler2D uBg;
uniform vec2 uInvRes;
uniform vec2 uFog;
uniform vec2 uFocus;
float ggx(float nh, float r){ float a = r * r; float a2 = a * a; float d = nh * nh * (a2 - 1.) + 1.; return a2 / (PI * d * d + 1e-5); }
float vis(float nv, float nl, float r){ float k = r + 1.; k = k * k * .125; return .25 / ((nv * (1. - k) + k) * (nl * (1. - k) + k) + 1e-4); }
vec3 gloss(vec3 n, vec3 v, vec3 l, float r, vec3 f0){
  vec3 h = normalize(l + v);
  float nl = sat(dot(n, l));
  vec3 f = f0 + (1. - f0) * pow(1. - sat(dot(h, v)), 5.);
  return f * min(ggx(sat(dot(n, h)), r) * vis(sat(dot(n, v)) + .02, nl, r), 24.) * nl;
}
/** A dark studio with two tall soft boxes: it is what slides over a turning solid. */
vec3 studio(vec3 d, float r){
  float w = mix(26., 5., r);
  float a = pow(sat(dot(d, normalize(vec3(-.82, .38, .42)))), w);
  float b = pow(sat(dot(d, normalize(vec3(.9, .1, .3)))), w * 1.6) * .55;
  float top = pow(sat(d.y), 3.) * .35;
  return uEnv * (a + b + top + .03) * (1. + r * .4);
}
float shade(vec3 p, vec3 n){
  if (uShadowK.z < .5) return 1.;
  vec4 s = uShadowM * vec4(p + n * .02, 1.);
  vec3 c = s.xyz / s.w * .5 + .5;
  if (c.z > 1. || c.x < 0. || c.y < 0. || c.x > 1. || c.y > 1.) return 1.;
  float turn = grit(gl_FragCoord.xy) * 6.2831853;
  float sum = 0.;
  for (int i = 0; i < 10; i++) {
    float a = float(i) * 2.39996 + turn;
    float q = sqrt((float(i) + .5) / 10.) * uShadowK.y * uShadowK.x;
    sum += texture(uShadow, vec3(c.xy + vec2(cos(a), sin(a)) * q, c.z - .0012));
  }
  return sum / 10.;
}
float cone(vec3 p){ return smoothstep(uKeyCone.y, uKeyCone.x, dot(normalize(p - uKeyPos), uKeyDir)); }
vec4 depthed(vec3 c, vec3 p){
  float d = length(uEye - p);
  float f = 1. - exp(-max(d - uFog.y, 0.) * uFog.x);
  c = mix(c, texture(uBg, gl_FragCoord.xy * uInvRes).rgb, f);
  return vec4(min(c, vec3(40.)), .5 + .5 * clamp((d - uFocus.x) / max(d, .001) * uFocus.y, -1., 1.));
}
`;

// ---------------------------------------------------------------------
// Solids
// ---------------------------------------------------------------------

export const SOLID_VERT = `#version 300 es
precision highp float;
precision highp sampler2D;
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNrm;
layout(location=2) in vec2 aUv;
layout(location=3) in vec2 aKind;
uniform mat4 uModel;
uniform mat3 uTurn;
uniform mat4 uViewProj;
uniform sampler2D uChunks;
uniform float uChunked;
uniform vec2 uBend; // how a leaf curls along its length and across it
out vec3 vPos;
out vec3 vN;
out vec3 vX;
out vec3 vY;
out vec3 vZ;
out vec2 vUv;
out vec4 vLocal; // x, y, z sign, surface
void main(){
  vec3 p = aPos;
  vec3 n = aNrm;
  vec3 ex = vec3(1., 0., 0.), ey = vec3(0., 1., 0.), ez = vec3(0., 0., 1.);
  if (uBend.x != 0. || uBend.y != 0.) {
    float y = p.y + .5;
    float th = length(uModel[2].xyz) / length(uModel[0].xyz);
    p.z += (uBend.x * y * y + uBend.y * p.x * p.x) / max(th, 1e-4);
    float fx = 2. * uBend.y * p.x, fy = 2. * uBend.x * y;
    n = normalize(vec3(n.x - fx * n.z, n.y - fy * n.z, n.z + fx * n.x + fy * n.y));
    ex = normalize(vec3(1., 0., fx));
    ey = normalize(vec3(0., 1., fy));
  }
  if (uChunked > .5) {
    int k = int(aKind.y + .5);
    vec4 r0 = texelFetch(uChunks, ivec2(0, k), 0);
    vec4 r1 = texelFetch(uChunks, ivec2(1, k), 0);
    vec4 r2 = texelFetch(uChunks, ivec2(2, k), 0);
    mat3 m = transpose(mat3(r0.xyz, r1.xyz, r2.xyz));
    // The thickness is not the picture's scale: turn the chunk in real proportions.
    float thick = length(uModel[2].xyz) / length(uModel[0].xyz);
    vec3 q = vec3(p.xy, p.z * thick);
    q = m * q + vec3(r0.w, r1.w, r2.w);
    p = vec3(q.xy, q.z / max(thick, 1e-4));
    float s = max(length(m[0]), 1e-4);
    m = m / s;
    n = m * n; ex = m * ex; ey = m * ey; ez = m * ez;
  }
  vec4 w = uModel * vec4(p, 1.);
  vPos = w.xyz;
  vN = uTurn * n;
  vX = uTurn * ex;
  vY = uTurn * ey;
  vZ = uTurn * ez;
  vUv = aUv;
  vLocal = vec4(aPos, aKind.x);
  gl_Position = uViewProj * w;
}`;

export const SOLID_FRAG = `${HEAD}${LIGHT}
in vec3 vPos;
in vec3 vN;
in vec3 vX;
in vec3 vY;
in vec3 vZ;
in vec2 vUv;
in vec4 vLocal;
uniform sampler2D uArt;
uniform vec4 uArtUv;
uniform sampler2D uRelief;
uniform sampler2D uNoise;
uniform vec4 uMat; // bump, roughness, side shade, back shade
uniform float uFlat;
uniform vec3 uTint;
uniform vec4 uGlow; // color, how much of it comes from the edges
uniform vec4 uHeat; // color, amount
uniform vec4 uBurn; // amount, edge width, seed, on
uniform vec3 uBurnCol;
uniform vec4 uCut; // plane in the picture: x, y, offset, on
uniform vec3 uCore;
uniform float uGlass;
uniform float uDirect;
uniform float uFade;
uniform float uSheer; // how much light shines through from behind
out vec4 color;
void main(){
  if (uCut.w > .5 && dot(vLocal.xy, uCut.xy) > uCut.z) discard;
  float ember = 0.;
  if (uBurn.w > .5) {
    float q = texture(uNoise, vUv * .85 + uBurn.z).r * .62 + texture(uNoise, vUv * 2.3 - uBurn.z).g * .3 + (1. - vUv.y) * .16 - .04;
    float d = q - uBurn.x;
    if (d < 0.) discard;
    ember = 1. - smoothstep(0., uBurn.y, d);
  }
  vec3 N = normalize(vN);
  vec3 V = normalize(uEye - vPos);
  // Seen from inside: the cut runs through the solid.
  if (!gl_FrontFacing && uGlass < .5) {
    vec3 c = uCore;
    color = uDirect > .5 ? vec4(toSrgb(film(c)), 1.) : depthed(c, vPos);
    return;
  }
  vec3 base;
  vec3 plain;
  float open = 1.;
  float rough = uMat.y;
  float brink = 0.;
  if (vLocal.w < .5) {
    vec4 r = texture(uRelief, vUv);
    vec2 g = (r.rg * 255. - 128.) / 127.;
    float side = vLocal.z;
    vec4 t = texture(uArt, vUv * uArtUv.xy + uArtUv.zw);
    plain = toLin(t.rgb / max(t.a, .25));
    base = plain;
    if (side < 0.) { base = mix(base * uMat.w, vec3(luma(base)) * uMat.w, .35); }
    N = normalize(vX * g.x * uMat.x + vY * g.y * uMat.x + N);
    open = r.b;
    float d = (r.a - .5) * 2. * EDGE;
    brink = 1. - smoothstep(0., .03, d);
    rough = mix(rough, rough * .72, brink);
  } else if (vLocal.w < 1.5) {
    // The wall takes the color the picture has at its edge.
    vec2 q = vUv - vec2(dot(vN, vX), -dot(vN, vY)) * .014;
    vec4 t = texture(uArt, q * uArtUv.xy + uArtUv.zw);
    plain = toLin(t.rgb / max(t.a, .25));
    base = plain * uMat.z;
    float z = abs(vLocal.z);
    float b = smoothstep(.62, 1., z);
    N = normalize(N + vZ * sign(vLocal.z) * b * b * 1.1);
    // Fine marks of the tool that cut it.
    float m = texture(uNoise, vec2(vUv.x * 3.1 + vUv.y * 2.7, vLocal.z * .06)).g;
    rough = rough * (.8 + .5 * m);
    open = .82 + .18 * z;
    brink = b;
  } else {
    plain = uCore;
    base = uCore;
    float m = texture(uNoise, vUv * 3. + vLocal.z * .1).r;
    N = normalize(N + vZ * (m - .5) * .9);
    rough = .55;
  }
  base *= uTint;
  // Nothing is blacker than coal: light has to find something on a black piece.
  vec3 body = max(base, vec3(.016, .0165, .019));
  float nv = sat(dot(N, V));
  vec3 f0 = vec3(.045);
  vec3 c = body * mix(uGround, uSky, N.y * .5 + .5) * open;
  vec3 L = normalize(uKeyPos - vPos);
  float key = cone(vPos);
  float lit = key > 0. ? key * shade(vPos, normalize(vN)) : 0.;
  c += uKeyCol * lit * (body * (sat(dot(N, L)) + uSheer * sat(-dot(N, L))) * open + gloss(N, V, L, rough, f0));
  for (int i = 0; i < 2; i++) {
    float nl = sat(dot(N, uRimDir[i]));
    float graze = pow(1. - nv, 2.);
    c += uRimCol[i] * (body * nl * .55 + (gloss(N, V, uRimDir[i], max(rough, .32), f0) + nl * graze * .5) * (.55 + .45 * open));
  }
  for (int i = 0; i < uPtN; i++) {
    vec3 q = uPt[i].xyz - vPos;
    float d2 = dot(q, q);
    vec3 l = q / sqrt(d2 + 1e-4);
    float fall = 1. / (1. + d2 / (uPt[i].w * uPt[i].w));
    fall *= fall;
    c += uPtCol[i] * fall * (body * (.25 + .75 * sat(dot(N, l) * .8 + .2) + uSheer * sat(-dot(N, l))) + gloss(N, V, l, max(rough, .3), f0) * 1.4 * (1. - uSheer * .7) + .035 * (1. - uSheer));
  }
  vec3 R = reflect(-V, N);
  float fr = .04 + .96 * pow(1. - nv, 5.) * (1. - rough * .6);
  c += studio(R, rough) * (fr + .045) * open;
  c += uGlow.rgb * mix(1., pow(1. - nv, 1.6) + brink * .7, uGlow.a);
  c = mix(c, uHeat.rgb, uHeat.a);
  c += uBurnCol * ember * ember * 6.;
  if (uDirect > .5) {
    vec3 s = mix(toSrgb(film(c)), toSrgb(plain * uTint), uFlat);
    s = mix(s, toSrgb(film(uBurnCol * ember * 6.)), ember * uFlat);
    color = vec4(s, 1.) * uFade;
    return;
  }
  c = mix(c, plain * uTint, uFlat);
  color = depthed(c, vPos);
}`;

/** Only the shape, for shadows. */
export const DEPTH_FRAG = `${HEAD}
in vec3 vPos;
in vec2 vUv;
in vec4 vLocal;
uniform sampler2D uNoise;
uniform vec4 uBurn;
uniform vec4 uCut;
void main(){
  if (uCut.w > .5 && dot(vLocal.xy, uCut.xy) > uCut.z) discard;
  if (uBurn.w > .5) {
    float q = texture(uNoise, vUv * .85 + uBurn.z).r * .62 + texture(uNoise, vUv * 2.3 - uBurn.z).g * .3 + (1. - vUv.y) * .16 - .04;
    if (q < uBurn.x) discard;
  }
}`;

/** The shadow of loose pieces on the board under them: darker where they are near it. */
export const SHADE_FRAG = `${HEAD}
in vec3 vPos;
uniform vec4 uShade; // dark, height of the board, how fast it pales with height, on
out vec4 color;
void main(){ color = vec4(0., 0., 0., uShade.x / (1. + max(vPos.z - uShade.y, 0.) * uShade.z)); }`;

// ---------------------------------------------------------------------
// The floor: an endless board, or the real one
// ---------------------------------------------------------------------

export const FLOOR_VERT = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNrm;
uniform mat4 uViewProj;
uniform float uReach;
uniform vec3 uBase;
out vec3 vPos;
out vec3 vN;
void main(){
  vec3 p = aPos * vec3(uReach, 1., uReach) + uBase;
  vPos = p;
  vN = aNrm;
  gl_Position = uViewProj * vec4(p, 1.);
}`;

export const FLOOR_FRAG = `${HEAD}${LIGHT}
in vec3 vPos;
in vec3 vN;
uniform sampler2D uNoise;
uniform sampler2D uBoard;
uniform sampler2D uMirror;
uniform vec4 uKind; // real board, its picture's strength, reflection, roughness
uniform vec3 uPale;
uniform vec3 uDeep;
uniform float uFlat;
uniform vec4 uLamp[10]; // x, z, level, spill
uniform vec3 uLampCol[10];
uniform int uLampN;
uniform vec4 uPool; // x, z, radius, strength
uniform vec3 uPoolCol;
uniform float uTime;
uniform vec4 uRing[4]; // x, z, radius, strength
uniform vec3 uRingCol[4];
uniform vec3 uShade[4]; // x, z, strength of the dark under what stands there
uniform float uCracks;
uniform float uGlint; // shine of the lights behind the scene
out vec4 color;
float checks(vec2 p){
  vec2 w = max(fwidth(p), vec2(1e-4)) * 1.1;
  vec2 i = 2. * (abs(fract((p - .5 * w) * .5) - .5) - abs(fract((p + .5 * w) * .5) - .5)) / w;
  return .5 - .5 * i.x * i.y;
}
void main(){
  vec2 p = vPos.xz;
  vec2 g = p + 4.;
  vec3 V = normalize(uEye - vPos);
  vec3 N = normalize(vN);
  bool top = vN.y > .5;
  float far = length(uEye - vPos);
  float fine = 1. / (1. + far * far * .02);
  vec4 n1 = texture(uNoise, p * .11);
  vec4 n2 = texture(uNoise, p * vec2(.83, .37) + 3.1);
  float dark = checks(g);
  vec3 tile = mix(uDeep, uPale, dark);
  float onBoard = 1.;
  float edge = max(abs(p.x), abs(p.y));
  if (uKind.x > .5) {
    onBoard = 1. - smoothstep(3.995, 4.005, edge);
    vec3 pic = toLin(texture(uBoard, vec2(g.x, g.y) / 8.).rgb);
    tile = mix(tile, pic, uKind.y);
    // The frame around the squares.
    tile = mix(uDeep * .28 + .004, tile, onBoard);
  }
  vec3 plain = tile;
  // Stone is never even: clouds in it, fine scratches on it, a hairline between the squares.
  tile *= .8 + .4 * n1.r;
  vec2 cell = abs(fract(g) - .5);
  vec2 fw = fwidth(g) + 1e-4;
  float seam = 1. - max(smoothstep(.5 - fw.x * 1.2 - .008, .5, cell.x), smoothstep(.5 - fw.y * 1.2 - .008, .5, cell.y)) * .55 * onBoard;
  tile *= seam;
  float rough = uKind.w * (.75 + .5 * n2.g);
  if (top) N = normalize(vec3((n2.r - .5) * .035 * fine, 1., (n2.g - .5) * .035 * fine));
  float under = 1.;
  for (int i = 0; i < 4; i++) if (uShade[i].z > 0.) { vec2 q = (p - uShade[i].xy) * vec2(1., 1.7); under *= 1. - uShade[i].z * exp(-dot(q, q) * 9.); }
  vec3 c = tile * mix(uGround, uSky, N.y * .5 + .5) * under;
  vec3 L = normalize(uKeyPos - vPos);
  float key = cone(vPos);
  float lit = key > 0. ? key * shade(vPos, N) : 0.;
  c += uKeyCol * lit * under * (tile * sat(dot(N, L)) + gloss(N, V, L, max(rough, .22), vec3(.04)) * .5);
  for (int i = 0; i < 2; i++) c += uRimCol[i] * gloss(N, V, uRimDir[i], max(rough, .35), vec3(.05)) * .35 * uGlint;
  for (int i = 0; i < uPtN; i++) {
    vec3 q = uPt[i].xyz - vPos;
    float d2 = dot(q, q);
    float fall = 1. / (1. + d2 / (uPt[i].w * uPt[i].w));
    fall *= fall;
    vec3 l = q / sqrt(d2 + 1e-4);
    c += uPtCol[i] * fall * (tile * (.3 + .7 * sat(dot(N, l))) + gloss(N, V, l, max(rough, .28), vec3(.05)) * .8 + .004);
  }
  // What stands on the polished floor stands in it as well.
  float nv = sat(dot(vec3(0., 1., 0.), V));
  if (top && uKind.z > 0.) {
    vec2 s = gl_FragCoord.xy * uInvRes;
    vec2 wob = (n2.rg - .5) * .02 * rough;
    vec3 m = vec3(0.);
    float w = 0.;
    float turn = grit(gl_FragCoord.xy + 7.) * 6.283;
    for (int i = 0; i < 12; i++) {
      float a = float(i) * 2.39996 + turn;
      float q = sqrt((float(i) + .3) / 12.) * (.0015 + rough * .014);
      vec4 t = texture(uMirror, s + wob + vec2(cos(a), sin(a) * 1.8) * q);
      m += t.rgb;
      w += 1.;
    }
    float f = .1 + .9 * pow(1. - nv, 3.);
    c += m / w * f * uKind.z * (.55 + .45 * onBoard) * (.6 + .4 * dark);
  }
  // Lit squares: the light is in the square, its shine spills over the neighbors.
  for (int i = 0; i < uLampN; i++) {
    vec2 q = p - uLamp[i].xy;
    vec2 a = abs(q) - .5;
    float inside = (1. - smoothstep(-fw.x, fw.x * .5, a.x)) * (1. - smoothstep(-fw.y, fw.y * .5, a.y));
    float o = length(max(a, 0.));
    float k = uLamp[i].z;
    float core = .72 + .5 * exp(-dot(q, q) * 3.) - .1 * n1.g;
    vec3 col = uLampCol[i];
    c = mix(c, c * .25, inside * sat(k));
    c += col * k * inside * core * mix(.55, 1., dark);
    c += col * k * uLamp[i].w * (exp(-o * 2.4) * .3 + exp(-o * 7.) * .5) * (1. - inside) * (tile * 1.25 + .02);
  }
  for (int i = 0; i < 4; i++) {
    if (uRing[i].w <= 0.) continue;
    float d = abs(length(p - uRing[i].xy) - uRing[i].z);
    c += uRingCol[i] * uRing[i].w * (exp(-d * 26.) + .25 * exp(-d * 5.)) * (.4 + n1.b);
  }
  // A pool of plasma licking outward from under a burning piece.
  if (uPool.w > 0.) {
    vec2 q = (p - uPool.xy) / uPool.z;
    vec2 sw = texture(uNoise, q * .22 + vec2(uTime * .03, 0.)).rg - .5;
    vec2 e = q * vec2(1., 1.9) + sw * .34;
    float r = length(e);
    float a = atan(e.y, e.x) / 6.2831853;
    float s1 = texture(uNoise, vec2(a * 2., r * .16 - uTime * .13) + sw * .12).b;
    float s2 = texture(uNoise, vec2(a * 4. + .3, r * .3 - uTime * .22)).b;
    float s3 = texture(uNoise, q * .62 + sw * .4 + vec2(0., uTime * .05)).b;
    float fall = exp(-r * r * 2.6);
    float ring = exp(-pow((r - .5) * 4.2, 2.));
    float core = exp(-r * r * 7.);
    float hot = (pow(s1, 6.) * .9 + pow(s2, 8.) * .6) * (core + ring * .35) + pow(s3, 8.) * fall * .7;
    float haze = fall * (.1 + .2 * pow(s1, 2.)) + core * .25 + ring * pow(s3, 3.) * .12;
    c += uPoolCol * (haze + hot * 1.5) * uPool.w + vec3(1.) * hot * hot * .9 * uPool.w;
  }
  if (uCracks > 0.) {
    float k = texture(uNoise, p * .21 + .3).b;
    float hot = smoothstep(.86, .97, k) * uCracks;
    c = mix(c, c * .2, smoothstep(.8, .9, k) * uCracks);
    c += uPoolCol * hot * 2.;
  }
  if (!top) c *= .6;
  c = mix(c, plain, uFlat);
  if (uKind.x > .5) {
    // Past the frame there is nothing.
    float gone = smoothstep(4.18, 4.2, edge);
    if (gone > .5 && top) discard;
  }
  color = depthed(c, vPos);
}`;

// ---------------------------------------------------------------------
// Fire around a silhouette
// ---------------------------------------------------------------------

export const FLAME_VERT = `#version 300 es
precision highp float;
uniform mat4 uModel;
uniform mat4 uViewProj;
uniform vec4 uBox; // x0, y0, x1, y1 around the picture
uniform float uDepth;
out vec2 vP;
void main(){
  vec2 k = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  vP = mix(uBox.xy, uBox.zw, k);
  gl_Position = uViewProj * uModel * vec4(vP, uDepth, 1.);
}`;

export const FLAME_FRAG = `${HEAD}
in vec2 vP;
uniform sampler2D uRelief;
uniform sampler2D uNoise;
uniform float uTime;
uniform vec4 uFire; // power, height, filaments, front (1) or back (0)
uniform vec3 uOuter;
uniform vec3 uInner;
uniform float uFoot;
uniform float uSeed;
uniform vec2 uWind;
out vec4 color;
float gap(vec2 p){
  vec2 uv = vec2(p.x + .5, .5 - p.y);
  vec2 q = clamp(uv, .015, .985);
  return (textureLod(uRelief, q, 0.).a - .5) * 2. * EDGE - length(uv - q);
}
void main(){
  vec2 p = vP;
  float t = uTime;
  vec2 w1 = texture(uNoise, vec2(p.x * .5 + uSeed, p.y * .3 - t * .3)).rg - .5;
  vec2 w2 = texture(uNoise, vec2(p.x * 1.25 - uSeed, p.y * .7 - t * .72)).gr - .5;
  float rise = uFire.y;
  // A point burns when the piece, or its glow, lies below it on the way the heat has come.
  float env = 0.;
  float tall = 0.;
  for (int i = 0; i < 12; i++) {
    float s = float(i) / 11.;
    float h = s * s * rise;
    vec2 q = p - vec2((w1.x * 1.5 + w2.x * .6) * h + uWind.x * h * h, h);
    float e = smoothstep(-.12 - .05 * s, .0, gap(q));
    float k = e * (1. - s);
    if (k > env) { env = k; tall = s; }
  }
  float d0 = gap(p);
  // A few tongues with dark between them; the higher, the fewer.
  float tongue = texture(uNoise, vec2(p.x * .62 + uSeed * 1.7 + w1.x * .35, p.y * .1 - t * .13)).r;
  float shape = smoothstep(.0, .42, env - tall * smoothstep(.62, .36, tongue) * .95);
  // Threads of light that stream upward.
  vec2 f = vec2(p.x * 1.05 + w1.x * .8 + w2.x * .18, p.y * .4 - t * .58 + w1.y * .5);
  float n1 = texture(uNoise, f * vec2(.72, .6) + uSeed).b;
  float n2 = texture(uNoise, f * vec2(1.45, 1.05) + vec2(.31, -t * .12)).b;
  float n3 = texture(uNoise, f * vec2(2.9, 1.7) + vec2(.7, -t * .26)).b;
  float core = pow(n1, 12.) * 1.1 + pow(n2, 15.) * .62 + pow(n3, 16.) * .4 * uFire.z;
  float haze = pow(n1, 3.) * .44 + pow(n2, 3.) * .18 + .07;
  // Knots where the threads are hottest.
  float knot = smoothstep(.55, .85, texture(uNoise, vec2(p.x * 1.6 - uSeed, p.y * .9 - t * .8)).r);
  core *= .45 + 1.5 * knot;
  float foot = exp(-max(p.y - uFoot, 0.) * 4.2);
  float rim = exp(-abs(d0 + .035) * 26.) * (.25 + .75 * n1);
  float soft = shape * haze * (.75 + foot * .9) + rim * .16;
  float hot = shape * core * (.8 + foot * 1.1) + rim * core * .5;
  float low = smoothstep(uFoot - .09, uFoot + .03, p.y);
  if (uFire.w > .5) {
    // In front of the piece only at its feet: it must stay readable.
    float front = foot * foot * 1.15 * smoothstep(.02, -.05, d0) + exp(-max(p.y - uFoot, 0.) * 9.) * .7;
    soft *= front * .6;
    hot *= front;
  }
  vec2 b = min(p - vec2(-1.15, -.7), vec2(1.15, 2.2) - p);
  float v = uFire.x * low * smoothstep(0., .25, min(b.x, b.y));
  soft *= v;
  hot *= v;
  vec3 c = uOuter * (soft * 1.35 + hot * 2.7) + uInner * hot * hot * 1.9;
  color = vec4(min(c, vec3(24.)), sharp(c));
}`;

// ---------------------------------------------------------------------
// Small things in the air, ribbons of light
// ---------------------------------------------------------------------

export const MOTE_VERT = `#version 300 es
precision highp float;
layout(location=0) in vec3 aAt;
layout(location=1) in vec3 aVel; // velocity of a streak; or turn, tilt, 0
layout(location=2) in vec2 aSize; // size, kind
layout(location=3) in vec4 aCol; // light, opacity (negative: adds light)
uniform mat4 uView;
uniform mat4 uProj;
uniform vec2 uFocus;
uniform float uBokeh;
out vec2 vQ;
out vec4 vCol;
flat out float vKind;
flat out float vSoft;
flat out float vFocus;
out float vSeed;
void main(){
  vec2 k = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.;
  vec4 v = uView * vec4(aAt, 1.);
  float d = max(-v.z, .02);
  float size = aSize.x;
  float kind = aSize.y;
  float off = (d - uFocus.x) / d * uFocus.y;
  float out1 = abs(off);
  vFocus = .5 + .5 * clamp(off, -1., 1.);
  // Out of focus a spark becomes a large pale disc.
  float grow = kind < 1.5 || kind > 5.5 ? out1 * uBokeh * d * .055 : 0.;
  vec2 dir = vec2(1., 0.);
  float stretch = 1.;
  if (kind > .5 && kind < 1.5) {
    vec3 u = mat3(uView) * aVel;
    float l = length(u.xy);
    dir = l > 1e-4 ? u.xy / l : dir;
    stretch = 1. + l / max(size, 1e-4);
  } else {
    dir = vec2(cos(aVel.x), sin(aVel.x));
  }
  float s = size + grow;
  vec2 half2 = vec2(kind > .5 && kind < 1.5 ? size * stretch * .5 + grow : s, s);
  if (kind > 3.5 && kind < 4.5) half2.y *= max(.08, abs(cos(aVel.y)));
  vec2 o = k * half2;
  v.xy += dir * o.x + vec2(-dir.y, dir.x) * o.y;
  vQ = k;
  float thin = (size * size) / (s * s);
  vCol = vec4(aCol.rgb, aCol.a);
  vCol.rgb *= mix(1., thin, step(.0001, grow));
  if (aCol.a < 0.) vCol.a = -1.;
  vKind = kind;
  vSoft = clamp(grow / max(s, 1e-4), 0., 1.);
  vSeed = fract(aVel.z + aAt.x * .37 + aAt.y * .73);
  gl_Position = uProj * v;
}`;

export const MOTE_FRAG = `${HEAD}
in vec2 vQ;
in vec4 vCol;
flat in float vKind;
flat in float vSoft;
flat in float vFocus;
in float vSeed;
uniform sampler2D uNoise;
uniform float uTime;
out vec4 color;
void main(){
  float r = length(vQ);
  float a = 0.;
  vec3 c = vCol.rgb;
  if (vKind < .5) {
    // A spark of dust: a hot middle, or a soft disc when it is out of focus.
    float dot0 = exp(-r * r * 6.) * 1.2;
    float disc = smoothstep(1., .86, r) * (.55 + .45 * smoothstep(.4, .95, r));
    a = mix(dot0, disc, vSoft);
  } else if (vKind < 1.5) {
    float along = 1. - abs(vQ.x);
    a = exp(-vQ.y * vQ.y * 7.) * smoothstep(0., .5, along) * (.4 + .9 * smoothstep(-1., .8, vQ.x));
  } else if (vKind < 2.5) {
    // Smoke.
    vec4 n = texture(uNoise, vQ * .22 + vSeed * 7. + vec2(0., -uTime * .015));
    float puff = smoothstep(1., .1, r + (n.r - .5) * .9);
    a = puff * puff * (.35 + n.g * .9);
    c *= .55 + .7 * n.r;
  } else if (vKind < 3.5) {
    // The glint of an eye or an edge.
    vec2 q = abs(vQ);
    float star = exp(-q.x * 34.) * exp(-q.y * 4.4) + exp(-q.y * 34.) * exp(-q.x * 4.4);
    a = exp(-r * r * 150.) * 3.2 + star * .55 + exp(-r * 7.) * .16;
    a *= smoothstep(1., .7, r);
    c = mix(c, vec3(max(c.r, max(c.g, c.b))), sat(exp(-r * r * 170.) * 1.2 + star * .2));
  } else if (vKind < 4.5) {
    // A petal: a cupped leaf, lit from its inside.
    vec2 q = vQ;
    float w = (1. - q.x * q.x) * (.62 + .3 * q.x);
    float e = abs(q.y) / max(w, .02);
    a = smoothstep(1., .9, e) * step(abs(q.x), .98);
    float vein = .82 + .18 * cos(q.y * 26. / max(w, .15));
    c *= (.45 + .55 * smoothstep(-1., .7, q.x)) * vein * (1. - .35 * e * e);
  } else if (vKind < 5.5) {
    // A splinter: a stone with uneven sides, one half of it in the light.
    float s = -1.;
    for (int i = 0; i < 6; i++) {
      float h = fract(sin(float(i) * 7.13 + vSeed * 91.7) * 437.5);
      float e = (float(i) + h * .8) * 1.0472;
      s = max(s, dot(vQ, vec2(cos(e), sin(e))) - .42 - .4 * fract(h * 13.7));
    }
    a = 1. - smoothstep(-.03, .03, s);
    float cut = vQ.x * cos(vSeed * 40.) + vQ.y * sin(vSeed * 40.) + (fract(vSeed * 9.) - .5) * .5;
    c *= mix(.32, 1.25, step(0., cut));
  } else {
    a = pow(max(1. - r, 0.), 2.4);
  }
  if (vCol.a < 0.) {
    if (a <= .002) discard;
    color = vec4(c * a, sharp(c * a));
  } else if (vKind > 3.5) {
    // Petals and splinters are things: they hide what is behind them and blur with their distance.
    if (a * sat(vCol.a * 1.6) < .5) discard;
    color = vec4(c, vFocus);
  } else {
    a = sat(a * vCol.a);
    if (a <= .002) discard;
    color = vec4(c * a, a);
  }
}`;

export const RIBBON_VERT = `#version 300 es
precision highp float;
layout(location=0) in vec3 aAt;
layout(location=1) in vec3 aDir;
layout(location=2) in vec4 aEdge; // side, half width, along, kind
layout(location=3) in vec4 aCol;
uniform mat4 uView;
uniform mat4 uProj;
out vec3 vQ;
out vec4 vCol;
flat out float vKind;
void main(){
  vec4 v = uView * vec4(aAt, 1.);
  vec3 d = mat3(uView) * aDir;
  // Always broad side to the camera.
  vec3 s = cross(d, normalize(v.xyz));
  float l = length(s);
  s = l > 1e-5 ? s / l : vec3(1., 0., 0.);
  v.xyz += s * aEdge.x * aEdge.y;
  vQ = vec3(aEdge.x, aEdge.z, aEdge.y);
  vCol = aCol;
  vKind = aEdge.w;
  gl_Position = uProj * v;
}`;

export const RIBBON_FRAG = `${HEAD}
in vec3 vQ;
in vec4 vCol;
flat in float vKind;
uniform sampler2D uNoise;
uniform float uTime;
out vec4 color;
void main(){
  // At a smoothed edge the value runs a little past the end.
  float v = min(abs(vQ.x), 1.);
  float a;
  vec3 c = vCol.rgb;
  float white = 0.;
  if (vKind < .5) {
    // Lightning: a thread of white in a sheath of color.
    white = smoothstep(.16, .05, v);
    a = pow(1. - v, 3.) * .5 + white * 1.6;
  } else if (vKind < 1.5) {
    // A beam: a core that boils.
    float n = texture(uNoise, vec2(vQ.y * .16 - uTime * 1.9, vQ.x * .12 + .4)).b;
    float m = texture(uNoise, vec2(vQ.y * .4 - uTime * 3.1, vQ.x * .2)).g;
    float w = .3 + .1 * (m - .5);
    white = smoothstep(w, w * .35, v);
    a = pow(1. - v, 2.2) * (.35 + n * .5) + white * 2.2 + smoothstep(w * 1.7, w * .8, v) * .6;
  } else if (vKind < 2.5) {
    // A shaft of light with dust in it.
    float n = texture(uNoise, vec2(vQ.x * .35 + .2, vQ.y * .05 - uTime * .04)).r;
    float m = texture(uNoise, vec2(vQ.x * 1.1, vQ.y * .02 + uTime * .02)).b;
    a = pow(max(1. - v * v, 0.), 1.6) * (.3 + .7 * n + .5 * m * m);
  } else {
    // The trail of a blade.
    white = smoothstep(.55, .0, v) * .6;
    a = smoothstep(1., .1, v) * .8 + white;
  }
  a *= vCol.a;
  c = c * a + vec3(max(c.r, max(c.g, c.b))) * white * vCol.a;
  color = vec4(c, vKind > 1.5 && vKind < 2.5 ? 1. : sharp(c));
}`;

// ---------------------------------------------------------------------
// What lies behind everything
// ---------------------------------------------------------------------

export const SKY_FRAG = `${HEAD}
in vec2 vUv;
uniform sampler2D uNoise;
uniform sampler2D uMoon;
uniform float uTime;
uniform mat3 uCamera;
uniform vec2 uTan;
uniform vec2 uShift;
uniform int uMode;
uniform vec3 uA;
uniform vec3 uB;
uniform vec3 uC;
uniform vec4 uSkyK; // smoke, stars, light, extra
uniform vec4 uSun; // direction, size
uniform float uHorizon;
out vec4 color;
float hash(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
/** Soft, puffy masses; no veins. */
float clouds(vec2 p, float t){
  vec2 w = texture(uNoise, p * .13 + vec2(t * .005, 0.)).rg - .5;
  vec2 q = p + w * .42;
  float a = texture(uNoise, q * .21 + vec2(-t * .004, t * .002)).r;
  float b = texture(uNoise, q * .52 + vec2(t * .008, .3)).a;
  float c = texture(uNoise, q * 1.15 - vec2(t * .011, .1)).a;
  return a * .62 + (b * 1.35 - .1) * .28 + (c * 1.35 - .1) * .12;
}
/** Billows of gas: large soft shapes, eaten at their edges by smaller ones. */
float gas(vec2 q, float t){
  float a = texture(uNoise, q * .19 + vec2(t * .0008, 0.)).r;
  float b = texture(uNoise, q * .43 + a * .1 + 1.7).a;
  float e = texture(uNoise, q * 1.02 - a * .12 + .3).a;
  float f = texture(uNoise, q * 2.3 + b * .1).a;
  return a * .62 + b * .3 + e * .17 + f * .09;
}
float starfield(vec3 d, float size){
  float s = 0.;
  vec2 p = vec2(atan(d.x, -d.z), asin(clamp(d.y, -1., 1.))) * size;
  vec2 i = floor(p);
  vec2 f = fract(p) - .5;
  float h = hash(i);
  if (h > .74) {
    vec2 o = (vec2(hash(i + 7.), hash(i + 13.)) - .5) * .7;
    // Round everywhere on the sphere.
    float r = length((f - o) * vec2(sqrt(max(1. - d.y * d.y, .02)), 1.));
    float b = pow(fract(h * 71.), 6.);
    float tw = .7 + .3 * sin(uTime * (1. + 3. * fract(h * 17.)) + h * 40.);
    s += exp(-r * r * mix(1300., 260., b)) * (.25 + 2.6 * b) * tw;
  }
  return s;
}
/** The fire that circles a black hole; r: distance from its middle in shadow radii. */
float ringOfFire(float r, float a, float t){
  float w = a / 6.2831853;
  float slow = t * .55 / pow(max(r, 1.), 1.4);
  float n = texture(uNoise, vec2(w * 2. + slow, r * .23)).r * .6 + texture(uNoise, vec2(w * 5. + slow * 1.7, r * .9 + .3)).b * .55;
  float body = smoothstep(1.45, 1.95, r) * exp(-max(r - 1.95, 0.) * .72);
  return body * (.25 + 1.25 * n * n);
}
void main(){
  vec2 k = (vUv * 2. - 1. - uShift) * uTan;
  vec3 d = normalize(uCamera * vec3(k, -1.));
  vec2 p = vec2(atan(d.x, -d.z) * 1.15, d.y * 1.5);
  float t = uTime;
  vec3 c = vec3(0.);
  if (uMode == 0) {
    // Smoke in the dark: almost black, light only where uSun is.
    float n = clouds(p * .8 + 1.7, t);
    float m = clouds(p * 1.7 - vec2(t * .01, 4.), t * 1.6);
    float lit = pow(sat(dot(d, normalize(uSun.xyz)) * .5 + .5), mix(8., 2., uSun.w));
    float v = smoothstep(.32, .8, n) * .8 + smoothstep(.45, .85, m) * .3;
    c = uA * (.3 + v * .75) * uSkyK.x + uB * lit * (.3 + v * 1.15) * uSkyK.z;
  } else if (uMode == 1) {
    // Night: a moon among clouds, their rims alight.
    vec3 s = normalize(uSun.xyz);
    vec3 r = normalize(cross(vec3(0., 1., 0.), s));
    vec3 u = cross(s, r);
    vec2 q = vec2(dot(d, r), dot(d, u)) / uSun.w;
    float ahead = step(0., dot(d, s));
    float disc = length(q);
    float n = clouds(p * 1.05 + 2.3, t * 1.4);
    float n2 = clouds(p * 1.05 + 2.3 + normalize(q + 1e-4) * -.035, t * 1.4);
    float far = clouds(p * .7 - 5., t * .7);
    float thick = smoothstep(.5, .76, n);
    float thin = smoothstep(.4, .64, n);
    c = uA * (.2 + .6 * far) * .42;
    c += uC * starfield(d, 42.) * uSkyK.y * (1. - thin) * step(1.02, disc + (1. - ahead));
    vec4 m = texture(uMoon, vec2(-q.x, -q.y) * .5 + .5);
    float in1 = (1. - smoothstep(.985, 1., disc)) * ahead;
    c = mix(c, uB * toLin(m.rgb) * 1.55 * uSkyK.z, in1);
    float halo = exp(-max(disc - .9, 0.) * 1.9) * .55 + exp(-max(disc - 1., 0.) * 7.) * .45;
    c += uB * halo * ahead * .1 * uSkyK.z;
    // Thin cloud takes the moon's light, thick cloud blocks it and shines at its rim.
    float rim = sat((n - n2) * 9. + .15) * thin * (1. - thick * .7);
    vec3 cloud = uA * (.22 + far * .4) + uB * halo * ahead * (rim * .9 + thin * (1. - thick) * .5) * uSkyK.z;
    c = mix(c, cloud, sat(thin * .4 + thick * .56) * uSkyK.x);
  } else if (uMode == 2) {
    // Deep space: a bank of gas along one diagonal, lit from its heart, dust in front of it.
    vec3 s = normalize(uSun.xyz);
    vec3 r = normalize(cross(abs(s.y) > .97 ? vec3(0., 0., 1.) : vec3(0., 1., 0.), s));
    vec3 u = cross(s, r);
    vec2 g = mat2(.86, -.5, .5, .86) * vec2(atan(dot(d, r), dot(d, s)) * 1.15, asin(clamp(dot(d, u), -1., 1.)) * 1.4);
    vec2 w = texture(uNoise, g * .1 + vec2(t * .0012, .2)).rg - .5;
    vec2 q = g + w * .7;
    float lane = q.y * 1.25 + .22 * sin(q.x * 1.3 + .6);
    float band = exp(-lane * lane * 3.4);
    vec2 h = q - vec2(.25, 0.);
    vec2 toHeart = normalize(-h + 1e-3) * .045;
    float n = gas(q, t);
    float lit = sat((n - gas(q + toHeart, t)) * 5. + .22);
    float heart = exp(-dot(h, h) * 2.6);
    float body = smoothstep(.46, .97, n * (.36 + .72 * band) + band * .12 + heart * .06);
    float tone = smoothstep(.36, .64, texture(uNoise, q * .16 + 4.).g + q.x * .1);
    vec3 hue = mix(uA, uB, tone);
    // Most of the sky is black: the gas glows where its star is, and dies away from there.
    c = hue * body * (.1 + 1.3 * lit) * (.1 + 1.25 * heart) * uSkyK.x;
    // Threads of brighter gas along its folds.
    float fold = 1. - abs(texture(uNoise, q * .62 + w * .9 + 5.).a * 2. - 1.);
    float fold2 = 1. - abs(texture(uNoise, q * 1.4 - w * .6 + 9.).a * 2. - 1.);
    float thread = pow(fold, 6.) * .7 + pow(fold2, 7.) * .3;
    c += mix(hue, uC, .4) * thread * body * (.1 + 1.1 * heart) * (.25 + .75 * lit) * .62 * uSkyK.z;
    c += mix(hue, uC, .5) * body * body * lit * heart * .6 * uSkyK.z;
    c += hue * band * heart * .035;
    // Dust lanes: they hide the light, their edges stay warm.
    float dust = smoothstep(.5, .74, texture(uNoise, q * vec2(.34, .55) + w * .5 + 7.).r * .7 + texture(uNoise, q * 1.1 - 2.).a * .3);
    c *= 1. - dust * .82 * (.35 + .65 * band);
    c += uB * dust * lit * band * heart * .12;
    float clear = 1. - sat(body * 1.1);
    c += (uC * .5 + .5) * (starfield(d, 38.) * .8 + starfield(d.zxy, 83.) * .4 + starfield(d.yzx, 21.) * .7) * uSkyK.y * (.25 + .75 * clear);
  } else if (uMode == 4) {
    // A black hole: a disc of fire seen almost from its edge, the light of its far half bent up over the shadow.
    vec3 s = normalize(uSun.xyz);
    vec3 r = normalize(cross(vec3(0., 1., 0.), s));
    vec3 u = cross(s, r);
    float size = max(uSun.w, 1e-3);
    vec2 q = mat2(.96, .28, -.28, .96) * (vec2(dot(d, r), dot(d, u)) / size);
    float R = length(q);
    float away = step(dot(d, s), 0.);
    // Stars whose light passed close by are pushed outward.
    vec2 bent = q * (1. - 1.7 / (R * R + .2));
    vec3 d2 = normalize(d + (r * (bent.x - q.x) * .96 + u * (bent.y - q.y) * .96) * size * (1. - away));
    float n = clouds(p * .7 + 2., t * .6);
    c = uA * (.12 + .5 * smoothstep(.5, .85, n)) * uSkyK.x;
    c += uC * (starfield(d2, 42.) + starfield(d2.zxy, 77.) * .5) * uSkyK.y;
    float hot = 0.;
    float sweep = 1. - .62 * clamp(q.x / (R + .4), -1., 1.);
    float a = atan(q.y, q.x);
    float arc = ringOfFire((R - 1.) * 3.1 + 1.55, a, t) * (smoothstep(-.5, .35, q.y) + .3 * smoothstep(.2, -.6, q.y));
    float halo = exp(-pow((R - 1.045) * 30., 2.)) * 1.5;
    vec2 p1 = vec2(q.x, q.y / .13);
    float r1 = length(p1);
    float near = max(smoothstep(.03, -.03, q.y), smoothstep(1., 1.5, abs(q.x)));
    float band = ringOfFire(r1, atan(p1.y, p1.x), t) * near;
    hot = (arc + halo) * smoothstep(.985, 1.02, R);
    c *= smoothstep(.97, 1.02, R);
    hot = max(hot * (1. - sat(band * 1.4)), 0.) + band * 1.25;
    hot *= sweep * uSkyK.z * (1. - away);
    c += uB * hot * 1.9 + uC * hot * hot * .9;
    c += uB * exp(-max(R - 1., 0.) * 1.15) * .1 * smoothstep(.9, 1.3, R) * uSkyK.z * (1. - away);
  } else {
    // A dying light behind the horizon and the cloud it threw up.
    vec3 s = normalize(uSun.xyz);
    float e = d.y - uHorizon;
    float az = atan(d.x, -d.z) - atan(s.x, -s.z);
    vec2 q = vec2(az, e);
    float glow = exp(-length(q * vec2(1., 1.25)) * 2.6);
    float core = exp(-dot(q, q) * 14.);
    c = uA * (.12 + .6 * exp(-abs(e) * 3.2)) + uB * glow * 1.5 * uSkyK.z + uC * core * 2.6 * uSkyK.z;
    // Under the horizon there is only land, with a little haze over it.
    c *= mix(.05 + .3 * exp(min(e, 0.) * 26.), 1., smoothstep(-.012, .002, e));
    // The dome: billows piled up on each other, dark against the light, burning at their rims.
    float R = uSun.w;
    vec2 b = q / R;
    float nb = texture(uNoise, vec2(b.x * .42 + .2, b.y * .42 - t * .012)).a;
    float nb2 = texture(uNoise, vec2(b.x * 1.05 + .7, b.y * 1.05 - t * .02)).a;
    float body = length(b * vec2(1., 1.75)) + (nb - .5) * -.5 + (nb2 - .5) * -.22;
    // Dust runs out from its foot along the ground.
    body = min(body, length(b * vec2(.52, 6.5)) + (nb2 - .5) * -.5);
    float in1 = smoothstep(1.02, .96, body) * smoothstep(-.03, -.004, e);
    float rim1 = smoothstep(.72, 1., body);
    vec3 dome = uA * (.3 + nb * 1.1 * nb2) + uB * uSkyK.z * (rim1 * rim1 * .9 * nb2 + pow(1. - nb, 3.) * .5);
    c = mix(c, dome, in1 * uSkyK.w);
    float n = clouds(p * vec2(.7, 1.6) + 3., t * 2.);
    c = mix(c, uA * (.3 + n * .7) + uB * glow * n * uSkyK.z, smoothstep(.5, .9, n) * .55 * uSkyK.x);
  }
  color = vec4(max(c, vec3(0.)), 1.);
}`;

// ---------------------------------------------------------------------
// The lens
// ---------------------------------------------------------------------

export const COPY_FRAG = `${HEAD}
in vec2 vUv;
uniform sampler2D uTex;
uniform vec2 uGain; // light, value of the last channel
out vec4 color;
void main(){ color = vec4(texture(uTex, vUv).rgb * uGain.x, uGain.y); }`;

/** The picture as it is. */
export const RAW_FRAG = `${HEAD}
in vec2 vUv;
uniform sampler2D uTex;
out vec4 color;
void main(){ color = texture(uTex, vUv); }`;

/** Halves a picture; the first time it also keeps only what is bright. */
export const DOWN_FRAG = `${HEAD}
in vec2 vUv;
uniform sampler2D uTex;
uniform vec2 uTexel;
uniform vec2 uKnee; // threshold, first pass
out vec4 color;
vec3 pick(vec2 uv){
  vec3 c = sane(texture(uTex, uv).rgb);
  if (uKnee.y > .5) {
    float l = max(c.r, max(c.g, c.b));
    float s = clamp(l - uKnee.x + .25, 0., .5);
    c *= max(s * s * 2., l - uKnee.x) / max(l, 1e-4);
    c /= 1. + luma(c) * .06;
  }
  return c;
}
void main(){
  vec3 c = pick(vUv) * 4.;
  c += pick(vUv + uTexel * vec2(-1., -1.)) + pick(vUv + uTexel * vec2(1., -1.));
  c += pick(vUv + uTexel * vec2(-1., 1.)) + pick(vUv + uTexel * vec2(1., 1.));
  color = vec4(c / 8., 1.);
}`;

export const UP_FRAG = `${HEAD}
in vec2 vUv;
uniform sampler2D uTex;
uniform vec2 uTexel;
uniform float uGain;
out vec4 color;
void main(){
  vec2 t = uTexel;
  vec3 c = texture(uTex, vUv + vec2(-2. * t.x, 0.)).rgb + texture(uTex, vUv + vec2(2. * t.x, 0.)).rgb;
  c += texture(uTex, vUv + vec2(0., -2. * t.y)).rgb + texture(uTex, vUv + vec2(0., 2. * t.y)).rgb;
  c += 2. * (texture(uTex, vUv + vec2(-t.x, t.y)).rgb + texture(uTex, vUv + t).rgb + texture(uTex, vUv - t).rgb + texture(uTex, vUv + vec2(t.x, -t.y)).rgb);
  color = vec4(c / 12. * uGain, 1.);
}`;

/** Depth of field: what is out of focus spreads over a disc, what is sharp does not bleed. */
export const FOCUS_FRAG = `${HEAD}
in vec2 vUv;
uniform sampler2D uTex;
uniform vec2 uTexel;
uniform float uRadius;
uniform float uTaps;
out vec4 color;
void main(){
  vec4 mid = texture(uTex, vUv);
  float c0 = abs(mid.a * 2. - 1.) * uRadius;
  vec3 sum = min(sane(mid.rgb), vec3(12.));
  float n = 1.;
  float turn = grit(gl_FragCoord.xy) * 6.283;
  for (float i = 1.; i < 64.; i++) {
    if (i > uTaps) break;
    float r = sqrt(i / uTaps) * uRadius;
    float a = i * 2.39996 + turn;
    vec4 s = texture(uTex, vUv + vec2(cos(a), sin(a)) * r * uTexel);
    s.rgb = sane(s.rgb);
    float near = s.a * 2. - 1.;
    float c1 = abs(near) * uRadius;
    // Something behind the middle must not spread over it.
    if (s.a > mid.a) c1 = min(c1, c0 * 2.);
    float m = smoothstep(r - 1., r + 1., c1);
    sum += mix(sum / n, min(s.rgb, vec3(12.)), m);
    n += 1.;
  }
  color = vec4(sum / n, mid.a);
}`;

/** Light that streams from a bright spot past whatever stands in front of it. */
export const RAYS_FRAG = `${HEAD}
in vec2 vUv;
uniform sampler2D uTex;
uniform vec2 uFrom;
uniform float uDecay;
out vec4 color;
void main(){
  vec2 d = (uFrom - vUv) / 26.;
  vec2 p = vUv + d * grit(gl_FragCoord.xy);
  vec3 c = vec3(0.);
  float w = 1.;
  for (int i = 0; i < 26; i++) { c += texture(uTex, p).rgb * w; p += d; w *= uDecay; }
  color = vec4(c / 26., 1.);
}`;

export const FINAL_FRAG = `${HEAD}
in vec2 vUv;
uniform sampler2D uScene;
uniform sampler2D uSoft;
uniform sampler2D uBloom;
uniform sampler2D uRays;
uniform sampler2D uNoise;
uniform vec4 uLens; // bloom, blur on, rays, exposure
uniform vec4 uLook; // vignette, color fringe, grain, negative
uniform vec4 uGrade; // film look, saturation, contrast, darkness at the foot
uniform vec3 uShadowTint;
uniform vec3 uLightTint;
uniform vec4 uVeil; // color over everything, amount
uniform vec3 uRush; // zoom blur: center, strength
uniform float uTime;
uniform float uAspect;
uniform float uAlpha;
out vec4 color;
vec3 look(vec2 uv){
  vec4 s = texture(uScene, uv);
  s.rgb = sane(s.rgb);
  if (uLens.y > .5) {
    float k = smoothstep(.04, .22, abs(s.a * 2. - 1.));
    vec4 b = texture(uSoft, uv);
    // Something blurred in front spreads over what is sharp behind it.
    k = max(k, smoothstep(.06, .3, abs(b.a * 2. - 1.)) * step(b.a, .5));
    s.rgb = mix(s.rgb, b.rgb, k);
  }
  return s.rgb;
}
void main(){
  vec2 uv = vUv;
  vec2 m = uv - .5;
  float r2 = dot(m * vec2(uAspect, 1.) / max(uAspect, 1.), m * vec2(uAspect, 1.) / max(uAspect, 1.));
  vec3 c;
  if (uRush.z > .001) {
    vec2 d = (uv - uRush.xy) * uRush.z;
    float j = grit(gl_FragCoord.xy);
    c = vec3(0.);
    for (int i = 0; i < 14; i++) c += look(uv - d * (float(i) + j) / 14.);
    c /= 14.;
  } else if (uLook.y > .0005) {
    vec2 o = m * r2 * uLook.y;
    c = vec3(look(uv + o).r, look(uv).g, look(uv - o).b);
  } else c = look(uv);
  c += texture(uBloom, uv).rgb * uLens.x;
  c += texture(uRays, uv).rgb * uLens.z;
  c *= uLens.w;
  c *= 1. - uLook.x * smoothstep(.08, .42, r2);
  vec3 lin0 = clamp(c, 0., 1.);
  vec3 f = film(c);
  float l = luma(f);
  f = mix(vec3(l), f, uGrade.y);
  f = max((f - .18) * uGrade.z + .18, 0.);
  f *= mix(uShadowTint, uLightTint, smoothstep(.0, .6, l));
  c = mix(lin0, f, uGrade.x);
  c *= 1. - uGrade.w * smoothstep(.46, .12, vUv.y);
  vec3 s = toSrgb(c);
  if (uLook.w > 0.) {
    float v = smoothstep(.12, .62, luma(s));
    s = mix(s, vec3(1. - v), uLook.w);
  }
  s += (grit(gl_FragCoord.xy + fract(uTime * 7.31) * 517.) - .5) * uLook.z * (1. - .5 * l);
  // Light that dies away clears from the edges in; the dark covers everything alike.
  float bright = max(uVeil.r, max(uVeil.g, uVeil.b));
  float clear = 1. - bright * smoothstep(.0, .3, r2) * (1. - uVeil.a);
  s = mix(s, uVeil.rgb, uVeil.a * mix(1., mix(.45, 1., uVeil.a) * clear, bright));
  color = vec4(clamp(s, 0., 1.), 1.) * uAlpha;
}`;

/** The soft shadow a solid in the air throws on the flat board under it. */
export const CAST_FRAG = `${HEAD}
in vec2 vUv;
uniform sampler2D uRelief;
uniform mat3 uBack; // board to picture, for a ray toward the light
uniform vec3 uRay;
uniform vec3 uAt;
uniform vec2 uSpan;
uniform vec2 uSoft; // blur, darkness
uniform float uThick;
out vec4 color;
float gap(vec2 p){
  vec2 uv = vec2(p.x + .5, .5 - p.y);
  vec2 q = clamp(uv, .01, .99);
  return (texture(uRelief, q).a - .5) * 2. * EDGE - length(uv - q);
}
void main(){
  vec2 q = (vUv * 2. - 1.) * uSpan;
  vec3 o = uBack * (vec3(q, 0.) - uAt);
  vec3 r = uBack * uRay;
  // Through the thickness of the solid: from its back to its front.
  float rz = abs(r.z) < .06 ? (r.z < 0. ? -.06 : .06) : r.z;
  float best = -1.;
  for (int i = 0; i < 5; i++) {
    float z = (float(i) / 4. * 2. - 1.) * uThick;
    vec2 p = o.xy + r.xy * (z - o.z) / rz;
    best = max(best, gap(p));
  }
  color = vec4(0., 0., 0., smoothstep(-uSoft.x, uSoft.x * .6, best) * uSoft.y);
}`;

// ---------------------------------------------------------------------
// Made once: noise and a moon
// ---------------------------------------------------------------------

/** Tiles in both directions. Red, green: clouds. Blue: bright threads. Alpha: billows. */
export const NOISE_FRAG = `${HEAD}
in vec2 vUv;
out vec4 color;
vec2 h2(vec2 p, float s){ vec3 q = fract(vec3(p.xyx + s) * vec3(.1031, .1030, .0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy) * 2. - 1.; }
float grad(vec2 p, float n, float s){
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * f * (f * (f * 6. - 15.) + 10.);
  vec2 a = mod(i, n), b = mod(i + 1., n);
  float v00 = dot(normalize(h2(a, s) + 1e-3), f);
  float v10 = dot(normalize(h2(vec2(b.x, a.y), s) + 1e-3), f - vec2(1., 0.));
  float v01 = dot(normalize(h2(vec2(a.x, b.y), s) + 1e-3), f - vec2(0., 1.));
  float v11 = dot(normalize(h2(b, s) + 1e-3), f - 1.);
  return mix(mix(v00, v10, u.x), mix(v01, v11, u.x), u.y);
}
float fbm(vec2 p, float n, float s, int oct){
  float a = .5, v = 0., m = 0.;
  for (int i = 0; i < oct; i++) { v += a * grad(p * n, n, s + float(i) * 17.); m += a; n *= 2.; a *= .5; }
  return v / m;
}
float cells(vec2 p, float n, float s){
  p *= n;
  vec2 i = floor(p), f = fract(p);
  float d = 1.;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 o = vec2(float(x), float(y));
    vec2 c = o + (h2(mod(i + o, n), s) * .5 + .5) - f;
    d = min(d, dot(c, c));
  }
  return sqrt(d);
}
void main(){
  vec2 p = vUv;
  float r = fbm(p, 4., 3., 6) * 1.25 + .5;
  float g = fbm(p, 5., 71., 6) * 1.25 + .5;
  vec2 w = vec2(fbm(p, 4., 131., 3), fbm(p, 4., 197., 3)) * .16;
  float t1 = 1. - abs(fbm(fract(p + w), 6., 241., 4)) * 3.4;
  float t2 = 1. - abs(fbm(fract(p - w), 9., 307., 4)) * 3.2;
  float b = max(t1, t2 * .86);
  float a = 1. - (cells(p, 6., 401.) * .55 + cells(p, 13., 443.) * .3 + cells(p, 27., 499.) * .15);
  color = clamp(vec4(r, g, b, a), 0., 1.);
}`;

/** A full moon as a camera sees it: dark plains, craters with bright rims and rays, a soft limb. */
export const MOON_FRAG = `${HEAD}
in vec2 vUv;
uniform sampler2D uNoise;
out vec4 color;
vec3 h3(vec3 p){ p = fract(p * vec3(.1031, .1030, .0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
vec2 crater(vec3 p, float n){
  p *= n;
  vec3 i = floor(p), f = fract(p);
  float h = 0., ray = 0.;
  for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec3 o = vec3(float(x), float(y), float(z));
    vec3 r = h3(i + o);
    float size = .12 + .34 * r.x * r.x;
    float d = length(o + r * .8 + .1 - f) / size;
    if (d < 1.6) h += (smoothstep(1.25, .95, d) * smoothstep(.72, .98, d) * .7 - (1. - smoothstep(.0, .95, d)) * .75) * size;
    if (r.y > .93) ray += exp(-d * .9) * .5;
  }
  return vec2(h, ray);
}
float tri(vec3 p, float s){ return (texture(uNoise, p.xy * s).r + texture(uNoise, p.yz * s + .3).g + texture(uNoise, p.zx * s + .7).r) / 3.; }
float height(vec3 p){
  vec2 a = crater(p + 3., 2.6), b = crater(p + 11., 6.), c = crater(p + 23., 13.), d = crater(p + 41., 27.);
  return a.x * .5 + b.x * .32 + c.x * .2 + d.x * .12 + (tri(p, 1.7) - .5) * .06;
}
void main(){
  vec2 q = (vUv * 2. - 1.) * 1.004;
  float r2 = dot(q, q);
  if (r2 > 1.) { color = vec4(0., 0., 0., 1.); return; }
  vec3 n = vec3(q.x, -q.y, sqrt(1. - r2));
  float e = .006;
  vec3 tx = normalize(cross(vec3(0., 1., 0.), n)), ty = cross(n, tx);
  float h = height(n);
  vec2 g = vec2(height(normalize(n + tx * e)) - h, height(normalize(n + ty * e)) - h) / e;
  float sea = smoothstep(.47, .56, tri(n + 2.1, .36) * .8 + tri(n, .9) * .2);
  vec2 big = crater(n + 3., 2.6), mid = crater(n + 11., 6.);
  float bright = mix(.36, .82, sea) + (tri(n, 2.6) - .5) * .3 + (big.y + mid.y) * .28;
  vec3 m = normalize(n - (tx * g.x + ty * g.y) * mix(.16, .42, sea));
  float l = dot(m, normalize(vec3(-.38, .34, .86)));
  float shade = clamp(.16 + .92 * l, 0., 1.2);
  shade *= mix(1., .72, pow(r2, 4.));
  vec3 c = vec3(bright * shade) * mix(vec3(1.02, 1., .95), vec3(.95, .98, 1.04), 1. - sea);
  color = vec4(toSrgb(clamp(c * .92, 0., 1.)), 1.);
}`;
