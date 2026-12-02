import type { Layer } from "../../renderer/optical-types.js";
type Contour = Pick<Layer, "bounds" | "radius" | "cornerProfile" | "rotation">;
export declare function contourRadius({ bounds, radius }: Contour): number;
/** Signed CSS-pixel distance used by the optical shader. Negative inside. */
export declare function signedDistanceToContour(contour: Contour, x: number, y: number): number;
export {};
