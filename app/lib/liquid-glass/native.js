import { createNavigationLayers } from './navigation-layers.js'
import { createDisplacementField } from '../../../packages/stillframe-glass/dist/index.js'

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
    maps = new Map()
  let frame = 0,
    stopped = false
  const node = (name, attrs = {}) => {
    const n = doc.createElementNS(NS, name)
    for (const [key, value] of Object.entries(attrs))
      n.setAttribute(key, String(value))
    return n
  }
  function clear(element) {
    const item = surfaces.get(element)
    item?.filter.remove()
    item?.textFilter?.remove()
    layers.detach(element)
    surfaces.delete(element)
    sizes.unobserve(element)
    element.removeAttribute('data-stillframe-native')
    element.removeAttribute('data-stillframe-ready')
    element.style.removeProperty('--stillframe-native-filter')
    element.style.removeProperty('--stillframe-text-filter')
  }
  async function update(element) {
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
    if (item?.key === key) return
    if (!item) {
      const filter = node('filter', {
        id: `stillframe-live-${++sequence}`,
        filterUnits: 'userSpaceOnUse',
        primitiveUnits: 'userSpaceOnUse',
        x: 0,
        y: 0,
        'color-interpolation-filters': 'linearRGB',
      })
      defs.append(filter)
      const textFilter = separated ? filter.cloneNode(false) : null
      if (textFilter) {
        textFilter.id = `stillframe-text-${++sequence}`
        defs.append(textFilter)
      }
      item = { filter, textFilter }
      surfaces.set(element, item)
      sizes.observe(element)
    }
    let field = maps.get(key)
    if (!field) {
      const value = createDisplacementField(width, height, {
        radius,
        preventFold: true,
        navigation: !selection && !popover,
        edgeDepth: circular ? rimHeight * 0.375 : height / 3,
        relief: Math.min(12, height / 4),
        thickness: circular ? rimHeight * 0.375 : selection ? 9 : 20,
        rimLens: circular ? 1 : 0,
        depthEffect: false,
        bend: circular ? rimHeight * 0.375 : 0,
      })
      const encodeAlpha = (value, channel) => {
        const pixels = new Uint8ClampedArray(value.pixels.length)
        for (let i = 0; i < pixels.length; i += 4) {
          pixels[i] = pixels[i + 1] = pixels[i + 2] = 0
          pixels[i + 3] = value.pixels[i + channel]
        }
        const canvas = doc.createElement('canvas')
        canvas.width = value.width
        canvas.height = value.height
        canvas
          .getContext('2d')
          .putImageData(
            new win.ImageData(pixels, value.width, value.height),
            0,
            0
          )
        return canvas.toDataURL()
      }
      // Alpha is numeric and bypasses monitor/image color-profile conversion.
      const x = encodeAlpha(value, 0),
        y = encodeAlpha(value, 1)
      const decode = href => {
        const image = new win.Image()
        image.src = href
        return image.decode()
      }
      field = {
        x,
        y,
        scale: value.scale,
        blur: selection ? 0 : 12,
        ready: Promise.all([decode(x), decode(y)]),
      }
      if (separated) {
        // Keep background text and photographs equally softened; foreground stays crisp.
        field.text = { x, y, scale: value.scale, blur: 12 }
      }
      maps.set(key, field)
      if (maps.size > 48) maps.delete(maps.keys().next().value)
    }
    item.key = key
    try {
      await field.ready
    } catch {
      return
    }
    if (
      stopped ||
      preference.matches ||
      surfaces.get(element) !== item ||
      item.key !== key
    )
      return
    applyField(item.filter, field, width, height)
    if (item.textFilter) {
      applyField(item.textFilter, field.text, width, height)
      element.style.setProperty(
        '--stillframe-text-filter',
        `url(#${item.textFilter.id})`
      )
      layers.attach(element)
    }
    const { filter } = item
    element.style.setProperty(
      '--stillframe-native-filter',
      `url(#${filter.id})`
    )
    element.setAttribute('data-stillframe-native', '')
    element.setAttribute('data-stillframe-ready', '')
    item.key = key
  }
  function applyField(filter, field, width, height) {
    const pad =
      field.scale + Math.ceil((field.blur || 0) * 3) + (field.focus ? 8 : 0)
    filter.setAttribute('x', String(-pad))
    filter.setAttribute('y', String(-pad))
    filter.setAttribute('width', String(width + pad * 2))
    filter.setAttribute('height', String(height + pad * 2))
    const imageX = node('feImage', {
      href: field.x,
      x: 0,
      y: 0,
      width,
      height,
      preserveAspectRatio: 'none',
      result: 'xAlpha',
    })
    const imageY = node('feImage', {
      href: field.y,
      x: 0,
      y: 0,
      width,
      height,
      preserveAspectRatio: 'none',
      result: 'yAlpha',
    })
    const alphaMap = (input, result) => {
      const map = node('feComponentTransfer', { in: input, result })
      map.append(
        node('feFuncA', {
          type: 'linear',
          slope: 255 / 254,
          intercept: -1 / 254,
        })
      )
      return map
    }
    const xMap = alphaMap('xAlpha', 'xMap'),
      yMap = alphaMap('yAlpha', 'yMap')
    // Displace using alpha only. Constant black in the unused axis is cancelled
    // by an exact offset, so monitor ICC transforms cannot move the flat body.
    const up = node('feOffset', {
      in: 'SourceGraphic',
      dy: -field.scale / 2,
      result: 'up',
    })
    const xWarp = node('feDisplacementMap', {
      in: 'up',
      in2: 'xMap',
      scale: field.scale,
      xChannelSelector: 'A',
      yChannelSelector: 'B',
      result: 'xWarp',
    })
    const left = node('feOffset', {
      in: 'xWarp',
      dx: -field.scale / 2,
      result: 'left',
    })
    const yWarp = node('feDisplacementMap', {
      in: 'left',
      in2: 'yMap',
      scale: field.scale,
      xChannelSelector: 'B',
      yChannelSelector: 'A',
    })
    filter.replaceChildren(imageX, imageY, xMap, yMap, up, xWarp, left, yWarp)
    if (!field.focus && field.blur > 0) {
      yWarp.setAttribute('result', 'refractedBackdrop')
      filter.append(
        node('feGaussianBlur', {
          in: 'refractedBackdrop',
          stdDeviation: field.blur,
          edgeMode: 'duplicate',
        })
      )
    }
    if (field.focus) {
      yWarp.setAttribute('result', 'textWarp')
      const focus = node('feImage', {
        href: field.focus,
        x: 0,
        y: 0,
        width,
        height,
        preserveAspectRatio: 'none',
        result: 'edgeFocus',
      })
      const blur = node('feGaussianBlur', {
        in: 'textWarp',
        stdDeviation: field.blur ?? 2.5,
        result: 'diffuseText',
      })
      const sharp = node('feComposite', {
        in: 'textWarp',
        in2: 'edgeFocus',
        operator: 'in',
        result: 'edgeText',
      })
      const body = node('feComposite', {
        in: 'diffuseText',
        in2: 'edgeFocus',
        operator: 'out',
        result: 'bodyText',
      })
      const blend = node('feComposite', {
        in: 'edgeText',
        in2: 'bodyText',
        operator: 'arithmetic',
        k2: 1,
        k3: 1,
      })
      filter.append(focus, blur, sharp, body, blend)
    }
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
    for (const element of surfaces.keys())
      if (!wanted.has(element) || !element.isConnected) clear(element)
    for (const element of wanted) update(element)
  }
  function schedule() {
    if (!frame && !stopped) frame = win.requestAnimationFrame(scan)
  }
  const sizes = new win.ResizeObserver(entries => {
    for (const { target } of entries) update(target)
  })
  const mutations = new win.MutationObserver(records => {
    if (
      records.some(
        r =>
          !host.contains(r.target) &&
          !r.target.closest?.('[data-stillframe-mirror]')
      )
    )
      schedule()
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
    for (const e of surfaces.keys()) clear(e)
    host.remove()
    maps.clear()
    layers.stop()
  }
}
