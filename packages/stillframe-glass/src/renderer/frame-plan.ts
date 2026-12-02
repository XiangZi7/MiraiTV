import { rotatedBounds } from "../plugin/geometry/transform.js";
import { outerShadowBounds } from "../plugin/optics/outer-shadow.js";
import { intersect } from "../shapes/rect.js";
import { kawaseOffsets } from "../plugin/filters/blur-effects.js";
import { diffusionPlan } from "./diffusion.js";
import type { Layer } from "./optical-types.js";
import {
  layerOutputRegion,
  layerSamplePadding,
  mergeRenderRegions,
  paddedRegion,
} from "./render-regions.js";

export function frameGrid(width: number, height: number, pixelRatio: number, limit: number) {
  const longest = Math.max(width, height);
  const compact = width * height <= 160_000 && longest <= 960;
  const dpr = Math.min(pixelRatio, compact ? 2 : 1.5, limit / longest);
  const targetWidth = Math.max(1, Math.round(width * dpr));
  const targetHeight = Math.max(1, Math.round(height * dpr));
  const scale = Math.min(1, 960 / longest, limit / longest);
  return {
    width,
    height,
    dpr,
    targetWidth,
    targetHeight,
    blurWidth: compact ? targetWidth : Math.max(1, Math.ceil(width * scale)),
    blurHeight: compact ? targetHeight : Math.max(1, Math.ceil(height * scale)),
  };
}

export type FrameGrid = ReturnType<typeof frameGrid>;

/** All footprints are in CSS pixels. Kernel offsets are in physical blur texels. */
export function planLayerSampling(layer: Layer, grid: FrameGrid) {
  const { width, height, dpr, blurWidth, blurHeight } = grid;
  const bounds = rotatedBounds(layer.bounds, layer.rotation);
  if (layer.outerShadow)
    return { read: paddedRegion(outerShadowBounds(bounds, layer.outerShadow), 2 / dpr, width, height) };
  const expand = (padding: number) => paddedRegion(bounds, padding, width, height);
  const opticalPadding = layerSamplePadding(layer) * (layer.rotation ? Math.SQRT2 : 1);
  const baseRead = opticalPadding + 2 / dpr;
  if (!(layer.blur > 0.01)) return { read: expand(baseRead) };

  const scaleX = blurWidth / width,
    scaleY = blurHeight / height;
  const texel = Math.max(1 / scaleX, 1 / scaleY);
  const dense = blurWidth === grid.targetWidth && blurHeight === grid.targetHeight;
  const sigma = layer.blur * dpr;
  const offsets = layer.blurAlgorithm === "kawase" ? kawaseOffsets(layer.blur, layer.blurQuality) : undefined;
  const kernel =
    !offsets && layer.blurQuality !== "fast" && dense && layer.clarity < 1 && sigma <= 16 ? diffusionPlan(sigma, sigma) : undefined;
  const passes = offsets?.length ?? kernel?.passes ?? 1;
  const support = kernel
    ? Math.max(Math.ceil(3 * kernel.sigmaX) / scaleX, Math.ceil(3 * kernel.sigmaY) / scaleY)
    : 3 * layer.blur;
  // Each pass needs its own valid input outside the output scissor, including interpolation.
  const footprint = offsets ? offsets.reduce((sum, step) => sum + step, 0) : passes * support;
  const margin = footprint + passes * 2 * texel;
  const blur = { offsets, kernel, passes, region: expand(opticalPadding + margin + texel) };
  let filterRead = 2 * margin + 3 * texel;

  let focus;
  if (layer.volume > 0) {
    const focusSigma = 1.2;
    const margin = 3 * focusSigma + 4 * texel;
    focus = {
      region: expand(opticalPadding + margin),
      sigmaX: Math.min(8, focusSigma * scaleX),
      sigmaY: Math.min(8, focusSigma * scaleY),
    };
    // Focus and diffuse both sample the incoming scene. Only serial convolutions add footprints.
    filterRead = Math.max(filterRead, 2 * margin);
  }
  return { read: expand(baseRead + filterRead), blur, focus };
}

export function planOpticalFrame(
  grid: FrameGrid,
  layers: readonly Layer[],
  opaque: boolean,
  fullFrame: boolean,
) {
  const { width, height, dpr } = grid;
  const viewport = { x: 0, y: 0, width, height };
  const passes = layers.flatMap((layer) => {
    if (layer.bounds.width <= 0 || layer.bounds.height <= 0) return [];
    const output = fullFrame
      ? intersect(layer.clip ?? viewport, viewport)
      : layerOutputRegion(layer, width, height, dpr);
    if (!output) return [];
    const usesNavigation = layer.navigationRefraction > 0.5 && layer.backdropGap === undefined;
    return [{ layer, output, usesNavigation, ...planLayerSampling(layer, grid) }];
  });
  const outputs = mergeRenderRegions(passes.map((pass) => pass.output));
  const samplingRegions =
    opaque || fullFrame
      ? undefined
      : mergeRenderRegions(passes.flatMap(({ read }) => (read ? [read] : [])));
  const needsNavigation = passes.some((pass) => pass.usesNavigation);
  return { grid, viewport, passes, outputs, samplingRegions, needsNavigation, fullFrame };
}

export type OpticalFramePlan = ReturnType<typeof planOpticalFrame>;
