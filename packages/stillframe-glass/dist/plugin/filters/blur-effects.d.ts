import type { Rect } from "../../shapes/rect.js";
import { type Color } from "../../renderer/optical-types.js";
export type BlurDirection = "up" | "down" | "left" | "right";
export type BlurAlgorithm = "gaussian" | "kawase";
export type BlurQuality = "auto" | "fast";
export declare const blurAxes: Record<BlurDirection, readonly [number, number]>;
/** Four equally weighted diagonal samples per iteration. The variances add per axis. */
export declare function kawaseOffsets(sigma: number, quality?: BlurQuality): number[];
export declare const kawase = "precision highp float;\nuniform sampler2D uSource;\nuniform vec2 uStep;\nuniform vec2 uResolution;\nvoid main() {\n  vec2 uv = gl_FragCoord.xy / uResolution;\n  vec2 diagonal = vec2(uStep.x, -uStep.y);\n  gl_FragColor = 0.25 * (texture2D(uSource, uv + uStep) + texture2D(uSource, uv - uStep)\n                       + texture2D(uSource, uv + diagonal) + texture2D(uSource, uv - diagonal));\n}";
/** A compositable backdrop filter. Place before glass controls to sample just their background. */
export declare function progressiveBlurLayer(bounds: Rect, options: {
    direction: BlurDirection;
    blur: number;
    blurAlgorithm?: BlurAlgorithm;
    cornerRadius?: number;
    tint?: Color;
}): import("../../index.js").Layer;
