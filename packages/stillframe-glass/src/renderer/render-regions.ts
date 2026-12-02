import { rotatedBounds } from "../plugin/geometry/transform.js";
import { outerShadowBounds } from "../plugin/optics/outer-shadow.js";
import { intersect, type Rect } from "../shapes/rect.js";
import type { Layer } from "./optical-types.js";
import { navigationBackdropGap } from "./shaders/refraction.js";

export function paddedRegion(bounds: Rect, padding: number, width: number, height: number) {
  return intersect(
    {
      x: bounds.x - padding,
      y: bounds.y - padding,
      width: bounds.width + padding * 2,
      height: bounds.height + padding * 2,
    },
    { x: 0, y: 0, width, height },
  );
}

export function layerOutputRegion(value: Layer, width: number, height: number, dpr: number) {
  if (value.bounds.width <= 0 || value.bounds.height <= 0) return null;
  // 曲面覆盖率在边界外仍有抗锯齿像素；裁剪区域本身不得外扩。
  const shape = rotatedBounds(value.bounds, value.rotation);
  const extent = value.outerShadow ? outerShadowBounds(shape, value.outerShadow) : shape;
  const bounds = paddedRegion(extent, 1 / dpr, width, height);
  return bounds && value.clip ? intersect(bounds, value.clip) : bounds;
}

/** 保守覆盖着色器的三种光路与色散，不能只按模糊半径截取背景。 */
export function layerSamplePadding(value: Layer) {
  const half = Math.min(value.bounds.width, value.bounds.height) / 2;
  let shift = Math.abs(value.bend) / 0.3;
  if (value.edgeDepth <= 0)
    shift +=
      Math.max(value.bounds.width * 0.035, value.bounds.height * 0.06) *
      Math.max(0, Math.min(1, value.curvature));
  if (value.relief > 0) shift = (Math.max(0, value.thickness) + value.relief) / 0.3;
  if (value.rimLens > 0.5) shift = Math.abs(value.bend);
  if (value.navigationRefraction > 0.5) {
    // 两次求交的轴向深度；当前材质的最陡出射方向仍大于 0.3 的法向分量。
    shift += (value.backdropGap ?? value.bounds.height * navigationBackdropGap) / 0.3;
  } else shift *= 1 + Math.abs(value.dispersion);
  // 边缘回映从中轴取样，并在最深 4px 内沿法线展开。
  if (value.edgeReturn > 0 && value.relief <= 0) shift = Math.max(shift, half + 28);
  return shift + 2;
}

/** 中间纹理可能降采样且宽高分别取整，使用实际比例向外取整。 */
export function targetScissor(
  rect: Rect,
  width: number,
  height: number,
  targetWidth: number,
  targetHeight: number,
): [number, number, number, number] {
  const left = Math.max(0, Math.floor((rect.x * targetWidth) / width));
  const right = Math.min(targetWidth, Math.ceil(((rect.x + rect.width) * targetWidth) / width));
  const bottom = Math.max(0, Math.floor(((height - rect.y - rect.height) * targetHeight) / height));
  const top = Math.min(targetHeight, Math.ceil(((height - rect.y) * targetHeight) / height));
  return [left, bottom, Math.max(0, right - left), Math.max(0, top - bottom)];
}

/** 合并相交范围，避免重叠图层重复复制、提交同一块像素。 */
export function mergeRenderRegions(regions: readonly Rect[]) {
  const result: Rect[] = [];
  for (const region of regions) {
    let bounds = { ...region };
    for (let i = 0; i < result.length;) {
      const other = result[i];
      if (!intersect(bounds, other)) {
        i++;
        continue;
      }
      const x = Math.min(bounds.x, other.x),
        y = Math.min(bounds.y, other.y);
      bounds = {
        x,
        y,
        width: Math.max(bounds.x + bounds.width, other.x + other.width) - x,
        height: Math.max(bounds.y + bounds.height, other.y + other.height) - y,
      };
      result.splice(i, 1);
      i = 0;
    }
    result.push(bounds);
  }
  return result;
}
