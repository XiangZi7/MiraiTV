import type { BufferTarget, Device } from "../../renderer/device";
import type { OpticalFramePlan } from "../../renderer/frame-plan";
import { copyTargetRegion } from "../../renderer/pixel-transfer.js";
import { targetScissor } from "../../renderer/render-regions";
import type { LayerPixelCache } from "./layer-cache";

type Tile = { generation: number; signature: string; target: BufferTarget };
type TileKey = { id: string; signature: string; area: [number, number, number, number] };
const maxBytes = 2 * 1024 * 1024;

export class BackdropBlurCache {
  private readonly tiles = new Map<string, Tile>();
  private generation = 0;
  private source = -1;
  private hits = 0;
  private misses = 0;
  private evictions = 0;
  private bytes = 0;

  get stats() {
    return {
      entries: this.tiles.size,
      hits: this.hits,
      misses: this.misses,
      evictions: this.evictions,
      bytes: this.bytes,
    };
  }

  get latestTile() {
    const entry = [...this.tiles].at(-1);
    if (!entry) return;
    const [id, tile] = entry;
    return {
      key: `backdrop:${tile.generation}`,
      width: tile.target.width,
      height: tile.target.height,
      getFramebuffer: () => (this.tiles.get(id) === tile ? tile.target.framebuffer : undefined),
    };
  }

  plan(device: Device, frame: OpticalFramePlan, source: number, layers: LayerPixelCache) {
    const stable = source === this.source;
    this.source = source;
    if (!stable || frame.fullFrame) this.clear(device);
    const active = new Set(
      frame.passes.flatMap(({ layer }) =>
        layer.cacheBackdrop && layer.cacheId ? [layer.cacheId] : [],
      ),
    );
    for (const id of this.tiles.keys()) if (!active.has(id)) this.remove(device, id);
    if (!active.size || !stable || frame.fullFrame) return;
    const { width, height, blurWidth, blurHeight } = frame.grid;
    return frame.passes.map((pass, index): TileKey | undefined => {
      const { layer, blur, read } = pass;
      if (!layer.cacheBackdrop || !layer.cacheId || !blur?.region || !read) return;
      const dependencies = layers.backdropDependencies(index);
      if (dependencies === undefined) return;
      const area = targetScissor(blur.region, width, height, blurWidth, blurHeight);
      const bytes = area[2] * area[3] * 4;
      if (bytes === 0 || bytes > maxBytes) return;
      return {
        id: layer.cacheId,
        signature: JSON.stringify([
          frame.grid,
          dependencies,
          area,
          layer.blur,
          blur.kernel,
          blur.offsets,
          blur.passes,
        ]),
        area,
      };
    });
  }

  restore(device: Device, key: TileKey, target: BufferTarget) {
    const tile = this.tiles.get(key.id);
    if (!tile || tile.signature !== key.signature) {
      this.misses++;
      return false;
    }
    this.tiles.delete(key.id);
    this.tiles.set(key.id, tile);
    const [x, y, width, height] = key.area;
    copyTargetRegion(device.gl, tile.target, target, [0, 0, width, height], x, y);
    this.hits++;
    return true;
  }

  capture(device: Device, key: TileKey, source: BufferTarget) {
    this.remove(device, key.id);
    const [, , width, height] = key.area;
    const bytes = width * height * 4;
    while (this.tiles.size && (this.tiles.size >= 8 || this.bytes + bytes > maxBytes)) {
      this.remove(device, this.tiles.keys().next().value!);
      this.evictions++;
    }
    let target: BufferTarget;
    try {
      target = device.target(width, height);
    } catch {
      return;
    }
    try {
      copyTargetRegion(device.gl, source, target, key.area);
    } catch (error) {
      device.release(target);
      throw error;
    }
    this.tiles.set(key.id, { generation: ++this.generation, signature: key.signature, target });
    this.bytes += bytes;
  }

  private remove(device: Device, id: string) {
    const tile = this.tiles.get(id);
    if (!tile) return;
    this.tiles.delete(id);
    this.bytes -= tile.target.width * tile.target.height * 4;
    device.release(tile.target);
  }

  clear(device: Device) {
    for (const id of this.tiles.keys()) this.remove(device, id);
  }
}
