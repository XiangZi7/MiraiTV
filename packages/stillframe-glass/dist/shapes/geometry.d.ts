export type Rect = {
    x: number;
    y: number;
    width: number;
    height: number;
};
import type { GlassMaterialLevel, GlassSurfaceRole } from '../catalog/material';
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
export declare function intersect(a: Rect, b: Rect): Rect | null;
export declare function scissorRect(rect: Rect, width: number, height: number, dpr: number): [number, number, number, number];
