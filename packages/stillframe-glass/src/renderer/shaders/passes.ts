// Stillframe 全屏渲染阶段。几何使用 CSS 像素；纹理 UV 以左下角为原点。
export const vertex = `attribute vec2 aPosition;
void main(){gl_Position=vec4(aPosition,0.0,1.0);}`;
export const copy = `precision highp float;
uniform sampler2D uSource; uniform vec2 uResolution;
void main(){gl_FragColor=texture2D(uSource,gl_FragCoord.xy/uResolution);}`;
export const diffusion = `precision highp float;
uniform sampler2D uSource; uniform vec2 uResolution; uniform vec2 uStep;
uniform float uWeights[13]; uniform float uOffsets[13];
void main(){vec2 uv=gl_FragCoord.xy/uResolution;vec4 sum=texture2D(uSource,uv)*uWeights[0];
${Array.from({ length: 12 }, (_, n) => {
  const i = n + 1;
  return `sum+=(texture2D(uSource,uv+uStep*uOffsets[${i}])+texture2D(uSource,uv-uStep*uOffsets[${i}]))*uWeights[${i}];`;
}).join("\n")}
gl_FragColor=sum;}`;

// 保留现有宽面板和降采样面板路径，其采样预算
// 与紧凑导航使用的精确物理纹素核分开管理。
const weights = Array.from({ length: 13 }, (_, i) => Math.exp(-0.5 * ((i - 6) / 2) ** 2));
const total = weights.reduce((a, b) => a + b, 0);
export const blur = `precision highp float;
uniform sampler2D uSource; uniform vec2 uResolution; uniform vec2 uStep;
void main(){vec2 uv=gl_FragCoord.xy/uResolution;vec4 sum=vec4(0.);
${weights.map((v, i) => `sum+=texture2D(uSource,uv+uStep*${((i - 6) / 2).toFixed(1)})*${(v / total).toFixed(9)};`).join("\n")}
gl_FragColor=sum;}`;
