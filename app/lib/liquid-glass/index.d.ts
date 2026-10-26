export interface GlassWatcher {
  stop(): void
}
export function watchLiquidGlass(root?: HTMLElement): GlassWatcher
