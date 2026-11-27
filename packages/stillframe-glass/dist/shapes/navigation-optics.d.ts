import { navigationBackdropGap } from '../renderer/shaders/refraction';
/** CPU equivalent of the current Stillframe GLSL front/flat-back ray.
 * SVG consumes only plane intersections; WebGL additionally uses reflectance. */
export declare function navigationRay(depth: number, width: number, thickness: number, relief: number, gap: number, index?: number): {
    imageHit: number;
    textHit: number;
    reflectance: number;
};
export { navigationBackdropGap };
