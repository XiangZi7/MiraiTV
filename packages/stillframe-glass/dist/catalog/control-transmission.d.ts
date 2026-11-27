import type { Color } from "../renderer/optical-types";
export declare const CONTROL_REFLECTION = 0.36;
/** 明亮场景中，中性吸收随漫射材质一起减弱。 */
export declare const controlTint: (absorption: number) => Color;
/** 导航栏与圆形控件共用光照响应。几何形状可以不同，
 * 但同一背景不能让导航托盘变暗、图标圆盘却变白。 */
export declare const controlTransmission: {
    tint: [number, number, number, number];
    saturation: number;
    legibility: number;
    reflection: number;
    dispersion: number;
    environment: number;
};
