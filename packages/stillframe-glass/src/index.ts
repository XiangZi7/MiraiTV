export { OpticalRenderer } from './renderer/OpticalRenderer'
export { layer } from './renderer/optical-types'
export type { Layer, Color } from './renderer/optical-types'
export type { Rect } from './shapes/geometry'
export { createDisplacementField } from './shapes/displacement'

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
