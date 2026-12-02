import type { Layer } from "../../renderer/optical-types.js";

type Contour = Pick<Layer, "bounds" | "radius" | "cornerProfile" | "rotation">;

export function contourRadius({ bounds, radius }: Contour) {
  return Math.max(0, Math.min(radius, bounds.width / 2, bounds.height / 2));
}

/** Signed CSS-pixel distance used by the optical shader. Negative inside. */
export function signedDistanceToContour(contour: Contour, x: number, y: number): number {
  const { bounds, cornerProfile } = contour;
  const radius = contourRadius(contour);
  if (contour.rotation) {
    const c = Math.cos(contour.rotation), s = Math.sin(contour.rotation);
    const mx = bounds.x + bounds.width / 2, my = bounds.y + bounds.height / 2;
    const dx = x - mx, dy = y - my;
    x = mx + c * dx + s * dy;
    y = my - s * dx + c * dy;
  }
  const qx = Math.abs(x - bounds.x - bounds.width / 2) - bounds.width / 2 + radius;
  const qy = Math.abs(y - bounds.y - bounds.height / 2) - bounds.height / 2 + radius;
  if (cornerProfile !== "continuous" || radius <= 0 || Math.min(qx, qy) <= 0) {
    return Math.hypot(Math.max(0, qx), Math.max(0, qy)) + Math.min(Math.max(qx, qy), 0) - radius;
  }
  // In the major-axis octant the cubic superellipse is (a, a*t),
  // a = r / cbrt(1+t^3). Its outward normal is (1, t^2).
  const major = Math.max(qx, qy), minor = Math.min(qx, qy);
  let lo = 0, hi = 1, fLo = minor, fHi = minor - major;
  for (let i = 0; i < 8; i++) {
    const t = (lo + hi) / 2;
    const a = radius / Math.cbrt(1 + t * t * t);
    const f = minor - major * t * t - a * t * (1 - t);
    if (f > 0) { lo = t; fLo = f; }
    else { hi = t; fHi = f; }
  }
  const t = lo + (hi - lo) * fLo / Math.max(fLo - fHi, 1e-12);
  const a = radius / Math.cbrt(1 + t * t * t);
  return ((major - a) + (minor - a * t) * t * t) / Math.hypot(1, t * t);
}
