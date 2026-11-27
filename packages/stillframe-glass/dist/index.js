/* StillFrame optical kernel. See ../NOTICE.md and ../provenance.json. */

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
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 3, -1, -1, 3]),
      gl.STATIC_DRAW
    );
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
  texture() {
    const gl = this.gl, t = gl.createTexture();
    if (!t) throw new Error("Cannot allocate texture");
    this.textures.add(t);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }
  target(width, height) {
    const gl = this.gl, tex = this.texture(), fbo = gl.createFramebuffer();
    if (!fbo) throw new Error("Cannot allocate framebuffer");
    this.framebuffers.add(fbo);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      width,
      height,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      null
    );
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      tex,
      0
    );
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE)
      throw new Error("Incomplete framebuffer");
    return { texture: tex, framebuffer: fbo, width, height };
  }
  release(target) {
    if (this.textures.delete(target.texture))
      this.gl.deleteTexture(target.texture);
    if (this.framebuffers.delete(target.framebuffer))
      this.gl.deleteFramebuffer(target.framebuffer);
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
    gl.viewport(
      0,
      0,
      out?.width ?? this.canvas.width,
      out?.height ?? this.canvas.height
    );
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
  draw() {
    this.gl.drawArrays(this.gl.TRIANGLES, 0, 3);
  }
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    const gl = this.gl;
    gl.useProgram(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    for (const unit of [0, 1, 2, 3, 4].map((index) => gl.TEXTURE0 + index)) {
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
var shape = `
uniform vec4 uBounds; uniform float uRadius; uniform float uDpr;
vec2 point(){return vec2(gl_FragCoord.x,uResolution.y-gl_FragCoord.y)/uDpr;}
float distanceToEdge(vec2 p){
  vec2 halfSize=uBounds.zw*.5;
  vec2 q=abs(p-uBounds.xy-halfSize)-halfSize+uRadius;
  return length(max(q,0.))+min(max(q.x,q.y),0.)-uRadius;
}
float coverage(float d){return 1.-smoothstep(-.7/uDpr,.7/uDpr,d);}
`;
var surface = `precision highp float;
uniform sampler2D uSource; uniform sampler2D uDiffuse;
uniform sampler2D uFocused; uniform float uVolume;
uniform vec2 uResolution; uniform vec4 uTint; uniform vec4 uGlassTint;
uniform vec4 uLens; // \u539A\u5EA6\u3001\u4F4D\u79FB\u3001\u9971\u548C\u5EA6\u3001\u53CD\u5C04
uniform float uDispersion;
uniform float uBackdropGap;
uniform float uLegibility;
uniform float uCurvature;
uniform float uEdgeDepth;
uniform float uRelief;
uniform float uEnvironment;
uniform float uEdgeHighlight;
uniform float uRimLens;
uniform float uColorize;
uniform float uSelection;
uniform float uContextual;
uniform float uClarity;
uniform float uClearGlass;
uniform float uAdaptiveReflection;
uniform float uBodyReflection;
uniform float uEdgeReturn;
uniform float uSelectionTone;
uniform sampler2D uNavigationBase; uniform sampler2D uNavigationText;
uniform vec4 uNavigationBounds; uniform float uNavigationRefraction; uniform float uNavigationContent;
uniform float uNavigationAtlas;
${shape}
${refractionProfile}
${buttonColorGLSL}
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
  vec2 p=point(); float distance=distanceToEdge(p);
  vec4 below=texture2D(uSource,uv);
  float alpha=coverage(distance);
  if(alpha<=0.){gl_FragColor=below;return;}
  vec2 local=p-uBounds.xy-uBounds.zw*.5;
  vec2 halfSize=uBounds.zw*.5;
  vec2 corner=max(abs(local)-(halfSize-uRadius),0.);
  vec2 outward;
  if(length(corner)>.0001)outward=normalize(corner)*sign(local);
  else outward=(abs(local.x)-halfSize.x>abs(local.y)-halfSize.y)
    ?vec2(sign(local.x),0.):vec2(0.,sign(local.y));
  if(uClearGlass>.5)outward=clearGlassDirection(local,halfSize,uRadius,uEdgeDepth);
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
    if(uEdgeDepth<=0.) shift-=local*vec2(.07,.12)*uCurvature;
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
    vec2 medial=p-outward*(min(halfSize.x,halfSize.y)-depth);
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
    gl_FragColor=mix(below,vec4(clamp(color,0.,1.)*outputAlpha,outputAlpha),alpha);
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
  if(uRimLens>.5) {
    float depth=max(-distance,0.);
    float band=.5*(glassErf((depth+.9)/.226274)-glassErf((depth-.9)/.226274));
    float directional=abs(dot(outward,vec2(.70710678)));
    // \u955C\u9762\u9AD8\u5149\u5728\u7740\u8272\u540E\u53E0\u52A0\uFF0C\u907F\u514D\u84DD\u8272\u67D3\u4E0A\u8FB9\u7F18\u3002
    color+=vec3(1.4*band*directional*uEdgeHighlight);
  } else color=mix(color,vec3(1.),outline);
  outputAlpha=max(outputAlpha,outline);
  gl_FragColor=mix(below,vec4(clamp(color,0.,1.)*outputAlpha,outputAlpha),alpha);
}`;
var mask = `precision highp float;
uniform sampler2D uSource; uniform vec2 uResolution;
${shape}
void main(){
  float a=coverage(distanceToEdge(point()));
  gl_FragColor=vec4(a);
}`;
var present = `precision highp float;
uniform sampler2D uSource; uniform sampler2D uMask; uniform sampler2D uForeground;
uniform vec2 uResolution;
void main(){
  vec2 uv=gl_FragCoord.xy/uResolution;
  vec4 body=texture2D(uSource,uv)*texture2D(uMask,uv).a;
  vec4 foreground=texture2D(uForeground,uv);
  gl_FragColor=foreground+body*(1.-foreground.a);
}`;

// packages/stillframe-glass/src/shapes/geometry.ts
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

// packages/stillframe-glass/src/renderer/diffusion.ts
function diffusionKernel(sigma) {
  if (!Number.isFinite(sigma) || sigma <= 0 || sigma > 8)
    throw new RangeError("Paired diffusion supports physical sigma in (0, 8]");
  const radius = Math.ceil(sigma * 3);
  const raw = Array.from(
    { length: radius + 1 },
    (_, i) => Math.exp(-0.5 * (i / sigma) ** 2)
  );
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
  get(sigma) {
    const kernel = this.entries.get(sigma) ?? diffusionKernel(sigma);
    this.entries.delete(sigma);
    this.entries.set(sigma, kernel);
    if (this.entries.size > 32)
      this.entries.delete(this.entries.keys().next().value);
    return kernel;
  }
  clear() {
    this.entries.clear();
  }
};
function diffusionPlan(sigmaX, sigmaY) {
  if (![sigmaX, sigmaY].every(
    (value) => Number.isFinite(value) && value > 0 && value <= 16
  ))
    throw new RangeError("Dense diffusion supports physical sigma in (0, 16]");
  const passes = Math.ceil((Math.max(sigmaX, sigmaY) / 8) ** 2);
  return {
    passes,
    sigmaX: sigmaX / Math.sqrt(passes),
    sigmaY: sigmaY / Math.sqrt(passes)
  };
}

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
  const bounds = paddedRegion(value.bounds, 1 / dpr, width, height);
  return bounds && value.clip ? intersect(bounds, value.clip) : bounds;
}
function layerSamplePadding(value) {
  const half = Math.min(value.bounds.width, value.bounds.height) / 2;
  let shift = Math.abs(value.bend) / 0.3;
  if (value.edgeDepth <= 0)
    shift += Math.max(value.bounds.width * 0.035, value.bounds.height * 0.06) * Math.max(0, Math.min(1, value.curvature));
  if (value.relief > 0)
    shift = (Math.max(0, value.thickness) + value.relief) / 0.3;
  if (value.rimLens > 0.5) shift = Math.abs(value.bend);
  if (value.navigationRefraction > 0.5) {
    shift += (value.backdropGap ?? value.bounds.height * navigationBackdropGap) / 0.3;
  } else shift *= 1 + Math.abs(value.dispersion);
  if (value.edgeReturn > 0 && value.relief <= 0)
    shift = Math.max(shift, half + 28);
  return shift + 2;
}
function targetScissor(rect, width, height, targetWidth, targetHeight) {
  const left = Math.max(0, Math.floor(rect.x * targetWidth / width));
  const right = Math.min(
    targetWidth,
    Math.ceil((rect.x + rect.width) * targetWidth / width)
  );
  const bottom = Math.max(
    0,
    Math.floor((height - rect.y - rect.height) * targetHeight / height)
  );
  const top = Math.min(
    targetHeight,
    Math.ceil((height - rect.y) * targetHeight / height)
  );
  return [left, bottom, Math.max(0, right - left), Math.max(0, top - bottom)];
}
function layerReadRegion(value, width, height, dpr, targetWidth, targetHeight, dense) {
  const scaleX = targetWidth / width, scaleY = targetHeight / height;
  const texel = Math.max(1 / scaleX, 1 / scaleY);
  let padding = layerSamplePadding(value) + 2 / dpr;
  if (value.blur > 0.01) {
    const sigma = value.blur * dpr;
    const plan = dense && value.clarity < 1 && sigma <= 16 ? diffusionPlan(sigma, sigma) : void 0;
    const passes = plan?.passes ?? 1;
    const support = plan ? Math.max(
      Math.ceil(3 * plan.sigmaX) / scaleX,
      Math.ceil(3 * plan.sigmaY) / scaleY
    ) : 3 * value.blur;
    padding += 2 * passes * support + (4 * passes + 3) * texel;
    if (value.volume > 0) padding += 7.2 + 8 * texel;
  }
  return paddedRegion(value.bounds, padding, width, height);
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
        const right = Math.min(
          w,
          Math.ceil((output.x + output.width) * w / width) + 2
        );
        const bottom = Math.min(
          h,
          Math.ceil((output.y + output.height) * h / height) + 2
        );
        const atlas = {
          x: 0,
          y: packedHeight,
          width: right - x,
          height: bottom - y
        };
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
      ...tiles.flatMap((t) => [
        t.output.x,
        t.output.y,
        t.output.width,
        t.output.height
      ])
    ].join(":") : `full:${w}:${h}`;
    if (!dirty && this.frame && this.input === input && this.key === key)
      return this.frame;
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
      this.foregroundTexture = d.texture();
      d.gl.texImage2D(
        d.gl.TEXTURE_2D,
        0,
        d.gl.RGBA,
        1,
        1,
        0,
        d.gl.RGBA,
        d.gl.UNSIGNED_BYTE,
        new Uint8Array([0, 0, 0, 0])
      );
      for (const [name, code] of Object.entries({
        copy,
        atlasCopy,
        blur,
        diffusion,
        surface,
        mask,
        present,
        foreground
      }))
        this.programs[name] = d.compile(code);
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
  programs = {};
  source;
  foregroundTexture;
  foregroundRevision = -1;
  targets = [];
  focused;
  dpr = 1;
  uploaded = false;
  disposed = false;
  textureLimit = 4096;
  kernels = new DiffusionKernelCache();
  navigationTextures;
  navigationDiffuse;
  navigationContent;
  navigationRevision = -1;
  sourceAtlas = new SourceAtlas();
  sourceRevision = -1;
  resize(width, height) {
    const limit = this.textureLimit;
    const compact = width * height <= 16e4 && Math.max(width, height) <= 960;
    this.dpr = Math.min(
      this.pixelRatio ?? (globalThis.devicePixelRatio || 1),
      compact ? 2 : 1.5,
      limit / Math.max(width, height)
    );
    const w = Math.max(1, Math.round(width * this.dpr)), h = Math.max(1, Math.round(height * this.dpr));
    if (w === this.canvas.width && h === this.canvas.height && this.targets.length)
      return;
    this.targets.forEach((t) => this.device.release(t));
    if (this.focused) this.device.release(this.focused);
    this.focused = void 0;
    this.targets = [];
    this.canvas.width = w;
    this.canvas.height = h;
    const scale = compact ? this.dpr : Math.min(1, 960 / Math.max(width, height));
    for (let i = 0; i < 2; i++) this.targets.push(this.device.target(w, h));
    for (let i = 0; i < 2; i++)
      this.targets.push(
        this.device.target(
          compact ? w : Math.max(1, Math.ceil(width * scale)),
          compact ? h : Math.max(1, Math.ceil(height * scale))
        )
      );
    this.targets.push(this.device.target(w, h));
  }
  shape(program, l) {
    const gl = this.device.gl, u = (key) => this.device.uniform(program, key), b = l.bounds;
    gl.uniform4f(u("uBounds"), b.x, b.y, b.width, b.height);
    gl.uniform1f(
      u("uRadius"),
      Math.max(0, Math.min(l.radius, b.width / 2, b.height / 2))
    );
    gl.uniform1f(u("uDpr"), this.dpr);
  }
  /** 中间模糊纹理可能降采样，裁剪必须按实际宽高换算。 */
  limitPass(region, width, height, target) {
    const gl = this.device.gl;
    if (!region || this.options.fullFrame) {
      gl.disable(gl.SCISSOR_TEST);
      return;
    }
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(
      ...targetScissor(region, width, height, target.width, target.height)
    );
  }
  samplingRegions(width, height, layers) {
    if (this.opaque || this.options.fullFrame) return void 0;
    this.resize(width, height);
    const [current, , horizontal, vertical] = this.targets;
    return mergeRenderRegions(
      layers.flatMap((value) => {
        if (!layerOutputRegion(value, width, height, this.dpr)) return [];
        const region = layerReadRegion(
          value,
          width,
          height,
          this.dpr,
          horizontal.width,
          vertical.height,
          horizontal.width === current.width && vertical.height === current.height
        );
        return region ? [region] : [];
      })
    );
  }
  diffuseNavigation(frame) {
    const d = this.device, gl = d.gl;
    const source = this.navigationTextures[1];
    if (!frame.blur) return source;
    const tileWidth = Math.ceil(frame.bounds.width);
    const width = tileWidth * (frame.diffusionAtlas ? 2 : 1);
    const height = Math.ceil(frame.bounds.height);
    if (this.navigationDiffuse?.[0].width !== width || this.navigationDiffuse[0].height !== height) {
      this.navigationDiffuse?.forEach((target) => d.release(target));
      this.navigationDiffuse = [
        d.target(width, height),
        d.target(width, height)
      ];
    }
    gl.disable(gl.SCISSOR_TEST);
    const program = this.programs.diffusion;
    for (const axis of [0, 1]) {
      const target = this.navigationDiffuse[axis];
      d.use(
        program,
        target,
        axis === 0 ? source : this.navigationDiffuse[0].texture
      );
      const scale = axis === 0 ? tileWidth / frame.bounds.width : height / frame.bounds.height;
      const kernel = this.kernels.get(Math.min(8, frame.blur * scale));
      gl.uniform1fv(d.uniform(program, "uWeights[0]"), kernel.weights);
      gl.uniform1fv(d.uniform(program, "uOffsets[0]"), kernel.offsets);
      gl.uniform2f(
        d.uniform(program, "uStep"),
        axis === 0 ? 1 / width : 0,
        axis === 1 ? 1 / height : 0
      );
      d.draw();
    }
    return this.navigationDiffuse[1].texture;
  }
  render(width, height, input, layers, updateSource = true, foregroundFrame, navigationFrame) {
    if (this.disposed) throw new Error("Renderer disposed");
    const d = this.device, gl = d.gl;
    if (gl.isContextLost()) throw new Error("Glass context lost");
    if (width <= 0 || height <= 0) return;
    this.resize(width, height);
    let [current, next] = this.targets;
    const [, , horizontal, vertical] = this.targets;
    const viewport = { x: 0, y: 0, width, height };
    const outputs = layers.flatMap((value) => {
      const region = layerOutputRegion(value, width, height, this.dpr);
      return region ? [region] : [];
    });
    const fullCopy = this.opaque || this.options.fullFrame;
    const reads = this.samplingRegions(width, height, layers) ?? [viewport];
    const sourceFrame = this.sourceAtlas.prepare(
      input,
      width,
      height,
      fullCopy ? void 0 : reads,
      updateSource || !this.uploaded,
      this.textureLimit
    );
    if (navigationFrame && (updateSource || navigationFrame.revision !== this.navigationRevision)) {
      this.navigationTextures ??= [d.texture(), d.texture()];
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      try {
        for (const [index, source] of [
          navigationFrame.base,
          navigationFrame.content
        ].entries()) {
          gl.activeTexture(gl.TEXTURE0 + 3 + index);
          gl.bindTexture(gl.TEXTURE_2D, this.navigationTextures[index]);
          gl.texImage2D(
            gl.TEXTURE_2D,
            0,
            gl.RGBA,
            gl.RGBA,
            gl.UNSIGNED_BYTE,
            source
          );
        }
        this.navigationContent = this.diffuseNavigation(navigationFrame);
        this.navigationRevision = navigationFrame.revision;
      } finally {
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      }
    }
    if (sourceFrame.revision !== this.sourceRevision) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.source);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      try {
        gl.texImage2D(
          gl.TEXTURE_2D,
          0,
          gl.RGBA,
          gl.RGBA,
          gl.UNSIGNED_BYTE,
          sourceFrame.source
        );
        this.sourceRevision = sourceFrame.revision;
        this.uploaded = true;
      } finally {
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      }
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
        this.limitPass(tile.output, width, height, current);
        d.draw();
      }
    } else {
      d.use(this.programs.copy, current, this.source);
      for (const region of reads) {
        this.limitPass(region, width, height, current);
        d.draw();
      }
    }
    let previousOutput;
    for (const l of layers) {
      const clip = intersect(l.clip ?? viewport, viewport);
      const output = this.options.fullFrame ? clip : layerOutputRegion(l, width, height, this.dpr);
      if (!output || l.bounds.width <= 0 || l.bounds.height <= 0) continue;
      gl.disable(gl.SCISSOR_TEST);
      const samplePadding = layerSamplePadding(l);
      const scaleX = horizontal.width / width, scaleY = vertical.height / height;
      const texel = Math.max(1 / scaleX, 1 / scaleY);
      let diffuse = current.texture;
      let focused = current.texture;
      if (l.volume > 0 && l.blur > 0.01) {
        const target = this.focused ??= d.target(
          horizontal.width,
          horizontal.height
        );
        const p2 = this.programs.diffusion;
        for (const [destination, texture, axis] of [
          [horizontal, current.texture, 0],
          [target, horizontal.texture, 1]
        ]) {
          d.use(p2, destination, texture);
          const scale = axis === 0 ? horizontal.width / width : target.height / height;
          const kernel = this.kernels.get(Math.min(8, 1.2 * scale));
          gl.uniform1fv(d.uniform(p2, "uWeights[0]"), kernel.weights);
          gl.uniform1fv(d.uniform(p2, "uOffsets[0]"), kernel.offsets);
          gl.uniform2f(
            d.uniform(p2, "uStep"),
            axis === 0 ? 1 / horizontal.width : 0,
            axis === 1 ? 1 / target.height : 0
          );
          this.limitPass(
            paddedRegion(
              l.bounds,
              samplePadding + 3.6 + 4 * texel,
              width,
              height
            ),
            width,
            height,
            destination
          );
          d.draw();
        }
        focused = target.texture;
      }
      if (l.blur > 0.01) {
        const sigmaX = l.blur * this.dpr;
        const sigmaY = l.blur * this.dpr;
        const exact = l.clarity < 1 && horizontal.width === current.width && vertical.height === current.height && sigmaX <= 16 && sigmaY <= 16;
        const plan = exact ? diffusionPlan(sigmaX, sigmaY) : void 0;
        const blurProgram = exact ? this.programs.diffusion : this.programs.blur;
        const xKernel = plan && this.kernels.get(plan.sigmaX);
        const yKernel = plan && this.kernels.get(plan.sigmaY);
        const passes = plan?.passes ?? 1;
        const support = plan ? Math.max(
          Math.ceil(3 * plan.sigmaX) / scaleX,
          Math.ceil(3 * plan.sigmaY) / scaleY
        ) : 3 * l.blur;
        const blurRegion = paddedRegion(
          l.bounds,
          samplePadding + passes * support + (2 * passes + 1) * texel,
          width,
          height
        );
        for (let pass = 0; pass < (plan?.passes ?? 1); pass++) {
          d.use(
            blurProgram,
            horizontal,
            pass === 0 ? current.texture : vertical.texture
          );
          if (xKernel) {
            gl.uniform1fv(
              d.uniform(blurProgram, "uWeights[0]"),
              xKernel.weights
            );
            gl.uniform1fv(
              d.uniform(blurProgram, "uOffsets[0]"),
              xKernel.offsets
            );
          }
          gl.uniform2f(
            d.uniform(blurProgram, "uStep"),
            exact ? 1 / horizontal.width : l.blur / width,
            0
          );
          this.limitPass(blurRegion, width, height, horizontal);
          d.draw();
          d.use(blurProgram, vertical, horizontal.texture);
          if (yKernel) {
            gl.uniform1fv(
              d.uniform(blurProgram, "uWeights[0]"),
              yKernel.weights
            );
            gl.uniform1fv(
              d.uniform(blurProgram, "uOffsets[0]"),
              yKernel.offsets
            );
          }
          gl.uniform2f(
            d.uniform(blurProgram, "uStep"),
            0,
            exact ? 1 / vertical.height : l.blur / height
          );
          this.limitPass(blurRegion, width, height, vertical);
          d.draw();
        }
        diffuse = vertical.texture;
      }
      d.use(this.programs.copy, next, current.texture);
      if (previousOutput && !this.options.fullFrame) {
        gl.enable(gl.SCISSOR_TEST);
        gl.scissor(...previousOutput);
        d.draw();
      } else {
        for (const region of reads) {
          this.limitPass(region, width, height, next);
          d.draw();
        }
      }
      const outputScissor = scissorRect(output, width, height, this.dpr);
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(...outputScissor);
      const p = this.programs.surface;
      d.use(p, next, current.texture);
      this.shape(p, l);
      const separated = navigationFrame && l.navigationRefraction > 0.5 && l.backdropGap === void 0;
      gl.uniform1f(
        d.uniform(p, "uBackdropGap"),
        l.backdropGap ?? l.bounds.height * navigationBackdropGap
      );
      gl.uniform1f(
        d.uniform(p, "uNavigationRefraction"),
        l.navigationRefraction
      );
      gl.uniform1f(d.uniform(p, "uNavigationContent"), separated ? 1 : 0);
      gl.uniform1f(
        d.uniform(p, "uNavigationAtlas"),
        separated && navigationFrame.diffusionAtlas ? 1 : 0
      );
      if (separated && this.navigationTextures) {
        for (const [index, name] of [
          "uNavigationBase",
          "uNavigationText"
        ].entries()) {
          gl.activeTexture(gl.TEXTURE0 + 3 + index);
          gl.bindTexture(
            gl.TEXTURE_2D,
            index === 1 ? this.navigationContent : this.navigationTextures[0]
          );
          gl.uniform1i(d.uniform(p, name), 3 + index);
        }
        const b = navigationFrame.bounds;
        gl.uniform4f(
          d.uniform(p, "uNavigationBounds"),
          b.x,
          b.y,
          b.width,
          b.height
        );
      }
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, diffuse);
      gl.uniform1i(d.uniform(p, "uDiffuse"), 1);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, focused);
      gl.uniform1i(d.uniform(p, "uFocused"), 2);
      gl.uniform1f(d.uniform(p, "uVolume"), l.volume);
      gl.uniform4fv(d.uniform(p, "uTint"), l.tint);
      gl.uniform4fv(d.uniform(p, "uGlassTint"), l.glassTint);
      gl.uniform4f(
        d.uniform(p, "uLens"),
        l.thickness,
        l.bend,
        l.saturation,
        l.reflection
      );
      gl.uniform1f(d.uniform(p, "uDispersion"), l.dispersion);
      gl.uniform1f(d.uniform(p, "uLegibility"), l.legibility);
      gl.uniform1f(d.uniform(p, "uCurvature"), l.curvature);
      gl.uniform1f(d.uniform(p, "uEdgeDepth"), l.edgeDepth);
      gl.uniform1f(d.uniform(p, "uRelief"), l.relief);
      gl.uniform1f(d.uniform(p, "uEnvironment"), l.environment);
      gl.uniform1f(d.uniform(p, "uEdgeHighlight"), l.edgeHighlight);
      gl.uniform1f(d.uniform(p, "uRimLens"), l.rimLens);
      gl.uniform1f(d.uniform(p, "uColorize"), l.colorize);
      gl.uniform1f(d.uniform(p, "uSelection"), l.selection);
      gl.uniform1f(d.uniform(p, "uContextual"), l.contextual);
      gl.uniform1f(d.uniform(p, "uClarity"), l.clarity);
      gl.uniform1f(d.uniform(p, "uClearGlass"), l.clearGlass);
      gl.uniform1f(d.uniform(p, "uAdaptiveReflection"), l.adaptiveReflection);
      gl.uniform1f(d.uniform(p, "uBodyReflection"), l.bodyReflection);
      gl.uniform1f(d.uniform(p, "uEdgeReturn"), l.edgeReturn);
      gl.uniform1f(d.uniform(p, "uSelectionTone"), l.selectionTone);
      d.draw();
      [current, next] = [next, current];
      previousOutput = outputScissor;
    }
    if (foregroundFrame) {
      if (foregroundFrame.revision !== this.foregroundRevision) {
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, this.foregroundTexture);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
        try {
          gl.texImage2D(
            gl.TEXTURE_2D,
            0,
            gl.RGBA,
            gl.RGBA,
            gl.UNSIGNED_BYTE,
            foregroundFrame.source
          );
          this.foregroundRevision = foregroundFrame.revision;
        } finally {
          gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
          gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
        }
      }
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
    if (this.opaque) {
      d.use(this.programs.copy, null, current.texture);
      d.draw();
    } else {
      const coverage = this.targets[4];
      gl.bindFramebuffer(gl.FRAMEBUFFER, coverage.framebuffer);
      gl.viewport(0, 0, this.canvas.width, this.canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      for (const l of layers) {
        const clip = this.options.fullFrame ? intersect(l.clip ?? viewport, viewport) : layerOutputRegion(l, width, height, this.dpr);
        if (!clip) continue;
        gl.enable(gl.SCISSOR_TEST);
        gl.scissor(...scissorRect(clip, width, height, this.dpr));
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
      const fullPresent = this.options.fullFrame || foregroundFrame && !foregroundFrame.bounds;
      const foregroundBounds = (foregroundFrame?.bounds ?? []).flatMap(
        (bounds) => {
          const region = paddedRegion(bounds, 1 / this.dpr, width, height);
          return region ? [region] : [];
        }
      );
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
  }
  dispose() {
    if (!this.disposed) {
      this.disposed = true;
      this.device.dispose();
      this.targets = [];
      this.focused = void 0;
      this.navigationDiffuse = void 0;
      this.navigationContent = void 0;
      this.kernels.clear();
      this.sourceAtlas.dispose();
    }
  }
};

// packages/stillframe-glass/src/renderer/optical-types.ts
function layer(bounds, options = {}) {
  return {
    bounds,
    radius: Math.min(bounds.width, bounds.height) / 2,
    blur: 2.5,
    clarity: 1,
    clearGlass: 0,
    adaptiveReflection: 0,
    bodyReflection: -1,
    edgeReturn: 0,
    volume: 0,
    navigationRefraction: 0,
    thickness: 9,
    bend: 11,
    tint: [1, 1, 1, 0.1],
    glassTint: [0, 0, 0, 0],
    saturation: 1.12,
    reflection: 0.38,
    edgeHighlight: 0,
    rimLens: 0,
    colorize: 0,
    dispersion: 0.025,
    legibility: 0,
    curvature: 0,
    edgeDepth: 0,
    relief: 0,
    environment: 0,
    selection: 0,
    contextual: 0,
    selectionTone: 0,
    ...options
  };
}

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
  OpticalRenderer,
  createDisplacementField,
  curvedLensProfile,
  glassDispersion,
  layer,
  navigationBackdropGap,
  navigationRay,
  navigationSelectionLayer,
  navigationTrackLayer
};
//# sourceMappingURL=index.js.map
