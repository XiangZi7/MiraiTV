import type { Device, BufferTarget } from "../../renderer/device.js";
import type { OpticalFramePlan } from "../../renderer/frame-plan.js";
import { copyTargetRegion } from "../../renderer/pixel-transfer.js";
import { scissorRect } from "../../shapes/rect.js";
import type { InspectedResultTile } from "../inspector/types.js";

type Pixels = ReturnType<typeof scissorRect>;
type Inputs = {
  source: number;
  grid: string;
  navigation: number;
  layer: string;
  dependencies: string;
};
type Previous = { inputs: Inputs; revision: number; id?: string; stableBackdrop: boolean };
type Ticket = { id: string; revision: number; area: Pixels; capture: boolean; reason?: string };

function difference(before: Inputs | undefined, after: Inputs) {
  if (!before) return "cold";
  for (const key of ["grid", "source", "navigation", "layer", "dependencies"] as const)
    if (before[key] !== after[key]) return key;
}

function overlaps([x, y, w, h]: Pixels, [a, b, c, d]: Pixels) {
  return x < a + c && a < x + w && y < b + d && b < y + h;
}

/** The saved RGBA rectangle includes the background outside the optical silhouette.
 * Its dependencies therefore cover the full read footprint and every earlier writer
 * reaching that footprint. Revision tokens preserve transitive dependencies without
 * retaining a tree of previous frames. */
export class LayerPixelCache {
  private tiles = new Map<string, { tile: BufferTarget; revision: number }>();
  private previous: Previous[] = [];
  private sequence = 0;
  private hits = 0;
  private misses = 0;
  private bypasses = 0;
  private evictions = 0;
  private bytes = 0;
  private reasons: Record<string, number> = {};

  constructor(private maxBytes = 4 * 1024 * 1024, private maxEntries = 24,
    private maxTileBytes = 1024 * 1024) {}

  get stats() {
    return { hits: this.hits, misses: this.misses, bypasses: this.bypasses, evictions: this.evictions,
      entries: this.tiles.size, bytes: this.bytes, reasons: { ...this.reasons } };
  }

  get inspectionTiles(): InspectedResultTile[] {
    const revisions = new Map(this.previous.map(({ id, revision }) => [id, revision]));
    return Array.from(this.tiles, ([id, { tile, revision }]) => ({
      id, width: tile.width, height: tile.height, current: revisions.get(id) === revision,
    }));
  }

  /** Reuse a filter input only after overlapping writers settle, including their own inputs. */
  backdropDependencies(index: number) {
    const pass = this.previous[index];
    return pass?.stableBackdrop ? pass.inputs.dependencies : undefined;
  }

  plan(device: Device, frame: OpticalFramePlan, source: number, navigation: number) {
    const { passes, grid } = frame;
    const ids = new Set(passes.map(({ layer }) => layer.cacheId).filter(Boolean));
    if (frame.fullFrame || !ids.size) {
      this.clear(device);
      return;
    }
    for (const id of this.tiles.keys()) if (!ids.has(id)) this.remove(device, id);
    const dimensions = JSON.stringify(grid);
    const physical = (rect: typeof frame.viewport) => scissorRect(rect, grid.width, grid.height, grid.dpr);
    const outputs = passes.map(({ output }) => physical(output));
    const current: Previous[] = [];
    const tickets = passes.map((pass, index): Ticket | undefined => {
      const read = physical(pass.read ?? frame.viewport);
      const dependencies: number[] = [];
      for (let i = 0; i < index; i++) {
        if (overlaps(outputs[i], read)) dependencies.push(current[i].revision);
      }
      const inputs = { source, grid: dimensions, navigation: pass.usesNavigation ? navigation : 0,
        layer: JSON.stringify(pass.layer), dependencies: dependencies.join(",") };
      const before = this.previous[index];
      const reason = difference(before?.inputs, inputs);
      const revision = reason ? ++this.sequence : before.revision;
      const id = pass.layer.cacheId;
      const stableBackdrop = !dependencies.length || before?.inputs.dependencies === inputs.dependencies;
      current.push({ inputs, revision, id, stableBackdrop });
      if (!id) return;
      const area = outputs[index], bytes = area[2] * area[3] * 4;
      if (!bytes || !this.maxEntries || bytes > Math.min(this.maxTileBytes, this.maxBytes)) {
        this.bypasses++;
        this.remove(device, id);
        return;
      }
      // Capture immediately on mount. During motion or video, wait for two
      // identical submissions before spending bandwidth on another capture.
      return { id, revision, area, capture: !reason || before?.id !== id, reason };
    });
    this.previous = current;
    return tickets;
  }

  restore(device: Device, ticket: Ticket, destination: BufferTarget) {
    const cached = this.tiles.get(ticket.id);
    if (cached?.revision === ticket.revision) {
      const [x, y, w, h] = ticket.area;
      copyTargetRegion(device.gl, cached.tile, destination, [0, 0, w, h], x, y);
      this.tiles.delete(ticket.id);
      this.tiles.set(ticket.id, cached);
      this.hits++;
      return true;
    }
    const reason = ticket.reason ?? "uncached";
    this.reasons[reason] = (this.reasons[reason] ?? 0) + 1;
    this.misses++;
    return false;
  }

  capture(device: Device, ticket: Ticket, source: BufferTarget) {
    if (!ticket.capture) return;
    const [, , w, h] = ticket.area, bytes = w * h * 4;
    let entry = this.tiles.get(ticket.id);
    if (entry && (entry.tile.width !== w || entry.tile.height !== h)) {
      this.remove(device, ticket.id);
      entry = undefined;
    }
    if (!entry) {
      while (this.tiles.size >= this.maxEntries || this.bytes + bytes > this.maxBytes) {
        this.remove(device, this.tiles.keys().next().value!);
        this.evictions++;
      }
      // Tile memory is optional. A device that can still draw the live scene
      // can decline this allocation without losing the rendered frame.
      try {
        entry = { tile: device.target(w, h), revision: -1 };
      } catch {
        this.bypasses++;
        return;
      }
      this.tiles.set(ticket.id, entry);
      this.bytes += bytes;
    }
    try {
      copyTargetRegion(device.gl, source, entry.tile, ticket.area);
      entry.revision = ticket.revision;
    } catch (error) {
      this.remove(device, ticket.id);
      throw error;
    }
  }

  private remove(device: Device, id: string) {
    const entry = this.tiles.get(id);
    if (!entry) return;
    this.tiles.delete(id);
    this.bytes -= entry.tile.width * entry.tile.height * 4;
    device.release(entry.tile);
  }

  clear(device: Device) {
    for (const id of this.tiles.keys()) this.remove(device, id);
    this.previous = [];
  }
}
