import type { GlassInspectionListener } from "../plugin/inspector/types.js";
import { Device } from "./device.js";
import { ShapeMaskCache } from "../plugin/geometry/shape-mask-cache.js";
import { type Layer } from "./optical-types.js";
import { type Rect } from "../shapes/rect.js";
import type { ForegroundFrame, NavigationFrame } from "./frame-types.js";
export declare function clearTransparentOutput(gl: WebGLRenderingContext, width: number, height: number): void;
export declare function shouldPrecomposeForeground(opaque: boolean, hasForeground: boolean): boolean;
export type OpticalRendererOptions = {
    /** 仅用于诊断：绕过范围及局部背景上传优化，与原始完整绘制逐像素比较。 */
    fullFrame?: boolean;
};
/** 持有 GPU 资源，不持有定时器、事件处理器或应用状态。 */
export declare class OpticalRenderer {
    readonly canvas: HTMLCanvasElement;
    private opaque;
    private pixelRatio?;
    private options;
    readonly device: Device;
    readonly maskCache: ShapeMaskCache;
    private readonly backdropBlurCache;
    private readonly resultCache;
    private inspection?;
    setInspector(listener?: GlassInspectionListener): void;
    private reportFrame;
    private programs;
    private readonly surfaceScalars;
    private source;
    private foregroundTexture;
    private foregroundRevision;
    private targets?;
    private focused?;
    private dpr;
    private uploaded;
    private disposed;
    private textureLimit;
    private kernels;
    private navigationTextures;
    private navigationDiffuse?;
    private navigationContent?;
    private navigationEpoch;
    private navigationInputs?;
    private sourceAtlas;
    private sourceRevision;
    constructor(canvas: HTMLCanvasElement, opaque?: boolean, pixelRatio?: number | undefined, options?: OpticalRendererOptions);
    private resize;
    private shape;
    prepareFrame(width: number, height: number, layers: Layer[], pixelRatio?: number | undefined): {
        hasVisibleLayers: boolean;
        needsNavigation: boolean;
        samplingRegions: Rect[] | undefined;
        draw: (input: TexImageSource, updateSource?: boolean, foreground?: ForegroundFrame, navigation?: NavigationFrame) => void;
    };
    samplingRegions(width: number, height: number, layers: Layer[]): Rect[] | undefined;
    private diffuseNavigation;
    render(width: number, height: number, input: TexImageSource, layers: Layer[], updateSource?: boolean, foregroundFrame?: ForegroundFrame, navigationFrame?: NavigationFrame): void;
    private drawFrame;
    clearOutput(): void;
    dispose(): void;
}
