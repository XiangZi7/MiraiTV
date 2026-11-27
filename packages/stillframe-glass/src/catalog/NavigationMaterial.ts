import { layer } from "../renderer/optical-types";
import { controlTint, controlTransmission } from "./control-transmission";
import { curvedLensProfile, glassDispersion } from "../renderer/shaders/refraction";
export { curvedLensProfile as navigationCurvature } from "../renderer/shaders/refraction";

export const NAVIGATION_FOREGROUND_BLUR = 2.2;
// WaifuX TopBarSegmentedControl：原生 regular 玻璃 + black.opacity(0.18)。
// 原生材质内部由 WebGL 近似；此处只映射源码明确声明的染色。
export const NAVIGATION_GLASS_TINT: [number, number, number, number] = [0, 0, 0, 0.18];

export function navigationTrackLayer(
  bounds: { x: number; y: number; width: number; height: number },
  legibility: number,
  bodyReflection: number,
) {
  return layer(bounds, {
    ...controlTransmission,
    contextual: 1,
    adaptiveReflection: 1,
    bodyReflection,
    edgeReturn: 0,
    volume: 1,
    // regular 深色玻璃仍透出壁纸的色度，尤其是低亮度的蓝色。
    saturation: 1.42,
    legibility,
    tint: controlTint(legibility),
    glassTint: NAVIGATION_GLASS_TINT,
    blur: 0.9,
    clarity: 0.2,
    edgeHighlight: 0,
    dispersion: glassDispersion,
    ...curvedLensProfile(bounds.height),
  });
}

export function navigationSelectionLayer(
  bounds: { x: number; y: number; width: number; height: number },
  selectionTone: number,
) {
  return layer(bounds, {
    ...curvedLensProfile(bounds.height),
    backdropGap: bounds.height / 8,
    blur: 2,
    clarity: 0.65,
    // regular 主体按参考截图校准为中性灰；公开的黑色染色独立叠加。
    tint: [0.62, 0.62, 0.62, 0.35],
    glassTint: NAVIGATION_GLASS_TINT,
    selection: 1,
    // 选中胶囊使用独立的细渐变轮廓，强度不随背景反射消失。
    edgeHighlight: 1,
    selectionTone,
    saturation: 1.04,
    reflection: 0.08,
    environment: 1,
    dispersion: glassDispersion,
  });
}
