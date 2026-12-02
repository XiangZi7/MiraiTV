import type { Color } from "../optical-types.js";
/** 将强调色的色相与捕获图像的明度、色度结合，再叠加着色表面。
 * 无需引入参考实现的运行时，即可匹配其两阶段外观。 */
export function colorizeButton(rgb: number[], tint: Color): number[] {
  const low = Math.min(...rgb),
    high = Math.max(...rgb);
  const tLow = Math.min(...tint.slice(0, 3));
  const span = Math.max(...tint.slice(0, 3)) - tLow;
  return rgb.map((v, i) => {
    const hue =
      span > 1e-6 ? low + ((high - low) * (tint[i] - tLow)) / span : v;
    const dyed = v + (hue - v) * tint[3];
    return dyed * (1 - 0.75 * tint[3]) + tint[i] * 0.75 * tint[3];
  });
}
export const buttonColorGLSL = `
vec3 accentSurface(vec3 source, vec4 tint) {
  float lo=min(source.r,min(source.g,source.b));
  float hi=max(source.r,max(source.g,source.b));
  float tlo=min(tint.r,min(tint.g,tint.b));
  float span=max(tint.r,max(tint.g,tint.b))-tlo;
  vec3 hue=span>.000001 ? vec3(lo)+(hi-lo)*(tint.rgb-tlo)/span : source;
  return mix(mix(source,hue,tint.a),tint.rgb,.75*tint.a);
}
// 高斯函数的平滑积分，用于过滤狭窄的镜面高光带。
float glassErf(float x) {
  float a=abs(x); float t=1./(1.+.3275911*a);
  float p=(((((1.061405429*t-1.453152027)*t)+1.421413741)*t-.284496736)*t+.254829592)*t;
  return sign(x)*(1.-p*exp(-a*a));
}
`;
