import type { Color } from "../optical-types.js";
/** 将强调色的色相与捕获图像的明度、色度结合，再叠加着色表面。
 * 无需引入参考实现的运行时，即可匹配其两阶段外观。 */
export declare function colorizeButton(rgb: number[], tint: Color): number[];
export declare const buttonColorGLSL = "\nvec3 accentSurface(vec3 source, vec4 tint) {\n  float lo=min(source.r,min(source.g,source.b));\n  float hi=max(source.r,max(source.g,source.b));\n  float tlo=min(tint.r,min(tint.g,tint.b));\n  float span=max(tint.r,max(tint.g,tint.b))-tlo;\n  vec3 hue=span>.000001 ? vec3(lo)+(hi-lo)*(tint.rgb-tlo)/span : source;\n  return mix(mix(source,hue,tint.a),tint.rgb,.75*tint.a);\n}\n// \u9AD8\u65AF\u51FD\u6570\u7684\u5E73\u6ED1\u79EF\u5206\uFF0C\u7528\u4E8E\u8FC7\u6EE4\u72ED\u7A84\u7684\u955C\u9762\u9AD8\u5149\u5E26\u3002\nfloat glassErf(float x) {\n  float a=abs(x); float t=1./(1.+.3275911*a);\n  float p=(((((1.061405429*t-1.453152027)*t)+1.421413741)*t-.284496736)*t+.254829592)*t;\n  return sign(x)*(1.-p*exp(-a*a));\n}\n";
