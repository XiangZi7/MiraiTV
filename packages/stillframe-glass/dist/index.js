/* StillFrame optical kernel. See ../NOTICE.md and ../provenance.json. */

// packages/stillframe-glass/src/renderer/pixel-transfer.ts
function copyTargetRegion(gl, source, destination, [x, y, width, height], destinationX = 0, destinationY = 0) {
  gl.bindFramebuffer(gl.FRAMEBUFFER, source.framebuffer);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, destination.texture);
  gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, destinationX, destinationY, x, y, width, height);
}
function withImageUnpack(gl, upload) {
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  try {
    upload();
  } finally {
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  }
}
function uploadImageTexture(gl, unit, texture, source) {
  gl.activeTexture(unit);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  withImageUnpack(gl, () => {
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
  });
}

// packages/stillframe-glass/src/plugin/geometry/transform.ts
function rotatedBounds(bounds, radians = 0) {
  if (!radians) return bounds;
  const c = Math.abs(Math.cos(radians)), s = Math.abs(Math.sin(radians));
  const width = c * bounds.width + s * bounds.height;
  const height = s * bounds.width + c * bounds.height;
  return {
    x: bounds.x + (bounds.width - width) / 2,
    y: bounds.y + (bounds.height - height) / 2,
    width,
    height
  };
}
var shapeTransformGLSL = `
uniform vec2 uShapeRotation; // cos and sin of the clockwise angle
vec2 localDirection(vec2 direction) {
  return vec2(dot(direction, uShapeRotation), dot(direction, vec2(-uShapeRotation.y, uShapeRotation.x)));
}
vec2 worldDirection(vec2 direction) {
  return vec2(dot(direction, vec2(uShapeRotation.x, -uShapeRotation.y)), dot(direction, uShapeRotation.yx));
}
vec2 screenPoint(){return vec2(gl_FragCoord.x,uResolution.y-gl_FragCoord.y)/uDpr;}
vec2 point(){
  if(uShapeRotation.x==1. && uShapeRotation.y==0.)return screenPoint();
  vec2 center=uBounds.xy+.5*uBounds.zw;
  return center+localDirection(screenPoint()-center);
}
`;

// packages/stillframe-glass/src/renderer/optical-types.ts
var surfaceScalarDefaults = {
  /** 相对于曲面漫射采样，保留的清晰细节比例。 */
  clarity: 1,
  /** 菜单使用独立透明材质，其他控件保留原有光学路径。 */
  clearGlass: 0,
  /** 随材质调整反射中性光，而非源像素。 */
  adaptiveReflection: 0,
  /** 负值表示保留与吸收关联的旧版反射。 */
  bodyReflection: -1,
  /** 弯曲边缘内部，由背景生成的压缩回映图像。 */
  edgeReturn: 0,
  /** 将彩色透射与薄层表面漫射分开处理。 */
  volume: 0,
  /** 导航玻璃双界面光路，既支持分层背景，也支持合成背景。 */
  navigationRefraction: 0,
  /** 用于紧凑控件的细轮廓高光，不在内部形成斜面。 */
  edgeHighlight: 0,
  /** 紧凑圆形控件边缘轮廓，独立于导航栏光学参数。 */
  rimLens: 0,
  /** 先替换色相，再叠加强调色层，而非使用均匀 RGBA。 */
  colorize: 0,
  /** 导航使用蓝、红折射率差 nF - nC；其他控件沿用其材质采样强度。 */
  dispersion: 0.025,
  /** 0 表示光学透射；1 表示适合浅色文字的深色漫射材质。 */
  legibility: 0,
  /** 连续凸形截面，而非带斜边的平板。 */
  curvature: 0,
  /** 正值将折射限制在边缘内侧指定像素范围。 */
  edgeDepth: 0,
  /** 正值表示以 CSS 像素为单位的三次肩部高度，以厚度为基础光程。 */
  relief: 0,
  /** 紧凑悬浮控件的定向环境反射。 */
  environment: 0,
  /** 位于透射托盘上方、可自适应的前景胶囊。 */
  selection: 0,
  /** 由托盘整体环境决定局部高光透射。 */
  contextual: 0,
  /** 统一选中色调，绝不反转背景中单条线条。 */
  selectionTone: 0
};
var surfaceScalarUniforms = Object.keys(surfaceScalarDefaults).map(
  (field) => ({ field, uniform: `u${field[0].toUpperCase()}${field.slice(1)}` })
);
function layer(bounds, options = {}) {
  return {
    ...surfaceScalarDefaults,
    bounds,
    radius: Math.min(bounds.width, bounds.height) / 2,
    blur: 2.5,
    thickness: 9,
    bend: 11,
    tint: [1, 1, 1, 0.1],
    glassTint: [0, 0, 0, 0],
    saturation: 1.12,
    reflection: 0.38,
    ...options
  };
}

// packages/stillframe-glass/src/plugin/optics/outer-shadow.ts
function outerShadowBounds(bounds, [x, y, blur2, spread]) {
  const pad = Math.max(0, 3 * blur2 + spread);
  return {
    x: bounds.x + x - pad,
    y: bounds.y + y - pad,
    width: bounds.width + 2 * pad,
    height: bounds.height + 2 * pad
  };
}
var outerShadowGLSL = `
uniform vec4 uOuterShadow;
uniform float uShadowOpacity;
float outerShadowCoverage(vec2 p) {
  vec3 caster = contourField(p);
  vec2 shifted = p - localDirection(uOuterShadow.xy);
  vec3 shadow = contourField(shifted);
  float exclusion = 1. - edgeCoverage(p, caster, 0.);
  float blurred = uOuterShadow.z == 0. ?
    edgeCoverage(shifted, shadow, -uOuterShadow.w) :
    1. - smoothstep(-3. * uOuterShadow.z, 3. * uOuterShadow.z, shadow.z - uOuterShadow.w);
  return blurred * exclusion * uShadowOpacity;
}
`;

// packages/stillframe-glass/src/shapes/rect.ts
function intersect(a, b) {
  const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y);
  const width = Math.min(a.x + a.width, b.x + b.width) - x;
  const height = Math.min(a.y + a.height, b.y + b.height) - y;
  return width > 0 && height > 0 ? { x, y, width, height } : null;
}
function scissorRect(rect, width, height, dpr) {
  const left = Math.max(0, Math.floor(rect.x * dpr));
  const right = Math.min(Math.round(width * dpr), Math.ceil((rect.x + rect.width) * dpr));
  const bottom = Math.max(0, Math.floor((height - rect.y - rect.height) * dpr));
  const top = Math.min(Math.round(height * dpr), Math.ceil((height - rect.y) * dpr));
  return [left, bottom, Math.max(0, right - left), Math.max(0, top - bottom)];
}

// packages/stillframe-glass/src/renderer/shaders/refraction.ts
var navigationBackdropGap = 0.38;
var glassDispersion = 0.46 / 32;
function curvedLensProfile(height) {
  return {
    navigationRefraction: 1,
    edgeDepth: height / 3,
    relief: height / 4,
    thickness: height / 9,
    bend: 0,
    curvature: 1
  };
}
var refractionProfile = `
// Cauchy n(lambda) = A + B/lambda\xB2, anchored at the yellow d line.
vec3 navigationIndices(float spread){
  const vec3 wavelength=vec3(.6563,.5461,.4861);
  const vec3 invSq=1./(wavelength*wavelength);
  return 1.46+spread*(invSq-1./(.5876*.5876))/(invSq.b-invSq.r);
}
float dielectricReflection(float cosI,float cosT,float eta){
  float rs=(eta*cosI-cosT)/(eta*cosI+cosT);
  float rp=(cosI-eta*cosT)/(cosI+eta*cosT);
  return .5*(rs*rs+rp*rp);
}
struct NavigationRay {
  float imageHit;
  float textHit;
  float reflectance;
};
// x points inward in the radial section. The other axis points toward the viewer.
// Both plane intersections are in CSS pixels.
NavigationRay traceNavigationRay(vec2 frontNormal,float thickness,float gap,float n){
  vec2 incident=vec2(0.,-1.);
  vec2 inside=refract(incident,frontNormal,1./n);
  float backHit=thickness*inside.x/(-inside.y);
  vec2 outgoing=refract(inside,vec2(0.,1.),n);
  if(outgoing.y>=0.)return NavigationRay(backHit,backHit,1.); // total internal reflection
  float textHit=backHit+gap*outgoing.x/(-outgoing.y);
  float front=dielectricReflection(frontNormal.y,-dot(inside,frontNormal),1./n);
  float back=dielectricReflection(-inside.y,-outgoing.y,n);
  return NavigationRay(backHit,textHit,1.-(1.-front)*(1.-back));
}
// Single-interface shoulder for other controls: displacement, slope, mapping derivative.
vec3 shoulderRay(float depth,float width,float base,float relief){
  float b=max(width,.001);
  float q=clamp(1.-depth/b,0.,1.);
  float z=max(base,0.)+relief*(1.-q*q*q);
  float slope=3.*relief*q*q/b;
  float alpha=atan(slope);
  float beta=asin(sin(alpha)/1.46);
  float tangent=tan(alpha-beta);
  float da=(-6.*relief*q/(b*b))/(1.+slope*slope);
  float dd=da*(1.-cos(alpha)/(1.46*cos(beta)));
  float derivative=slope*tangent+z*(1.+tangent*tangent)*dd;
  return vec3(z*tangent,slope,1.+derivative);
}
`;

// packages/stillframe-glass/src/renderer/render-regions.ts
function paddedRegion(bounds, padding, width, height) {
  return intersect(
    {
      x: bounds.x - padding,
      y: bounds.y - padding,
      width: bounds.width + padding * 2,
      height: bounds.height + padding * 2
    },
    { x: 0, y: 0, width, height }
  );
}
function layerOutputRegion(value, width, height, dpr) {
  if (value.bounds.width <= 0 || value.bounds.height <= 0) return null;
  const shape2 = rotatedBounds(value.bounds, value.rotation);
  const extent = value.outerShadow ? outerShadowBounds(shape2, value.outerShadow) : shape2;
  const bounds = paddedRegion(extent, 1 / dpr, width, height);
  return bounds && value.clip ? intersect(bounds, value.clip) : bounds;
}
function layerSamplePadding(value) {
  const half = Math.min(value.bounds.width, value.bounds.height) / 2;
  let shift = Math.abs(value.bend) / 0.3;
  if (value.edgeDepth <= 0)
    shift += Math.max(value.bounds.width * 0.035, value.bounds.height * 0.06) * Math.max(0, Math.min(1, value.curvature));
  if (value.relief > 0) shift = (Math.max(0, value.thickness) + value.relief) / 0.3;
  if (value.rimLens > 0.5) shift = Math.abs(value.bend);
  if (value.navigationRefraction > 0.5) {
    shift += (value.backdropGap ?? value.bounds.height * navigationBackdropGap) / 0.3;
  } else shift *= 1 + Math.abs(value.dispersion);
  if (value.edgeReturn > 0 && value.relief <= 0) shift = Math.max(shift, half + 28);
  return shift + 2;
}
function targetScissor(rect, width, height, targetWidth, targetHeight) {
  const left = Math.max(0, Math.floor(rect.x * targetWidth / width));
  const right = Math.min(targetWidth, Math.ceil((rect.x + rect.width) * targetWidth / width));
  const bottom = Math.max(0, Math.floor((height - rect.y - rect.height) * targetHeight / height));
  const top = Math.min(targetHeight, Math.ceil((height - rect.y) * targetHeight / height));
  return [left, bottom, Math.max(0, right - left), Math.max(0, top - bottom)];
}
function mergeRenderRegions(regions) {
  const result = [];
  for (const region of regions) {
    let bounds = { ...region };
    for (let i = 0; i < result.length; ) {
      const other = result[i];
      if (!intersect(bounds, other)) {
        i++;
        continue;
      }
      const x = Math.min(bounds.x, other.x), y = Math.min(bounds.y, other.y);
      bounds = {
        x,
        y,
        width: Math.max(bounds.x + bounds.width, other.x + other.width) - x,
        height: Math.max(bounds.y + bounds.height, other.y + other.height) - y
      };
      result.splice(i, 1);
      i = 0;
    }
    result.push(bounds);
  }
  return result;
}

// packages/stillframe-glass/src/plugin/cache/backdrop-blur-cache.ts
var maxBytes = 2 * 1024 * 1024;
var BackdropBlurCache = class {
  tiles = /* @__PURE__ */ new Map();
  generation = 0;
  source = -1;
  hits = 0;
  misses = 0;
  evictions = 0;
  bytes = 0;
  get stats() {
    return {
      entries: this.tiles.size,
      hits: this.hits,
      misses: this.misses,
      evictions: this.evictions,
      bytes: this.bytes
    };
  }
  get latestTile() {
    const entry = [...this.tiles].at(-1);
    if (!entry) return;
    const [id, tile] = entry;
    return {
      key: `backdrop:${tile.generation}`,
      width: tile.target.width,
      height: tile.target.height,
      getFramebuffer: () => this.tiles.get(id) === tile ? tile.target.framebuffer : void 0
    };
  }
  plan(device, frame2, source, layers) {
    const stable = source === this.source;
    this.source = source;
    if (!stable || frame2.fullFrame) this.clear(device);
    const active = new Set(
      frame2.passes.flatMap(
        ({ layer: layer2 }) => layer2.cacheBackdrop && layer2.cacheId ? [layer2.cacheId] : []
      )
    );
    for (const id of this.tiles.keys()) if (!active.has(id)) this.remove(device, id);
    if (!active.size || !stable || frame2.fullFrame) return;
    const { width, height, blurWidth, blurHeight } = frame2.grid;
    return frame2.passes.map((pass, index) => {
      const { layer: layer2, blur: blur2, read } = pass;
      if (!layer2.cacheBackdrop || !layer2.cacheId || !blur2?.region || !read) return;
      const dependencies = layers.backdropDependencies(index);
      if (dependencies === void 0) return;
      const area = targetScissor(blur2.region, width, height, blurWidth, blurHeight);
      const bytes = area[2] * area[3] * 4;
      if (bytes === 0 || bytes > maxBytes) return;
      return {
        id: layer2.cacheId,
        signature: JSON.stringify([
          frame2.grid,
          dependencies,
          area,
          layer2.blur,
          blur2.kernel,
          blur2.offsets,
          blur2.passes
        ]),
        area
      };
    });
  }
  restore(device, key, target) {
    const tile = this.tiles.get(key.id);
    if (!tile || tile.signature !== key.signature) {
      this.misses++;
      return false;
    }
    this.tiles.delete(key.id);
    this.tiles.set(key.id, tile);
    const [x, y, width, height] = key.area;
    copyTargetRegion(device.gl, tile.target, target, [0, 0, width, height], x, y);
    this.hits++;
    return true;
  }
  capture(device, key, source) {
    this.remove(device, key.id);
    const [, , width, height] = key.area;
    const bytes = width * height * 4;
    while (this.tiles.size && (this.tiles.size >= 8 || this.bytes + bytes > maxBytes)) {
      this.remove(device, this.tiles.keys().next().value);
      this.evictions++;
    }
    let target;
    try {
      target = device.target(width, height);
    } catch {
      return;
    }
    try {
      copyTargetRegion(device.gl, source, target, key.area);
    } catch (error) {
      device.release(target);
      throw error;
    }
    this.tiles.set(key.id, { generation: ++this.generation, signature: key.signature, target });
    this.bytes += bytes;
  }
  remove(device, id) {
    const tile = this.tiles.get(id);
    if (!tile) return;
    this.tiles.delete(id);
    this.bytes -= tile.target.width * tile.target.height * 4;
    device.release(tile.target);
  }
  clear(device) {
    for (const id of this.tiles.keys()) this.remove(device, id);
  }
};

// packages/stillframe-glass/src/plugin/filters/blur-effects.ts
var blurAxes = {
  up: [0, -1],
  down: [0, 1],
  left: [-1, 0],
  right: [1, 0]
};
function kawaseOffsets(sigma, quality = "auto") {
  if (!Number.isFinite(sigma) || sigma <= 0) throw new RangeError("Expected positive blur radius");
  const count = quality === "fast" ? 2 : Math.min(6, Math.max(2, Math.ceil(sigma / 4)));
  const weights2 = Array.from({ length: count }, (_, i) => i + 0.5);
  const normalization = sigma / Math.hypot(...weights2);
  return weights2.map((weight) => weight * normalization);
}
var kawase = `precision highp float;
uniform sampler2D uSource;
uniform vec2 uStep;
uniform vec2 uResolution;
void main() {
  vec2 uv = gl_FragCoord.xy / uResolution;
  vec2 diagonal = vec2(uStep.x, -uStep.y);
  gl_FragColor = 0.25 * (texture2D(uSource, uv + uStep) + texture2D(uSource, uv - uStep)
                       + texture2D(uSource, uv + diagonal) + texture2D(uSource, uv - diagonal));
}`;
function progressiveBlurLayer(bounds, options) {
  return layer(bounds, {
    progressiveBlur: options.direction,
    blurAlgorithm: options.blurAlgorithm ?? "gaussian",
    blur: options.blur,
    radius: options.cornerRadius ?? 0,
    tint: options.tint ?? [0, 0, 0, 0],
    clarity: 0,
    bend: 0,
    thickness: 0,
    dispersion: 0,
    reflection: 0
  });
}

// packages/stillframe-glass/src/context/options.ts
function glassContextOptions(overlay) {
  return {
    alpha: overlay,
    antialias: false,
    depth: false,
    stencil: false,
    powerPreference: "low-power",
    // 渲染器由事件驱动。在指针、滚动和点击触发的重绘
    // 之间保留最后一个完整帧，避免合成器某一帧
    // 暴露空白的默认帧缓冲区。
    preserveDrawingBuffer: true
  };
}

// packages/stillframe-glass/src/renderer/shaders/passes.ts
var vertex = `attribute vec2 aPosition;
void main(){gl_Position=vec4(aPosition,0.0,1.0);}`;
var copy = `precision highp float;
uniform sampler2D uSource; uniform vec2 uResolution;
void main(){gl_FragColor=texture2D(uSource,gl_FragCoord.xy/uResolution);}`;
var diffusion = `precision highp float;
uniform sampler2D uSource; uniform vec2 uResolution; uniform vec2 uStep;
uniform float uWeights[13]; uniform float uOffsets[13];
void main(){vec2 uv=gl_FragCoord.xy/uResolution;vec4 sum=texture2D(uSource,uv)*uWeights[0];
${Array.from({ length: 12 }, (_, n) => {
  const i = n + 1;
  return `sum+=(texture2D(uSource,uv+uStep*uOffsets[${i}])+texture2D(uSource,uv-uStep*uOffsets[${i}]))*uWeights[${i}];`;
}).join("\n")}
gl_FragColor=sum;}`;
var weights = Array.from({ length: 13 }, (_, i) => Math.exp(-0.5 * ((i - 6) / 2) ** 2));
var total = weights.reduce((a, b) => a + b, 0);
var blur = `precision highp float;
uniform sampler2D uSource; uniform vec2 uResolution; uniform vec2 uStep;
void main(){vec2 uv=gl_FragCoord.xy/uResolution;vec4 sum=vec4(0.);
${weights.map((v, i) => `sum+=texture2D(uSource,uv+uStep*${((i - 6) / 2).toFixed(1)})*${(v / total).toFixed(9)};`).join("\n")}
gl_FragColor=sum;}`;

// packages/stillframe-glass/src/renderer/device.ts
var Device = class {
  constructor(canvas) {
    this.canvas = canvas;
    const gl = canvas.getContext("webgl", glassContextOptions(true));
    if (!gl) throw new Error("WebGL unavailable");
    this.gl = gl;
    this.quad = gl.createBuffer();
    if (!this.quad) throw new Error("Cannot allocate vertex buffer");
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  }
  canvas;
  gl;
  textures = /* @__PURE__ */ new Set();
  framebuffers = /* @__PURE__ */ new Set();
  programs = /* @__PURE__ */ new Set();
  locations = /* @__PURE__ */ new Map();
  attributes = /* @__PURE__ */ new Map();
  quad;
  disposed = false;
  compile(fragment) {
    const gl = this.gl, p = gl.createProgram(), shaders = [];
    if (!p) throw new Error("Cannot allocate program");
    try {
      for (const [kind, code] of [
        [gl.VERTEX_SHADER, vertex],
        [gl.FRAGMENT_SHADER, fragment]
      ]) {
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
  texture(placeholder) {
    const gl = this.gl, t = gl.createTexture();
    if (!t) throw new Error("Cannot allocate texture");
    this.textures.add(t);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (placeholder) {
      const format2 = placeholder === "rgba" ? gl.RGBA : gl.LUMINANCE;
      gl.texImage2D(gl.TEXTURE_2D, 0, format2, 1, 1, 0, format2, gl.UNSIGNED_BYTE, null);
    }
    return t;
  }
  target(width, height) {
    const gl = this.gl, tex = this.texture(), fbo = gl.createFramebuffer();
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
  release(target) {
    if (this.textures.delete(target.texture)) this.gl.deleteTexture(target.texture);
    if (this.framebuffers.delete(target.framebuffer)) this.gl.deleteFramebuffer(target.framebuffer);
  }
  uniform(p, key) {
    let cache = this.locations.get(p);
    if (!cache) {
      cache = /* @__PURE__ */ new Map();
      this.locations.set(p, cache);
    }
    if (!cache.has(key)) cache.set(key, this.gl.getUniformLocation(p, key));
    return cache.get(key);
  }
  use(p, out, source) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, out?.framebuffer ?? null);
    gl.viewport(0, 0, out?.width ?? this.canvas.width, out?.height ?? this.canvas.height);
    gl.useProgram(p);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    const pos = this.attributes.get(p);
    gl.enableVertexAttribArray(pos);
    gl.vertexAttribPointer(pos, 2, gl.FLOAT, false, 0, 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, source);
    gl.uniform1i(this.uniform(p, "uSource"), 0);
    gl.uniform2f(
      this.uniform(p, "uResolution"),
      out?.width ?? this.canvas.width,
      out?.height ?? this.canvas.height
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
};

// packages/stillframe-glass/src/plugin/geometry/contour.ts
function contourRadius({ bounds, radius }) {
  return Math.max(0, Math.min(radius, bounds.width / 2, bounds.height / 2));
}

// packages/stillframe-glass/src/plugin/geometry/shape-mask-cache.ts
var transparent = new Float32Array(4);
function needsMask(layer2) {
  if (layer2.outerShadow || layer2.rotation) return false;
  return layer2.cornerProfile === "continuous" || (layer2.strokeWidth ?? 0) > 0 && (layer2.strokeColor?.[3] ?? 0) > 0 || (layer2.insetShadowColor?.[3] ?? 0) > 0;
}
function tileGeometry(layer2, dpr) {
  const b = layer2.bounds;
  const x = b.x * dpr, y = b.y * dpr;
  const phaseX = x - Math.floor(x), phaseY = y - Math.floor(y);
  const width = Math.ceil(phaseX + b.width * dpr), height = Math.ceil(phaseY + b.height * dpr);
  const key = [
    dpr,
    b.width,
    b.height,
    phaseX,
    phaseY,
    contourRadius(layer2),
    layer2.cornerProfile ?? "circular",
    layer2.strokeWidth ?? 0,
    layer2.insetShadowBlur ?? 0,
    layer2.insetShadowSpread ?? 0,
    layer2.insetShadowOffset?.[0] ?? 0,
    layer2.insetShadowOffset?.[1] ?? 0
  ].join("/");
  return { key, phaseX, phaseY, width, height };
}
function setField(device, program, layer2, dpr, x, y) {
  const gl = device.gl;
  const u = (name) => device.uniform(program, name);
  const [offsetX, offsetY] = layer2.insetShadowOffset ?? [0, 0];
  gl.uniform4f(u("uBounds"), x, y, layer2.bounds.width, layer2.bounds.height);
  gl.uniform1f(u("uDpr"), dpr);
  gl.uniform1f(u("uRadius"), contourRadius(layer2));
  const angle = layer2.rotation ?? 0;
  gl.uniform2f(u("uShapeRotation"), Math.cos(angle), Math.sin(angle));
  gl.uniform1f(u("uContinuous"), Number(layer2.cornerProfile === "continuous"));
  gl.uniform1f(u("uStrokeWidth"), Math.max(0, layer2.strokeWidth ?? 0));
  gl.uniform1f(u("uShadowBlur"), Math.max(0, layer2.insetShadowBlur ?? 0));
  gl.uniform1f(u("uShadowSpread"), layer2.insetShadowSpread ?? 0);
  gl.uniform4f(u("uShadowOffset"), offsetX, offsetY, 0, 0);
}
function bindContour(device, program, layer2, dpr, tile) {
  const gl = device.gl;
  const u = (name) => device.uniform(program, name);
  const { x, y } = layer2.bounds;
  setField(device, program, layer2, dpr, x, y);
  gl.uniform4fv(u("uStrokeColor"), layer2.strokeColor ?? transparent);
  gl.uniform4fv(u("uInsetShadowColor"), layer2.insetShadowColor ?? transparent);
  gl.uniform4f(u("uMaskFrame"), Math.floor(x * dpr), Math.floor(y * dpr), tile?.width ?? 0, tile?.height ?? 0);
  gl.uniform1i(u("uShapeMask"), tile ? 5 : 0);
  if (tile) {
    gl.activeTexture(gl.TEXTURE0 + 5);
    gl.bindTexture(gl.TEXTURE_2D, tile.texture);
  }
}
var ShapeMaskCache = class {
  constructor(maxEntries = 32, maxBytes2 = 8 * 1024 * 1024) {
    this.maxEntries = maxEntries;
    this.maxBytes = maxBytes2;
  }
  maxEntries;
  maxBytes;
  tiles = /* @__PURE__ */ new Map();
  hits = 0;
  misses = 0;
  evictions = 0;
  bypasses = 0;
  bytes = 0;
  get stats() {
    return {
      hits: this.hits,
      misses: this.misses,
      evictions: this.evictions,
      bypasses: this.bypasses,
      entries: this.tiles.size,
      bytes: this.bytes
    };
  }
  get inspectionTiles() {
    return Array.from(this.tiles, ([key, { width, height }]) => ({
      key,
      width,
      height,
      getFramebuffer: () => this.tiles.get(key)?.framebuffer
    }));
  }
  peek(layer2, dpr) {
    if (needsMask(layer2)) return this.tiles.get(tileGeometry(layer2, dpr).key);
  }
  prepare(device, program, source, layer2, dpr, textureLimit) {
    if (!needsMask(layer2)) return;
    const { key, width, height, phaseX, phaseY } = tileGeometry(layer2, dpr);
    const existing = this.tiles.get(key);
    if (existing) {
      this.hits++;
      this.tiles.delete(key);
      this.tiles.set(key, existing);
      return existing;
    }
    const bytes = width * height * 4;
    if (this.maxEntries <= 0 || bytes > this.maxBytes || width > textureLimit || height > textureLimit || !(width > 0 && height > 0)) {
      this.bypasses++;
      return;
    }
    this.misses++;
    while (this.tiles.size >= this.maxEntries || this.bytes + bytes > this.maxBytes) {
      const oldest = this.tiles.entries().next().value;
      this.tiles.delete(oldest[0]);
      const tile2 = oldest[1];
      device.release(tile2);
      this.bytes -= tile2.width * tile2.height * 4;
      this.evictions++;
    }
    const tile = device.target(width, height);
    try {
      const gl = device.gl;
      gl.disable(gl.SCISSOR_TEST);
      gl.disable(gl.BLEND);
      device.use(program, tile, source);
      setField(device, program, layer2, dpr, phaseX / dpr, phaseY / dpr);
      device.draw();
    } catch (error) {
      device.release(tile);
      throw error;
    }
    this.tiles.set(key, tile);
    this.bytes += bytes;
    return tile;
  }
  clear(device) {
    for (const tile of this.tiles.values()) device.release(tile);
    this.tiles.clear();
    this.bytes = 0;
  }
};

// packages/stillframe-glass/src/plugin/geometry/contour-shader.ts
var contourGLSL = `
uniform vec4 uBounds;
uniform float uRadius, uDpr, uContinuous;
uniform float uStrokeWidth, uShadowBlur, uShadowSpread;
uniform vec4 uShadowOffset;
${shapeTransformGLSL}
vec3 contourField(vec2 p){
  vec2 halfSize=uBounds.zw*.5;
  vec2 local=p-uBounds.xy-halfSize;
  vec2 q=abs(local)-halfSize+uRadius;
  vec2 corner=max(q,0.);
  if(uContinuous>.5 && uRadius>0. && min(q.x,q.y)>0.){
    // Closest point on x^3+y^3=r^3 in one octant. Its tangent is (-t^2,1).
    float major=max(q.x,q.y),minor=min(q.x,q.y);
    float lo=0.,hi=1.,fLo=minor,fHi=minor-major;
    for(int i=0;i<8;i++){
      float t=.5*(lo+hi);
      float a=uRadius*pow(1.+t*t*t,-1./3.);
      float f=minor-major*t*t-a*t*(1.-t);
      if(f>0.){lo=t;fLo=f;}else{hi=t;fHi=f;}
    }
    float t=lo+(hi-lo)*fLo/max(fLo-fHi,1e-12);
    float a=uRadius*pow(1.+t*t*t,-1./3.);
    vec2 n=normalize(vec2(1.,t*t));
    float d=dot(vec2(major,minor)-a*vec2(1.,t),n);
    return vec3((q.x>=q.y?n:n.yx)*sign(local),d);
  }
  float len=length(corner);
  vec2 n=len>.0001 ? corner/len : (q.x>q.y?vec2(1.,0.):vec2(0.,1.));
  return vec3(n*sign(local),len+min(max(q.x,q.y),0.)-uRadius);
}
// Area cut off a square pixel by the contour's local tangent.
float edgeCoverage(vec2 p,vec3 field,float inset){
  float pixels=(field.z+inset)*uDpr;
  if(abs(pixels)>=.707107)return pixels<0.?1.:0.;
  if(uRadius==0. && uShapeRotation.x==1. && uShapeRotation.y==0.){
    vec2 halfSize=uBounds.zw*.5;
    vec2 local=abs(p-uBounds.xy-halfSize);
    halfSize=max(halfSize-inset,0.);
    vec2 hi=(halfSize-local)*uDpr+.5,lo=(-halfSize-local)*uDpr+.5;
    vec2 span=clamp(hi,0.,1.)-clamp(lo,0.,1.);
    return span.x*span.y;
  }
  vec2 n=abs(worldDirection(field.xy));
  float major=max(n.x,n.y),minor=min(n.x,n.y);
  if(minor<.0001)return clamp(.5-pixels,0.,1.);
  float tip=max(.5*(major+minor)-abs(pixels),0.);
  float area=tip<minor?tip*tip/(2.*major*minor):(tip-.5*minor)/major;
  return pixels<0.?1.-area:area;
}
vec4 analyticMasks(vec2 p,vec3 field){
  float cover=edgeCoverage(p,field,0.);
  float stroke=0.,shadow=0.;
  if(cover>0.){
    // Store the stroke as a fraction of the covered area. The surface applies
    // silhouette coverage once when compositing with the backdrop.
    if(uStrokeWidth>0.)stroke=1.-edgeCoverage(p,field,uStrokeWidth)/cover;
    if(uShadowBlur>0. || uShadowSpread!=0. || any(notEqual(uShadowOffset.xy,vec2(0.)))){
      vec2 hole=p-uShadowOffset.xy;
      vec3 shifted=field;
      if(any(notEqual(uShadowOffset.xy,vec2(0.))))shifted=contourField(hole);
      if(uShadowBlur>0.){
        float halfWidth=max(2.*uShadowBlur,.5/uDpr);
        shadow=smoothstep(-halfWidth,halfWidth,shifted.z+uShadowSpread);
      }else shadow=1.-edgeCoverage(hole,shifted,uShadowSpread);
    }
  }
  // Keep signed distance within +/- 8 CSS px in the mask's spare channel.
  float distanceBand=clamp(.5+field.z/16.,0.,1.);
  return vec4(clamp(stroke,0.,1.),shadow,distanceBand,cover);
}
`;
var shapeMaskTile = `precision highp float;
uniform vec2 uResolution;
${contourGLSL}
void main(){
  vec2 p=point();
  gl_FragColor=analyticMasks(p,contourField(p));
}`;
var sampleContourGLSL = `
uniform sampler2D uShapeMask;
uniform vec4 uMaskFrame;
vec4 contourMasks(vec2 p,vec3 field){
  if(uMaskFrame.z>0.){
    vec2 uv=(p*uDpr-uMaskFrame.xy)/uMaskFrame.zw;
    if(any(lessThan(uv,vec2(0.))) || any(greaterThanEqual(uv,vec2(1.))))return vec4(0.);
    return texture2D(uShapeMask,vec2(uv.x,1.-uv.y));
  }
  return analyticMasks(p,field);
}
`;
var edgePaintGLSL = `
uniform vec4 uStrokeColor,uInsetShadowColor;
vec4 applyEdgePaint(vec4 base,vec4 masks){
  float shadow=uInsetShadowColor.a*masks.g;
  base=mix(base,vec4(uInsetShadowColor.rgb,1.),shadow);
  return mix(base,vec4(uStrokeColor.rgb,1.),uStrokeColor.a*masks.r);
}
vec4 applyEdgePaint(vec3 color,float alpha,vec4 masks){
  return applyEdgePaint(vec4(clamp(color,0.,1.)*alpha,alpha),masks);
}
`;

// packages/stillframe-glass/src/renderer/shaders/button-color.ts
var buttonColorGLSL = `
vec3 accentSurface(vec3 source, vec4 tint) {
  float lo=min(source.r,min(source.g,source.b));
  float hi=max(source.r,max(source.g,source.b));
  float tlo=min(tint.r,min(tint.g,tint.b));
  float span=max(tint.r,max(tint.g,tint.b))-tlo;
  vec3 hue=span>.000001 ? vec3(lo)+(hi-lo)*(tint.rgb-tlo)/span : source;
  return mix(mix(source,hue,tint.a),tint.rgb,.75*tint.a);
}
// \u9AD8\u65AF\u51FD\u6570\u7684\u5E73\u6ED1\u79EF\u5206\uFF0C\u7528\u4E8E\u8FC7\u6EE4\u72ED\u7A84\u7684\u955C\u9762\u9AD8\u5149\u5E26\u3002
float glassErf(float x) {
  float a=abs(x); float t=1./(1.+.3275911*a);
  float p=(((((1.061405429*t-1.453152027)*t)+1.421413741)*t-.284496736)*t+.254829592)*t;
  return sign(x)*(1.-p*exp(-a*a));
}
`;

// packages/stillframe-glass/src/renderer/shaders/clear-glass.ts
var clearGlassGLSL = `
vec3 clearGlassRay(float depth,float width,float base,float relief){
  float b=max(width,.001);
  float q=.9*clamp(1.-depth/b,0.,1.);
  float h=pow(1.-q*q*q*q,.25);
  float h0=pow(1.-.9*.9*.9*.9,.25);
  float scale=relief/(1.-h0);
  float z=base+scale*(h-h0);
  float slope=scale*.9*q*q*q/(b*h*h*h);
  float ds=-3.*scale*.9*.9*q*q/(b*b*pow(h,7.));
  float alpha=atan(slope);
  float beta=asin(sin(alpha)/1.46);
  float tangent=tan(alpha-beta);
  float da=ds/(1.+slope*slope);
  float dt=da*(1.-cos(alpha)/(1.46*cos(beta)));
  return vec3(z*tangent,slope,1.+slope*tangent+z*(1.+tangent*tangent)*dt);
}
vec2 clearGlassDirection(vec2 local,vec2 halfSize,float radius,float width){
  // \u66F4\u5927\u7684\u65B9\u5411\u5706\u89D2\u8BA9\u76F4\u8FB9\u7684\u5149\u8DEF\u9010\u6E10\u7ED5\u5411\u5706\u89D2\uFF0C\u8986\u76D6\u8F6E\u5ED3\u4ECD\u7528\u539F\u59CB SDF\u3002
  float r=min(radius+width,min(halfSize.x,halfSize.y)-.5);
  vec2 corner=max(abs(local)-(halfSize-r),0.);
  if(length(corner)>.0001)return normalize(corner)*sign(local);
  return abs(local.x)-halfSize.x>abs(local.y)-halfSize.y
    ?vec2(sign(local.x),0.):vec2(0.,sign(local.y));
}
vec3 clearGlassColor(vec3 color,vec3 optical,vec2 outward,float depth){
  vec3 scene=linearLight(clamp(color,0.,1.));
  float energy=dot(scene,vec3(.2126,.7152,.0722));
  // \u7528\u7EDF\u4E00\u80FD\u91CF\u589E\u76CA\u9650\u5236\u4EAE\u80CC\u666F\uFF0C\u4FDD\u7559\u5404\u901A\u9053\u6BD4\u4F8B\uFF1B\u4E0D\u518D\u5355\u72EC\u538B\u4F4E\u8272\u5EA6\u3002
  vec3 readable=displayLight(scene*(.82/(1.+3.*energy))+vec3(.004));
  color=mix(color,readable,uLegibility);
  color=mix(color,uTint.rgb,uTint.a);
  // \u5149\u8DEF\u6620\u5C04\u7684\u5BFC\u6570\u63CF\u8FF0\u5C40\u90E8\u62C9\u4F38\u3002\u6697\u90E8\u4E0E\u53CD\u5C04\u90FD\u53EA\u4F5C\u7528\u4E8E\u7A84\u8FB9\u7F18\u3002
  float window=exp(-depth/2.4);
  float loss=uLens.w*(1.-clamp(sqrt(abs(optical.z)),0.,1.))*.12*window;
  float nz=inversesqrt(1.+optical.y*optical.y);
  float grazing=sqrt(max(0.,1.-nz*nz));
  float facing=dot(outward,normalize(vec2(-.6,-.8)));
  float directional=.25+.75*max(facing,0.)+.35*max(-facing,0.);
  float line=exp(-pow((depth-.4)/.62,2.));
  float gleam=pow(grazing,16.)*window;
  float light=uLens.w*(line*.48+gleam*.52)*directional;
  float dark=uLens.w*max(-facing,0.)*exp(-pow((depth-1.7)/1.1,2.))*.18;
  color*=1.-loss-dark;
  return mix(color,vec3(1.),clamp(light,0.,.65));
}
`;

// packages/stillframe-glass/src/renderer/shaders/surface.ts
var shape = contourGLSL + sampleContourGLSL + outerShadowGLSL + `
uniform vec2 uBlurRamp;
float rampWeight(vec2 p){
  if(dot(uBlurRamp,uBlurRamp)==0.)return 1.;
  vec2 local=(p-uBounds.xy)/uBounds.zw-.5;
  return smoothstep(0.,1.,.5+dot(local,uBlurRamp));
}
`;
var surface = `precision highp float;
uniform sampler2D uSource; uniform sampler2D uDiffuse;
uniform sampler2D uFocused;
uniform vec2 uResolution; uniform vec4 uTint; uniform vec4 uGlassTint;
uniform vec4 uLens; // \u539A\u5EA6\u3001\u4F4D\u79FB\u3001\u9971\u548C\u5EA6\u3001\u53CD\u5C04
${surfaceScalarUniforms.map(({ uniform }) => `uniform float ${uniform};`).join("\n")}
uniform float uBackdropGap;
uniform sampler2D uNavigationBase; uniform sampler2D uNavigationText;
uniform vec4 uNavigationBounds; uniform float uNavigationContent;
uniform float uNavigationAtlas;
${shape}
${edgePaintGLSL}
${refractionProfile}
${buttonColorGLSL}
uniform vec2 uRimLight;
uniform vec4 uPressGlow;
vec3 linearLight(vec3 c){
  return mix(c/12.92,pow((c+.055)/1.055,vec3(2.4)),step(vec3(.04045),c));
}
vec3 displayLight(vec3 c){
  return mix(c*12.92,1.055*pow(c,vec3(1./2.4))-.055,step(vec3(.0031308),c));
}
${clearGlassGLSL}
vec3 legibleTransmission(vec3 color){
  vec3 scene=linearLight(clamp(color,0.,1.));
  float luminance=dot(scene,vec3(.2126,.7152,.0722));
  // \u8FDE\u7EED\u80A9\u90E8\u54CD\u5E94\u9650\u5236\u660E\u4EAE\u80CC\u666F\u4EAE\u5EA6\uFF0C\u540C\u65F6\u4FDD\u7559\u8272\u76F8\u3002
  // \u5C11\u91CF\u4E2D\u6027\u4EAE\u5EA6\u4E0B\u9650\u53EF\u9632\u6B62\u6697\u573A\u666F\u53D8\u6210\u9ED1\u8272\u5E73\u677F\u3002
  // \u8FD9\u4E00\u6B65\u5728\u56FA\u5B9A\u8FB9\u7F18\u53CD\u5C04\u524D\u4F5C\u7528\u4E8E\u6F2B\u5C04\u5149\uFF0C
  // \u4E0D\u6539\u53D8\u8986\u76D6\u7387\u3002\u9009\u4E2D\u900F\u955C\u4E0D\u80FD\u518D\u6B21\u5E94\u7528\u6B64\u5904\u7406\u3002
  // \u4FDD\u6301\u76F8\u540C\u4F4E\u4EAE\u5EA6\u659C\u7387\uFF080.5\uFF09\uFF0C\u62D3\u5BBD\u9AD8\u5149\u80A9\u90E8\uFF0C\u8BA9\u989C\u8272\u5728
  // \u6D45\u8272\u5929\u7A7A\u4E2D\u7EE7\u7EED\u53D8\u5316\uFF0C\u800C\u4E0D\u662F\u538B\u6210\u5355\u4E00\u77F3\u677F\u7070\u3002
  return displayLight(scene*(.20/(luminance+.40))+vec3(.008));
}
vec4 transmittedScene(vec2 uv,float clarity){
  if(uClearGlass>.5)return mix(texture2D(uDiffuse,uv),texture2D(uSource,uv),clarity);
  // \u5F2F\u66F2\u8FB9\u7F18\u4FDD\u7559\u7EC6\u8282\uFF0C\u5185\u90E8\u4F20\u9012\u6F2B\u5C04\u5149\u3002
  // \u6DF7\u5408\u9884\u4E58\u91C7\u6837\u503C\uFF0C\u907F\u514D\u5361\u7247\u95F4\u9699\u51FA\u73B0\u6697\u8FB9\u3002
  vec4 detail=mix(texture2D(uSource,uv),texture2D(uFocused,uv),uVolume);
  return mix(texture2D(uDiffuse,uv),detail,clarity);
}
vec2 navigationUv(vec2 screenUv){
  vec2 css=vec2(screenUv.x,1.-screenUv.y)*uResolution/uDpr;
  vec2 local=(css-uNavigationBounds.xy)/uNavigationBounds.zw;
  return vec2(local.x,1.-local.y);
}
vec4 sampleNavigationRay(NavigationRay path,vec2 uv,vec2 inward,float clarity,float edgeFocus){
  vec2 limit=.5/uResolution;
  vec2 textUv=clamp(uv+path.textHit*inward,limit,1.-limit);
  if(uNavigationContent<.5)return transmittedScene(textUv,clarity);
  // \u58C1\u7EB8\u4F4D\u4E8E\u80CC\u9762\u4E0E\u6587\u5B57\u865A\u62DF\u5E73\u9762\u4E4B\u95F4\u3002\u6CBF\u540C\u4E00\u6761\u51FA\u5C04\u5149\u7EBF\u524D\u8FDB\u56DB\u5206\u4E4B\u4E00
  // \u95F4\u8DDD\uFF0C\u8BA9\u8FB9\u7F18\u5E26\u52A8\u56FE\u7247\u7EB9\u7406\uFF0C\u540C\u65F6\u4FDD\u7559\u8FDE\u7EED\u3001\u6B63\u5411\u7684\u6210\u50CF\u3002
  float imageHit=mix(path.imageHit,path.textHit,.25);
  vec2 imageUv=clamp(uv+imageHit*inward,limit,1.-limit);
  vec4 base=texture2D(uNavigationBase,navigationUv(imageUv));
  // \u900F\u660E\u5B54\u4FDD\u7559\u524D\u5E8F\u8868\u5355\u73BB\u7483\u7684\u5149\u5B66\u80CC\u666F\uFF1B\u9875\u9762\u56FE\u7247\u59CB\u7EC8\u4F7F\u7528\u6B63\u5411\u5149\u8DEF\u3002
  if(base.a<1.)base+=transmittedScene(imageUv,clarity)*(1.-base.a);
  vec2 textPoint=navigationUv(textUv);
  vec4 text;
  if(uNavigationAtlas>.5){
    textPoint.x*=.5;
    text=mix(texture2D(uNavigationText,textPoint+vec2(.5,0.)),
      texture2D(uNavigationText,textPoint),edgeFocus);
  }else text=texture2D(uNavigationText,textPoint);
  return text+base*(1.-text.a);
}
void main(){
  vec2 uv=gl_FragCoord.xy/uResolution;
  vec2 p=point();
  vec4 below=texture2D(uSource,uv);
  if(uShadowOpacity>=0.){
    gl_FragColor=mix(below,vec4(uTint.rgb,1.),outerShadowCoverage(p));
    return;
  }
  vec3 field=contourField(p); float distance=field.z;
  vec4 masks=contourMasks(p,field);
  float alpha=masks.a*rampWeight(p);
  if(alpha<=0.){gl_FragColor=below;return;}
  if(dot(uBlurRamp,uBlurRamp)>0.){
    vec4 blurred=texture2D(uDiffuse,uv);
    vec4 filterColor=blurred*(1.-uTint.a)+vec4(uTint.rgb*uTint.a,uTint.a);
    gl_FragColor=mix(below,applyEdgePaint(filterColor,masks),alpha);
    return;
  }
  vec2 local=p-uBounds.xy-uBounds.zw*.5;
  vec2 halfSize=uBounds.zw*.5;
  vec2 outward=field.xy;
  if(uClearGlass>.5 && uContinuous<.5)outward=clearGlassDirection(local,halfSize,uRadius,uEdgeDepth);
  outward=worldDirection(outward);
  float rho=clamp(1.+distance/max(1.,min(halfSize.x,halfSize.y)),0.,.995);
  float clarity=clamp(uCurvature,0.,1.)*(.18+.62*rho*rho)*clamp(uClarity,0.,1.);
  float thin=pow(clamp(1.+distance/max(uEdgeDepth,1.),0.,1.),2.);
  clarity=mix(clarity,mix(clamp(uClarity,0.,.69),.69,thin),uVolume);
  if(uRimLens>.5)clarity=0.;
  if(uClearGlass>.5)clarity=clamp(uClarity,0.,1.);
  vec3 normal;
  vec3 optical=vec3(0.,0.,1.);
  vec3 navigationReflection=vec3(0.);
  vec4 sampleColor,redSample,blueSample;
  vec2 limit=.5/uResolution;
  if(uNavigationRefraction>.5){
    float width=max(.001,min(uEdgeDepth,min(halfSize.x,halfSize.y)-.5));
    float q=clamp(1.+min(distance,0.)/width,0.,1.);
    float slope=3.*uRelief*q*q/width;
    vec2 frontNormal=normalize(vec2(-slope,1.));
    normal=vec3(-outward*frontNormal.x,frontNormal.y);
    float thickness=uLens.x+uRelief*(1.-q*q*q);
    float gap=uBackdropGap;
    vec2 inward=vec2(-outward.x,outward.y)*uDpr/uResolution;
    vec3 indices=navigationIndices(uDispersion);
    NavigationRay green=traceNavigationRay(frontNormal,thickness,gap,indices.g);
    sampleColor=sampleNavigationRay(green,uv,inward,clarity,thin);
    redSample=sampleColor;
    blueSample=sampleColor;
    navigationReflection=vec3(green.reflectance);
    if(q>0. && uDispersion>0.){
      NavigationRay red=traceNavigationRay(frontNormal,thickness,gap,indices.r);
      NavigationRay blue=traceNavigationRay(frontNormal,thickness,gap,indices.b);
      redSample=sampleNavigationRay(red,uv,inward,clarity,thin);
      blueSample=sampleNavigationRay(blue,uv,inward,clarity,thin);
      navigationReflection=vec3(red.reflectance,green.reflectance,blue.reflectance);
    }
  }else{
    float band=max(.1,min(uLens.x,min(halfSize.x,halfSize.y)));
    float t=clamp(-distance/band,0.,1.);
    // \u4E09\u6B21\u5E73\u6ED1\u539A\u5EA6\u6E10\u53D8\u7684\u5BFC\u6570\u5728\u4E24\u4E2A\u7AEF\u70B9\u5747\u4E3A\u96F6\u3002
    float slope=6.*t*(1.-t);
    normal=normalize(vec3(outward*slope,1.));
    vec3 convex=vec3(outward*rho,sqrt(max(.01,1.-rho*rho)));
    normal=normalize(mix(normal,convex,clamp(uCurvature,0.,1.)));
    if(uEdgeDepth>0.){
      // \u5E73\u5766\u5149\u5B66\u5185\u90E8\u4E0E\u5F2F\u66F2\u8FB9\u7F18\u8FDE\u63A5\uFF0C\u8FDE\u63A5\u5904\u659C\u7387\u4E3A\u96F6\u3002
      // SDF \u6DF1\u5EA6\u4F7F\u76F8\u540C\u622A\u9762\u73AF\u7ED5\u80F6\u56CA\u4E24\u7AEF\u3002
      float edge=clamp(1.+distance/uEdgeDepth,0.,1.);
      normal=normalize(vec3(outward*(2.*edge*edge),1.));
    }
    vec3 ray=refract(vec3(0.,0.,-1.),normal,1./1.46);
    vec2 shift=ray.xy/max(abs(ray.z),.3)*uLens.y;
    // \u6D45\u5C42\u4E3B\u4F53\u900F\u955C\u4E5F\u4F1A\u6CBF\u80F6\u56CA\u957F\u8F74\u653E\u5927\u3002
    if(uEdgeDepth<=0.) shift-=worldDirection(local*vec2(.07,.12))*uCurvature;
    if(uRelief>0.){
      float width=min(uEdgeDepth,min(halfSize.x,halfSize.y)-.5);
      optical=shoulderRay(max(-distance,0.),width,uLens.x,uRelief);
      if(uClearGlass>.5)optical=clearGlassRay(max(-distance,0.),width,uLens.x,uRelief);
      normal=normalize(vec3(outward*optical.y,1.));
      shift=-outward*optical.x;
    }
    if(uRimLens>.5){
      float q=clamp(1.+distance/max(uEdgeDepth,.001),0.,1.);
      float sag=1.-sqrt(max(0.,1.-q*q));
      shift=-outward*sag*uLens.y;
    }
    vec2 offset=vec2(shift.x,-shift.y)*uDpr/uResolution;
    vec2 sampleUv=clamp(uv+offset,limit,1.-limit);
    sampleColor=transmittedScene(sampleUv,clarity);
    // \u900F\u660E\u6750\u8D28\u7684\u8272\u6563\u4EE5 CSS \u50CF\u7D20\u8BA1\uFF0C\u4E0D\u968F\u6298\u5C04\u4F4D\u79FB\u653E\u5927\u6210\u5F69\u8272\u5E26\u3002
    vec2 dispersionOffset=uClearGlass>.5
      ?vec2(outward.x,-outward.y)*uDispersion*uDpr/uResolution
        *clamp(optical.x,0.,1.)
      :offset*uDispersion;
    redSample=transmittedScene(clamp(sampleUv+dispersionOffset,limit,1.-limit),clarity);
    blueSample=transmittedScene(clamp(sampleUv-dispersionOffset,limit,1.-limit),clarity);
  }
  if(uEdgeReturn>0. && uRelief<=0.){
    // \u7B2C\u4E8C\u4E2A\u538B\u7F29\u540E\u7684\u5C40\u90E8\u80CC\u666F\u89C6\u56FE\u73AF\u7ED5\u8FB9\u7F18\u3002
    // \u5176\u8F74\u5411\u6CBF\u80F6\u56CA\u6CD5\u7EBF\u53D8\u5316\uFF0C\u4F7F\u7AEF\u90E8\u4E0E\u76F4\u8FB9\u8FDE\u7EED\u8854\u63A5\u3002
    // \u6B64\u89C6\u56FE\u540C\u65F6\u4F20\u9012\u660E\u6697\u7EB9\u7406\uFF0C\u4E0D\u53E0\u52A0\u767D\u8272\u8F6E\u5ED3\u3002
    // \u5185\u90E8\u4FDD\u6301\u7A7A\u95F4\u5BF9\u9F50\uFF0C\u9009\u4E2D\u900F\u955C\u4E0D\u91CD\u590D\u6B64\u6298\u5C04\u3002
    float depth=max(-distance,0.);
    // \u8FB9\u754C\u6298\u53E0\u89C6\u56FE\u4FDD\u7559\u5185\u90E8\u5BF9\u6BD4\u5EA6\uFF0C
    // \u907F\u514D\u5F62\u6210\u5FAE\u5F31\u91CD\u5F71\uFF1B\u5728 4 \u4E2A CSS \u50CF\u7D20\u5185\u8854\u63A5\u666E\u901A\u89C6\u56FE\u3002
    // \u6BCF\u6761\u8FB9\u5148\u6620\u5C04\u4E2D\u5FC3\uFF0C\u518D\u5411\u6E90\u56FE\u50CF\u5206\u6563\u3002\u56E0\u6B64\u79FB\u52A8\u7684
    // \u6587\u5B57\u4F1A\u540C\u65F6\u6539\u53D8\u4E24\u4FA7\u538B\u7F29\u8FB9\u7F18\u56FE\u50CF\u7684\u4F4D\u7F6E\u3002
    float returnWeight=uEdgeReturn*(1.-smoothstep(1.5,4.,depth));
    vec2 medial=screenPoint()-outward*(min(halfSize.x,halfSize.y)-depth);
    vec2 returnPoint=medial+outward*(depth-.35)*5.5;
    vec2 returnUv=clamp(vec2(returnPoint.x/uResolution.x*uDpr,1.-returnPoint.y/uResolution.y*uDpr),limit,1.-limit);
    // \u5BF9\u538B\u7F29\u50CF\u7D20\u7684\u8986\u76D6\u8303\u56F4\u79EF\u5206\uFF0C\u907F\u514D\u7EC6\u7EBF\u7ECF\u8FC7
    // \u9661\u5CED\u6620\u5C04\u65F6\u56E0\u91C7\u6837\u76F8\u4F4D\u53D8\u5316\u800C\u95EA\u70C1\u3002
    vec2 footprint=vec2(outward.x,-outward.y)*2.75/uResolution;
    vec4 focusedReturn=texture2D(uFocused,returnUv)*.5
      +texture2D(uFocused,clamp(returnUv-footprint,limit,1.-limit))*.25
      +texture2D(uFocused,clamp(returnUv+footprint,limit,1.-limit))*.25;
    vec4 returned=mix(texture2D(uDiffuse,returnUv),focusedReturn,uVolume);
    sampleColor=mix(sampleColor,returned,returnWeight);
    redSample=mix(redSample,returned,returnWeight);
    blueSample=mix(blueSample,returned,returnWeight);
  }
  // \u4E2D\u95F4\u7EB9\u7406\u5747\u4F7F\u7528\u9884\u4E58\u989C\u8272\uFF0C\u6A21\u7CCA\u5377\u79EF\u4E5F\u4E0D\u4F8B\u5916\u3002
  vec3 color=sampleColor.rgb/max(sampleColor.a,.00001);
  color.r=redSample.r/max(redSample.a,.00001);
  color.b=blueSample.b/max(blueSample.a,.00001);
  float luma=dot(color,vec3(.2126,.7152,.0722));
  color=mix(vec3(luma),color,uLens.z);
  if(uClearGlass>.5){
    color=clearGlassColor(color,optical,outward,max(-distance,0.));
    float outputAlpha=sampleColor.a+(1.-sampleColor.a)*uTint.a;
    gl_FragColor=mix(below,applyEdgePaint(color,outputAlpha,masks),alpha);
    return;
  }
  // \u5F2F\u66F2\u8FB9\u7F18\u6750\u8D28\u66F4\u8584\uFF0C\u900F\u5C04\u66F4\u591A\u573A\u666F\u5BF9\u6BD4\u5EA6\u3002\u8FD9\u662F
  // \u6765\u81EA\u80CC\u666F\u7684\u5149\uFF0C\u800C\u975E\u52A8\u6001\u767D\u8272\u8F6E\u5ED3\u3002\u4E2D\u5FC3\u4ECD\u5728
  // \u6587\u5B57\u4E0B\u65B9\u4FDD\u7559\u5B8C\u6574\u4EAE\u5EA6\u538B\u7F29\u3002
  // \u5BFC\u822A\u680F\u900F\u5C04\u4F5C\u4E3A\u5355\u4E00\u6750\u8D28\u6574\u4F53\u8C03\u6574\u3002\u5728\u6B64\u8C41\u514D\u767D\u8272
  // \u7247\u6BB5\uFF0C\u4F1A\u4F7F\u767D\u8272\u533A\u57DF\u5728\u6EDA\u52A8\u65F6\u59CB\u7EC8\u4FDD\u6301\u76F8\u540C\u4EAE\u5EA6\u3002
  // \u5176\u4ED6\u63A7\u4EF6\u4FDD\u7559\u5C40\u90E8\u9AD8\u5149\u54CD\u5E94\u3002
  float highlightRetention=1.-smoothstep(.40,.95,dot(linearLight(clamp(color,0.,1.)),vec3(.2126,.7152,.0722)));
  highlightRetention=mix(highlightRetention,1.,uContextual);
  // \u5BFC\u822A\u680F\u80A9\u90E8\u66F2\u7EBF\u6539\u53D8\u6E90\u5750\u6807\uFF0C\u800C\u975E\u4E3B\u4F53\u66DD\u5149\u3002
  // \u57FA\u4E8E\u6DF1\u5EA6\u7684\u5438\u6536\u548C\u8272\u5EA6\u5904\u7406\u5373\u4F7F\u5728\u7EAF\u8272\u80CC\u666F\u4E0A\u4E5F\u4F1A\u7ED8\u51FA
  // \u7B2C\u4E8C\u6761\u80F6\u56CA\u5F62\u8272\u5E26\uFF1B\u4EC5\u4E3A\u5176\u4ED6\u63A7\u4EF6\u4FDD\u7559\u8FD9\u79CD\u65E7\u54CD\u5E94\u3002
  float uniformBody=step(.001,uRelief)*uContextual;
  float absorption=uLegibility*highlightRetention*(1.-mix(.42,.08,uContextual)*pow(rho,4.)*clamp(uCurvature,0.,1.)*(1.-uniformBody));
  if(uLegibility>0.) {
    vec3 transmitted=legibleTransmission(color);
    if(uVolume>0.){
      // \u66DD\u5149\u63A7\u5236\u4E2D\u6027\u5149\u7167\uFF0C\u800C\u4E0D\u662F\u5404\u989C\u8272\u901A\u9053\u7684
      // \u5BF9\u6BD4\u5EA6\u3002\u900F\u5C04\u8272\u5EA6\u7531\u5C40\u90E8\u5149\u8DEF\u539A\u5EA6\u51B3\u5B9A\u3002
      // \u8FD9\u6837\u4FDD\u7559\u56FE\u50CF\u6696\u8272\uFF0C\u540C\u65F6\u4E0D\u4F1A\u62AC\u4EAE\u76F8\u90BB\u6697\u8272\u4E3B\u4F53\u3002
      vec3 scene=linearLight(clamp(color,0.,1.));
      float energy=dot(scene,vec3(.2126,.7152,.0722));
      // \u4FDD\u6301\u76F8\u540C\u4F4E\u4EAE\u5EA6\u659C\u7387\uFF0C\u540C\u65F6\u8BA9\u53D7\u5149\u7EB8\u5F20\u548C\u76AE\u80A4\u4FDD\u7559
      // \u4E2D\u6027\u5149\u3002\u8FC7\u65E9\u8FDB\u5165\u80A9\u90E8\u538B\u7F29\u5E76\u72EC\u7ACB\u5904\u7406\u8272\u5EA6\uFF0C\u4F1A\u5148\u524A\u5F31
      // \u4E92\u8865\u8272\u901A\u9053\uFF0C\u4F7F\u6574\u4E2A\u4F53\u79EF\u770B\u8D77\u6765\u88AB\u67D3\u8272\u3002
      // \u5728\u9971\u548C\u5F69\u8272\u58C1\u7EB8\u4E0A\u4FDD\u7559\u4F4E\u5F3A\u5EA6\u901A\u9053\uFF0C\u907F\u514D\u4E2D\u6027\u73AF\u5883\u5149\u628A\u84DD\u8272\u51B2\u6210\u7070\u8272\u3002
      float chromaRange=max(max(scene.r,scene.g),scene.b)-min(min(scene.r,scene.g),scene.b);
      float ambient=.008-.005*uNavigationRefraction*smoothstep(.02,.18,chromaRange);
      float neutral=energy*.40/(energy+.80)+ambient;
      float path=1.-.35*thin*(1.-uniformBody);
      vec3 chroma=(scene-vec3(energy))*exp(-.86*path);
      transmitted=mix(transmitted,displayLight(max(vec3(0.),vec3(neutral)+chroma)),uVolume);
    }
    color=mix(color,transmitted,clamp(absorption,0.,1.));
  }
  float tintAlpha=uTint.a*(uLegibility>0.?highlightRetention:1.);
  float outputAlpha=sampleColor.a+(1.-sampleColor.a)*tintAlpha;
  if(uColorize>.5) color=accentSurface(clamp(color,0.,1.),uTint);
  else color=(color*sampleColor.a*(1.-tintAlpha)+uTint.rgb*tintAlpha)/max(outputAlpha,.00001);
  if(uSelection>0.){
    // \u6574\u4E2A\u80F6\u56CA\u4F7F\u7528\u7EDF\u4E00\u8272\u8C03\uFF1A\u9010\u7247\u6BB5\u8C03\u6574\u4F1A\u53CD\u8F6C\u4EAE\u573A\u666F\u4E2D\u7684\u7EC6\u5C0F
    // \u6697\u8272\u7EBF\u6761\uFF0C\u4EA7\u751F\u865A\u5047\u8F6E\u5ED3\u800C\u4E0D\u662F\u6298\u5C04\u3002
    float selectionLight=uSelectionTone;
    vec3 selectionTint=mix(vec3(.95,.96,.98),vec3(.08),selectionLight);
    float selectionAlpha=mix(.085,.55,selectionLight)*uSelection;
    color=mix(color,selectionTint,selectionAlpha);
    vec3 selectedLinear=linearLight(clamp(color,0.,1.));
    float selectedLuma=dot(selectedLinear,vec3(.2126,.7152,.0722));
    float excess=max(0.,selectedLuma-.14);
    float ceiling=.14+.03*excess/(.03+excess);
    if(selectedLuma>.14)color=displayLight(selectedLinear*ceiling/selectedLuma);
    outputAlpha=outputAlpha+(1.-outputAlpha)*selectionAlpha;
  }
  vec3 light=normalize(vec3(-.6,-.8,1.6));
  float spec=pow(max(dot(reflect(-light,normal),vec3(0.,0.,1.)),0.),24.);
  float fresnel=.035+.965*pow(1.-normal.z,5.);
  float rim=exp(-pow(max(-distance,0.)/1.15,2.));
  float directional=.2+.8*max(dot(outward,normalize(vec2(-1.,-1.))),0.);
  vec3 bevel=color+uLens.w*(spec*.16+fresnel*.13+rim*directional*.55);
  bevel-=uLens.w*.10*exp(-max(-distance,0.)/3.)*max(dot(outward,normalize(vec2(1.,1.))),0.);
  // \u5F2F\u66F2\u8FB9\u7F18\u53CD\u5C04\u4E24\u4E2A\u5BBD\u5E45\u73AF\u5883\u5149\u6E90\u3002\u7A84\u9AD8\u5149
  // \u4F4D\u4E8E\u67D4\u548C\u6697\u53CD\u5C04\u5916\u4FA7\uFF0C\u4F7F\u4E2D\u5FC3\u4FDD\u6301\u900F\u660E\u3002
  // \u4E0E\u5185\u5D4C\u767D\u8272\u63CF\u8FB9\u4E0D\u540C\uFF0C\u8FD9\u79CD\u5F62\u72B6\u5728\u65E0\u7EB9\u7406\u573A\u666F\u4E2D\u4F9D\u7136\u6210\u7ACB\u3002
  float depth=max(-distance,0.);
  float upper=max(dot(outward,normalize(vec2(-.45,-1.))),0.);
  float lower=max(dot(outward,normalize(vec2(.65,1.))),0.);
  float glint=exp(-pow((depth-.35)/.65,2.));
  float returnBand=exp(-pow((depth-1.65)/1.15,2.));
  float shoulder=exp(-pow((depth-3.2)/2.3,2.));
  vec3 curved=color;
  curved*=1.-uLens.w*returnBand*(.12+.23*lower);
  curved+=uLens.w*(glint*(.14+.66*upper+.36*lower)+shoulder*upper*.10);
  if(uEnvironment>0. && uSelection<.5){
    // \u901A\u8FC7\u66FF\u6362\u900F\u5C04\u80FD\u91CF\u53CD\u5C04\u73AF\u5883\uFF0C\u800C\u4E0D\u662F\u53E0\u52A0\u767D\u8272\u3002
    // \u52A0\u6CD5\u9AD8\u5149\u5728\u767D\u8272\u80CC\u666F\u4E0A\u4F1A\u88AB\u622A\u65AD\uFF0C\u62B9\u53BB\u6574\u4E2A\u5706\u6DA6\u622A\u9762\u3002
    // \u5BBD\u5E45\u4E2D\u6027\u73AF\u5883\u63D0\u4F9B\u67D4\u548C\u4E3B\u4F53\u53CD\u5C04\u3002\u5176\u968F
    // \u63A0\u5C04\u89D2\u53D8\u5316\u5E45\u5EA6\u5E94\u8F83\u5C0F\uFF0C\u5426\u5219\u96C6\u4E2D\u7684\u6697\u53CD\u5C04\u5728
    // \u767D\u8272\u80CC\u666F\u4E0A\u4F1A\u50CF\u9ED1\u8272\u57AB\u5708\u3002\u5C06\u4E2D\u5FC3\u54CD\u5E94\u4FDD\u7559\u5728 controlBodyColor\u3002
    // \u968F\u80CC\u666F\u53D8\u5316\u7684\u5BFC\u822A\u680F\u4ECE\u80CC\u666F\u83B7\u53D6\u8FB9\u754C\u56FE\u50CF\u3002
    // \u56FA\u5B9A\u4EAE\u8FB9\u4F1A\u906E\u4F4F\u5C40\u90E8\u56FE\u50CF\uFF0C\u770B\u8D77\u6765\u50CF\u5E73\u677F\u8FB9\u6846\u3002
    vec3 lowLightReflection=mix(curved,color,uAdaptiveReflection);
    float brightResponse=smoothstep(.45,.85,dot(linearLight(clamp(color,0.,1.)),vec3(.2126,.7152,.0722)));
    float reflectance=clamp(uLens.w*(.8+.15*(1.-normal.z)),0.,.65);
    vec3 environmentLight=vec3(.20);
    // \u5373\u4F7F\u5207\u6362\u5230\u6697\u56FE\u50CF\uFF0C\u6D45\u8272\u6750\u8D28\u4ECD\u627F\u8F7D\u53CD\u5C04\u5149\u7167\u3002
    // \u6750\u8D28\u72B6\u6001\u72EC\u7ACB\u8D8B\u4E8E\u7A33\u5B9A\uFF1B\u6E90\u56FE\u50CF\u59CB\u7EC8\u5373\u65F6\u66F4\u65B0\uFF0C\u4E0D\u4EA7\u751F\u62D6\u5C3E\u3002
    float bodyResponse=uBodyReflection<0.?1.-uLegibility:clamp(uBodyReflection,0.,1.);
    brightResponse=mix(brightResponse,bodyResponse,uAdaptiveReflection);
    reflectance=mix(reflectance,.55,uAdaptiveReflection);
    environmentLight=mix(environmentLight,vec3(.50),uAdaptiveReflection);
    curved=displayLight(mix(linearLight(clamp(color,0.,1.)),environmentLight,reflectance));
    // \u5C0F\u578B\u4EAE\u5149\u6E90\u4EC5\u5728\u63A0\u5C04\u89D2\u53EF\u89C1\u3002\u7C7B\u4F3C\u6EE4\u8272\u7684
    // \u6DF7\u5408\u4FDD\u7559\u9AD8\u5149\u4F59\u91CF\uFF0C\u907F\u514D\u767D\u8272\u586B\u5145\u88AB\u622A\u65AD\u3002
    curved=mix(curved,vec3(1.),clamp(glint*uLens.w*(.3+2.*upper+lower)*(1.-uAdaptiveReflection),0.,1.));
    curved=mix(lowLightReflection,curved,brightResponse);
  }
  color=mix(bevel,curved,clamp(uEnvironment,0.,1.));
  if(uRelief>0. && uNavigationRefraction<.5){
    // \u53CD\u5C04\u4E0E\u9002\u5EA6\u538B\u7F29\u54CD\u5E94\u5171\u7528\u5149\u7EBF\u51E0\u4F55\u3002
    // \u9AD8\u5149\u5BBD\u5EA6\u5E94\u72EC\u7ACB\u4E8E\u80A9\u90E8\u5BBD\u5EA6\uFF0C\u907F\u514D\u51FA\u73B0\u7070\u5E26\u3002
    float edgeLight=max(fresnel-.035,0.)*exp(-depth/1.8);
    float concentration=clamp(1.-abs(optical.z),0.,1.)*exp(-depth/3.);
    vec3 body=mix(color,curved,clamp(uEnvironment,0.,1.));
    body*=1.-uLens.w*concentration*.045;
    color=mix(body,vec3(1.),clamp(uLens.w*edgeLight*(.7+1.8*upper),0.,.25));
  }
  // \u8C03\u7528\u65B9\u663E\u5F0F\u58F0\u660E\u7684 .glassEffect(... .tint(...)) \u67D3\u8272\u3002
  // \u4E0E\u6750\u8D28\u81EA\u8EAB\u7684\u8272\u8C03\u5206\u5F00\uFF0C\u5E76\u5148\u4E8E\u72EC\u7ACB\u63CF\u8FB9\u5408\u6210\u3002
  float styledAlpha=outputAlpha+(1.-outputAlpha)*uGlassTint.a;
  color=(color*outputAlpha*(1.-uGlassTint.a)+uGlassTint.rgb*uGlassTint.a)/max(styledAlpha,.00001);
  outputAlpha=styledAlpha;
  if(uNavigationRefraction>.5){
    // \u5C4F\u5E55\u53EA\u63D0\u4F9B\u540E\u65B9\u573A\u666F\u3002\u7528\u73AF\u5883\u5149\u8FD1\u4F3C\u53CD\u5C04\u65B9\u5411\u7684\u8F90\u4EAE\u5EA6\uFF0C\u4E24\u4E2A\u754C\u9762\u51B3\u5B9A\u5176\u5360\u6BD4\u3002
    vec3 scene=linearLight(clamp(below.rgb/max(below.a,.00001),0.,1.));
    vec3 environment=vec3(.04+.55*glint*(.45+.55*upper))+scene*.35;
    vec3 weight=mix(navigationReflection*clamp(uLens.w,0.,1.),vec3(1.),step(vec3(1.),navigationReflection));
    color=displayLight(mix(linearLight(clamp(color,0.,1.)),environment,weight));
  }
  // \u67D4\u548C\u63A0\u5C04\u53CD\u5C04\u6CBF\u5916\u6CD5\u7EBF\u5206\u5E03\uFF0C\u8870\u51CF\u8303\u56F4\u8986\u76D6
  // \u591A\u4E2A\u7269\u7406\u50CF\u7D20\uFF0C\u907F\u514D\u65E7\u5B9E\u73B0\u4E2D\u56FA\u5B9A\u4E00\u50CF\u7D20\u767D\u8272\u63CF\u8FB9\u3002
  float facing=.35+.65*pow(abs(dot(outward,normalize(vec2(-.6,-.8)))),2.);
  float outline=exp(-max(-distance,0.)/1.25)*facing*uEdgeHighlight;
  if(uSelection>.5 && uEdgeHighlight>0.){
    // \u72EC\u7ACB\u7684 0.8px \u5DE6\u4E0A\u4EAE\u3001\u53F3\u4E0B\u6697\u8F6E\u5ED3\uFF1B\u4E0D\u6269\u5927\u4E3A\u6A21\u7CCA\u5149\u6655\u3002
    float gradient=clamp(.5-.25*(local.x/halfSize.x+local.y/halfSize.y),0.,1.);
    // SwiftUI stroke \u4EE5\u8DEF\u5F84\u4E3A\u4E2D\u5FC3\uFF0C\u5185\u4FA7\u53EA\u5360\u7EBF\u5BBD\u7684\u4E00\u534A\u3002
    float stroke=1.-smoothstep(0.,.8,max(-distance,0.));
    outline=stroke*mix(.08,.34,gradient)*uEdgeHighlight;
  }
  if(dot(uRimLight,uRimLight)>.0001){
    float direction=max(0.,dot(outward,normalize(uRimLight)));
    outline=exp(-max(-distance,0.)/1.25)*direction*uEdgeHighlight;
  }
  if(uPressGlow.z>0.){
    vec2 center=uBounds.xy+uBounds.zw*uPressGlow.xy;
    float halo=1.-smoothstep(0.,max(1.,min(halfSize.x,halfSize.y)*1.5),length(p-center));
    color=mix(color,vec3(1.),clamp(halo*uPressGlow.z,0.,1.));
  }
  if(uRimLens>.5) {
    float depth=max(-distance,0.);
    float band=.5*(glassErf((depth+.9)/.226274)-glassErf((depth-.9)/.226274));
    float directional=dot(uRimLight,uRimLight)>.0001 ? max(0.,dot(outward,normalize(uRimLight))) : abs(dot(outward,vec2(.70710678)));
    // \u955C\u9762\u9AD8\u5149\u5728\u7740\u8272\u540E\u53E0\u52A0\uFF0C\u907F\u514D\u84DD\u8272\u67D3\u4E0A\u8FB9\u7F18\u3002
    color+=vec3(1.4*band*directional*uEdgeHighlight);
  } else color=mix(color,vec3(1.),outline);
  outputAlpha=max(outputAlpha,outline);
  gl_FragColor=mix(below,applyEdgePaint(color,outputAlpha,masks),alpha);
}`;
var mask = `precision highp float;
uniform sampler2D uSource; uniform vec2 uResolution;
${shape}
void main(){
  vec2 p=point();
  float a=uShadowOpacity>=0.?outerShadowCoverage(p):contourMasks(p,contourField(p)).a*rampWeight(p);
  gl_FragColor=vec4(a);
}`;
var present = `precision highp float;
uniform sampler2D uSource; uniform sampler2D uMask; uniform sampler2D uForeground;
uniform sampler2D uBackdrop;
uniform vec2 uResolution;
void main(){
  vec2 uv=gl_FragCoord.xy/uResolution;
  float covered=texture2D(uMask,uv).a;
  vec4 body=vec4(0.);
  if(covered>0.){
    body=texture2D(uSource,uv);
    // The surface pass already mixed the glass with the uncovered backdrop.
    // Remove that backdrop before the window compositor adds the real page.
    if(covered<1.)body-=texture2D(uBackdrop,uv)*(1.-covered);
    body.a=clamp(body.a,0.,covered);
    body.rgb=clamp(body.rgb,vec3(0.),vec3(body.a));
  }
  vec4 foreground=texture2D(uForeground,uv);
  gl_FragColor=foreground+body*(1.-foreground.a);
}`;

// packages/stillframe-glass/src/renderer/diffusion.ts
function diffusionKernel(sigma) {
  if (!Number.isFinite(sigma) || sigma <= 0 || sigma > 8)
    throw new RangeError("Paired diffusion supports physical sigma in (0, 8]");
  const radius = Math.ceil(sigma * 3);
  const raw = Array.from({ length: radius + 1 }, (_, i) => Math.exp(-0.5 * (i / sigma) ** 2));
  const sum = raw[0] + 2 * raw.slice(1).reduce((a, b) => a + b, 0);
  const weights2 = new Float32Array(13), offsets = new Float32Array(13);
  weights2[0] = raw[0] / sum;
  for (let i = 1, p = 1; i <= radius; i += 2, p++) {
    const a = raw[i], b = raw[i + 1] ?? 0;
    weights2[p] = (a + b) / sum;
    offsets[p] = i + b / (a + b);
  }
  return { weights: weights2, offsets };
}
var DiffusionKernelCache = class {
  entries = /* @__PURE__ */ new Map();
  hits = 0;
  misses = 0;
  evictions = 0;
  get stats() {
    let bytes = 0;
    for (const entry of this.entries.values()) bytes += entry.weights.byteLength + entry.offsets.byteLength;
    return { hits: this.hits, misses: this.misses, evictions: this.evictions, entries: this.entries.size, bytes, sigmas: [...this.entries.keys()] };
  }
  get(sigma) {
    let kernel = this.entries.get(sigma);
    if (kernel) this.hits++;
    else {
      kernel = diffusionKernel(sigma);
      this.misses++;
    }
    this.entries.delete(sigma);
    this.entries.set(sigma, kernel);
    if (this.entries.size > 32) {
      this.entries.delete(this.entries.keys().next().value);
      this.evictions++;
    }
    return kernel;
  }
  clear() {
    this.entries.clear();
  }
};
function diffusionPlan(sigmaX, sigmaY) {
  if (![sigmaX, sigmaY].every((value) => Number.isFinite(value) && value > 0 && value <= 16))
    throw new RangeError("Dense diffusion supports physical sigma in (0, 16]");
  const passes = Math.ceil((Math.max(sigmaX, sigmaY) / 8) ** 2);
  return {
    passes,
    sigmaX: sigmaX / Math.sqrt(passes),
    sigmaY: sigmaY / Math.sqrt(passes)
  };
}

// packages/stillframe-glass/src/renderer/frame-plan.ts
function frameGrid(width, height, pixelRatio, limit) {
  const longest = Math.max(width, height);
  const compact = width * height <= 16e4 && longest <= 960;
  const dpr = Math.min(pixelRatio, compact ? 2 : 1.5, limit / longest);
  const targetWidth = Math.max(1, Math.round(width * dpr));
  const targetHeight = Math.max(1, Math.round(height * dpr));
  const scale = Math.min(1, 960 / longest, limit / longest);
  return {
    width,
    height,
    dpr,
    targetWidth,
    targetHeight,
    blurWidth: compact ? targetWidth : Math.max(1, Math.ceil(width * scale)),
    blurHeight: compact ? targetHeight : Math.max(1, Math.ceil(height * scale))
  };
}
function planLayerSampling(layer2, grid) {
  const { width, height, dpr, blurWidth, blurHeight } = grid;
  const bounds = rotatedBounds(layer2.bounds, layer2.rotation);
  if (layer2.outerShadow)
    return { read: paddedRegion(outerShadowBounds(bounds, layer2.outerShadow), 2 / dpr, width, height) };
  const expand = (padding) => paddedRegion(bounds, padding, width, height);
  const opticalPadding = layerSamplePadding(layer2) * (layer2.rotation ? Math.SQRT2 : 1);
  const baseRead = opticalPadding + 2 / dpr;
  if (!(layer2.blur > 0.01)) return { read: expand(baseRead) };
  const scaleX = blurWidth / width, scaleY = blurHeight / height;
  const texel = Math.max(1 / scaleX, 1 / scaleY);
  const dense = blurWidth === grid.targetWidth && blurHeight === grid.targetHeight;
  const sigma = layer2.blur * dpr;
  const offsets = layer2.blurAlgorithm === "kawase" ? kawaseOffsets(layer2.blur, layer2.blurQuality) : void 0;
  const kernel = !offsets && layer2.blurQuality !== "fast" && dense && layer2.clarity < 1 && sigma <= 16 ? diffusionPlan(sigma, sigma) : void 0;
  const passes = offsets?.length ?? kernel?.passes ?? 1;
  const support = kernel ? Math.max(Math.ceil(3 * kernel.sigmaX) / scaleX, Math.ceil(3 * kernel.sigmaY) / scaleY) : 3 * layer2.blur;
  const footprint = offsets ? offsets.reduce((sum, step) => sum + step, 0) : passes * support;
  const margin = footprint + passes * 2 * texel;
  const blur2 = { offsets, kernel, passes, region: expand(opticalPadding + margin + texel) };
  let filterRead = 2 * margin + 3 * texel;
  let focus;
  if (layer2.volume > 0) {
    const focusSigma = 1.2;
    const margin2 = 3 * focusSigma + 4 * texel;
    focus = {
      region: expand(opticalPadding + margin2),
      sigmaX: Math.min(8, focusSigma * scaleX),
      sigmaY: Math.min(8, focusSigma * scaleY)
    };
    filterRead = Math.max(filterRead, 2 * margin2);
  }
  return { read: expand(baseRead + filterRead), blur: blur2, focus };
}
function planOpticalFrame(grid, layers, opaque, fullFrame) {
  const { width, height, dpr } = grid;
  const viewport = { x: 0, y: 0, width, height };
  const passes = layers.flatMap((layer2) => {
    if (layer2.bounds.width <= 0 || layer2.bounds.height <= 0) return [];
    const output = fullFrame ? intersect(layer2.clip ?? viewport, viewport) : layerOutputRegion(layer2, width, height, dpr);
    if (!output) return [];
    const usesNavigation = layer2.navigationRefraction > 0.5 && layer2.backdropGap === void 0;
    return [{ layer: layer2, output, usesNavigation, ...planLayerSampling(layer2, grid) }];
  });
  const outputs = mergeRenderRegions(passes.map((pass) => pass.output));
  const samplingRegions = opaque || fullFrame ? void 0 : mergeRenderRegions(passes.flatMap(({ read }) => read ? [read] : []));
  const needsNavigation = passes.some((pass) => pass.usesNavigation);
  return { grid, viewport, passes, outputs, samplingRegions, needsNavigation, fullFrame };
}

// packages/stillframe-glass/src/renderer/frame-targets.ts
function allocateTargets(device, build) {
  const pending2 = [];
  try {
    return build((width, height) => {
      const target = device.target(width, height);
      pending2.push(target);
      return target;
    });
  } catch (error) {
    pending2.forEach((target) => device.release(target));
    throw error;
  }
}
function createWindowTargets(device, grid, opaque) {
  const { targetWidth, targetHeight, blurWidth, blurHeight } = grid;
  return allocateTargets(device, (target) => ({
    scene: target(targetWidth, targetHeight),
    scratch: target(targetWidth, targetHeight),
    horizontal: target(blurWidth, blurHeight),
    vertical: target(blurWidth, blurHeight),
    backdrop: opaque ? void 0 : target(targetWidth, targetHeight)
  }));
}

// packages/stillframe-glass/src/plugin/cache/layer-cache.ts
function difference(before, after) {
  if (!before) return "cold";
  for (const key of ["grid", "source", "navigation", "layer", "dependencies"])
    if (before[key] !== after[key]) return key;
}
function overlaps([x, y, w, h], [a, b, c, d]) {
  return x < a + c && a < x + w && y < b + d && b < y + h;
}
var LayerPixelCache = class {
  constructor(maxBytes2 = 4 * 1024 * 1024, maxEntries = 24, maxTileBytes = 1024 * 1024) {
    this.maxBytes = maxBytes2;
    this.maxEntries = maxEntries;
    this.maxTileBytes = maxTileBytes;
  }
  maxBytes;
  maxEntries;
  maxTileBytes;
  tiles = /* @__PURE__ */ new Map();
  previous = [];
  sequence = 0;
  hits = 0;
  misses = 0;
  bypasses = 0;
  evictions = 0;
  bytes = 0;
  reasons = {};
  get stats() {
    return {
      hits: this.hits,
      misses: this.misses,
      bypasses: this.bypasses,
      evictions: this.evictions,
      entries: this.tiles.size,
      bytes: this.bytes,
      reasons: { ...this.reasons }
    };
  }
  get inspectionTiles() {
    const revisions = new Map(this.previous.map(({ id, revision }) => [id, revision]));
    return Array.from(this.tiles, ([id, { tile, revision }]) => ({
      id,
      width: tile.width,
      height: tile.height,
      current: revisions.get(id) === revision
    }));
  }
  /** Reuse a filter input only after overlapping writers settle, including their own inputs. */
  backdropDependencies(index) {
    const pass = this.previous[index];
    return pass?.stableBackdrop ? pass.inputs.dependencies : void 0;
  }
  plan(device, frame2, source, navigation) {
    const { passes, grid } = frame2;
    const ids = new Set(passes.map(({ layer: layer2 }) => layer2.cacheId).filter(Boolean));
    if (frame2.fullFrame || !ids.size) {
      this.clear(device);
      return;
    }
    for (const id of this.tiles.keys()) if (!ids.has(id)) this.remove(device, id);
    const dimensions = JSON.stringify(grid);
    const physical = (rect) => scissorRect(rect, grid.width, grid.height, grid.dpr);
    const outputs = passes.map(({ output }) => physical(output));
    const current = [];
    const tickets = passes.map((pass, index) => {
      const read = physical(pass.read ?? frame2.viewport);
      const dependencies = [];
      for (let i = 0; i < index; i++) {
        if (overlaps(outputs[i], read)) dependencies.push(current[i].revision);
      }
      const inputs = {
        source,
        grid: dimensions,
        navigation: pass.usesNavigation ? navigation : 0,
        layer: JSON.stringify(pass.layer),
        dependencies: dependencies.join(",")
      };
      const before = this.previous[index];
      const reason = difference(before?.inputs, inputs);
      const revision = reason ? ++this.sequence : before.revision;
      const id = pass.layer.cacheId;
      const stableBackdrop = !dependencies.length || before?.inputs.dependencies === inputs.dependencies;
      current.push({ inputs, revision, id, stableBackdrop });
      if (!id) return;
      const area = outputs[index], bytes = area[2] * area[3] * 4;
      if (!bytes || !this.maxEntries || bytes > Math.min(this.maxTileBytes, this.maxBytes)) {
        this.bypasses++;
        this.remove(device, id);
        return;
      }
      return { id, revision, area, capture: !reason || before?.id !== id, reason };
    });
    this.previous = current;
    return tickets;
  }
  restore(device, ticket, destination) {
    const cached = this.tiles.get(ticket.id);
    if (cached?.revision === ticket.revision) {
      const [x, y, w, h] = ticket.area;
      copyTargetRegion(device.gl, cached.tile, destination, [0, 0, w, h], x, y);
      this.tiles.delete(ticket.id);
      this.tiles.set(ticket.id, cached);
      this.hits++;
      return true;
    }
    const reason = ticket.reason ?? "uncached";
    this.reasons[reason] = (this.reasons[reason] ?? 0) + 1;
    this.misses++;
    return false;
  }
  capture(device, ticket, source) {
    if (!ticket.capture) return;
    const [, , w, h] = ticket.area, bytes = w * h * 4;
    let entry = this.tiles.get(ticket.id);
    if (entry && (entry.tile.width !== w || entry.tile.height !== h)) {
      this.remove(device, ticket.id);
      entry = void 0;
    }
    if (!entry) {
      while (this.tiles.size >= this.maxEntries || this.bytes + bytes > this.maxBytes) {
        this.remove(device, this.tiles.keys().next().value);
        this.evictions++;
      }
      try {
        entry = { tile: device.target(w, h), revision: -1 };
      } catch {
        this.bypasses++;
        return;
      }
      this.tiles.set(ticket.id, entry);
      this.bytes += bytes;
    }
    try {
      copyTargetRegion(device.gl, source, entry.tile, ticket.area);
      entry.revision = ticket.revision;
    } catch (error) {
      this.remove(device, ticket.id);
      throw error;
    }
  }
  remove(device, id) {
    const entry = this.tiles.get(id);
    if (!entry) return;
    this.tiles.delete(id);
    this.bytes -= entry.tile.width * entry.tile.height * 4;
    device.release(entry.tile);
  }
  clear(device) {
    for (const id of this.tiles.keys()) this.remove(device, id);
    this.previous = [];
  }
};

// packages/stillframe-glass/src/renderer/SourceAtlas.ts
var SourceAtlas = class {
  constructor(createCanvas = () => document.createElement("canvas")) {
    this.createCanvas = createCanvas;
  }
  createCanvas;
  canvas;
  frame;
  input;
  key = "";
  revision = 0;
  prepare(input, width, height, regions, dirty, limit) {
    const image = input;
    const w = image.videoWidth ?? image.naturalWidth ?? image.width;
    const h = image.videoHeight ?? image.naturalHeight ?? image.height;
    let tiles;
    let packedWidth = 0, packedHeight = 0;
    const drawable = (source) => !("data" in source && ArrayBuffer.isView(source.data));
    if (w && h && regions?.length && drawable(input)) {
      tiles = regions.map((output) => {
        const x = Math.max(0, Math.floor(output.x * w / width) - 2);
        const y = Math.max(0, Math.floor(output.y * h / height) - 2);
        const right = Math.min(w, Math.ceil((output.x + output.width) * w / width) + 2);
        const bottom = Math.min(h, Math.ceil((output.y + output.height) * h / height) + 2);
        const atlas = { x: 0, y: packedHeight, width: right - x, height: bottom - y };
        packedWidth = Math.max(packedWidth, atlas.width);
        packedHeight += atlas.height;
        return {
          output,
          atlas,
          world: {
            x: x * width / w,
            y: y * height / h,
            width: atlas.width * width / w,
            height: atlas.height * height / h
          }
        };
      });
      if (packedWidth > limit || packedHeight > limit || packedWidth * packedHeight >= w * h * 0.6)
        tiles = void 0;
    }
    const key = tiles ? [
      width,
      height,
      w,
      h,
      ...tiles.flatMap((t) => [t.output.x, t.output.y, t.output.width, t.output.height])
    ].join(":") : `full:${w}:${h}`;
    if (!dirty && this.frame && this.input === input && this.key === key) return this.frame;
    this.key = key;
    this.input = input;
    if (tiles && drawable(input)) {
      const canvas = this.canvas ??= this.createCanvas();
      if (canvas.width !== packedWidth) canvas.width = packedWidth;
      if (canvas.height !== packedHeight) canvas.height = packedHeight;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Canvas 2D source atlas is unavailable");
      context.clearRect(0, 0, packedWidth, packedHeight);
      for (const { world, atlas } of tiles)
        context.drawImage(
          input,
          Math.round(world.x * w / width),
          Math.round(world.y * h / height),
          atlas.width,
          atlas.height,
          atlas.x,
          atlas.y,
          atlas.width,
          atlas.height
        );
      this.frame = { source: canvas, tiles, revision: ++this.revision };
    } else this.frame = { source: input, revision: ++this.revision };
    return this.frame;
  }
  dispose() {
    if (this.canvas) {
      this.canvas.width = 1;
      this.canvas.height = 1;
    }
    this.canvas = void 0;
    this.frame = void 0;
    this.input = void 0;
  }
};
var atlasCopy = `
precision highp float;
uniform sampler2D uSource;
uniform vec2 uResolution;
uniform vec4 uWorld;
uniform vec4 uTile;
uniform vec2 uAtlasSize;
void main(){
  vec2 local=(gl_FragCoord.xy/uResolution-uWorld.xy)/uWorld.zw;
  vec2 uv=uTile.xy+local*uTile.zw;
  vec2 halfTexel=0.5/uAtlasSize;
  gl_FragColor=texture2D(uSource,clamp(uv,uTile.xy+halfTexel,uTile.xy+uTile.zw-halfTexel));
}`;

// packages/stillframe-glass/src/renderer/shaders/foreground.ts
var foreground = `precision highp float;
uniform sampler2D uSource; uniform sampler2D uForeground; uniform vec2 uResolution;
void main(){
  vec2 uv=gl_FragCoord.xy/uResolution;
  vec4 base=texture2D(uSource,uv);
  vec4 overlay=texture2D(uForeground,uv);
  gl_FragColor=overlay+base*(1.-overlay.a);
}`;

// packages/stillframe-glass/src/renderer/OpticalRenderer.ts
function clearTransparentOutput(gl, width, height) {
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.viewport(0, 0, width, height);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
}
function shouldPrecomposeForeground(opaque, hasForeground) {
  return opaque && hasForeground;
}
var OpticalRenderer = class {
  constructor(canvas, opaque = false, pixelRatio, options = {}) {
    this.canvas = canvas;
    this.opaque = opaque;
    this.pixelRatio = pixelRatio;
    this.options = options;
    const d = this.device = new Device(canvas);
    try {
      this.textureLimit = Math.min(
        4096,
        d.gl.getParameter(d.gl.MAX_TEXTURE_SIZE),
        d.gl.getParameter(d.gl.MAX_RENDERBUFFER_SIZE)
      );
      this.source = d.texture();
      this.foregroundTexture = d.texture("rgba");
      for (const [name, code] of Object.entries({
        copy,
        atlasCopy,
        blur,
        diffusion,
        kawase,
        surface,
        shapeMaskTile,
        mask,
        present,
        foreground
      }))
        this.programs[name] = d.compile(code);
      this.surfaceScalars = surfaceScalarUniforms.map(({ field, uniform }) => ({
        field,
        location: d.uniform(this.programs.surface, uniform)
      }));
    } catch (error) {
      d.dispose();
      throw error;
    }
  }
  canvas;
  opaque;
  pixelRatio;
  options;
  device;
  maskCache = new ShapeMaskCache();
  backdropBlurCache = new BackdropBlurCache();
  resultCache = new LayerPixelCache();
  inspection;
  setInspector(listener) {
    this.inspection = listener;
  }
  reportFrame(startedAt, firstDraw, layers, usesNavigation = false) {
    const tile = this.navigationDiffuse?.[1];
    const epoch = this.navigationEpoch;
    const nav = usesNavigation && tile && this.navigationContent === tile.texture ? tile : void 0;
    this.inspection?.({
      startedAt,
      cpuMs: performance.now() - startedAt,
      drawCalls: this.device.drawCalls - firstDraw,
      dpr: this.dpr,
      layers,
      blurCache: this.kernels.stats,
      shapeCache: this.maskCache.stats,
      resultCache: this.resultCache.stats,
      backdropBlurCache: this.backdropBlurCache.stats,
      backdropBlurTile: this.backdropBlurCache.latestTile,
      resultTiles: this.resultCache.inspectionTiles,
      shapeTiles: this.maskCache.inspectionTiles,
      navigationBlurTile: nav && {
        key: String(epoch),
        width: nav.width,
        height: nav.height,
        getFramebuffer: () => !this.disposed && this.navigationEpoch === epoch && this.navigationInputs && this.navigationDiffuse?.[1] === nav && this.navigationContent === nav.texture ? nav.framebuffer : void 0
      }
    });
  }
  programs = {};
  surfaceScalars;
  source;
  foregroundTexture;
  foregroundRevision = -1;
  targets;
  focused;
  dpr = 1;
  uploaded = false;
  disposed = false;
  textureLimit = 4096;
  kernels = new DiffusionKernelCache();
  navigationTextures = [];
  navigationDiffuse;
  navigationContent;
  navigationEpoch = 0;
  navigationInputs;
  sourceAtlas = new SourceAtlas();
  sourceRevision = -1;
  resize(grid) {
    this.dpr = grid.dpr;
    const targets = this.targets;
    if (targets && this.canvas.width === grid.targetWidth && this.canvas.height === grid.targetHeight && targets.scene.width === grid.targetWidth && targets.scene.height === grid.targetHeight && targets.horizontal.width === grid.blurWidth && targets.horizontal.height === grid.blurHeight) return targets;
    this.resultCache.clear(this.device);
    this.backdropBlurCache.clear(this.device);
    this.targets = void 0;
    if (targets) {
      for (const target of Object.values(targets)) if (target) this.device.release(target);
    }
    if (this.focused) this.device.release(this.focused);
    this.focused = void 0;
    const next = createWindowTargets(this.device, grid, this.opaque);
    this.canvas.width = grid.targetWidth;
    this.canvas.height = grid.targetHeight;
    this.targets = next;
    return next;
  }
  shape(program, l) {
    bindContour(this.device, program, l, this.dpr, this.maskCache.peek(l, this.dpr));
    const gl = this.device.gl;
    const uniform = (name) => this.device.uniform(program, name);
    const shadow = l.outerShadow;
    gl.uniform4f(uniform("uOuterShadow"), shadow?.[0] ?? 0, shadow?.[1] ?? 0, shadow?.[2] ?? 0, shadow?.[3] ?? 0);
    gl.uniform1f(uniform("uShadowOpacity"), shadow ? l.tint[3] : -1);
    const rim = l.rimLight;
    gl.uniform2f(uniform("uRimLight"), rim?.[0] ?? 0, rim?.[1] ?? 0);
    const glow = l.pressGlow;
    gl.uniform4f(uniform("uPressGlow"), glow?.[0] ?? 0, glow?.[1] ?? 0, glow?.[2] ?? 0, 0);
    const ramp = l.progressiveBlur && blurAxes[l.progressiveBlur];
    this.device.gl.uniform2f(this.device.uniform(program, "uBlurRamp"), ramp?.[0] ?? 0, ramp?.[1] ?? 0);
  }
  prepareFrame(width, height, layers, pixelRatio = this.pixelRatio) {
    const ratio = pixelRatio ?? (globalThis.devicePixelRatio || 1);
    const grid = frameGrid(width, height, ratio, this.textureLimit);
    const plan = planOpticalFrame(grid, layers, this.opaque, Boolean(this.options.fullFrame));
    return {
      hasVisibleLayers: plan.passes.length > 0,
      needsNavigation: plan.needsNavigation,
      samplingRegions: plan.samplingRegions,
      draw: (input, updateSource = true, foreground2, navigation) => this.drawFrame(plan, input, updateSource, foreground2, navigation)
    };
  }
  samplingRegions(width, height, layers) {
    return this.prepareFrame(width, height, layers).samplingRegions;
  }
  diffuseNavigation(frame2) {
    const d = this.device, gl = d.gl;
    const source = this.navigationTextures[1];
    if (!frame2.blur) return source;
    const tileWidth = Math.ceil(frame2.bounds.width);
    const width = tileWidth * (frame2.diffusionAtlas ? 2 : 1);
    const height = Math.ceil(frame2.bounds.height);
    if (this.navigationDiffuse?.[0].width !== width || this.navigationDiffuse[0].height !== height) {
      this.navigationDiffuse?.forEach((target) => d.release(target));
      this.navigationDiffuse = void 0;
      this.navigationDiffuse = allocateTargets(d, (target) => [target(width, height), target(width, height)]);
    }
    gl.disable(gl.SCISSOR_TEST);
    const program = this.programs.diffusion;
    for (const axis of [0, 1]) {
      const target = this.navigationDiffuse[axis];
      d.use(program, target, axis === 0 ? source : this.navigationDiffuse[0].texture);
      const scale = axis === 0 ? tileWidth / frame2.bounds.width : height / frame2.bounds.height;
      const kernel = this.kernels.get(Math.min(8, frame2.blur * scale));
      gl.uniform1fv(d.uniform(program, "uWeights[0]"), kernel.weights);
      gl.uniform1fv(d.uniform(program, "uOffsets[0]"), kernel.offsets);
      gl.uniform2f(d.uniform(program, "uStep"), axis === 0 ? 1 / width : 0, axis === 1 ? 1 / height : 0);
      d.draw();
    }
    return this.navigationDiffuse[1].texture;
  }
  render(width, height, input, layers, updateSource = true, foregroundFrame, navigationFrame) {
    this.prepareFrame(width, height, layers).draw(input, updateSource, foregroundFrame, navigationFrame);
  }
  drawFrame(frame2, input, updateSource, foregroundFrame, navigationFrame) {
    if (this.disposed) throw new Error("Renderer disposed");
    const d = this.device, gl = d.gl;
    if (gl.isContextLost()) {
      this.resultCache.clear(d);
      this.backdropBlurCache.clear(d);
      throw new Error("Glass context lost");
    }
    const { grid, viewport, passes, outputs, samplingRegions } = frame2;
    const { width, height } = grid;
    if (width <= 0 || height <= 0) return;
    const startedAt = this.inspection ? performance.now() : 0;
    const firstDraw = this.device.drawCalls;
    const targets = this.resize(grid);
    let { scene: current, scratch: next } = targets;
    const { horizontal, vertical, backdrop } = targets;
    const reads = samplingRegions ?? [viewport];
    const limitPass = (region, target) => {
      if (frame2.fullFrame || !region) {
        gl.disable(gl.SCISSOR_TEST);
        return;
      }
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(...targetScissor(region, width, height, target.width, target.height));
    };
    const sourceFrame = this.sourceAtlas.prepare(
      input,
      width,
      height,
      samplingRegions,
      updateSource || !this.uploaded,
      this.textureLimit
    );
    const navigationKey = frame2.needsNavigation && navigationFrame ? JSON.stringify([navigationFrame.revision, navigationFrame.bounds, navigationFrame.blur, navigationFrame.diffusionAtlas]) : void 0;
    if (navigationFrame && navigationKey && (updateSource || this.navigationInputs?.key !== navigationKey || this.navigationInputs.base !== navigationFrame.base || this.navigationInputs.content !== navigationFrame.content)) {
      this.navigationInputs = void 0;
      withImageUnpack(gl, () => {
        for (const [index, source] of [navigationFrame.base, navigationFrame.content].entries()) {
          gl.activeTexture(gl.TEXTURE0 + 3 + index);
          const texture = this.navigationTextures[index] ??= d.texture();
          gl.bindTexture(gl.TEXTURE_2D, texture);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
        }
      });
      this.navigationContent = this.diffuseNavigation(navigationFrame);
      this.navigationInputs = { base: navigationFrame.base, content: navigationFrame.content, key: navigationKey };
      this.navigationEpoch++;
    }
    if (sourceFrame.revision !== this.sourceRevision) {
      uploadImageTexture(gl, gl.TEXTURE0, this.source, sourceFrame.source);
      this.sourceRevision = sourceFrame.revision;
      this.uploaded = true;
    }
    gl.disable(gl.BLEND);
    gl.disable(gl.SCISSOR_TEST);
    if (sourceFrame.tiles) {
      const p = this.programs.atlasCopy;
      d.use(p, current, this.source);
      const atlas = sourceFrame.source;
      gl.uniform2f(d.uniform(p, "uAtlasSize"), atlas.width, atlas.height);
      for (const tile of sourceFrame.tiles) {
        const b = tile.world, t = tile.atlas;
        gl.uniform4f(
          d.uniform(p, "uWorld"),
          b.x / width,
          1 - (b.y + b.height) / height,
          b.width / width,
          b.height / height
        );
        gl.uniform4f(
          d.uniform(p, "uTile"),
          t.x / atlas.width,
          1 - (t.y + t.height) / atlas.height,
          t.width / atlas.width,
          t.height / atlas.height
        );
        limitPass(tile.output, current);
        d.draw();
      }
    } else {
      d.use(this.programs.copy, current, this.source);
      for (const region of reads) {
        limitPass(region, current);
        d.draw();
      }
    }
    if (backdrop && outputs.length) {
      d.use(this.programs.copy, backdrop, current.texture);
      gl.enable(gl.SCISSOR_TEST);
      for (const region of outputs) {
        gl.scissor(...scissorRect(region, width, height, this.dpr));
        d.draw();
      }
    }
    const tickets = this.resultCache.plan(d, frame2, this.sourceRevision, navigationFrame ? this.navigationEpoch : 0);
    const blurTickets = this.backdropBlurCache.plan(d, frame2, this.sourceRevision, this.resultCache);
    let previousOutput;
    for (const [index, { layer: l, output, blur: blur2, focus, usesNavigation }] of passes.entries()) {
      d.use(this.programs.copy, next, current.texture);
      if (previousOutput && !frame2.fullFrame) {
        gl.enable(gl.SCISSOR_TEST);
        gl.scissor(...previousOutput);
        d.draw();
      } else {
        for (const region of reads) {
          limitPass(region, next);
          d.draw();
        }
      }
      this.maskCache.prepare(d, this.programs.shapeMaskTile, current.texture, l, this.dpr, this.textureLimit);
      const outputScissor = scissorRect(output, width, height, this.dpr);
      const ticket = tickets?.[index];
      if (ticket && this.resultCache.restore(d, ticket, next)) {
        [current, next] = [next, current];
        previousOutput = outputScissor;
        continue;
      }
      gl.disable(gl.SCISSOR_TEST);
      let diffuse = current.texture;
      let focused = current.texture;
      if (focus) {
        const target = this.focused ??= d.target(horizontal.width, horizontal.height);
        const p2 = this.programs.diffusion;
        for (const [destination, texture, axis] of [
          [horizontal, current.texture, 0],
          [target, horizontal.texture, 1]
        ]) {
          d.use(p2, destination, texture);
          const kernel = this.kernels.get(axis === 0 ? focus.sigmaX : focus.sigmaY);
          gl.uniform1fv(d.uniform(p2, "uWeights[0]"), kernel.weights);
          gl.uniform1fv(d.uniform(p2, "uOffsets[0]"), kernel.offsets);
          gl.uniform2f(
            d.uniform(p2, "uStep"),
            axis === 0 ? 1 / horizontal.width : 0,
            axis === 1 ? 1 / target.height : 0
          );
          limitPass(focus.region, destination);
          d.draw();
        }
        focused = target.texture;
      }
      const blurTicket = blurTickets?.[index];
      const lastBlurTarget = blur2?.offsets && blur2.offsets.length % 2 === 1 ? horizontal : vertical;
      const reuseBlur = blurTicket && this.backdropBlurCache.restore(d, blurTicket, lastBlurTarget);
      if (reuseBlur) {
        diffuse = lastBlurTarget.texture;
      } else if (blur2?.offsets) {
        const program = this.programs.kawase;
        for (const [i, step] of blur2.offsets.entries()) {
          const target = i % 2 === 0 ? horizontal : vertical;
          d.use(program, target, diffuse);
          gl.uniform2f(d.uniform(program, "uStep"), step / width, step / height);
          limitPass(blur2.region, target);
          d.draw();
          diffuse = target.texture;
        }
      } else if (blur2) {
        const { kernel, passes: passes2, region } = blur2;
        const blurProgram = kernel ? this.programs.diffusion : this.programs.blur;
        const xKernel = kernel && this.kernels.get(kernel.sigmaX);
        const yKernel = kernel && this.kernels.get(kernel.sigmaY);
        for (let pass = 0; pass < passes2; pass++) {
          d.use(blurProgram, horizontal, pass === 0 ? current.texture : vertical.texture);
          if (xKernel) {
            gl.uniform1fv(d.uniform(blurProgram, "uWeights[0]"), xKernel.weights);
            gl.uniform1fv(d.uniform(blurProgram, "uOffsets[0]"), xKernel.offsets);
          }
          gl.uniform2f(
            d.uniform(blurProgram, "uStep"),
            kernel ? 1 / horizontal.width : l.blur / width,
            0
          );
          limitPass(region, horizontal);
          d.draw();
          d.use(blurProgram, vertical, horizontal.texture);
          if (yKernel) {
            gl.uniform1fv(d.uniform(blurProgram, "uWeights[0]"), yKernel.weights);
            gl.uniform1fv(d.uniform(blurProgram, "uOffsets[0]"), yKernel.offsets);
          }
          gl.uniform2f(
            d.uniform(blurProgram, "uStep"),
            0,
            kernel ? 1 / vertical.height : l.blur / height
          );
          limitPass(region, vertical);
          d.draw();
        }
        diffuse = vertical.texture;
      }
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(...outputScissor);
      if (blurTicket && !reuseBlur) this.backdropBlurCache.capture(d, blurTicket, lastBlurTarget);
      const p = this.programs.surface;
      d.use(p, next, current.texture);
      this.shape(p, l);
      const separated = usesNavigation && navigationFrame;
      gl.uniform1f(d.uniform(p, "uBackdropGap"), l.backdropGap ?? l.bounds.height * navigationBackdropGap);
      gl.uniform1f(d.uniform(p, "uNavigationContent"), separated ? 1 : 0);
      gl.uniform1f(
        d.uniform(p, "uNavigationAtlas"),
        separated && navigationFrame.diffusionAtlas ? 1 : 0
      );
      if (separated) {
        for (const [index2, name] of ["uNavigationBase", "uNavigationText"].entries()) {
          gl.activeTexture(gl.TEXTURE0 + 3 + index2);
          gl.bindTexture(gl.TEXTURE_2D, index2 === 1 ? this.navigationContent : this.navigationTextures[0]);
          gl.uniform1i(d.uniform(p, name), 3 + index2);
        }
        const b = navigationFrame.bounds;
        gl.uniform4f(d.uniform(p, "uNavigationBounds"), b.x, b.y, b.width, b.height);
      }
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, diffuse);
      gl.uniform1i(d.uniform(p, "uDiffuse"), 1);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, focused);
      gl.uniform1i(d.uniform(p, "uFocused"), 2);
      for (const { field, location } of this.surfaceScalars) gl.uniform1f(location, l[field]);
      gl.uniform4fv(d.uniform(p, "uTint"), l.tint);
      gl.uniform4fv(d.uniform(p, "uGlassTint"), l.glassTint);
      gl.uniform4f(d.uniform(p, "uLens"), l.thickness, l.bend, l.saturation, l.reflection);
      d.draw();
      if (ticket) this.resultCache.capture(d, ticket, next);
      [current, next] = [next, current];
      previousOutput = outputScissor;
    }
    if (foregroundFrame && foregroundFrame.revision !== this.foregroundRevision) {
      uploadImageTexture(gl, gl.TEXTURE1, this.foregroundTexture, foregroundFrame.source);
      this.foregroundRevision = foregroundFrame.revision;
    }
    if (shouldPrecomposeForeground(this.opaque, Boolean(foregroundFrame))) {
      gl.disable(gl.SCISSOR_TEST);
      gl.disable(gl.BLEND);
      const program = this.programs.foreground;
      d.use(program, next, current.texture);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.foregroundTexture);
      gl.uniform1i(d.uniform(program, "uForeground"), 1);
      d.draw();
      [current, next] = [next, current];
    }
    gl.disable(gl.SCISSOR_TEST);
    if (!backdrop) {
      d.use(this.programs.copy, null, current.texture);
      d.draw();
    } else {
      const coverage = next;
      gl.bindFramebuffer(gl.FRAMEBUFFER, coverage.framebuffer);
      gl.viewport(0, 0, this.canvas.width, this.canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      for (const { layer: l, output } of passes) {
        gl.enable(gl.SCISSOR_TEST);
        gl.scissor(...scissorRect(output, width, height, this.dpr));
        d.use(this.programs.mask, coverage, current.texture);
        this.shape(this.programs.mask, l);
        d.draw();
      }
      gl.disable(gl.SCISSOR_TEST);
      gl.disable(gl.BLEND);
      clearTransparentOutput(gl, this.canvas.width, this.canvas.height);
      d.use(this.programs.present, null, current.texture);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, coverage.texture);
      gl.uniform1i(d.uniform(this.programs.present, "uMask"), 1);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, this.foregroundTexture);
      gl.uniform1i(d.uniform(this.programs.present, "uForeground"), 2);
      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, backdrop.texture);
      gl.uniform1i(d.uniform(this.programs.present, "uBackdrop"), 3);
      const fullPresent = frame2.fullFrame || foregroundFrame && !foregroundFrame.bounds;
      const foregroundBounds = (foregroundFrame?.bounds ?? []).flatMap((bounds) => {
        const region = paddedRegion(bounds, 1 / this.dpr, width, height);
        return region ? [region] : [];
      });
      const regions = fullPresent ? [viewport] : mergeRenderRegions([...outputs, ...foregroundBounds]);
      for (const region of regions) {
        if (fullPresent) gl.disable(gl.SCISSOR_TEST);
        else {
          gl.enable(gl.SCISSOR_TEST);
          gl.scissor(...scissorRect(region, width, height, this.dpr));
        }
        d.draw();
      }
    }
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.BLEND);
    if (this.inspection) this.reportFrame(startedAt, firstDraw, passes.map((pass) => pass.layer), frame2.needsNavigation && Boolean(navigationFrame));
  }
  clearOutput() {
    const startedAt = this.inspection ? performance.now() : 0;
    const firstDraw = this.device.drawCalls;
    const gl = this.device.gl;
    gl.disable(gl.SCISSOR_TEST);
    clearTransparentOutput(gl, this.canvas.width, this.canvas.height);
    this.sourceAtlas.dispose();
    this.uploaded = false;
    this.sourceRevision = this.foregroundRevision = -1;
    this.navigationInputs = void 0;
    this.resultCache.clear(this.device);
    this.backdropBlurCache.clear(this.device);
    if (this.inspection) this.reportFrame(startedAt, firstDraw, []);
  }
  dispose() {
    if (!this.disposed) {
      this.disposed = true;
      this.inspection = void 0;
      this.maskCache.clear(this.device);
      this.resultCache.clear(this.device);
      this.backdropBlurCache.clear(this.device);
      this.navigationInputs = void 0;
      this.device.dispose();
      this.targets = void 0;
      this.focused = void 0;
      this.navigationDiffuse = void 0;
      this.navigationContent = void 0;
      this.navigationTextures = [];
      this.kernels.clear();
      this.sourceAtlas.dispose();
    }
  }
};

// packages/stillframe-glass/src/shapes/navigation-optics.ts
function navigationRay(depth, width, thickness, relief, gap, index = 1.46) {
  const q = Math.max(0, Math.min(1, 1 - depth / Math.max(width, 1e-3)));
  const slope = 3 * relief * q * q / Math.max(width, 1e-3);
  const a = Math.atan(slope);
  const inside = a - Math.asin(Math.sin(a) / index);
  const z = Math.max(0, thickness) + relief * (1 - q ** 3);
  const imageHit = z * Math.tan(inside);
  const exitSin = index * Math.sin(inside);
  if (exitSin >= 1) return { imageHit, textHit: imageHit, reflectance: 1 };
  const outgoing = Math.asin(exitSin);
  const fresnel = (cosI, cosT, eta) => {
    const rs = (eta * cosI - cosT) / (eta * cosI + cosT);
    const rp = (cosI - eta * cosT) / (cosI + eta * cosT);
    return (rs * rs + rp * rp) / 2;
  };
  const front = fresnel(Math.cos(a), Math.cos(a - inside), 1 / index);
  const back = fresnel(Math.cos(inside), Math.cos(outgoing), index);
  return {
    imageHit,
    textHit: imageHit + Math.max(0, gap) * Math.tan(outgoing),
    reflectance: 1 - (1 - front) * (1 - back)
  };
}

// packages/stillframe-glass/src/shapes/displacement.ts
function createDisplacementField(width, height, options = {}) {
  const w = Math.max(1, Math.ceil(width)), h = Math.max(1, Math.ceil(height));
  const material = layer({ x: 0, y: 0, width, height }, options);
  const dualInterface = material.navigationRefraction > 0.5;
  const circular = !dualInterface && material.rimLens > 0.5;
  const hasFocus = dualInterface || circular || options.navigation === "text";
  const radius = Math.min(material.radius, width / 2, height / 2);
  const edge = Math.max(
    1e-3,
    Math.min(
      material.edgeDepth || height / 3,
      width / 2 - 0.5,
      height / 2 - 0.5
    )
  );
  const relief = Math.max(0, material.relief);
  const base = Math.max(0, material.thickness);
  let reach = Math.max(1, (base + relief) * 1.5);
  const pixels = new Uint8ClampedArray(w * h * 4);
  const rays = new Float32Array(w * h * 2);
  const focus = new Uint8ClampedArray(w * h);
  const h0 = Math.pow(1 - Math.pow(0.9, 4), 0.25);
  const shoulderScale = relief / (1 - h0);
  const samples = Math.ceil(edge * 8);
  const profile = new Float32Array(samples + 1);
  if (options.navigation || circular) {
    for (let n = samples - 1; n >= 0; n--) {
      const depth = n * edge / samples;
      const q = Math.max(0, 1 - depth / (height / 3));
      const base2 = options.navigation === "text" ? height * (28 / 36) : height / 9;
      const z = base2 + height / 4 * (1 - q ** 3);
      const alpha = Math.atan(2.25 * q * q);
      const rim = Math.max(0, 1 - depth / edge);
      const dualRay = dualInterface ? navigationRay(
        depth,
        edge,
        material.thickness,
        material.relief,
        material.backdropGap ?? height * navigationBackdropGap
      ) : null;
      const ray = dualRay ? options.navigation === "text" ? dualRay.textHit : dualRay.imageHit + (dualRay.textHit - dualRay.imageHit) * 0.25 : circular ? Math.max(0, material.bend) * (1 - Math.sqrt(Math.max(0, 1 - rim * rim))) : z * Math.tan(alpha - Math.asin(Math.sin(alpha) / 1.46));
      profile[n] = options.preventFold ? Math.min(
        ray,
        profile[n + 1] + (circular ? 0.65 : 0.7) * edge / samples
      ) : ray;
    }
  }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const lx = (x + 0.5) * width / w - width / 2, ly = (y + 0.5) * height / h - height / 2;
      const qx = Math.abs(lx) - (width / 2 - radius), qy = Math.abs(ly) - (height / 2 - radius);
      const distance = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - radius;
      if (hasFocus && distance <= 0)
        focus[y * w + x] = 255 * Math.max(0, 1 + distance / edge) ** 2;
      let sx = 0, sy = 0;
      if (distance <= 0 && -distance < edge && (relief > 0 || circular)) {
        const q = 0.9 * Math.max(0, Math.min(1, 1 + distance / edge));
        const section = Math.pow(1 - Math.pow(q, 4), 0.25);
        const z = base + shoulderScale * (section - h0);
        const slope = shoulderScale * 0.9 * Math.pow(q, 3) / (edge * Math.pow(section, 3));
        const alpha = Math.atan(slope), beta = Math.asin(Math.sin(alpha) / 1.46);
        let shift = z * Math.tan(alpha - beta);
        if (options.preventFold && !options.navigation && !circular) {
          const t = Math.min(1, -distance / Math.min(7, edge / 2));
          shift *= t * t * (3 - 2 * t);
        }
        if (options.navigation || circular) {
          const sample = Math.min(samples, -distance * samples / edge);
          const index = Math.floor(sample);
          const t = sample - index;
          shift = profile[index] * (1 - t) + (profile[Math.min(index + 1, samples)] || 0) * t;
        }
        const r = circular ? Math.min(radius * 1.5, width / 2, height / 2) : options.navigation ? radius : Math.min(radius + edge, Math.min(width / 2, height / 2) - 0.5);
        const cx = Math.max(Math.abs(lx) - (width / 2 - r), 0), cy = Math.max(Math.abs(ly) - (height / 2 - r), 0);
        const length = Math.hypot(cx, cy);
        let nx = 0, ny = 0;
        if (length > 1e-4) {
          nx = cx / length * Math.sign(lx);
          ny = cy / length * Math.sign(ly);
        } else if (Math.abs(lx) - width / 2 > Math.abs(ly) - height / 2)
          nx = Math.sign(lx);
        else ny = Math.sign(ly);
        if (circular && options.depthEffect !== false) {
          const radial = Math.hypot(lx, ly);
          if (radial > 1e-3) {
            nx += lx / radial;
            ny += ly / radial;
            const length2 = Math.hypot(nx, ny);
            nx /= length2;
            ny /= length2;
          }
        }
        sx = -nx * shift;
        sy = -ny * shift;
      }
      const i = (y * w + x) * 2;
      rays[i] = sx;
      rays[i + 1] = sy;
    }
  if (options.preventFold && !options.navigation && !circular) {
    const limitAxis = (start, count, stride, step) => {
      const middle = Math.floor(count / 2);
      const limit = 0.7 * step;
      for (let p = middle - 1; p >= 0; p--) {
        const i = start + p * stride;
        rays[i] = Math.min(rays[i], rays[i + stride] + limit);
      }
      for (let p = middle; p < count; p++) {
        const i = start + p * stride;
        if (p) rays[i] = Math.max(rays[i], rays[i - stride] - limit);
      }
    };
    for (let y = 0; y < h; y++) limitAxis(y * w * 2, w, 2, width / w);
    for (let x = 0; x < w; x++) limitAxis(x * 2 + 1, h, w * 2, height / h);
  }
  if (options.navigation || circular) {
    let maximum = 0;
    for (const ray of rays) maximum = Math.max(maximum, Math.abs(ray));
    reach = Math.max(1, Math.ceil(maximum) + 1);
  }
  for (let n = 0; n < w * h; n++) {
    const i = n * 4, sx = rays[n * 2], sy = rays[n * 2 + 1];
    pixels[i] = 128 + 127 * sx / reach;
    pixels[i + 1] = 128 + 127 * sy / reach;
    pixels[i + 2] = hasFocus ? focus[n] : 128;
    pixels[i + 3] = 255;
  }
  return { width: w, height: h, pixels, scale: reach * 2 };
}

// packages/stillframe-glass/src/motion/spring.ts
var PRESS_SPRING = {
  integration: "four-step",
  stiffness: 340,
  decay: 24 / 2,
  frequency: Math.sqrt(340 - (24 / 2) ** 2),
  maxDt: 1 / 30,
  positionThreshold: 2e-4,
  velocityThreshold: 2e-3
};
var navigationOmega = 2 * Math.PI / 0.28;
var NAVIGATION_SPRING = {
  integration: "analytic",
  stiffness: navigationOmega ** 2,
  decay: 0.84 * navigationOmega,
  frequency: navigationOmega * Math.sqrt(1 - 0.84 ** 2),
  maxDt: 0.064,
  positionThreshold: 0.015,
  velocityThreshold: 0.15
};
function createSpringTransition(model) {
  return { model, dt: -1, xx: 1, xv: 0, vx: 0, vv: 1 };
}
function prepareSpringStep(transition, elapsed) {
  const { model } = transition;
  const dt = Math.min(model.maxDt, Math.max(0, elapsed));
  if (transition.dt === dt) return;
  transition.dt = dt;
  if (model.integration === "four-step") {
    const h = dt / 4;
    const vv = 1 - 2 * model.decay * h;
    const vx = -model.stiffness * h;
    const xx = 1 + h * vx;
    const xv = h * vv;
    const xx2 = xx * xx + xv * vx;
    const xv2 = xv * (xx + vv);
    const vx2 = vx * (xx + vv);
    const vv2 = vv * vv + vx * xv;
    transition.xx = xx2 * xx2 + xv2 * vx2;
    transition.xv = xv2 * (xx2 + vv2);
    transition.vx = vx2 * (xx2 + vv2);
    transition.vv = vv2 * vv2 + vx2 * xv2;
    return;
  }
  const decay = Math.exp(-model.decay * dt);
  const cosine = decay * Math.cos(model.frequency * dt);
  const sine = decay * Math.sin(model.frequency * dt) / model.frequency;
  transition.xx = cosine + model.decay * sine;
  transition.xv = sine;
  transition.vx = -model.stiffness * sine;
  transition.vv = cosine - model.decay * sine;
}
function stepSpring(state, target, transition) {
  if (transition.dt <= 0 || state.value === target && state.velocity === 0) return;
  const offset = state.value - target;
  const value = target + transition.xx * offset + transition.xv * state.velocity;
  const velocity = transition.vx * offset + transition.vv * state.velocity;
  const { model } = transition;
  if (Math.abs(value - target) < model.positionThreshold && Math.abs(velocity) < model.velocityThreshold) {
    state.value = target;
    state.velocity = 0;
  } else {
    state.value = value;
    state.velocity = velocity;
  }
}
var pressTransition = createSpringTransition(PRESS_SPRING);
function springStep(state, target, elapsed) {
  const result = { value: state.value, velocity: state.velocity };
  prepareSpringStep(pressTransition, elapsed);
  stepSpring(result, target, pressTransition);
  return result;
}
function criticalStep(value, velocity, target, dt, response, result = { value: 0, velocity: 0 }) {
  if (dt === 0) {
    result.value = value;
    result.velocity = velocity;
    return result;
  }
  const offset = value - target;
  const change = (velocity + response * offset) * dt;
  const decay = Math.exp(-response * dt);
  result.value = target + (offset + change) * decay;
  result.velocity = (velocity - response * change) * decay;
  return result;
}

// packages/stillframe-glass/src/motion/frame-scheduler.ts
var pending = /* @__PURE__ */ new Set();
var batch = /* @__PURE__ */ new Set();
var effects = /* @__PURE__ */ new Set();
var delivering = /* @__PURE__ */ new Set();
var frame = null;
var flushing = false;
function schedule() {
  if (!flushing && frame === null && (pending.size || effects.size)) {
    frame = requestAnimationFrame(flush);
  }
}
function cancelIdleFrame() {
  if (!pending.size && !effects.size && frame !== null) {
    cancelAnimationFrame(frame);
    frame = null;
  }
}
function flush(time) {
  frame = null;
  flushing = true;
  const next = batch;
  batch = pending;
  pending = next;
  let errors;
  try {
    for (const task of batch) {
      try {
        task.moving = task.step(time);
      } catch (error) {
        batch.delete(task);
        (errors ??= []).push(error);
      }
    }
    for (const task of batch) {
      try {
        task.commit();
        if (task.moving && batch.has(task)) pending.add(task);
      } catch (error) {
        (errors ??= []).push(error);
      }
    }
    for (let round = 0; round < 2 && effects.size; round++) {
      const nextEffects = delivering;
      delivering = effects;
      effects = nextEffects;
      for (const effect of delivering) {
        delivering.delete(effect);
        try {
          effect();
        } catch (error) {
          (errors ??= []).push(error);
        }
      }
    }
  } finally {
    batch.clear();
    flushing = false;
    schedule();
  }
  if (errors?.length === 1) throw errors[0];
  if (errors) throw new AggregateError(errors, "Motion frame failed");
}
function createMotionDriver(step, commit) {
  const task = { step, commit, moving: false };
  let disposed = false;
  function cancel() {
    batch.delete(task);
    pending.delete(task);
    cancelIdleFrame();
  }
  function wake() {
    if (disposed) return;
    pending.add(task);
    schedule();
  }
  return {
    wake,
    cancel,
    dispose() {
      disposed = true;
      cancel();
    }
  };
}
function notifyAfterMotionCommit(effect) {
  if (flushing) {
    if (!delivering.has(effect)) effects.add(effect);
  } else {
    if (effects.delete(effect)) cancelIdleFrame();
    effect();
  }
}

// packages/stillframe-glass/src/motion/velocity-tracker.ts
var clamp = (value, min, max) => Math.max(min, Math.min(max, value));
function sliderGlideTarget(distance, elapsedMs, width) {
  const dt = clamp(elapsedMs / 1e3, 1 / 240, 0.08);
  const fractionPerSecond = distance / Math.max(40, width) / dt;
  return clamp(fractionPerSecond / 3.2, -1, 1);
}

// packages/stillframe-glass/src/plugin/presets/preset.ts
var format = "stillframe-glass-material";
var version = 1;
var maxPresetBytes = 16 * 1024;
var scalarLimits = {
  blur: 32,
  clarity: 1,
  bend: 28,
  saturation: 2,
  reflection: 1,
  radius: 80
};
var optionalScalarLimits = { insetShadowBlur: 64, strokeWidth: 32 };
var colorKeys = ["tint", "strokeColor", "insetShadowColor"];
var keys = /* @__PURE__ */ new Set([
  ...Object.keys(scalarLimits),
  ...Object.keys(optionalScalarLimits),
  ...colorKeys,
  "insetShadowOffset",
  "cornerProfile",
  "blurAlgorithm"
]);
function record(value) {
  return value !== null && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype;
}
function bounded(value, min, max) {
  return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
}
function vector(value, length, min, max) {
  return Array.isArray(value) && value.length === length && Array.from(value).every((channel) => bounded(channel, min, max));
}
function validateMaterial(value) {
  if (!record(value)) throw new Error("\u7F3A\u5C11\u6709\u6548\u7684\u6750\u8D28\u6570\u636E");
  for (const key of Object.keys(value)) {
    if (!keys.has(key)) throw new Error("\u5305\u542B\u672A\u77E5\u7684\u6750\u8D28\u5B57\u6BB5");
  }
  for (const [key, max] of Object.entries(scalarLimits)) {
    if (!Object.hasOwn(value, key) || !bounded(value[key], 0, max)) throw new Error(`${key} \u8D85\u51FA\u8303\u56F4`);
  }
  for (const [key, max] of Object.entries(optionalScalarLimits)) {
    if (value[key] !== void 0 && !bounded(value[key], 0, max)) throw new Error(`${key} \u8D85\u51FA\u8303\u56F4`);
  }
  for (const key of colorKeys) {
    if ((key === "tint" || value[key] !== void 0) && !vector(value[key], 4, 0, 1))
      throw new Error(`${key} \u9700\u8981\u56DB\u4E2A 0 \u5230 1 \u7684\u6570\u503C`);
  }
  if (value.insetShadowOffset !== void 0 && !vector(value.insetShadowOffset, 2, -64, 64))
    throw new Error("insetShadowOffset \u9700\u8981\u4E24\u4E2A \u221264 \u5230 64 \u7684\u6570\u503C");
  if (value.cornerProfile !== "continuous" && value.cornerProfile !== "circular")
    throw new Error("\u672A\u77E5\u7684\u5706\u89D2\u7C7B\u578B");
  if (value.blurAlgorithm !== "gaussian" && value.blurAlgorithm !== "kawase")
    throw new Error("\u672A\u77E5\u7684\u6A21\u7CCA\u7B97\u6CD5");
}
function parseGlassMaterialPreset(source) {
  if (source.length > maxPresetBytes) throw new Error("\u9884\u8BBE\u6587\u4EF6\u8D85\u8FC7 16 KB");
  let document2;
  try {
    document2 = JSON.parse(source.replace(/^\uFEFF/, ""));
  } catch {
    throw new Error("JSON \u683C\u5F0F\u65E0\u6548");
  }
  if (!record(document2) || document2.format !== format || document2.version !== version || Object.keys(document2).length !== 3) throw new Error("\u9700\u8981 Stillframe \u73BB\u7483\u6750\u8D28\u9884\u8BBE\uFF08v1\uFF09");
  validateMaterial(document2.material);
  return document2.material;
}
function serializeGlassMaterialPreset(material) {
  validateMaterial(material);
  return JSON.stringify({ format, version, material }, null, 2) + "\n";
}

// packages/stillframe-glass/src/plugin/presets/tools.ts
function mountPresetTools(root, get, apply) {
  const doc = root.ownerDocument;
  const tools = doc.createElement("div");
  tools.className = "glass-preset-tools";
  tools.innerHTML = `
    <div class="glass-preset-actions">
      <button type="button" data-import-preset>\u5BFC\u5165\u6750\u8D28 JSON</button>
      <button type="button" data-export-preset>\u5BFC\u51FA\u6750\u8D28 JSON</button>
    </div>
    <details>
      <summary>\u590D\u5236\u6216\u7C98\u8D34\u6750\u8D28 JSON</summary>
      <label>\u6750\u8D28 JSON<textarea data-preset-json rows="3"></textarea></label>
      <div class="glass-preset-actions">
        <button type="button" data-copy-preset>\u590D\u5236\u5F53\u524D\u9884\u8BBE</button>
        <button type="button" data-apply-json>\u5E94\u7528\u7C98\u8D34\u7684\u9884\u8BBE</button>
      </div>
    </details>
    <input type="file" accept="application/json,.json" hidden>
    <div role="status" class="glass-preset-status"></div>`;
  root.append(tools);
  const importButton = tools.querySelector("[data-import-preset]");
  const exportButton = tools.querySelector("[data-export-preset]");
  const input = tools.querySelector("input");
  const status = tools.querySelector('[role="status"]');
  const textarea = tools.querySelector("textarea");
  const copy2 = tools.querySelector("[data-copy-preset]");
  const paste = tools.querySelector("[data-apply-json]");
  let importVersion = 0;
  let disposed = false;
  paste.onclick = () => {
    importVersion++;
    try {
      apply(parseGlassMaterialPreset(textarea.value));
      status.textContent = "\u5DF2\u5E94\u7528\u6750\u8D28\u9884\u8BBE";
    } catch (error) {
      status.textContent = error instanceof Error ? `\u65E0\u6CD5\u5BFC\u5165 \xB7 ${error.message}` : "\u65E0\u6CD5\u5BFC\u5165\u6750\u8D28\u9884\u8BBE";
    }
  };
  copy2.onclick = async () => {
    try {
      textarea.value = serializeGlassMaterialPreset(get());
    } catch {
      status.textContent = "\u65E0\u6CD5\u751F\u6210\u6750\u8D28\u9884\u8BBE";
      return;
    }
    try {
      await doc.defaultView.navigator.clipboard.writeText(textarea.value);
      if (!disposed) status.textContent = "\u5DF2\u590D\u5236\u6750\u8D28\u9884\u8BBE";
    } catch {
      if (disposed) return;
      textarea.select();
      status.textContent = "\u9884\u8BBE\u5DF2\u9009\u4E2D\uFF0C\u53EF\u624B\u52A8\u590D\u5236";
    }
  };
  importButton.onclick = () => input.click();
  input.onchange = async () => {
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    const request = ++importVersion;
    try {
      if (file.size > maxPresetBytes) throw new Error("\u9884\u8BBE\u6587\u4EF6\u8D85\u8FC7 16 KB");
      status.textContent = "\u6B63\u5728\u8BFB\u53D6\u6750\u8D28\u9884\u8BBE";
      const source = await file.text();
      if (request !== importVersion) return;
      apply(parseGlassMaterialPreset(source));
      status.textContent = "\u5DF2\u5BFC\u5165\u6750\u8D28\u9884\u8BBE";
    } catch (error) {
      if (request === importVersion)
        status.textContent = error instanceof Error ? `\u65E0\u6CD5\u5BFC\u5165 \xB7 ${error.message}` : "\u65E0\u6CD5\u5BFC\u5165\u6750\u8D28\u9884\u8BBE";
    }
  };
  exportButton.onclick = () => {
    try {
      const json = serializeGlassMaterialPreset(get());
      const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
      const download = doc.createElement("a");
      download.href = url;
      download.download = "stillframe-glass-material.json";
      download.hidden = true;
      try {
        doc.body.append(download);
        download.click();
      } finally {
        download.remove();
        setTimeout(() => URL.revokeObjectURL(url), 0);
      }
      status.textContent = "\u5DF2\u5BFC\u51FA\u6750\u8D28\u9884\u8BBE";
    } catch {
      status.textContent = "\u65E0\u6CD5\u5BFC\u51FA\u6750\u8D28\u9884\u8BBE";
    }
  };
  return () => {
    disposed = true;
    importVersion++;
    input.onchange = importButton.onclick = exportButton.onclick = copy2.onclick = paste.onclick = null;
    tools.remove();
  };
}

// packages/stillframe-glass/src/catalog/control-transmission.ts
var CONTROL_REFLECTION = 0.36;
var controlTint = (absorption) => [
  0.07,
  0.09,
  0.13,
  0.09 * absorption
];
var controlTransmission = {
  tint: [0.07, 0.09, 0.13, 0.09],
  saturation: 1.06,
  legibility: 1,
  reflection: CONTROL_REFLECTION,
  dispersion: 0.016,
  environment: 1
};

// packages/stillframe-glass/src/catalog/NavigationMaterial.ts
var NAVIGATION_GLASS_TINT = [0, 0, 0, 0.18];
function navigationTrackLayer(bounds, legibility, bodyReflection) {
  return layer(bounds, {
    ...controlTransmission,
    contextual: 1,
    adaptiveReflection: 1,
    bodyReflection,
    edgeReturn: 0,
    volume: 1,
    // regular 深色玻璃仍透出壁纸的色度，尤其是低亮度的蓝色。
    saturation: 1.42,
    legibility,
    tint: controlTint(legibility),
    glassTint: NAVIGATION_GLASS_TINT,
    blur: 0.9,
    clarity: 0.2,
    edgeHighlight: 0,
    dispersion: glassDispersion,
    ...curvedLensProfile(bounds.height)
  });
}
function navigationSelectionLayer(bounds, selectionTone) {
  return layer(bounds, {
    ...curvedLensProfile(bounds.height),
    backdropGap: bounds.height / 8,
    blur: 2,
    clarity: 0.65,
    // regular 主体按参考截图校准为中性灰；公开的黑色染色独立叠加。
    tint: [0.62, 0.62, 0.62, 0.35],
    glassTint: NAVIGATION_GLASS_TINT,
    selection: 1,
    // 选中胶囊使用独立的细渐变轮廓，强度不随背景反射消失。
    edgeHighlight: 1,
    selectionTone,
    saturation: 1.04,
    reflection: 0.08,
    environment: 1,
    dispersion: glassDispersion
  });
}
export {
  NAVIGATION_SPRING,
  OpticalRenderer,
  PRESS_SPRING,
  createDisplacementField,
  createMotionDriver,
  createSpringTransition,
  criticalStep,
  curvedLensProfile,
  glassDispersion,
  layer,
  mountPresetTools,
  navigationBackdropGap,
  navigationRay,
  navigationSelectionLayer,
  navigationTrackLayer,
  notifyAfterMotionCommit,
  parseGlassMaterialPreset,
  prepareSpringStep,
  progressiveBlurLayer,
  serializeGlassMaterialPreset,
  sliderGlideTarget,
  springStep,
  stepSpring
};
//# sourceMappingURL=index.js.map
