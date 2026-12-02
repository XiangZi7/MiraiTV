import { type Rect } from "../shapes/rect.js";
import type { Layer } from "./optical-types.js";
export declare function paddedRegion(bounds: Rect, padding: number, width: number, height: number): Rect | null;
export declare function layerOutputRegion(value: Layer, width: number, height: number, dpr: number): Rect | null;
/** 保守覆盖着色器的三种光路与色散，不能只按模糊半径截取背景。 */
export declare function layerSamplePadding(value: Layer): number;
/** 中间纹理可能降采样且宽高分别取整，使用实际比例向外取整。 */
export declare function targetScissor(rect: Rect, width: number, height: number, targetWidth: number, targetHeight: number): [number, number, number, number];
/** 合并相交范围，避免重叠图层重复复制、提交同一块像素。 */
export declare function mergeRenderRegions(regions: readonly Rect[]): Rect[];
