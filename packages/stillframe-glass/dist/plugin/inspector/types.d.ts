import type { Rect } from "../../shapes/rect.js";
/** Counters from a single renderer's cache. Bytes exclude driver allocation overhead. */
export type BlurCacheSnapshot = {
    hits: number;
    misses: number;
    entries: number;
    bytes?: number;
    evictions?: number;
    bypasses?: number;
    reasons?: Readonly<Record<string, number>>;
};
export type InspectedLayer = {
    cacheId?: string;
    bounds: Rect;
    clip?: Rect;
    radius: number;
    rotation?: number;
    cornerProfile?: "continuous" | "circular";
};
export type InspectedTextureTile = {
    key: string;
    width: number;
    height: number;
    /** Resolve against the live cache so a snapshot never reads a deleted target. */
    getFramebuffer(): WebGLFramebuffer | undefined;
};
export type InspectedResultTile = {
    id: string;
    width: number;
    height: number;
    current: boolean;
};
/** One completed optical submission. CPU duration excludes the inspector and GPU completion. */
export type GlassInspectionFrame = {
    startedAt: number;
    cpuMs: number;
    drawCalls: number;
    dpr: number;
    layers: readonly InspectedLayer[];
    blurCache: BlurCacheSnapshot & {
        sigmas?: readonly number[];
    };
    backdropBlurCache?: BlurCacheSnapshot;
    backdropBlurTile?: InspectedTextureTile;
    navigationBlurTile?: InspectedTextureTile;
    resultCache?: BlurCacheSnapshot;
    resultTiles?: readonly InspectedResultTile[];
    shapeCache?: BlurCacheSnapshot;
    shapeTiles?: readonly InspectedTextureTile[];
};
export type GlassInspectionListener = (frame: GlassInspectionFrame) => void;
