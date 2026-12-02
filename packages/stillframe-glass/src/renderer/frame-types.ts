import type { Layer } from "./optical-types.js";
import type { Rect } from "../shapes/rect.js";

/** Planned once before capturing the DOM backdrop; draw consumes that same footprint. */
export type PreparedOpticalFrame = {
  hasVisibleLayers: boolean;
  needsNavigation: boolean;
  samplingRegions: readonly Rect[] | undefined;
  draw(
    input: TexImageSource,
    updateSource: boolean,
    foreground?: ForegroundFrame,
    navigation?: NavigationFrame,
  ): void;
};

export type OpticalRenderPort = {
  setInspector?(listener?: import("../plugin/inspector/types.js").GlassInspectionListener): void;
  prepareFrame?(width: number, height: number, layers: Layer[], pixelRatio?: number): PreparedOpticalFrame;
  clearOutput?(): void;
  /** 与光学绘制使用同一范围计算；缺省沿用完整背景后备。 */
  samplingRegions?(width: number, height: number, layers: Layer[]): readonly Rect[] | undefined;
  render(
    width: number,
    height: number,
    input: TexImageSource,
    layers: Layer[],
    updateSource?: boolean,
    foreground?: ForegroundFrame,
    navigation?: NavigationFrame,
  ): void;
  dispose(): void;
};

export type ForegroundFrame = {
  source: TexImageSource;
  revision: number;
  /** 窗口坐标中的非透明覆盖范围；缺省时完整提交，兼容外部前景。 */
  bounds?: readonly Rect[];
};

/** 导航附近的内容分层：图片保持正向，文字及标签底色走窄边缘回折。 */
export type NavigationFrame = {
  base: TexImageSource;
  content: TexImageSource;
  /** 同一纹理中的曲边/主体双视图；启用 blur 时两份都由 GPU 扩散。 */
  diffusionAtlas?: boolean;
  /** 原始前景由 GPU 高斯扩散，避免依赖桌面 WebKit 不支持的 Canvas 2D filter。 */
  blur?: number;
  bounds: Rect;
  revision: number;
};

