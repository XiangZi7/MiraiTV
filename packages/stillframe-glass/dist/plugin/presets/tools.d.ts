import { type GlassMaterialPreset } from "./preset.js";
/** Attach local file controls to a material editor and detach them when the editor closes. */
export declare function mountPresetTools(root: HTMLElement, get: () => GlassMaterialPreset, apply: (preset: GlassMaterialPreset) => void): () => void;
