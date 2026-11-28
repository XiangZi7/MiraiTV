import { createNavigationLayers } from '../context/navigation-layers.js'
import { createDisplacementField } from '../../../../packages/stillframe-glass/dist/index.js'
import { createNavigationField } from '../shapes/navigation-optics.js'
import { applyNativeField, createSvgNode } from './methods-native-filters.js'
import { createFieldEncoder } from './field-encoder.js'
import { createFieldCache } from './field-cache.js'

const sessions = new WeakMap()
const selector =
  '.glass-surface.glass-refract, .glass-indicator.is-ready, .glass-surface.glass-popover'
const NS = 'http://www.w3.org/2000/svg'
let sequence = 0
export function supportsNativeBackdrop(win) {
  return (
    !!win.CSS?.supports('backdrop-filter', 'url(#stillframe-test)') &&
    /Chrome|Chromium|Edg\//.test(win.navigator.userAgent)
  )
}
export function watchNativeGlass(root) {
  let session = sessions.get(root)
  if (!session) {
    session = { users: 0, dispose: createNative(root) }
    sessions.set(root, session)
  }
  session.users++
  let stopped = false
  return {
    stop() {
      if (stopped) return
      stopped = true
      if (--session.users === 0) {
        session.dispose()
        sessions.delete(root)
      }
    },
  }
}
function createNative(root) {
  const doc = root.ownerDocument,
    win = doc.defaultView
  const layers = createNavigationLayers(root)
  const encoder = createFieldEncoder(doc)
  const preference = win.matchMedia('(prefers-reduced-transparency: reduce)')
  const host = doc.createElementNS(NS, 'svg'),
    defs = doc.createElementNS(NS, 'defs')
  host.setAttribute('width', '0')
  host.setAttribute('height', '0')
  host.setAttribute('aria-hidden', 'true')
  host.setAttribute('data-stillframe-native-root', '')
  host.style.cssText = 'position:fixed;pointer-events:none;overflow:hidden'
  host.append(defs)
  doc.body.append(host)
  const surfaces = new Map(),
    maps = createFieldCache(),
    observed = new Set()
  let frame = 0,
    stopped = false
  function releaseFields() {
    maps.clear()
    encoder.dispose()
  }
  function clear(element) {
    const item = surfaces.get(element)
    item?.filter.remove()
    layers.detach(element)
    surfaces.delete(element)
    sizes.unobserve(element)
    observed.delete(element)
    element.removeAttribute('data-stillframe-native')
    element.removeAttribute('data-stillframe-ready')
    element.style.removeProperty('--stillframe-native-filter')
    element.style.removeProperty('--stillframe-text-filter')
  }
  async function update(element) {
    if (
      stopped ||
      !observed.has(element) ||
      !element.isConnected ||
      !element.matches(selector)
    )
      return
    const rect = element.getBoundingClientRect()
    if (rect.width < 1 || rect.height < 1 || preference.matches) return
    const style = win.getComputedStyle(element)
    const radius = Math.min(
      parseFloat(style.borderTopLeftRadius) || 0,
      rect.width / 2,
      rect.height / 2
    )
    const selection = element.classList.contains('glass-indicator'),
      popover = element.classList.contains('glass-popover')
    const separated = element.matches(
      '.header-shell,.mobile-dock,[data-stillframe-navigation]'
    )
    const circular =
      separated || element.classList.contains('player-glass-optics')
    const rimHeight =
      circular && !separated ? Math.min(rect.height, 76) : rect.height
    const width = Math.round(rect.width * 2) / 2,
      height = Math.round(rect.height * 2) / 2
    const key = [
      width,
      height,
      radius,
      selection,
      popover,
      separated,
      circular,
    ].join(':')
    let item = surfaces.get(element)
    if (item?.request?.key === key) return
    if (!item) {
      const filter = createSvgNode(doc, 'filter', {
        id: `stillframe-live-${++sequence}`,
        filterUnits: 'userSpaceOnUse',
        primitiveUnits: 'userSpaceOnUse',
        x: 0,
        y: 0,
        'color-interpolation-filters': 'linearRGB',
      })
      defs.append(filter)
      item = { filter }
      surfaces.set(element, item)
    }
    let field = maps.get(key)
    if (!field) {
      const opticalOptions = {
        radius,
        preventFold: true,
        navigation: !selection && !popover,
        edgeDepth: circular ? rimHeight * 0.375 : height / 3,
        relief: Math.min(12, height / 4),
        thickness: circular ? rimHeight * 0.375 : selection ? 9 : 20,
        rimLens: circular ? 1 : 0,
        depthEffect: false,
        bend: circular ? rimHeight * 0.375 : 0,
      }
      const value = separated
        ? createNavigationField(width, height, radius)
        : createDisplacementField(width, height, opticalOptions)
      // Alpha is numeric and bypasses monitor/image color-profile conversion.
      const x = encoder.encode(value, 0),
        y = encoder.encode(value, 1)
      const decode = href => {
        const image = new win.Image()
        image.src = href
        return image.decode()
      }
      const focus = separated ? encoder.encode(value, 2) : null
      field = {
        x,
        y,
        scale: value.scale,
        blur: selection ? 0 : separated ? 8 : 12,
        focus,
        rimBlur: separated ? 1.2 : 0,
        ready: Promise.all([
          decode(x),
          decode(y),
          ...(focus ? [decode(focus)] : []),
        ]),
      }
      maps.set(key, field, value.width, value.height)
    }
    // A resize can return to the same key with an older decode still pending.
    const request = { key }
    item.request = request
    try {
      await field.ready
    } catch {
      maps.deleteIfSame(key, field)
      if (item.request === request) item.request = null
      return
    }
    if (
      stopped ||
      preference.matches ||
      !observed.has(element) ||
      !element.isConnected ||
      !element.matches(selector) ||
      surfaces.get(element) !== item ||
      item.request !== request
    )
      return
    applyNativeField(item.filter, field, width, height)
    if (separated) layers.attach(element)
    const { filter } = item
    element.style.setProperty(
      '--stillframe-native-filter',
      `url(#${filter.id})`
    )
    element.setAttribute('data-stillframe-native', '')
    element.setAttribute('data-stillframe-ready', '')
  }
  function scan() {
    frame = 0
    if (stopped) return
    const wanted = new Set(
      preference.matches
        ? []
        : Array.from(root.querySelectorAll(selector)).filter(
            e => !e.closest('[data-stillframe-mirror]')
          )
    )
    if (!preference.matches && root.matches(selector)) wanted.add(root)
    for (const element of observed)
      if (!wanted.has(element) || !element.isConnected) clear(element)
    for (const element of wanted) {
      // Observe even initially empty/hidden surfaces. Content can give them a
      // size without adding another element or changing a selector class.
      if (!observed.has(element)) {
        observed.add(element)
        sizes.observe(element)
      }
      update(element)
    }
    if (!observed.size) releaseFields()
  }
  function schedule() {
    if (!frame && !stopped) frame = win.requestAnimationFrame(scan)
  }
  const sizes = new win.ResizeObserver(entries => {
    for (const { target } of entries) update(target)
  })
  function containsObserved(node) {
    if (observed.has(node)) return true
    if (!node.childElementCount) return false
    for (const element of observed) if (node.contains(element)) return true
    return false
  }
  const mutations = new win.MutationObserver(records => {
    // Text, carousel classes and canvas readiness don't change the set of
    // lenses. Their geometry is already covered by ResizeObserver. Avoid a
    // page-wide selector/layout/style pass for every unrelated DOM update.
    const containsSurface = node =>
      node.nodeType === 1 &&
      !node.closest('[data-stillframe-mirror]') &&
      (node.matches(selector) ||
        Array.from(node.querySelectorAll(selector)).some(
          element => !element.closest('[data-stillframe-mirror]')
        ))
    for (const record of records) {
      if (host.contains(record.target)) continue
      // A removed lens may already be inside a mirror when records arrive.
      for (const node of record.removedNodes)
        if (containsObserved(node)) {
          schedule()
          return
        }
      if (record.target.closest?.('[data-stillframe-mirror]')) continue
      const relevant =
        record.type === 'attributes'
          ? observed.has(record.target) || containsSurface(record.target)
          : Array.from(record.addedNodes).some(containsSurface)
      if (relevant) {
        schedule()
        break
      }
    }
  })
  mutations.observe(root, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['class', 'hidden', 'inert', 'aria-hidden'],
  })
  preference.addEventListener('change', schedule)
  win.addEventListener('resize', schedule, { passive: true })
  scan()
  return () => {
    stopped = true
    win.cancelAnimationFrame(frame)
    mutations.disconnect()
    sizes.disconnect()
    preference.removeEventListener('change', schedule)
    win.removeEventListener('resize', schedule)
    for (const e of observed) clear(e)
    host.remove()
    releaseFields()
    layers.stop()
  }
}
