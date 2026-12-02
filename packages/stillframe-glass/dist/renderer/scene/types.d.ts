import type { GlassElement } from "../../context/types";
import type { Rect } from "../../shapes/geometry";
import type { ForegroundFrame, NavigationFrame } from "../frame-types";
export type { ForegroundFrame, NavigationFrame, PreparedOpticalFrame, OpticalRenderPort } from "../frame-types";
export type GlassInvalidation = "geometry" | "material" | "foreground" | "backdrop" | "interaction" | "animation";
export type GlassSceneUpdate = Record<GlassInvalidation, boolean>;
export type GlassViewport = {
    width: number;
    height: number;
    pixelRatio: number;
};
export type ForegroundPort = {
    release?(): void;
    render(elements: readonly GlassElement[], viewport: GlassViewport): ForegroundFrame;
    dispose(): void;
};
export type BackdropPort = {
    release?(): void;
    source: TexImageSource;
    navigation?: NavigationFrame;
    resize(viewport: GlassViewport, refresh?: boolean | "dynamic"): boolean;
    setSamplingRegions?(regions: readonly Rect[] | undefined, needsNavigation?: boolean): void;
    /** 固定尺寸内容变化时，仅修补已有静态背景中的对应区域。 */
    invalidateElement?(element: HTMLElement): void;
    dispose?(): void;
};
