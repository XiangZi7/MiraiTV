/** Intersect CSS pixel bounds with the current viewport. */
export function visibleBounds(rect, width, height) {
  const x = Math.max(0, rect.x),
    y = Math.max(0, rect.y)
  const right = Math.min(width, rect.x + rect.width)
  const bottom = Math.min(height, rect.y + rect.height)
  return right > x && bottom > y
    ? { x, y, width: right - x, height: bottom - y }
    : null
}

/** A cached document-space screenshot can be reused during window scrolling. */
export function snapshotRegion(snapshot, scrollX, scrollY, width, height) {
  const x = scrollX - snapshot.x,
    y = scrollY - snapshot.y
  return x >= 0 &&
    y >= 0 &&
    x + width <= snapshot.width &&
    y + height <= snapshot.height
    ? { x, y, width, height }
    : null
}

/** Overlap is normal while page controls pass under fixed navigation.
 * Keep those surfaces in the optical scene; overlap must not change material mode. */
export function opticalCandidates(entries) {
  return entries
}

/** Cache document-space pixels so a normal page scroll does not disable optics.
 * Keep at most eight million source pixels, including on ultrawide viewports. */
export function captureBounds(
  width,
  viewportHeight,
  documentHeight,
  scrollX,
  scrollY
) {
  const scale = Math.min(
    1,
    1920 / width,
    Math.sqrt(8_000_000 / (width * viewportHeight))
  )
  const maxHeight = Math.floor(8_000_000 / (width * scale * scale))
  const height = Math.max(viewportHeight, Math.min(documentHeight, maxHeight))
  const padding = Math.max(0, (height - viewportHeight) / 2)
  const y = Math.max(0, Math.min(scrollY - padding, documentHeight - height))
  return { x: scrollX, y, width, height, scale }
}

/** Crop GPU work to the union of visible focal surfaces plus optical ray reach. */
export function opticalRenderBounds(rects, width, height, padding = 256) {
  const x = Math.max(0, Math.floor(Math.min(...rects.map(r => r.x)) - padding))
  const y = Math.max(0, Math.floor(Math.min(...rects.map(r => r.y)) - padding))
  const right = Math.min(
    width,
    Math.ceil(Math.max(...rects.map(r => r.x + r.width)) + padding)
  )
  const bottom = Math.min(
    height,
    Math.ceil(Math.max(...rects.map(r => r.y + r.height)) + padding)
  )
  return { x, y, width: right - x, height: bottom - y }
}
