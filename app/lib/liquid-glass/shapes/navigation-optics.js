/** Navigation-only lens. Screen pixels remain the unit throughout.
 * A cubic contour band has a bounded slope, so a moving source never folds
 * back through itself. Images, glyphs and icons use this same field. */
export function createNavigationField(width, height, radius) {
  const w = Math.max(1, Math.ceil(width))
  const h = Math.max(1, Math.ceil(height))
  const round = Math.max(0, Math.min(radius, width / 2, height / 2))
  const band = Math.min(height * 0.3, width * 0.3)
  const amplitude = Math.min(9, band * 0.39)
  const range = Math.max(1, Math.ceil(amplitude) + 1)
  const pixels = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const px = ((x + 0.5) * width) / w - width / 2
      const py = ((y + 0.5) * height) / h - height / 2
      const ax = Math.abs(px) - width / 2 + round
      const ay = Math.abs(py) - height / 2 + round
      const cx = Math.max(ax, 0)
      const cy = Math.max(ay, 0)
      const norm = Math.hypot(cx, cy)
      const depth = round - norm - Math.min(Math.max(ax, ay), 0)
      let dx = 0,
        dy = 0,
        detail = 0
      if (depth >= 0 && depth < band) {
        const t = depth / band
        // Zero slope at both ends of the band, unlike a singular circular rim.
        // The normal displacement changes by at most .585px per pixel of depth.
        const shift = amplitude * (1 - t) ** 2 * (1 + 2 * t)
        const normalX =
          norm > 0 ? (Math.sign(px) * cx) / norm : ax > ay ? Math.sign(px) : 0
        const normalY =
          norm > 0 ? (Math.sign(py) * cy) / norm : ax <= ay ? Math.sign(py) : 0
        // Convergence along the long rim also bends vertical poster borders.
        // It fades into the end caps and vanishes with the contour displacement.
        const convergence = (px / (width / 2)) * normalY ** 2 * 0.55
        dx = -(normalX + convergence) * shift
        dy = -normalY * shift
        // A separate, narrower detail band avoids sharpening the whole lens.
        const u = Math.min(1, depth / (band * 0.82))
        detail = 1 - u * u * (3 - 2 * u)
      }
      const i = (y * w + x) * 4
      pixels[i] = 128 + (127 * dx) / range
      pixels[i + 1] = 128 + (127 * dy) / range
      pixels[i + 2] = Math.round(255 * detail)
      pixels[i + 3] = 255
    }
  }
  return { width: w, height: h, pixels, scale: range * 2 }
}
