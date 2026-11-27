import { type Layer } from '../renderer/optical-types';
/** Reusable Stillframe optical fields. Quartic/cubic profiles remain available;
 * rimLens selects a shared circular edge field for live navigation layers. */
export declare function createDisplacementField(width: number, height: number, options?: Partial<Layer> & {
    preventFold?: boolean;
    navigation?: boolean | 'text';
    /** Optional radial normal blend; false matches the reference default. */
    depthEffect?: boolean;
}): {
    width: number;
    height: number;
    pixels: Uint8ClampedArray<ArrayBuffer>;
    scale: number;
};
