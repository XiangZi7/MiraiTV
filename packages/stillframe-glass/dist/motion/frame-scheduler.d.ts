type Task = {
    moving: boolean;
    step: (time: number) => boolean;
    commit: () => void;
};
/** Share one browser frame across active drivers. Returning false sleeps after commit. */
export declare function createMotionDriver(step: Task["step"], commit: Task["commit"]): {
    wake: () => void;
    cancel: () => void;
    dispose(): void;
};
/** Lifecycle resets outside animation frames stay synchronous. */
export declare function notifyAfterMotionCommit(effect: () => void): void;
export {};
