import type { BufferTarget, Device } from "../../renderer/device";
import type { OpticalFramePlan } from "../../renderer/frame-plan";
import type { LayerPixelCache } from "./layer-cache";
type TileKey = {
    id: string;
    signature: string;
    area: [number, number, number, number];
};
export declare class BackdropBlurCache {
    private readonly tiles;
    private generation;
    private source;
    private hits;
    private misses;
    private evictions;
    private bytes;
    get stats(): {
        entries: number;
        hits: number;
        misses: number;
        evictions: number;
        bytes: number;
    };
    get latestTile(): {
        key: string;
        width: number;
        height: number;
        getFramebuffer: () => WebGLFramebuffer | undefined;
    } | undefined;
    plan(device: Device, frame: OpticalFramePlan, source: number, layers: LayerPixelCache): (TileKey | undefined)[] | undefined;
    restore(device: Device, key: TileKey, target: BufferTarget): boolean;
    capture(device: Device, key: TileKey, source: BufferTarget): void;
    private remove;
    clear(device: Device): void;
}
export {};
