import type { BufferTarget, Device } from "../../renderer/device.js";
import type { Layer } from "../../renderer/optical-types.js";
import type { InspectedTextureTile } from "../inspector/types.js";
export declare function bindContour(device: Device, program: WebGLProgram, layer: Layer, dpr: number, tile?: BufferTarget): void;
/** Each RGBA8 tile contains stroke, shadow, a narrow signed-distance band, and silhouette coverage. Their colors,
 * scene contents, integer position and scene clipping can change without repainting. */
export declare class ShapeMaskCache {
    private maxEntries;
    private maxBytes;
    private readonly tiles;
    private hits;
    private misses;
    private evictions;
    private bypasses;
    private bytes;
    constructor(maxEntries?: number, maxBytes?: number);
    get stats(): {
        hits: number;
        misses: number;
        evictions: number;
        bypasses: number;
        entries: number;
        bytes: number;
    };
    get inspectionTiles(): InspectedTextureTile[];
    peek(layer: Layer, dpr: number): BufferTarget | undefined;
    prepare(device: Device, program: WebGLProgram, source: WebGLTexture, layer: Layer, dpr: number, textureLimit: number): BufferTarget | undefined;
    clear(device: Device): void;
}
