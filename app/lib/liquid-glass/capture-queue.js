/** Serialize expensive captures, coalesce refreshes, never publish stale work. */
export function createCaptureQueue(capture, apply, fail) {
  let revision = 0,
    running = false,
    stopped = false
  async function run() {
    if (running || stopped) return
    running = true
    const version = revision
    try {
      const result = await capture()
      if (!stopped && version === revision) apply(result)
    } catch (error) {
      if (!stopped && version === revision) fail(error)
    } finally {
      running = false
      if (!stopped && version !== revision) void run()
    }
  }
  return {
    refresh() {
      if (stopped) return
      revision++
      return run()
    },
    stop() {
      stopped = true
      revision++
    },
  }
}
