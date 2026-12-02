import type { Rect } from "../../shapes/rect.js";
import { layer, type Color } from "../../renderer/optical-types.js";

export type BlurDirection = "up" | "down" | "left" | "right";
export type BlurAlgorithm = "gaussian" | "kawase";
export type BlurQuality = "auto" | "fast";

export const blurAxes: Record<BlurDirection, readonly [number, number]> = {
  up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0],
};

/** Four equally weighted diagonal samples per iteration. The variances add per axis. */
export function kawaseOffsets(sigma: number, quality: BlurQuality = "auto") {
  if (!Number.isFinite(sigma) || sigma <= 0) throw new RangeError("Expected positive blur radius");
  const count = quality === "fast" ? 2 : Math.min(6, Math.max(2, Math.ceil(sigma / 4)));
  const weights = Array.from({ length: count }, (_, i) => i + 0.5);
  const normalization = sigma / Math.hypot(...weights);
  return weights.map((weight) => weight * normalization);
}

export const kawase = `precision highp float;
uniform sampler2D uSource;
uniform vec2 uStep;
uniform vec2 uResolution;
void main() {
  vec2 uv = gl_FragCoord.xy / uResolution;
  vec2 diagonal = vec2(uStep.x, -uStep.y);
  gl_FragColor = 0.25 * (texture2D(uSource, uv + uStep) + texture2D(uSource, uv - uStep)
                       + texture2D(uSource, uv + diagonal) + texture2D(uSource, uv - diagonal));
}`;

/** A compositable backdrop filter. Place before glass controls to sample just their background. */
export function progressiveBlurLayer(bounds: Rect, options: {
  direction: BlurDirection;
  blur: number;
  blurAlgorithm?: BlurAlgorithm;
  cornerRadius?: number;
  tint?: Color;
}) {
  return layer(bounds, {
    progressiveBlur: options.direction,
    blurAlgorithm: options.blurAlgorithm ?? "gaussian",
    blur: options.blur,
    radius: options.cornerRadius ?? 0,
    tint: options.tint ?? [0, 0, 0, 0],
    clarity: 0, bend: 0, thickness: 0, dispersion: 0, reflection: 0,
  });
}
