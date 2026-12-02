import type { Layer } from "../../renderer/optical-types.js";
export type GlassMaterialPreset = Pick<Layer, "blur" | "clarity" | "bend" | "tint" | "saturation" | "reflection" | "radius" | "insetShadowColor" | "insetShadowBlur" | "insetShadowOffset" | "strokeWidth" | "strokeColor"> & Required<Pick<Layer, "cornerProfile" | "blurAlgorithm">>;
export declare const maxPresetBytes: number;
export declare function parseGlassMaterialPreset(source: string): GlassMaterialPreset;
export declare function serializeGlassMaterialPreset(material: GlassMaterialPreset): string;
