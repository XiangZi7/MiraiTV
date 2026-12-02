export { OpticalRenderer } from './renderer/OpticalRenderer'
export { layer } from './renderer/optical-types'
export type { Layer, Color } from './renderer/optical-types'
export type { Rect } from './shapes/geometry'
export { createDisplacementField } from './shapes/displacement'
export {
  PRESS_SPRING,
  NAVIGATION_SPRING,
  createSpringTransition,
  prepareSpringStep,
  stepSpring,
  springStep,
  criticalStep,
} from './motion/spring'
export type { Spring } from './motion/spring'
export { createMotionDriver, notifyAfterMotionCommit } from './motion/frame-scheduler'
export { sliderGlideTarget } from './motion/velocity-tracker'
export { parseGlassMaterialPreset, serializeGlassMaterialPreset, mountPresetTools } from './plugin/presets/index'
export type { GlassMaterialPreset } from './plugin/presets/index'
export { progressiveBlurLayer } from './plugin/filters/blur-effects'
export type { OpticalRendererOptions } from './renderer/OpticalRenderer'
export type { PreparedOpticalFrame } from './renderer/frame-types'
export type { GlassInspectionFrame, GlassInspectionListener } from './plugin/inspector/types'

export { navigationRay } from './shapes/navigation-optics'
export {
  curvedLensProfile,
  navigationBackdropGap,
  glassDispersion,
} from './renderer/shaders/refraction'
export {
  navigationTrackLayer,
  navigationSelectionLayer,
} from './catalog/NavigationMaterial'
