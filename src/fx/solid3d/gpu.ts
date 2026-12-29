/**
 * A thin layer over WebGL2 for the 3D stage. It draws in Pixi's own context, so
 * its pictures are ordinary Pixi textures and a piece on the board can turn
 * into a solid without a copy. After every use Pixi is told that the state of
 * the context changed (`release`).
 *
 * Everything on the graphics card can be made again from what is in memory:
 * when the context is lost (a phone that slept), the next use rebuilds it.
 */
import type { Renderer, Texture } from 'pixi.js';

type GL = WebGL2RenderingContext;
export type Value = number | readonly number[] | Float32Array;

export class Gpu {
  readonly gl: GL;
  /** Goes up whenever the context was lost: whatever was made before is gone. */
  era = 1;
  /** Light brighter than white can be stored. */
  readonly hdr: boolean;
  /** Samples per pixel for smooth edges. */
  readonly samples: number;
  private readonly parallel: { COMPLETION_STATUS_KHR: number } | null;
  private readonly aniso: EXT_texture_filter_anisotropic | null;
  private blank: WebGLTexture | null = null;
  private blankDepth: WebGLTexture | null = null;
  private blankEra = 0;
  private lost = false;

  private renderer: Renderer;

  private constructor(renderer: Renderer, gl: GL) {
    this.renderer = renderer;
    this.gl = gl;
    this.hdr = !!(gl.getExtension('EXT_color_buffer_float') ?? gl.getExtension('EXT_color_buffer_half_float'));
    this.parallel = gl.getExtension('KHR_parallel_shader_compile') as { COMPLETION_STATUS_KHR: number } | null;
    this.aniso = gl.getExtension('EXT_texture_filter_anisotropic');
    let samples = 0;
    try {
      const list = gl.getInternalformatParameter(gl.RENDERBUFFER, this.hdr ? gl.RGBA16F : gl.RGBA8, gl.SAMPLES) as Int32Array | null;
      samples = Math.min(4, list?.[0] ?? 0);
    } catch {
      /* no smoothing then */
    }
    this.samples = samples;
    const canvas = gl.canvas as HTMLCanvasElement;
    canvas.addEventListener('webglcontextlost', () => {
      this.lost = true;
      this.era++;
    });
    canvas.addEventListener('webglcontextrestored', () => {
      this.lost = false;
      gl.getExtension('EXT_color_buffer_float') ?? gl.getExtension('EXT_color_buffer_half_float');
      gl.getExtension('KHR_parallel_shader_compile');
      gl.getExtension('EXT_texture_filter_anisotropic');
    });
  }

  /** Null where the browser has no WebGL2: the flat effects play there. */
  static create(renderer: Renderer): Gpu | null {
    const gl = (renderer as unknown as { gl?: unknown }).gl;
    if (typeof WebGL2RenderingContext === 'undefined' || !(gl instanceof WebGL2RenderingContext)) return null;
    return new Gpu(renderer, gl);
  }

  get usable(): boolean {
    return !this.lost && !this.gl.isContextLost();
  }

  /** The graphics card's texture behind a Pixi texture (made on the spot when Pixi has not drawn it yet). */
  textureOf(tex: Texture): WebGLTexture {
    const sys = (this.renderer as unknown as { texture: { getGlSource(s: unknown): { texture: WebGLTexture } } }).texture;
    return sys.getGlSource(tex.source).texture;
  }

  /** Hands the context back to Pixi. */
  release(): void {
    const gl = this.gl;
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindRenderbuffer(gl.RENDERBUFFER, null);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.colorMask(true, true, true, true);
    gl.depthMask(true);
    gl.depthFunc(gl.LESS);
    gl.blendEquation(gl.FUNC_ADD);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    // The units keep no texture of ours that is drawn to next.
    for (let i = 0; i < 10; i++) {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, null);
    }
    gl.activeTexture(gl.TEXTURE0);
    this.renderer.resetState();
  }

  /** One white pixel, for samplers a draw has no use for. */
  white(): WebGLTexture {
    this.blanks();
    return this.blank!;
  }

  /** The same for a shadow sampler, which takes no other kind of picture. */
  noShadow(): WebGLTexture {
    this.blanks();
    return this.blankDepth!;
  }

  private blanks(): void {
    if (this.blank && this.blankEra === this.era) return;
    this.blankEra = this.era;
    this.blank = this.texture({ width: 1, height: 1, data: new Uint8Array([255, 255, 255, 255]) });
    this.blankDepth = this.texture({ width: 1, height: 1, format: 'depth' });
  }

  texture(o: {
    width?: number;
    height?: number;
    data?: ArrayBufferView | null;
    image?: TexImageSource;
    format?: 'rgba8' | 'rgba16f' | 'rgba32f' | 'depth';
    mips?: boolean;
    repeat?: boolean;
    nearest?: boolean;
    premultiply?: boolean;
  }): WebGLTexture {
    const gl = this.gl;
    const t = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, !!o.premultiply);
    const f = o.format ?? 'rgba8';
    if (o.image) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, o.image);
    else if (f === 'depth') gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, o.width!, o.height!, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
    else {
      const [internal, type] = f === 'rgba16f' ? [gl.RGBA16F, gl.HALF_FLOAT] : f === 'rgba32f' ? [gl.RGBA32F, gl.FLOAT] : [gl.RGBA8, gl.UNSIGNED_BYTE];
      gl.texImage2D(gl.TEXTURE_2D, 0, internal, o.width!, o.height!, 0, gl.RGBA, type, o.data ?? null);
    }
    const smooth = !o.nearest && f !== 'rgba32f';
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, smooth ? gl.LINEAR : gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, o.mips ? gl.LINEAR_MIPMAP_LINEAR : smooth ? gl.LINEAR : gl.NEAREST);
    const wrap = o.repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    if (f === 'depth') {
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
    }
    if (o.mips) {
      gl.generateMipmap(gl.TEXTURE_2D);
      if (this.aniso) gl.texParameteri(gl.TEXTURE_2D, this.aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(this.aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT) as number));
    }
    return t;
  }

  drop(t: WebGLTexture | null | undefined): void {
    if (t && this.usable) this.gl.deleteTexture(t);
  }

  /** True once a program can be linked without waiting for the compiler. */
  compiled(p: WebGLProgram): boolean {
    return !this.parallel || !!this.gl.getProgramParameter(p, this.parallel.COMPLETION_STATUS_KHR);
  }
}

/** A shader pair. `start` lets the driver compile in the background; `use` waits for it if it has to. */
export class Program {
  private program: WebGLProgram | null = null;
  private shaders: WebGLShader[] = [];
  private era = 0;
  private linked = false;
  private slots = new Map<string, { at: WebGLUniformLocation; type: number; unit: number }>();
  failed = false;

  private gpu: Gpu;
  readonly name: string;
  private vert: string;
  private frag: string;

  constructor(gpu: Gpu, name: string, vert: string, frag: string) {
    this.gpu = gpu;
    this.name = name;
    this.vert = vert;
    this.frag = frag;
  }

  start(): void {
    const gl = this.gpu.gl;
    if (this.program && this.era === this.gpu.era) return;
    this.era = this.gpu.era;
    this.linked = false;
    const make = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      return s;
    };
    this.shaders = [make(gl.VERTEX_SHADER, this.vert), make(gl.FRAGMENT_SHADER, this.frag)];
    this.program = gl.createProgram()!;
    for (const s of this.shaders) gl.attachShader(this.program, s);
    gl.linkProgram(this.program);
  }

  /** Handed to the driver, which works on it on its own. */
  get started(): boolean {
    return this.failed || (!!this.program && this.era === this.gpu.era);
  }

  /** Compiled: using it stops nothing. */
  get ready(): boolean {
    return this.failed || (this.started && (this.linked || this.gpu.compiled(this.program!)));
  }

  private finish(): void {
    const gl = this.gpu.gl;
    const p = this.program!;
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      this.failed = true;
      const log = this.shaders.map((s) => gl.getShaderInfoLog(s)).join('\n') + (gl.getProgramInfoLog(p) ?? '');
      throw new Error(`[solid3d] ${this.name}: ${log}`);
    }
    for (const s of this.shaders) gl.deleteShader(s);
    this.shaders = [];
    this.linked = true;
    this.slots.clear();
    gl.useProgram(p);
    let unit = 0;
    const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) as number;
    for (let i = 0; i < n; i++) {
      const u = gl.getActiveUniform(p, i)!;
      const at = gl.getUniformLocation(p, u.name);
      if (!at) continue;
      const sampler = u.type === gl.SAMPLER_2D || u.type === gl.SAMPLER_2D_SHADOW;
      if (sampler) gl.uniform1i(at, unit);
      this.slots.set(u.name.replace(/\[0\]$/, ''), { at, type: u.type, unit: sampler ? unit++ : -1 });
    }
  }

  use(): this {
    this.start();
    if (!this.linked) this.finish();
    this.gpu.gl.useProgram(this.program);
    return this;
  }

  /** Sets uniforms by name; names the shader does not use are ignored. */
  set(values: Record<string, Value>): this {
    const gl = this.gpu.gl;
    for (const name in values) {
      const s = this.slots.get(name);
      const v = values[name];
      // A value nobody gave stays what it was: no reason to lose the frame.
      if (!s || v === undefined) continue;
      switch (s.type) {
        case gl.FLOAT:
          if (typeof v === 'number') gl.uniform1f(s.at, v);
          else gl.uniform1fv(s.at, v as Float32List);
          break;
        case gl.INT:
        case gl.BOOL:
          gl.uniform1i(s.at, v as number);
          break;
        case gl.FLOAT_VEC2:
          gl.uniform2fv(s.at, v as Float32List);
          break;
        case gl.FLOAT_VEC3:
          gl.uniform3fv(s.at, v as Float32List);
          break;
        case gl.FLOAT_VEC4:
          gl.uniform4fv(s.at, v as Float32List);
          break;
        case gl.FLOAT_MAT3:
          gl.uniformMatrix3fv(s.at, false, v as Float32List);
          break;
        case gl.FLOAT_MAT4:
          gl.uniformMatrix4fv(s.at, false, v as Float32List);
          break;
      }
    }
    return this;
  }

  bind(name: string, t: WebGLTexture): this {
    const s = this.slots.get(name);
    if (!s || s.unit < 0) return this;
    const gl = this.gpu.gl;
    gl.activeTexture(gl.TEXTURE0 + s.unit);
    gl.bindTexture(gl.TEXTURE_2D, t);
    return this;
  }
}

/** Somewhere to draw to: a picture, with depth and smoothed edges when asked for. */
export class Target {
  width = 0;
  height = 0;
  texture: WebGLTexture | null = null;
  depth: WebGLTexture | null = null;
  private fbo: WebGLFramebuffer | null = null;
  private smooth: WebGLFramebuffer | null = null;
  private buffers: WebGLRenderbuffer[] = [];
  private era = 0;

  private gpu: Gpu;
  private o: { hdr?: boolean; depth?: boolean; samples?: boolean; shadow?: boolean };

  constructor(gpu: Gpu, o: { hdr?: boolean; depth?: boolean; samples?: boolean; shadow?: boolean } = {}) {
    this.gpu = gpu;
    this.o = o;
  }

  /** Makes sure the target exists in this size. */
  resize(w: number, h: number): this {
    w = Math.max(1, Math.round(w));
    h = Math.max(1, Math.round(h));
    if (this.era === this.gpu.era && this.width === w && this.height === h) return this;
    this.free();
    const { gl, hdr, samples } = this.gpu;
    this.era = this.gpu.era;
    this.width = w;
    this.height = h;
    const deep = !!this.o.hdr && hdr;
    this.fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    if (this.o.shadow) {
      this.depth = this.gpu.texture({ width: w, height: h, format: 'depth' });
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.depth, 0);
      gl.drawBuffers([gl.NONE]);
      gl.readBuffer(gl.NONE);
      return this;
    }
    this.texture = this.gpu.texture({ width: w, height: h, format: deep ? 'rgba16f' : 'rgba8' });
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.texture, 0);
    const n = this.o.samples ? samples : 0;
    const buffer = (format: number) => {
      const b = gl.createRenderbuffer()!;
      gl.bindRenderbuffer(gl.RENDERBUFFER, b);
      if (n > 1) gl.renderbufferStorageMultisample(gl.RENDERBUFFER, n, format, w, h);
      else gl.renderbufferStorage(gl.RENDERBUFFER, format, w, h);
      this.buffers.push(b);
      return b;
    };
    if (n > 1) {
      this.smooth = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.smooth);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, buffer(deep ? gl.RGBA16F : gl.RGBA8));
    }
    if (this.o.depth) gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, buffer(gl.DEPTH_COMPONENT24));
    return this;
  }

  /** Draws go here now. */
  begin(): this {
    const gl = this.gpu.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.smooth ?? this.fbo);
    gl.viewport(0, 0, this.width, this.height);
    return this;
  }

  /** Hands the finished picture to somebody else's texture of the same size, without a stop in our own. */
  endInto(outlet: Outlet, t: WebGLTexture): void {
    const gl = this.gpu.gl;
    outlet.begin(t, this.width, this.height);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.smooth ?? this.fbo);
    gl.blitFramebuffer(0, 0, this.width, this.height, 0, 0, this.width, this.height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /** The smoothed picture is ready to be read. */
  end(): void {
    if (!this.smooth) return;
    const gl = this.gpu.gl;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.smooth);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.fbo);
    gl.blitFramebuffer(0, 0, this.width, this.height, 0, 0, this.width, this.height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.smooth);
    // The samples are of no more use: a phone need not write them to memory.
    gl.invalidateFramebuffer(gl.FRAMEBUFFER, this.o.depth ? [gl.COLOR_ATTACHMENT0, gl.DEPTH_ATTACHMENT] : [gl.COLOR_ATTACHMENT0]);
  }

  free(): void {
    const gl = this.gpu.gl;
    if (this.era === this.gpu.era && this.gpu.usable) {
      if (this.texture) gl.deleteTexture(this.texture);
      if (this.depth) gl.deleteTexture(this.depth);
      for (const b of this.buffers) gl.deleteRenderbuffer(b);
      if (this.fbo) gl.deleteFramebuffer(this.fbo);
      if (this.smooth) gl.deleteFramebuffer(this.smooth);
    }
    this.texture = this.depth = this.fbo = this.smooth = null;
    this.buffers = [];
    this.width = this.height = 0;
  }
}

/** Vertices on the graphics card, made again from memory when they were lost. */
export class Mesh {
  private vao: WebGLVertexArrayObject | null = null;
  private buffers: WebGLBuffer[] = [];
  private era = 0;
  private type = 0;

  private gpu: Gpu;
  private data: { verts: Float32Array; index: Uint16Array | Uint32Array; layout: readonly number[] };

  constructor(gpu: Gpu, data: { verts: Float32Array; index: Uint16Array | Uint32Array; layout: readonly number[] }) {
    this.gpu = gpu;
    this.data = data;
  }

  get count(): number {
    return this.data.index.length;
  }

  draw(instances = 0): void {
    const gl = this.gpu.gl;
    if (!this.vao || this.era !== this.gpu.era) this.make();
    gl.bindVertexArray(this.vao);
    if (instances) gl.drawElementsInstanced(gl.TRIANGLES, this.count, this.type, 0, instances);
    else gl.drawElements(gl.TRIANGLES, this.count, this.type, 0);
  }

  private make(): void {
    const gl = this.gpu.gl;
    this.era = this.gpu.era;
    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    const [v, i] = (this.buffers = [gl.createBuffer()!, gl.createBuffer()!]);
    gl.bindBuffer(gl.ARRAY_BUFFER, v);
    gl.bufferData(gl.ARRAY_BUFFER, this.data.verts, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, i);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, this.data.index, gl.STATIC_DRAW);
    this.type = this.data.index instanceof Uint16Array ? gl.UNSIGNED_SHORT : gl.UNSIGNED_INT;
    const stride = this.data.layout.reduce((a, b) => a + b, 0) * 4;
    let at = 0;
    this.data.layout.forEach((n, k) => {
      gl.enableVertexAttribArray(k);
      gl.vertexAttribPointer(k, n, gl.FLOAT, false, stride, at);
      at += n * 4;
    });
  }

  free(): void {
    const gl = this.gpu.gl;
    if (this.vao && this.era === this.gpu.era && this.gpu.usable) {
      gl.deleteVertexArray(this.vao);
      for (const b of this.buffers) gl.deleteBuffer(b);
    }
    this.vao = null;
  }
}

/**
 * Many copies of one small quad whose places change every frame (sparks,
 * smoke, petals) or a ribbon rebuilt every frame (lightning).
 */
export class Stream {
  private vao: WebGLVertexArrayObject | null = null;
  private buffer: WebGLBuffer | null = null;
  private era = 0;
  private room = 0;

  /** `instanced`: one record per quad; otherwise one per vertex. */
  private gpu: Gpu;
  private layout: readonly number[];
  private instanced: boolean;

  constructor(gpu: Gpu, layout: readonly number[], instanced: boolean) {
    this.gpu = gpu;
    this.layout = layout;
    this.instanced = instanced;
  }

  draw(data: Float32Array, records: number): void {
    if (records <= 0) return;
    const gl = this.gpu.gl;
    const stride = this.layout.reduce((a, b) => a + b, 0);
    if (!this.vao || this.era !== this.gpu.era) {
      this.era = this.gpu.era;
      this.room = 0;
      this.vao = gl.createVertexArray();
      this.buffer = gl.createBuffer();
      gl.bindVertexArray(this.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
      let at = 0;
      this.layout.forEach((n, k) => {
        gl.enableVertexAttribArray(k);
        gl.vertexAttribPointer(k, n, gl.FLOAT, false, stride * 4, at);
        if (this.instanced) gl.vertexAttribDivisor(k, 1);
        at += n * 4;
      });
    }
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    const floats = records * stride;
    if (floats > this.room) {
      this.room = Math.ceil(floats * 1.5);
      gl.bufferData(gl.ARRAY_BUFFER, this.room * 4, gl.DYNAMIC_DRAW);
    }
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, data, 0, floats);
    if (this.instanced) gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, records);
    else gl.drawArrays(gl.TRIANGLES, 0, records);
  }
}

/** A way to draw into a texture that Pixi owns. */
export class Outlet {
  private fbo: WebGLFramebuffer | null = null;
  private era = 0;
  private last: WebGLTexture | null = null;

  private gpu: Gpu;

  constructor(gpu: Gpu) {
    this.gpu = gpu;
  }

  begin(t: WebGLTexture, w: number, h: number): void {
    const gl = this.gpu.gl;
    if (!this.fbo || this.era !== this.gpu.era) {
      this.fbo = gl.createFramebuffer();
      this.era = this.gpu.era;
      this.last = null;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    if (this.last !== t) {
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
      this.last = t;
    }
    gl.viewport(0, 0, w, h);
  }
}
