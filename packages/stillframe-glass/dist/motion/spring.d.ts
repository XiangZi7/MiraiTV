export type Spring = {
    value: number;
    velocity: number;
};
type SpringModel = Readonly<{
    integration: "four-step" | "analytic";
    stiffness: number;
    decay: number;
    frequency: number;
    maxDt: number;
    positionThreshold: number;
    velocityThreshold: number;
}>;
export declare const PRESS_SPRING: SpringModel;
export declare const NAVIGATION_SPRING: SpringModel;
/** Reusable transition for one model; all axes share its exp/trig evaluation. */
export declare function createSpringTransition(model: SpringModel): {
    model: Readonly<{
        integration: "four-step" | "analytic";
        stiffness: number;
        decay: number;
        frequency: number;
        maxDt: number;
        positionThreshold: number;
        velocityThreshold: number;
    }>;
    dt: number;
    xx: number;
    xv: number;
    vx: number;
    vv: number;
};
type SpringTransition = ReturnType<typeof createSpringTransition>;
export declare function prepareSpringStep(transition: SpringTransition, elapsed: number): void;
/** Advance in place without allocating state for each frame/axis. */
export declare function stepSpring(state: Spring, target: number, transition: SpringTransition): void;
/** Immutable convenience API; animation consumers reuse their own transition/state. */
export declare function springStep(state: Spring, target: number, elapsed: number): Spring;
export declare function criticalStep(value: number, velocity: number, target: number, dt: number, response: number, result?: Spring): Spring;
export {};
