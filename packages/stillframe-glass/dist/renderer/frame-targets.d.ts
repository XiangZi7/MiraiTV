import type { BufferTarget, Device } from "./device.js";
import type { FrameGrid } from "./frame-plan.js";
/** Publish a complete set or release everything this allocation acquired. */
export declare function allocateTargets<T>(device: Device, build: (target: (width: number, height: number) => BufferTarget) => T): T;
export declare function createWindowTargets(device: Device, grid: FrameGrid, opaque: boolean): {
    scene: BufferTarget;
    scratch: BufferTarget;
    horizontal: BufferTarget;
    vertical: BufferTarget;
    backdrop: BufferTarget | undefined;
};
