const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

export function sliderGlideTarget(distance: number, elapsedMs: number, width: number) {
  const dt = clamp(elapsedMs / 1000, 1 / 240, 0.08);
  const fractionPerSecond = distance / Math.max(40, width) / dt;
  return clamp(fractionPerSecond / 3.2, -1, 1);
}
