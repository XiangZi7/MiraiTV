import type { BufferTarget, Device } from "./device.js";
import type { FrameGrid } from "./frame-plan.js";

/** Publish a complete set or release everything this allocation acquired. */
export function allocateTargets<T>(
  device: Device,
  build: (target: (width: number, height: number) => BufferTarget) => T,
): T {
  const pending: BufferTarget[] = [];
  try {
    return build((width, height) => {
      const target = device.target(width, height);
      pending.push(target);
      return target;
    });
  } catch (error) {
    pending.forEach((target) => device.release(target));
    throw error;
  }
}

export function createWindowTargets(device: Device, grid: FrameGrid, opaque: boolean) {
  const { targetWidth, targetHeight, blurWidth, blurHeight } = grid;
  return allocateTargets(device, (target) => ({
    scene: target(targetWidth, targetHeight),
    scratch: target(targetWidth, targetHeight),
    horizontal: target(blurWidth, blurHeight),
    vertical: target(blurWidth, blurHeight),
    backdrop: opaque ? undefined : target(targetWidth, targetHeight),
  }));
}
