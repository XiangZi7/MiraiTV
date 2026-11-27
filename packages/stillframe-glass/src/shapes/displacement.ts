import { layer, type Layer } from '../renderer/optical-types'
import { navigationRay, navigationBackdropGap } from './navigation-optics'

/** Reusable Stillframe optical fields. Quartic/cubic profiles remain available;
 * rimLens selects a shared circular edge field for live navigation layers. */
export function createDisplacementField(
  width: number,
  height: number,
  options: Partial<Layer> & {
    preventFold?: boolean
    navigation?: boolean | 'text'
    /** Optional radial normal blend; false matches the reference default. */
    depthEffect?: boolean
  } = {}
) {
  const w = Math.max(1, Math.ceil(width)),
    h = Math.max(1, Math.ceil(height))
  const material = layer({ x: 0, y: 0, width, height }, options)
  const dualInterface = material.navigationRefraction > 0.5
  const circular = !dualInterface && material.rimLens > 0.5
  const hasFocus = dualInterface || circular || options.navigation === 'text'
  const radius = Math.min(material.radius, width / 2, height / 2)
  const edge = Math.max(
    0.001,
    Math.min(
      material.edgeDepth || height / 3,
      width / 2 - 0.5,
      height / 2 - 0.5
    )
  )
  const relief = Math.max(0, material.relief)
  const base = Math.max(0, material.thickness)
  let reach = Math.max(1, (base + relief) * 1.5)
  const pixels = new Uint8ClampedArray(w * h * 4)
  const rays = new Float32Array(w * h * 2)
  const focus = new Uint8ClampedArray(w * h)
  const h0 = Math.pow(1 - Math.pow(0.9, 4), 0.25)
  const shoulderScale = relief / (1 - h0)
  // Bound the depth profile before projecting it onto the rounded
  // normal. Clamping x/y independently twists corner directions.
  const samples = Math.ceil(edge * 8)
  const profile = new Float32Array(samples + 1)
  if (options.navigation || circular) {
    for (let n = samples - 1; n >= 0; n--) {
      const depth = (n * edge) / samples
      const q = Math.max(0, 1 - depth / (height / 3))
      const base =
        options.navigation === 'text' ? height * (28 / 36) : height / 9
      const z = base + (height / 4) * (1 - q ** 3)
      const alpha = Math.atan(2.25 * q * q)
      const rim = Math.max(0, 1 - depth / edge)
      const dualRay = dualInterface
        ? navigationRay(
            depth,
            edge,
            material.thickness,
            material.relief,
            material.backdropGap ?? height * navigationBackdropGap
          )
        : null
      const ray = dualRay
        ? options.navigation === 'text'
          ? dualRay.textHit
          : dualRay.imageHit + (dualRay.textHit - dualRay.imageHit) * 0.25
        : circular
          ? Math.max(0, material.bend) *
            (1 - Math.sqrt(Math.max(0, 1 - rim * rim)))
          : z * Math.tan(alpha - Math.asin(Math.sin(alpha) / 1.46))
      profile[n] = options.preventFold
        ? Math.min(
            ray,
            profile[n + 1] + ((circular ? 0.65 : 0.7) * edge) / samples
          )
        : ray
    }
  }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const lx = ((x + 0.5) * width) / w - width / 2,
        ly = ((y + 0.5) * height) / h - height / 2
      const qx = Math.abs(lx) - (width / 2 - radius),
        qy = Math.abs(ly) - (height / 2 - radius)
      const distance =
        Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) +
        Math.min(Math.max(qx, qy), 0) -
        radius
      if (hasFocus && distance <= 0)
        focus[y * w + x] = 255 * Math.max(0, 1 + distance / edge) ** 2
      let sx = 0,
        sy = 0
      if (distance <= 0 && -distance < edge && (relief > 0 || circular)) {
        const q = 0.9 * Math.max(0, Math.min(1, 1 + distance / edge))
        const section = Math.pow(1 - Math.pow(q, 4), 0.25)
        const z = base + shoulderScale * (section - h0)
        const slope =
          (shoulderScale * 0.9 * Math.pow(q, 3)) / (edge * Math.pow(section, 3))
        const alpha = Math.atan(slope),
          beta = Math.asin(Math.sin(alpha) / 1.46)
        let shift = z * Math.tan(alpha - beta)
        if (options.preventFold && !options.navigation && !circular) {
          // Enter the shoulder continuously instead of pulling a slab of pixels
          // across its outer boundary as content scrolls into the lens.
          const t = Math.min(1, -distance / Math.min(7, edge / 2))
          shift *= t * t * (3 - 2 * t)
        }
        if (options.navigation || circular) {
          const sample = Math.min(samples, (-distance * samples) / edge)
          const index = Math.floor(sample)
          const t = sample - index
          shift =
            profile[index] * (1 - t) +
            (profile[Math.min(index + 1, samples)] || 0) * t
        }
        const r = circular
          ? Math.min(radius * 1.5, width / 2, height / 2)
          : options.navigation
            ? radius
            : Math.min(radius + edge, Math.min(width / 2, height / 2) - 0.5)
        const cx = Math.max(Math.abs(lx) - (width / 2 - r), 0),
          cy = Math.max(Math.abs(ly) - (height / 2 - r), 0)
        const length = Math.hypot(cx, cy)
        let nx = 0,
          ny = 0
        if (length > 0.0001) {
          nx = (cx / length) * Math.sign(lx)
          ny = (cy / length) * Math.sign(ly)
        } else if (Math.abs(lx) - width / 2 > Math.abs(ly) - height / 2)
          nx = Math.sign(lx)
        else ny = Math.sign(ly)
        if (circular && options.depthEffect !== false) {
          const radial = Math.hypot(lx, ly)
          if (radial > 0.001) {
            nx += lx / radial
            ny += ly / radial
            const length = Math.hypot(nx, ny)
            nx /= length
            ny /= length
          }
        }
        sx = -nx * shift
        sy = -ny * shift
      }
      const i = (y * w + x) * 2
      rays[i] = sx
      rays[i + 1] = sy
    }
  if (options.preventFold && !options.navigation && !circular) {
    // Limit only the compressing side of each ray component, walking out from
    // the flat center. Preserve the largest original displacement that keeps
    // each sampling step positive; a sharp corner must not weaken every edge.
    const limitAxis = (
      start: number,
      count: number,
      stride: number,
      step: number
    ) => {
      const middle = Math.floor(count / 2)
      const limit = 0.7 * step
      for (let p = middle - 1; p >= 0; p--) {
        const i = start + p * stride
        rays[i] = Math.min(rays[i], rays[i + stride] + limit)
      }
      for (let p = middle; p < count; p++) {
        const i = start + p * stride
        if (p) rays[i] = Math.max(rays[i], rays[i - stride] - limit)
      }
    }
    for (let y = 0; y < h; y++) limitAxis(y * w * 2, w, 2, width / w)
    for (let x = 0; x < w; x++) limitAxis(x * 2 + 1, h, w * 2, height / h)
  }
  if (options.navigation || circular) {
    // Encode the actual bounded range, not the original thick menu slab.
    // This also bounds intermediate SVG offset buffers and improves precision.
    let maximum = 0
    for (const ray of rays) maximum = Math.max(maximum, Math.abs(ray))
    reach = Math.max(1, Math.ceil(maximum) + 1)
  }
  for (let n = 0; n < w * h; n++) {
    const i = n * 4,
      sx = rays[n * 2],
      sy = rays[n * 2 + 1]
    pixels[i] = 128 + (127 * sx) / reach
    pixels[i + 1] = 128 + (127 * sy) / reach
    pixels[i + 2] = hasFocus ? focus[n] : 128
    pixels[i + 3] = 255
  }
  return { width: w, height: h, pixels, scale: reach * 2 }
}
