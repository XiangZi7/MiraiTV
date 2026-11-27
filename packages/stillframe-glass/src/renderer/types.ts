export type GlassInvalidation =
  | 'geometry'
  | 'material'
  | 'foreground'
  | 'backdrop'
  | 'interaction'
  | 'animation'

export type GlassSceneUpdate = Record<GlassInvalidation, boolean>

export type GlassViewport = {
  width: number
  height: number
  pixelRatio: number
}

export type OpticalRenderPort = {
  /** 与光学绘制使用同一范围计算；缺省沿用完整背景后备。 */
  samplingRegions?(
    width: number,
    height: number,
    layers: import('./optical-types').Layer[]
  ): readonly import('../shapes/geometry').Rect[] | undefined
  render(
    width: number,
    height: number,
    input: TexImageSource,
    layers: import('./optical-types').Layer[],
    updateSource?: boolean,
    foreground?: ForegroundFrame,
    navigation?: NavigationFrame
  ): void
  dispose(): void
}

export type ForegroundFrame = {
  source: TexImageSource
  revision: number
  /** 窗口坐标中的非透明覆盖范围；缺省时完整提交，兼容外部前景。 */
  bounds?: readonly import('../shapes/geometry').Rect[]
}

/** 导航附近的内容分层：图片保持正向，文字及标签底色走窄边缘回折。 */
export type NavigationFrame = {
  base: TexImageSource
  content: TexImageSource
  /** 同一纹理中的曲边/主体双视图；启用 blur 时两份都由 GPU 扩散。 */
  diffusionAtlas?: boolean
  /** 原始前景由 GPU 高斯扩散，避免依赖桌面 WebKit 不支持的 Canvas 2D filter。 */
  blur?: number
  bounds: import('../shapes/geometry').Rect
  revision: number
}

export type ForegroundPort = {
  render(
    elements: readonly import('../context/types').GlassElement[],
    viewport: GlassViewport
  ): ForegroundFrame
  dispose(): void
}

export type BackdropPort = {
  source: TexImageSource
  navigation?: NavigationFrame
  resize(viewport: GlassViewport, refresh?: boolean | 'dynamic'): boolean
  setSamplingRegions?(
    regions: readonly import('../shapes/geometry').Rect[] | undefined
  ): void
  /** 固定尺寸内容变化时，仅修补已有静态背景中的对应区域。 */
  invalidateElement?(element: HTMLElement): void
  dispose?(): void
}
