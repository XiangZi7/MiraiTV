import { glassContextOptions } from "../context/options.js";
import { vertex } from "./shaders/passes.js";
export type BufferTarget = {
  texture: WebGLTexture;
  framebuffer: WebGLFramebuffer;
  width: number;
  height: number;
};
export class Device {
  readonly gl: WebGLRenderingContext;
  private textures = new Set<WebGLTexture>();
  private framebuffers = new Set<WebGLFramebuffer>();
  private programs = new Set<WebGLProgram>();
  private locations = new Map<WebGLProgram, Map<string, WebGLUniformLocation | null>>();
  private attributes = new Map<WebGLProgram, number>();
  private quad: WebGLBuffer | null;
  private disposed = false;
  constructor(readonly canvas: HTMLCanvasElement) {
    const gl = canvas.getContext("webgl", glassContextOptions(true));
    if (!gl) throw new Error("WebGL unavailable");
    this.gl = gl;
    this.quad = gl.createBuffer();
    if (!this.quad) throw new Error("Cannot allocate vertex buffer");
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  }
  compile(fragment: string) {
    const gl = this.gl,
      p = gl.createProgram(),
      shaders: WebGLShader[] = [];
    if (!p) throw new Error("Cannot allocate program");
    try {
      for (const [kind, code] of [
        [gl.VERTEX_SHADER, vertex],
        [gl.FRAGMENT_SHADER, fragment],
      ] as const) {
        const s = gl.createShader(kind);
        if (!s) throw new Error("Cannot allocate shader");
        shaders.push(s);
        gl.shaderSource(s, code);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS))
          throw new Error(gl.getShaderInfoLog(s) ?? "Shader compilation failed");
        gl.attachShader(p, s);
      }
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS))
        throw new Error(gl.getProgramInfoLog(p) ?? "Program link failed");
      this.programs.add(p);
      this.attributes.set(p, gl.getAttribLocation(p, "aPosition"));
      return p;
    } catch (e) {
      gl.deleteProgram(p);
      throw e;
    } finally {
      shaders.forEach((s) => gl.deleteShader(s));
    }
  }
  texture(placeholder?: "rgba" | "luminance") {
    const gl = this.gl,
      t = gl.createTexture();
    if (!t) throw new Error("Cannot allocate texture");
    this.textures.add(t);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (placeholder) {
      // These samplers can be drawn before their first image arrives.
      const format = placeholder === "rgba" ? gl.RGBA : gl.LUMINANCE;
      gl.texImage2D(gl.TEXTURE_2D, 0, format, 1, 1, 0, format, gl.UNSIGNED_BYTE, null);
    }
    return t;
  }
  target(width: number, height: number): BufferTarget {
    const gl = this.gl,
      tex = this.texture(),
      fbo = gl.createFramebuffer();
    if (!fbo) {
      this.textures.delete(tex);
      gl.deleteTexture(tex);
      throw new Error("Cannot allocate framebuffer");
    }
    this.framebuffers.add(fbo);
    const target = { texture: tex, framebuffer: fbo, width, height };
    try {
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE)
        throw new Error("Incomplete framebuffer");
      return target;
    } catch (error) {
      this.release(target);
      throw error;
    }
  }
  release(target: BufferTarget) {
    if (this.textures.delete(target.texture)) this.gl.deleteTexture(target.texture);
    if (this.framebuffers.delete(target.framebuffer)) this.gl.deleteFramebuffer(target.framebuffer);
  }
  uniform(p: WebGLProgram, key: string) {
    let cache = this.locations.get(p);
    if (!cache) {
      cache = new Map();
      this.locations.set(p, cache);
    }
    if (!cache.has(key)) cache.set(key, this.gl.getUniformLocation(p, key));
    return cache.get(key)!;
  }
  use(p: WebGLProgram, out: BufferTarget | null, source: WebGLTexture) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, out?.framebuffer ?? null);
    gl.viewport(0, 0, out?.width ?? this.canvas.width, out?.height ?? this.canvas.height);
    gl.useProgram(p);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    const pos = this.attributes.get(p)!;
    gl.enableVertexAttribArray(pos);
    gl.vertexAttribPointer(pos, 2, gl.FLOAT, false, 0, 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, source);
    gl.uniform1i(this.uniform(p, "uSource"), 0);
    gl.uniform2f(
      this.uniform(p, "uResolution"),
      out?.width ?? this.canvas.width,
      out?.height ?? this.canvas.height,
    );
  }
  drawCalls = 0;
  draw() {
    this.drawCalls++;
    this.gl.drawArrays(this.gl.TRIANGLES, 0, 3);
  }
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    const gl = this.gl;
    // 删除当前正在使用的着色程序时，GPU 资源延迟到解绑后才销毁。
    gl.useProgram(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    for (const unit of [0, 1, 2, 3, 4, 5].map((index) => gl.TEXTURE0 + index)) {
      gl.activeTexture(unit);
      gl.bindTexture(gl.TEXTURE_2D, null);
    }
    this.textures.forEach((t) => gl.deleteTexture(t));
    this.framebuffers.forEach((f) => gl.deleteFramebuffer(f));
    this.programs.forEach((p) => gl.deleteProgram(p));
    gl.deleteBuffer(this.quad);
    this.textures.clear();
    this.framebuffers.clear();
    this.programs.clear();
    this.locations.clear();
    this.attributes.clear();
  }
}
