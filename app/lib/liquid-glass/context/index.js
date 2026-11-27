import { supportsNativeBackdrop, watchNativeGlass } from '../renderer/native.js'

export function watchLiquidGlass(root = document.body) {
  if (supportsNativeBackdrop(root.ownerDocument.defaultView))
    return watchNativeGlass(root)
  let watcher,
    stopped = false
  void import('../renderer/runtime.js').then(module => {
    if (!stopped) watcher = module.watchLiquidGlass(root)
  })
  return {
    stop() {
      stopped = true
      watcher?.stop()
    },
  }
}
