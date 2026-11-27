export { curvedLensProfile as navigationCurvature } from "../renderer/shaders/refraction";
export declare const NAVIGATION_FOREGROUND_BLUR = 2.2;
export declare const NAVIGATION_GLASS_TINT: [number, number, number, number];
export declare function navigationTrackLayer(bounds: {
    x: number;
    y: number;
    width: number;
    height: number;
}, legibility: number, bodyReflection: number): import("..").Layer;
export declare function navigationSelectionLayer(bounds: {
    x: number;
    y: number;
    width: number;
    height: number;
}, selectionTone: number): import("..").Layer;
