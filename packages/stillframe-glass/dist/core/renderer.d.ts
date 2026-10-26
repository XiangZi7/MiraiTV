import { Device } from './device';
import type { Layer } from './types';
import type { ForegroundFrame, NavigationFrame } from '../renderer/types';
export declare function clearTransparentOutput(gl: WebGLRenderingContext, width: number, height: number): void;
export declare function shouldPrecomposeForeground(opaque: boolean, hasForeground: boolean): boolean;
export type OpticalRendererOptions = {
    /** 仅用于诊断：绕过范围优化，与完整绘制逐像素比较。 */
    fullFrame?: boolean;
};
/** 持有 GPU 资源，不持有定时器、事件处理器或应用状态。 */
export declare class OpticalRenderer {
    readonly canvas: HTMLCanvasElement;
    private opaque;
    private pixelRatio?;
    private options;
    readonly device: Device;
    private programs;
    private source;
    private foregroundTexture;
    private foregroundRevision;
    private targets;
    private focused?;
    private dpr;
    private uploaded;
    private disposed;
    private textureLimit;
    private kernels;
    private navigationTextures?;
    private navigationRevision;
    constructor(canvas: HTMLCanvasElement, opaque?: boolean, pixelRatio?: number | undefined, options?: OpticalRendererOptions);
    private resize;
    private shape;
    /** 中间模糊纹理可能降采样，裁剪必须按实际宽高换算。 */
    private limitPass;
    render(width: number, height: number, input: TexImageSource, layers: Layer[], updateSource?: boolean, foregroundFrame?: ForegroundFrame, navigationFrame?: NavigationFrame): void;
    dispose(): void;
}
