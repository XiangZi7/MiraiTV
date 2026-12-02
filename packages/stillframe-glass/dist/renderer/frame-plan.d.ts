import type { Layer } from "./optical-types.js";
export declare function frameGrid(width: number, height: number, pixelRatio: number, limit: number): {
    width: number;
    height: number;
    dpr: number;
    targetWidth: number;
    targetHeight: number;
    blurWidth: number;
    blurHeight: number;
};
export type FrameGrid = ReturnType<typeof frameGrid>;
/** All footprints are in CSS pixels. Kernel offsets are in physical blur texels. */
export declare function planLayerSampling(layer: Layer, grid: FrameGrid): {
    read: import("../index.js").Rect | null;
    blur?: undefined;
    focus?: undefined;
} | {
    read: import("../index.js").Rect | null;
    blur: {
        offsets: number[] | undefined;
        kernel: {
            passes: number;
            sigmaX: number;
            sigmaY: number;
        } | undefined;
        passes: number;
        region: import("../index.js").Rect | null;
    };
    focus: {
        region: import("../index.js").Rect | null;
        sigmaX: number;
        sigmaY: number;
    } | undefined;
};
export declare function planOpticalFrame(grid: FrameGrid, layers: readonly Layer[], opaque: boolean, fullFrame: boolean): {
    grid: {
        width: number;
        height: number;
        dpr: number;
        targetWidth: number;
        targetHeight: number;
        blurWidth: number;
        blurHeight: number;
    };
    viewport: {
        x: number;
        y: number;
        width: number;
        height: number;
    };
    passes: ({
        read: import("../index.js").Rect | null;
        blur?: undefined;
        focus?: undefined;
        layer: Layer;
        output: import("../index.js").Rect;
        usesNavigation: boolean;
    } | {
        read: import("../index.js").Rect | null;
        blur: {
            offsets: number[] | undefined;
            kernel: {
                passes: number;
                sigmaX: number;
                sigmaY: number;
            } | undefined;
            passes: number;
            region: import("../index.js").Rect | null;
        };
        focus: {
            region: import("../index.js").Rect | null;
            sigmaX: number;
            sigmaY: number;
        } | undefined;
        layer: Layer;
        output: import("../index.js").Rect;
        usesNavigation: boolean;
    })[];
    outputs: import("../index.js").Rect[];
    samplingRegions: import("../index.js").Rect[] | undefined;
    needsNavigation: boolean;
    fullFrame: boolean;
};
export type OpticalFramePlan = ReturnType<typeof planOpticalFrame>;
