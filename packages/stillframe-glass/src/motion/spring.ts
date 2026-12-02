export type Spring = { value: number; velocity: number };

type SpringModel = Readonly<{
  integration: "four-step" | "analytic";
  stiffness: number;
  decay: number;
  frequency: number;
  maxDt: number;
  positionThreshold: number;
  velocityThreshold: number;
}>;

export const PRESS_SPRING: SpringModel = {
  integration: "four-step",
  stiffness: 340,
  decay: 24 / 2,
  frequency: Math.sqrt(340 - (24 / 2) ** 2),
  maxDt: 1 / 30,
  positionThreshold: 0.0002,
  velocityThreshold: 0.002,
};

const navigationOmega = (2 * Math.PI) / 0.28;
export const NAVIGATION_SPRING: SpringModel = {
  integration: "analytic",
  stiffness: navigationOmega ** 2,
  decay: 0.84 * navigationOmega,
  frequency: navigationOmega * Math.sqrt(1 - 0.84 ** 2),
  maxDt: 0.064,
  positionThreshold: 0.015,
  velocityThreshold: 0.15,
};

/** Reusable transition for one model; all axes share its exp/trig evaluation. */
export function createSpringTransition(model: SpringModel) {
  return { model, dt: -1, xx: 1, xv: 0, vx: 0, vv: 1 };
}

type SpringTransition = ReturnType<typeof createSpringTransition>;

export function prepareSpringStep(transition: SpringTransition, elapsed: number) {
  const { model } = transition;
  const dt = Math.min(model.maxDt, Math.max(0, elapsed));
  if (transition.dt === dt) return;
  transition.dt = dt;
  if (model.integration === "four-step") {
    // Preserve the original press trajectory and settle frame: A^4 combines its
    // four semi-implicit Euler substeps, with x = value - target and h = dt / 4.
    const h = dt / 4;
    const vv = 1 - 2 * model.decay * h;
    const vx = -model.stiffness * h;
    const xx = 1 + h * vx;
    const xv = h * vv;
    const xx2 = xx * xx + xv * vx;
    const xv2 = xv * (xx + vv);
    const vx2 = vx * (xx + vv);
    const vv2 = vv * vv + vx * xv;
    transition.xx = xx2 * xx2 + xv2 * vx2;
    transition.xv = xv2 * (xx2 + vv2);
    transition.vx = vx2 * (xx2 + vv2);
    transition.vv = vv2 * vv2 + vx2 * xv2;
    return;
  }
  // Exact solution of x'' + 2*decay*x' + stiffness*x = 0, x = value - target.
  const decay = Math.exp(-model.decay * dt);
  const cosine = decay * Math.cos(model.frequency * dt);
  const sine = (decay * Math.sin(model.frequency * dt)) / model.frequency;
  transition.xx = cosine + model.decay * sine;
  transition.xv = sine;
  transition.vx = -model.stiffness * sine;
  transition.vv = cosine - model.decay * sine;
}

/** Advance in place without allocating state for each frame/axis. */
export function stepSpring(state: Spring, target: number, transition: SpringTransition) {
  if (transition.dt <= 0 || (state.value === target && state.velocity === 0)) return;
  const offset = state.value - target;
  const value = target + transition.xx * offset + transition.xv * state.velocity;
  const velocity = transition.vx * offset + transition.vv * state.velocity;
  const { model } = transition;
  if (
    Math.abs(value - target) < model.positionThreshold &&
    Math.abs(velocity) < model.velocityThreshold
  ) {
    state.value = target;
    state.velocity = 0;
  } else {
    state.value = value;
    state.velocity = velocity;
  }
}

const pressTransition = createSpringTransition(PRESS_SPRING);

/** Immutable convenience API; animation consumers reuse their own transition/state. */
export function springStep(state: Spring, target: number, elapsed: number): Spring {
  const result = { value: state.value, velocity: state.velocity };
  prepareSpringStep(pressTransition, elapsed);
  stepSpring(result, target, pressTransition);
  return result;
}

export function criticalStep(
  value: number,
  velocity: number,
  target: number,
  dt: number,
  response: number,
  result: Spring = { value: 0, velocity: 0 },
): Spring {
  if (dt === 0) {
    result.value = value;
    result.velocity = velocity;
    return result;
  }
  const offset = value - target;
  const change = (velocity + response * offset) * dt;
  const decay = Math.exp(-response * dt);
  result.value = target + (offset + change) * decay;
  result.velocity = (velocity - response * change) * decay;
  return result;
}
