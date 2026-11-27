// Producers that publish frames let mirrors sleep between actual pixel changes.
// Unregistered third-party canvases retain the continuous-copy fallback.
export const CANVAS_FRAME_EVENT = 'stillframe:canvas-frame'
const frames = new WeakMap()

export function notifyCanvasFrame(canvas) {
  frames.set(canvas, (frames.get(canvas) || 0) + 1)
  canvas.dispatchEvent(
    new canvas.ownerDocument.defaultView.Event(CANVAS_FRAME_EVENT, {
      bubbles: true,
    })
  )
}

export function canvasFrameVersion(canvas) {
  return frames.get(canvas)
}
