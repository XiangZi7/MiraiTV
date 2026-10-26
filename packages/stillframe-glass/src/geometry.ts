export type Rect = { x: number; y: number; width: number; height: number }
import type { GlassMaterialLevel, GlassSurfaceRole } from './material'

export type Surface = Rect & {
  clip: Rect
  radius: number
  nested: boolean
  pressure?: number
  material: GlassMaterialLevel
  role: GlassSurfaceRole
  interactive: boolean
  accent: [number, number, number]
}
export function intersect(a: Rect, b: Rect): Rect | null {
  const x = Math.max(a.x, b.x),
    y = Math.max(a.y, b.y)
  const width = Math.min(a.x + a.width, b.x + b.width) - x
  const height = Math.min(a.y + a.height, b.y + b.height) - y
  return width > 0 && height > 0 ? { x, y, width, height } : null
}
export function scissorRect(
  rect: Rect,
  width: number,
  height: number,
  dpr: number
): [number, number, number, number] {
  const left = Math.max(0, Math.floor(rect.x * dpr))
  const right = Math.min(
    Math.round(width * dpr),
    Math.ceil((rect.x + rect.width) * dpr)
  )
  const bottom = Math.max(0, Math.floor((height - rect.y - rect.height) * dpr))
  const top = Math.min(
    Math.round(height * dpr),
    Math.ceil((height - rect.y) * dpr)
  )
  return [left, bottom, Math.max(0, right - left), Math.max(0, top - bottom)]
}
