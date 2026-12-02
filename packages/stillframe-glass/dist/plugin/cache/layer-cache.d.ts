import type { Device, BufferTarget } from "../../renderer/device.js";
import type { OpticalFramePlan } from "../../renderer/frame-plan.js";
import { scissorRect } from "../../shapes/rect.js";
import type { InspectedResultTile } from "../inspector/types.js";
type Pixels = ReturnType<typeof scissorRect>;
type Ticket = {
    id: string;
    revision: number;
    area: Pixels;
    capture: boolean;
    reason?: string;
};
/** The saved RGBA rectangle includes the background outside the optical silhouette.
 * Its dependencies therefore cover the full read footprint and every earlier writer
 * reaching that footprint. Revision tokens preserve transitive dependencies without
 * retaining a tree of previous frames. */
export declare class LayerPixelCache {
    private maxBytes;
    private maxEntries;
    private maxTileBytes;
    private tiles;
    private previous;
    private sequence;
    private hits;
    private misses;
    private bypasses;
    private evictions;
    private bytes;
    private reasons;
    constructor(maxBytes?: number, maxEntries?: number, maxTileBytes?: number);
    get stats(): {
        hits: number;
        misses: number;
        bypasses: number;
        evictions: number;
        entries: number;
        bytes: number;
        reasons: {
            [x: string]: number;
        };
    };
    get inspectionTiles(): InspectedResultTile[];
    /** Reuse a filter input only after overlapping writers settle, including their own inputs. */
    backdropDependencies(index: number): string | undefined;
    plan(device: Device, frame: OpticalFramePlan, source: number, navigation: number): (Ticket | undefined)[] | undefined;
    restore(device: Device, ticket: Ticket, destination: BufferTarget): boolean;
    capture(device: Device, ticket: Ticket, source: BufferTarget): void;
    private remove;
    clear(device: Device): void;
}
export {};
