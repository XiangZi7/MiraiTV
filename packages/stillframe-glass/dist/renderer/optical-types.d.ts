import type { Rect } from "../shapes/rect.js";
import type { BlurAlgorithm, BlurDirection, BlurQuality } from "../plugin/filters/blur-effects.js";
import type { ShadowParameters } from "../plugin/optics/outer-shadow.js";
export type Color = [number, number, number, number];
declare const surfaceScalarDefaults: {
    /** 相对于曲面漫射采样，保留的清晰细节比例。 */
    clarity: number;
    /** 菜单使用独立透明材质，其他控件保留原有光学路径。 */
    clearGlass: number;
    /** 随材质调整反射中性光，而非源像素。 */
    adaptiveReflection: number;
    /** 负值表示保留与吸收关联的旧版反射。 */
    bodyReflection: number;
    /** 弯曲边缘内部，由背景生成的压缩回映图像。 */
    edgeReturn: number;
    /** 将彩色透射与薄层表面漫射分开处理。 */
    volume: number;
    /** 导航玻璃双界面光路，既支持分层背景，也支持合成背景。 */
    navigationRefraction: number;
    /** 用于紧凑控件的细轮廓高光，不在内部形成斜面。 */
    edgeHighlight: number;
    /** 紧凑圆形控件边缘轮廓，独立于导航栏光学参数。 */
    rimLens: number;
    /** 先替换色相，再叠加强调色层，而非使用均匀 RGBA。 */
    colorize: number;
    /** 导航使用蓝、红折射率差 nF - nC；其他控件沿用其材质采样强度。 */
    dispersion: number;
    /** 0 表示光学透射；1 表示适合浅色文字的深色漫射材质。 */
    legibility: number;
    /** 连续凸形截面，而非带斜边的平板。 */
    curvature: number;
    /** 正值将折射限制在边缘内侧指定像素范围。 */
    edgeDepth: number;
    /** 正值表示以 CSS 像素为单位的三次肩部高度，以厚度为基础光程。 */
    relief: number;
    /** 紧凑悬浮控件的定向环境反射。 */
    environment: number;
    /** 位于透射托盘上方、可自适应的前景胶囊。 */
    selection: number;
    /** 由托盘整体环境决定局部高光透射。 */
    contextual: number;
    /** 统一选中色调，绝不反转背景中单条线条。 */
    selectionTone: number;
};
export type SurfaceScalar = keyof typeof surfaceScalarDefaults;
export declare const surfaceScalarUniforms: {
    field: "clarity" | "clearGlass" | "adaptiveReflection" | "bodyReflection" | "edgeReturn" | "volume" | "navigationRefraction" | "edgeHighlight" | "rimLens" | "colorize" | "dispersion" | "legibility" | "curvature" | "edgeDepth" | "relief" | "environment" | "selection" | "contextual" | "selectionTone";
    uniform: string;
}[];
export type Layer = typeof surfaceScalarDefaults & {
    /** Stable, unique host identity opting this small layer into the finished-pixel cache. */
    cacheId?: string;
    /** Reuse diffuse backdrop pixels while only this layer’s material changes. */
    cacheBackdrop?: boolean;
    bounds: Rect;
    clip?: Rect;
    radius: number;
    /** Clockwise rotation in radians around the center in CSS coordinates. */
    rotation?: number;
    /** Standalone shadow layer. Values are CSS pixels, +Y points down. */
    outerShadow?: ShadowParameters;
    /** Directional rim light in CSS coordinates. */
    rimLight?: [number, number];
    /** Normalized pointer location and halo strength. */
    pressGlow?: [number, number, number];
    /** Planar corner geometry, independent of the lens thickness profile. */
    cornerProfile?: "circular" | "continuous";
    /** Inside stroke in CSS pixels. Edge colors are straight RGBA in [0, 1]. */
    strokeWidth?: number;
    strokeColor?: Color;
    /** CSS-pixel blur, spread and offset of the interior shadow. Positive Y points down. */
    insetShadowBlur?: number;
    insetShadowSpread?: number;
    insetShadowOffset?: [number, number];
    insetShadowColor?: Color;
    blur: number;
    blurAlgorithm?: BlurAlgorithm;
    blurQuality?: BlurQuality;
    progressiveBlur?: BlurDirection;
    /** 指定背面到已合成背景的距离（CSS 像素）；省略时使用导航的分层背景。 */
    backdropGap?: number;
    thickness: number;
    bend: number;
    tint: Color;
    /** 调用方声明的玻璃染色，独立于原有光学主体的底色。 */
    glassTint: Color;
    saturation: number;
    reflection: number;
};
export declare function layer(bounds: Rect, options?: Partial<Omit<Layer, "bounds">>): Layer;
export {};
