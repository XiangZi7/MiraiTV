import { type Color, type Layer } from "../../renderer/optical-types.js";
import type { Rect } from "../../shapes/rect.js";
type Shadow = {
    offset: [x: number, y: number];
    blur: number;
    spread?: number;
    color: Color;
};
export type ShadowParameters = [offsetX: number, offsetY: number, blur: number, spread: number];
/** Add to the layer list before the caster. The unshifted silhouette cuts out the shadow interior. */
export declare function outerShadowLayer(caster: Pick<Layer, "bounds" | "radius" | "cornerProfile" | "clip" | "rotation">, { offset, blur, spread, color }: Shadow): Layer;
export declare function outerShadowBounds(bounds: Rect, [x, y, blur, spread]: ShadowParameters): {
    x: number;
    y: number;
    width: number;
    height: number;
};
export declare const outerShadowGLSL = "\nuniform vec4 uOuterShadow;\nuniform float uShadowOpacity;\nfloat outerShadowCoverage(vec2 p) {\n  vec3 caster = contourField(p);\n  vec2 shifted = p - localDirection(uOuterShadow.xy);\n  vec3 shadow = contourField(shifted);\n  float exclusion = 1. - edgeCoverage(p, caster, 0.);\n  float blurred = uOuterShadow.z == 0. ?\n    edgeCoverage(shifted, shadow, -uOuterShadow.w) :\n    1. - smoothstep(-3. * uOuterShadow.z, 3. * uOuterShadow.z, shadow.z - uOuterShadow.w);\n  return blurred * exclusion * uShadowOpacity;\n}\n";
export {};
