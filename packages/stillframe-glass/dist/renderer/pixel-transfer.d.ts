import type { BufferTarget } from "./device.js";
export declare function copyTargetRegion(gl: WebGLRenderingContext, source: BufferTarget, destination: BufferTarget, [x, y, width, height]: readonly [number, number, number, number], destinationX?: number, destinationY?: number): void;
export declare function withImageUnpack(gl: WebGLRenderingContext, upload: () => void): void;
export declare function uploadImageTexture(gl: WebGLRenderingContext, unit: number, texture: WebGLTexture, source: TexImageSource): void;
