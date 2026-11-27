import type { Color, Layer } from "../renderer/optical-types";

export const CONTROL_REFLECTION = 0.36;

/** 明亮场景中，中性吸收随漫射材质一起减弱。 */
export const controlTint = (absorption: number): Color => [
  0.07,
  0.09,
  0.13,
  0.09 * absorption,
];

/** 导航栏与圆形控件共用光照响应。几何形状可以不同，
 * 但同一背景不能让导航托盘变暗、图标圆盘却变白。 */
export const controlTransmission = {
  tint: [0.07, 0.09, 0.13, 0.09],
  saturation: 1.06,
  legibility: 1,
  reflection: CONTROL_REFLECTION,
  dispersion: 0.016,
  environment: 1,
} satisfies Partial<Layer>;
