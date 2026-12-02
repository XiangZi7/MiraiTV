import type { Rect } from "./rect";
export { intersect, scissorRect, type Rect } from "./rect";
import type { GlassMaterialLevel, GlassSurfaceRole } from "../catalog/material";
export type Surface = Rect & {
    clip: Rect;
    radius: number;
    nested: boolean;
    pressure?: number;
    material: GlassMaterialLevel;
    role: GlassSurfaceRole;
    interactive: boolean;
    accent: [number, number, number];
};
