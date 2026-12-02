import type { Rect } from "../../shapes/rect.js";

export function rotatedBounds(bounds: Rect, radians = 0): Rect {
  if (!radians) return bounds;
  const c = Math.abs(Math.cos(radians)),
    s = Math.abs(Math.sin(radians));
  const width = c * bounds.width + s * bounds.height;
  const height = s * bounds.width + c * bounds.height;
  return {
    x: bounds.x + (bounds.width - width) / 2,
    y: bounds.y + (bounds.height - height) / 2,
    width,
    height,
  };
}

export function scaledBounds(bounds: Rect, scale: number, dx = 0, dy = 0): Rect {
  return {
    x: bounds.x + ((1 - scale) * bounds.width) / 2 + dx,
    y: bounds.y + ((1 - scale) * bounds.height) / 2 + dy,
    width: bounds.width * scale,
    height: bounds.height * scale,
  };
}

export const shapeTransformGLSL = `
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
