import { contourRadius } from "./contour.js";
import type { BufferTarget, Device } from "../../renderer/device.js";
import type { Layer } from "../../renderer/optical-types.js";
import type { InspectedTextureTile } from "../inspector/types.js";

const transparent = new Float32Array(4);

function needsMask(layer: Layer) {
  if (layer.outerShadow || layer.rotation) return false;
  return layer.cornerProfile === "continuous" ||
    ((layer.strokeWidth ?? 0) > 0 && (layer.strokeColor?.[3] ?? 0) > 0) ||
    (layer.insetShadowColor?.[3] ?? 0) > 0;
}

function tileGeometry(layer: Layer, dpr: number) {
  const b = layer.bounds;
  const x = b.x * dpr, y = b.y * dpr;
  const phaseX = x - Math.floor(x), phaseY = y - Math.floor(y);
  const width = Math.ceil(phaseX + b.width * dpr), height = Math.ceil(phaseY + b.height * dpr);
  const key = [
    dpr, b.width, b.height, phaseX, phaseY, contourRadius(layer), layer.cornerProfile ?? "circular",
    layer.strokeWidth ?? 0, layer.insetShadowBlur ?? 0, layer.insetShadowSpread ?? 0,
    layer.insetShadowOffset?.[0] ?? 0, layer.insetShadowOffset?.[1] ?? 0,
  ].join("/");
  return { key, phaseX, phaseY, width, height };
}

function setField(device: Device, program: WebGLProgram, layer: Layer, dpr: number, x: number, y: number) {
  const gl = device.gl;
  const u = (name: string) => device.uniform(program, name);
  const [offsetX, offsetY] = layer.insetShadowOffset ?? [0, 0];
  gl.uniform4f(u("uBounds"), x, y, layer.bounds.width, layer.bounds.height);
  gl.uniform1f(u("uDpr"), dpr);
  gl.uniform1f(u("uRadius"), contourRadius(layer));
  const angle = layer.rotation ?? 0;
  gl.uniform2f(u("uShapeRotation"), Math.cos(angle), Math.sin(angle));
  gl.uniform1f(u("uContinuous"), Number(layer.cornerProfile === "continuous"));
  gl.uniform1f(u("uStrokeWidth"), Math.max(0, layer.strokeWidth ?? 0));
  gl.uniform1f(u("uShadowBlur"), Math.max(0, layer.insetShadowBlur ?? 0));
  gl.uniform1f(u("uShadowSpread"), layer.insetShadowSpread ?? 0);
  gl.uniform4f(u("uShadowOffset"), offsetX, offsetY, 0, 0);
}

export function bindContour(device: Device, program: WebGLProgram, layer: Layer, dpr: number, tile?: BufferTarget) {
  const gl = device.gl;
  const u = (name: string) => device.uniform(program, name);
  const { x, y } = layer.bounds;
  setField(device, program, layer, dpr, x, y);
  gl.uniform4fv(u("uStrokeColor"), layer.strokeColor ?? transparent);
  gl.uniform4fv(u("uInsetShadowColor"), layer.insetShadowColor ?? transparent);
  gl.uniform4f(u("uMaskFrame"), Math.floor(x * dpr), Math.floor(y * dpr), tile?.width ?? 0, tile?.height ?? 0);
  // Unit zero already holds a complete source texture if the analytic fallback is active.
  gl.uniform1i(u("uShapeMask"), tile ? 5 : 0);
  if (tile) {
    gl.activeTexture(gl.TEXTURE0 + 5);
    gl.bindTexture(gl.TEXTURE_2D, tile.texture);
  }
}

/** Each RGBA8 tile contains stroke, shadow, a narrow signed-distance band, and silhouette coverage. Their colors,
 * scene contents, integer position and scene clipping can change without repainting. */
export class ShapeMaskCache {
  private readonly tiles = new Map<string, BufferTarget>();
  private hits = 0;
  private misses = 0;
  private evictions = 0;
  private bypasses = 0;
  private bytes = 0;

  constructor(private maxEntries = 32, private maxBytes = 8 * 1024 * 1024) {}

  get stats() {
    return { hits: this.hits, misses: this.misses, evictions: this.evictions, bypasses: this.bypasses,
      entries: this.tiles.size, bytes: this.bytes };
  }

  get inspectionTiles(): InspectedTextureTile[] {
    return Array.from(this.tiles, ([key, { width, height }]) => ({
      key,
      width,
      height,
      getFramebuffer: () => this.tiles.get(key)?.framebuffer,
    }));
  }

  peek(layer: Layer, dpr: number) {
    if (needsMask(layer)) return this.tiles.get(tileGeometry(layer, dpr).key);
  }

  prepare(device: Device, program: WebGLProgram, source: WebGLTexture, layer: Layer, dpr: number, textureLimit: number) {
    if (!needsMask(layer)) return;
    const { key, width, height, phaseX, phaseY } = tileGeometry(layer, dpr);
    const existing = this.tiles.get(key);
    if (existing) {
      this.hits++;
      this.tiles.delete(key);
      this.tiles.set(key, existing);
      return existing;
    }
    const bytes = width * height * 4;
    if (this.maxEntries <= 0 || bytes > this.maxBytes || width > textureLimit || height > textureLimit ||
        !(width > 0 && height > 0)) {
      this.bypasses++;
      return;
    }
    this.misses++;
    while (this.tiles.size >= this.maxEntries || this.bytes + bytes > this.maxBytes) {
      const oldest = this.tiles.entries().next().value!;
      this.tiles.delete(oldest[0]);
      const tile = oldest[1];
      device.release(tile);
      this.bytes -= tile.width * tile.height * 4;
      this.evictions++;
    }
    const tile = device.target(width, height);
    try {
      const gl = device.gl;
      gl.disable(gl.SCISSOR_TEST);
      gl.disable(gl.BLEND);
      device.use(program, tile, source);
      setField(device, program, layer, dpr, phaseX / dpr, phaseY / dpr);
      device.draw();
    } catch (error) {
      device.release(tile);
      throw error;
    }
    this.tiles.set(key, tile);
    this.bytes += bytes;
    return tile;
  }

  clear(device: Device) {
    for (const tile of this.tiles.values()) device.release(tile);
    this.tiles.clear();
    this.bytes = 0;
  }
}
