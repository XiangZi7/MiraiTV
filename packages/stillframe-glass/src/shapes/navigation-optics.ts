import { navigationBackdropGap } from '../renderer/shaders/refraction'

/** CPU equivalent of the current Stillframe GLSL front/flat-back ray.
 * SVG consumes only plane intersections; WebGL additionally uses reflectance. */
export function navigationRay(
  depth: number,
  width: number,
  thickness: number,
  relief: number,
  gap: number,
  index = 1.46
) {
  const q = Math.max(0, Math.min(1, 1 - depth / Math.max(width, 0.001)))
  const slope = (3 * relief * q * q) / Math.max(width, 0.001)
  const a = Math.atan(slope)
  const inside = a - Math.asin(Math.sin(a) / index)
  const z = Math.max(0, thickness) + relief * (1 - q ** 3)
  const imageHit = z * Math.tan(inside)
  const exitSin = index * Math.sin(inside)
  if (exitSin >= 1) return { imageHit, textHit: imageHit, reflectance: 1 }
  const outgoing = Math.asin(exitSin)
  const fresnel = (cosI: number, cosT: number, eta: number) => {
    const rs = (eta * cosI - cosT) / (eta * cosI + cosT)
    const rp = (cosI - eta * cosT) / (cosI + eta * cosT)
    return (rs * rs + rp * rp) / 2
  }
  const front = fresnel(Math.cos(a), Math.cos(a - inside), 1 / index)
  const back = fresnel(Math.cos(inside), Math.cos(outgoing), index)
  return {
    imageHit,
    textHit: imageHit + Math.max(0, gap) * Math.tan(outgoing),
    reflectance: 1 - (1 - front) * (1 - back),
  }
}
export { navigationBackdropGap }
