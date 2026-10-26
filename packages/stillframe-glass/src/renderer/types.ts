export type GlassInvalidation =
  "geometry" | "material" | "foreground" | "backdrop" | "interaction" | "animation";

export type GlassSceneUpdate = Record<GlassInvalidation, boolean>;

export type GlassViewport = {
  width: number;
  height: number;
  pixelRatio: number;
};

export type OpticalRenderPort = {
  render(
    width: number,
    height: number,
    input: TexImageSource,
    layers: import("../core/types").Layer[],
    updateSource?: boolean,
    foreground?: ForegroundFrame,
    navigation?: NavigationFrame,
  ): void;
  dispose(): void;
};

export type ForegroundFrame = {
  source: TexImageSource;
  revision: number;
};

/** 导航附近的内容分层：图片保持正向，文字及标签底色走窄边缘回折。 */
export type NavigationFrame = {
  base: TexImageSource;
  content: TexImageSource;
  /** 同一小纹理左半为原始字形，右半为漫射视图。 */
  diffusionAtlas?: boolean;
  bounds: import("../geometry").Rect;
  revision: number;
};

export type ForegroundPort = {
  render(
    elements: readonly import("../context/types").GlassElement[],
    viewport: GlassViewport,
  ): ForegroundFrame;
  dispose(): void;
};

export type BackdropPort = {
  source: TexImageSource;
  navigation?: NavigationFrame;
  resize(viewport: GlassViewport, refresh?: boolean | "dynamic"): boolean;
  dispose?(): void;
};
