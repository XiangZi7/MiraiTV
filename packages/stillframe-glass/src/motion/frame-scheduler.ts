type Task = {
  moving: boolean;
  step: (time: number) => boolean;
  commit: () => void;
};

let pending = new Set<Task>();
let batch = new Set<Task>();
let effects = new Set<() => void>();
let delivering = new Set<() => void>();
let frame: number | null = null;
let flushing = false;

function schedule() {
  if (!flushing && frame === null && (pending.size || effects.size)) {
    frame = requestAnimationFrame(flush);
  }
}

function cancelIdleFrame() {
  if (!pending.size && !effects.size && frame !== null) {
    cancelAnimationFrame(frame);
    frame = null;
  }
}

function flush(time: number) {
  frame = null;
  flushing = true;
  const next = batch;
  batch = pending;
  pending = next;
  let errors: unknown[] | undefined;
  try {
    for (const task of batch) {
      try {
        task.moving = task.step(time);
      } catch (error) {
        batch.delete(task);
        (errors ??= []).push(error);
      }
    }
    for (const task of batch) {
      try {
        task.commit();
        // cancel() removes this generation from batch. An explicit wake()
        // already belongs to pending, even when the old generation fails.
        if (task.moving && batch.has(task)) pending.add(task);
      } catch (error) {
        (errors ??= []).push(error);
      }
    }
    // Publish the committed frame, then any synchronous changes made by its
    // listeners. Further feedback yields to the next frame so listeners cannot
    // monopolize a browser callback.
    for (let round = 0; round < 2 && effects.size; round++) {
      const nextEffects = delivering;
      delivering = effects;
      effects = nextEffects;
      for (const effect of delivering) {
        delivering.delete(effect);
        try {
          effect();
        } catch (error) {
          (errors ??= []).push(error);
        }
      }
    }
  } finally {
    batch.clear();
    flushing = false;
    schedule();
  }
  if (errors?.length === 1) throw errors[0];
  if (errors) throw new AggregateError(errors, "Motion frame failed");
}

/** Share one browser frame across active drivers. Returning false sleeps after commit. */
export function createMotionDriver(step: Task["step"], commit: Task["commit"]) {
  const task = { step, commit, moving: false };
  let disposed = false;
  function cancel() {
    batch.delete(task);
    pending.delete(task);
    cancelIdleFrame();
  }
  function wake() {
    if (disposed) return;
    pending.add(task);
    schedule();
  }
  return {
    wake,
    cancel,
    dispose() {
      disposed = true;
      cancel();
    },
  };
}

/** Lifecycle resets outside animation frames stay synchronous. */
export function notifyAfterMotionCommit(effect: () => void) {
  if (flushing) {
    if (!delivering.has(effect)) effects.add(effect);
  } else {
    // A synchronous publication supersedes a deferred one for this identity.
    if (effects.delete(effect)) cancelIdleFrame();
    effect();
  }
}
