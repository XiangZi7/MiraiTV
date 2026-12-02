import { layer, type Color, type Layer } from "../../renderer/optical-types.js";
import type { Rect } from "../../shapes/rect.js";

type Shadow = {
  offset: [x: number, y: number];
  blur: number;
  spread?: number;
  color: Color;
};

export type ShadowParameters = [offsetX: number, offsetY: number, blur: number, spread: number];

/** Add to the layer list before the caster. The unshifted silhouette cuts out the shadow interior. */
export function outerShadowLayer(
  caster: Pick<Layer, "bounds" | "radius" | "cornerProfile" | "clip" | "rotation">,
  { offset, blur, spread = 0, color }: Shadow,
) {
  if (![...offset, blur, spread].every(Number.isFinite) || blur < 0)
    throw new RangeError("Invalid outer shadow geometry");
  return layer(caster.bounds, {
    radius: caster.radius,
    cornerProfile: caster.cornerProfile,
    clip: caster.clip,
    rotation: caster.rotation,
    outerShadow: [...offset, blur, spread],
    tint: color,
    blur: 0,
    bend: 0,
    dispersion: 0,
  });
}

export function outerShadowBounds(bounds: Rect, [x, y, blur, spread]: ShadowParameters) {
  const pad = Math.max(0, 3 * blur + spread);
  return {
    x: bounds.x + x - pad,
    y: bounds.y + y - pad,
    width: bounds.width + 2 * pad,
    height: bounds.height + 2 * pad,
  };
}

export const outerShadowGLSL = `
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
