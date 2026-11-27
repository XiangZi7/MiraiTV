import type { Surface } from '../shapes/geometry';
export type GlassMaterialLevel = 'subtle' | 'regular' | 'prominent' | 'max';
export type GlassSurfaceRole = 'navigation' | 'navigation-track' | 'selection' | 'topbar' | 'workspace' | 'inspector' | 'control' | 'primary-action' | 'popover' | 'dialog';
export type GlassMaterial = {
    fillOpacity: number;
    tintOpacity: number;
    refractionStrength: number;
    dispersion: number;
    topHighlight: number;
    edgeDarkening: number;
    borderOpacity: number;
    shadowOpacity: number;
    shadowBlur: number;
    hoverSpecular: number;
    grain: number;
};
export declare const MATERIALS: Record<GlassMaterialLevel, GlassMaterial>;
export declare function materialLevelForRole(role: GlassSurfaceRole): GlassMaterialLevel;
export declare function materialForSurface(input: Pick<Surface, 'role'> | {
    role: GlassSurfaceRole;
}): GlassMaterial;
export declare function surfaceRoleForElement(element: Element): GlassSurfaceRole;
