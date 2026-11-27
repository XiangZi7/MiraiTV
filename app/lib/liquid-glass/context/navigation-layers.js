import { CANVAS_FRAME_EVENT, canvasFrameVersion } from './canvas-frames.js'

/** Live, clipped DOM mirrors. Never serialize the page or upload screenshots. */
export function createNavigationLayers(root) {
  const doc = root.ownerDocument,
    win = doc.defaultView
  const lenses = new Map()
  let idle = 0
  let frame = 0,
    dirty = true,
    stopped = false,
    sources = [],
    bounds = new Map(),
    videos = []
  const style = doc.createElement('style')
  style.textContent = `
[data-stillframe-mirror] { position:absolute;inset:-1px;z-index:-2;pointer-events:none;overflow:hidden;border-radius:inherit;isolation:isolate;contain:layout paint; }
[data-stillframe-mirror] .sf-plane {position:absolute;inset:0;overflow:hidden;contain:strict;}
[data-stillframe-mirror] .sf-backdrop {filter:var(--stillframe-native-filter);background:var(--color-base,#f8fafc);}
[data-stillframe-mirror] .sf-scene {position:absolute;left:0;top:0;will-change:transform;display:block!important;padding:0!important;margin:0!important;border:0!important;max-width:none!important;height:0!important;overflow:visible!important;}
[data-stillframe-mirror] :is(.glass-surface,.glass-indicator),[data-stillframe-mirror] :is(.glass-surface,.glass-indicator)::before {backdrop-filter:none!important;-webkit-backdrop-filter:none!important;filter:none!important;}
[data-stillframe-separated] {backdrop-filter:none!important;-webkit-backdrop-filter:none!important;}
[data-stillframe-separated]::before {backdrop-filter:none!important;-webkit-backdrop-filter:none!important;}
`
  doc.head.append(style)
  function candidates() {
    const main = root.querySelector('main')
    if (!main) return []
    let items = Array.from(main.children)
    if (items.length === 1 && items[0].children.length > 1)
      items = Array.from(items[0].children)
    const fluid = Array.from(root.querySelectorAll('.fluid-background')).find(
      e => !e.closest('[data-stillframe-mirror]')
    )
    if (fluid) items.unshift(fluid)
    const footer = Array.from(root.querySelectorAll('footer')).find(
      e => !e.closest('[data-stillframe-mirror]')
    )
    if (footer) items.push(footer)
    return items.filter(
      e =>
        !e.matches('script,style,.sr-only') &&
        !e.closest('[data-stillframe-mirror]')
    )
  }
  function pageContext() {
    const main = root.querySelector('main')
    return main?.children.length === 1 &&
      main.firstElementChild.children.length > 1
      ? main.firstElementChild
      : null
  }
  function makeScene(parent) {
    const scene = doc.createElement('div')
    const page = pageContext()
    scene.className = `sf-scene ${page?.className || ''}`
    for (const name of page?.getAttributeNames() || [])
      if (name.startsWith('data-v-')) scene.setAttribute(name, '')
    parent.append(scene)
    return scene
  }
  function attach(element) {
    if (lenses.has(element) || !root.querySelector('main')) return
    const host = doc.createElement('div')
    host.setAttribute('data-stillframe-mirror', '')
    host.setAttribute('aria-hidden', 'true')
    host.inert = true
    const backdrop = doc.createElement('div')
    backdrop.className = 'sf-plane sf-backdrop'
    host.append(backdrop)
    const scenes = [makeScene(backdrop)]
    element.prepend(host)
    lenses.set(element, { host, scenes, tiles: new Map() })
    dirty = true
    schedule()
  }
  function detach(element) {
    lenses.get(element)?.host.remove()
    lenses.delete(element)
    element.removeAttribute('data-stillframe-separated')
  }
  function clone(source) {
    const copy = source.cloneNode(true)
    const originals = [source, ...source.querySelectorAll('*')]
    const copies = [copy, ...copy.querySelectorAll('*')]
    const pairs = new Map()
    const textNodes = new WeakMap()
    // Pair before sanitizing. Removed script/embed siblings change child-node
    // indexes, so numeric indexes cannot safely identify later text edits.
    const originalText = doc.createTreeWalker(
      source,
      win.NodeFilter.SHOW_TEXT | win.NodeFilter.SHOW_COMMENT
    )
    const copiedText = doc.createTreeWalker(
      copy,
      win.NodeFilter.SHOW_TEXT | win.NodeFilter.SHOW_COMMENT
    )
    while (originalText.nextNode() && copiedText.nextNode())
      textNodes.set(originalText.currentNode, copiedText.currentNode)
    for (let i = 0; i < originals.length; i++) {
      const a = originals[i],
        b = copies[i]
      pairs.set(a, b)
      b.removeAttribute('id')
      b.removeAttribute('autofocus')
      b.removeAttribute('name')
      for (const name of b.getAttributeNames())
        if (name.startsWith('on')) b.removeAttribute(name)
      b.removeAttribute('data-stillframe-native')
      b.removeAttribute('data-stillframe-ready')
      if (b.matches('script,iframe,object,embed')) b.remove()
      if (b.matches('a')) b.removeAttribute('href')
      if (b.matches('img')) b.loading = 'eager'
      if (b.matches('video')) {
        b.removeAttribute('src')
        b.removeAttribute('autoplay')
        b.preload = 'none'
        for (const source of b.querySelectorAll('source'))
          source.removeAttribute('src')
      }
    }
    // Absolute tile placement establishes a new formatting context. Preserve
    // a first child's already-collapsed top margin instead of adding it twice.
    let collapsedTop = false
    const first = source.firstElementChild,
      firstCopy = copy.firstElementChild
    if (first && firstCopy) {
      const parentStyle = win.getComputedStyle(source),
        childStyle = win.getComputedStyle(first)
      const margin = parseFloat(childStyle.marginTop) || 0
      const inset =
        (parseFloat(parentStyle.paddingTop) || 0) +
        (parseFloat(parentStyle.borderTopWidth) || 0)
      const delta =
        first.getBoundingClientRect().top - source.getBoundingClientRect().top
      if (
        parentStyle.display === 'block' &&
        !['absolute', 'fixed'].includes(childStyle.position) &&
        margin > 0 &&
        inset === 0 &&
        Math.abs(delta) < 0.5
      ) {
        collapsedTop = true
        firstCopy.style.setProperty('margin-top', '0px', 'important')
      }
    }
    // Canvas pixels change without DOM mutations. Keep just those pairs for
    // the animation loop instead of visiting every text/image/icon each frame.
    const canvases = Array.from(pairs)
      .filter(([source]) => source.tagName === 'CANVAS')
      .map(([source, copy]) => ({ source, copy, version: -1, crop: '' }))
    return { copy, pairs, textNodes, collapsedTop, canvases }
  }
  function tileFor(item, source) {
    let tile = item.tiles.get(source)
    const created = !tile
    if (!tile) {
      tile = item.scenes.map(() => clone(source))
      tile.forEach((t, i) => item.scenes[i].append(t.copy))
      item.tiles.set(source, tile)
    }
    const b = bounds.get(source)
    if (!b) return tile
    for (const t of tile) {
      const key = [b.x, b.y, b.width, b.height].join(':')
      if (t.geometry === key) continue
      t.geometry = key
      const values = {
        position: 'absolute',
        margin: '0',
        'box-sizing': 'border-box',
        left: `${b.x}px`,
        top: `${b.y}px`,
        width: `${b.width}px`,
        height: `${b.height}px`,
      }
      for (const [name, value] of Object.entries(values))
        t.copy.style.setProperty(name, value, 'important')
    }
    // Detached scroll boxes have no layout range: restoring before insertion
    // silently clamps them to zero. Geometry must be established first.
    if (created)
      for (const t of tile)
        for (const [original, copy] of t.pairs) {
          if (original.scrollTop) copy.scrollTop = original.scrollTop
          if (original.scrollLeft) copy.scrollLeft = original.scrollLeft
        }
    return tile
  }
  function warm() {
    idle = 0
    if (stopped || dirty) return
    let more = false
    for (const item of lenses.values()) {
      if (!item.range) continue
      const center = (item.range.top + item.range.bottom) / 2
      const nearby = sources
        .filter(s => {
          const b = bounds.get(s)
          return (
            b.height > 0 &&
            b.y < item.range.bottom + win.innerHeight * 0.65 &&
            b.y + b.height > item.range.top - win.innerHeight * 0.65
          )
        })
        .sort(
          (a, b) =>
            Math.abs(bounds.get(a).y + bounds.get(a).height / 2 - center) -
            Math.abs(bounds.get(b).y + bounds.get(b).height / 2 - center)
        )
        .slice(0, 4)
      const source = nearby.find(s => !item.tiles.has(s))
      if (!source) continue
      for (const [old, tile] of item.tiles)
        if (
          item.tiles.size >= 4 &&
          !item.active?.includes(old) &&
          !nearby.includes(old)
        ) {
          tile.forEach(t => t.copy.remove())
          item.tiles.delete(old)
        }
      tileFor(item, source)
      more = true
    }
    if (more) scheduleWarm()
  }
  function scheduleWarm() {
    if (!idle && win.requestIdleCallback)
      idle = win.requestIdleCallback(warm, { timeout: 400 })
  }
  function render() {
    frame = 0
    if (stopped || doc.hidden || !lenses.size) return
    const scrollX = win.scrollX,
      scrollY = win.scrollY,
      sceneWidth = `${doc.documentElement.clientWidth}px`
    if (dirty) {
      sources = candidates()
      videos = Array.from(root.querySelectorAll('video')).filter(
        video => !video.closest('[data-stillframe-mirror]')
      )
      bounds = new Map(
        sources.map(source => {
          const r = source.getBoundingClientRect()
          return [
            source,
            {
              x: r.x + scrollX,
              y: r.y + scrollY,
              width: r.width,
              height: r.height,
            },
          ]
        })
      )
      const page = pageContext()
      const scope = (page?.getAttributeNames() || []).filter(name =>
        name.startsWith('data-v-')
      )
      const context = `${page?.className || ''}|${scope.join(',')}`
      for (const item of lenses.values())
        if (item.context !== context) {
          item.context = context
          for (const scene of item.scenes) {
            scene.className = `sf-scene ${page?.className || ''}`
            for (const name of scene.getAttributeNames())
              if (name.startsWith('data-v-')) scene.removeAttribute(name)
            for (const name of scope) scene.setAttribute(name, '')
          }
        }
      dirty = false
    }
    // Read all lens geometry before writing positions.
    let animatedCanvas = false
    const measured = Array.from(lenses, ([element, item]) => [
      element,
      item,
      element.getBoundingClientRect(),
    ])
    // A cloned <video> retains its poster, not the decoder's current frame.
    // Let the compositor sample the real video instead of mirroring it.
    const videoRects = videos.map(video => video.getBoundingClientRect())
    for (const [element, item, r] of measured) {
      if (!element.isConnected) {
        detach(element)
        continue
      }
      if (r.width < 1 || r.height < 1) {
        element.removeAttribute('data-stillframe-separated')
        continue
      }
      const liveVideo = videoRects.some(
        v =>
          v.width > 0 &&
          v.height > 0 &&
          v.left < r.right + 32 &&
          v.right > r.left - 32 &&
          v.top < r.bottom + 32 &&
          v.bottom > r.top - 32
      )
      if (item.host.hidden !== liveVideo) item.host.hidden = liveVideo
      if (liveVideo) {
        element.removeAttribute('data-stillframe-separated')
        continue
      }
      const active = sources.filter(source => {
        const b = bounds.get(source)
        return (
          b.width > 0 &&
          b.height > 0 &&
          b.y - scrollY < r.bottom + 64 &&
          b.y + b.height - scrollY > r.top - 64
        )
      })
      // Retain a small neighboring cache so reversing scroll doesn't allocate
      // the same DOM tiles repeatedly. No full-page duplicate.
      for (const source of active) {
        const tile = item.tiles.get(source)
        if (tile) {
          item.tiles.delete(source)
          item.tiles.set(source, tile)
        }
      }
      for (const [source, tile] of item.tiles)
        if (
          !sources.includes(source) ||
          (!active.includes(source) && item.tiles.size > 4)
        ) {
          tile.forEach(t => t.copy.remove())
          item.tiles.delete(source)
        }
      item.active = active
      item.range = { top: r.top + scrollY, bottom: r.bottom + scrollY }
      for (const source of active) tileFor(item, source)
      // Canvas pixels are not DOM mutations. Copy only active image tiles,
      // never read pixels or serialize a cross-origin/tainted scene.
      for (const [tileSource, tile] of item.tiles)
        if (active.includes(tileSource))
          for (const entry of tile[0].canvases) {
            const { source, copy } = entry
            if (source.width && source.height) {
              const fluid = source.closest('.fluid-background')
              if (fluid && !source.classList.contains('is-ready')) continue
              const version = canvasFrameVersion(source)
              // Unknown canvas producers may animate without DOM events.
              if (version === undefined) animatedCanvas = true
              try {
                if (fluid && bounds.has(fluid)) {
                  // Copy only the narrow ambient strip sampled by this lens.
                  const b = bounds.get(fluid),
                    top = Math.max(0, r.top + scrollY - b.y - 48)
                  const height = Math.max(
                    1,
                    Math.min(b.height - top, r.height + 96)
                  )
                  const width = Math.max(1, Math.ceil(b.width))
                  const crop = [
                    top,
                    height,
                    b.width,
                    b.height,
                    source.width,
                    source.height,
                  ].join(':')
                  if (
                    version !== undefined &&
                    entry.version === version &&
                    entry.crop === crop
                  )
                    continue
                  if (copy.width !== width) copy.width = width
                  if (copy.height !== Math.ceil(height))
                    copy.height = Math.ceil(height)
                  Object.assign(copy.style, {
                    position: 'absolute',
                    left: '0px',
                    top: `${top}px`,
                    width: `${b.width}px`,
                    height: `${height}px`,
                  })
                  copy
                    .getContext('2d')
                    ?.drawImage(
                      source,
                      0,
                      (top * source.height) / b.height,
                      source.width,
                      (height * source.height) / b.height,
                      0,
                      0,
                      copy.width,
                      copy.height
                    )
                  entry.crop = crop
                } else {
                  const crop = `${source.width}:${source.height}`
                  if (
                    version !== undefined &&
                    entry.version === version &&
                    entry.crop === crop
                  )
                    continue
                  if (copy.width !== source.width) copy.width = source.width
                  if (copy.height !== source.height) copy.height = source.height
                  copy.getContext('2d')?.drawImage(source, 0, 0)
                  entry.crop = crop
                }
                entry.version = version
              } catch {}
            }
          }
      for (const scene of item.scenes) {
        if (scene.style.width !== sceneWidth) scene.style.width = sceneWidth
        const transform = `translate3d(${-r.left - scrollX}px, ${-r.top - scrollY}px, 0px)`
        if (scene.style.transform !== transform)
          scene.style.transform = transform
      }
      if (!element.hasAttribute('data-stillframe-separated'))
        element.setAttribute('data-stillframe-separated', '')
    }
    scheduleWarm()
    if (animatedCanvas && !doc.hidden) schedule()
  }
  function schedule() {
    if (!frame && !stopped && !doc.hidden)
      frame = win.requestAnimationFrame(render)
  }
  function syncText(record, tile) {
    const target = record.target
    if (record.type === 'characterData') {
      const text = tile.textNodes.get(target)
      if (!text) return false
      text.data = target.data
      return true
    }
    // Vue's textContent updates are childList mutations too. Rebuilding the
    // containing section here reparses images, resets transitions and forces
    // layout for a potentially large card grid on every counter/title change.
    const copy = tile.pairs.get(target)
    if (
      !copy ||
      [...record.addedNodes, ...record.removedNodes, ...target.childNodes].some(
        node => node.nodeType !== 3
      )
    )
      return false
    copy.replaceChildren(
      ...Array.from(target.childNodes, node => {
        const text = doc.createTextNode(node.data)
        tile.textNodes.set(node, text)
        return text
      })
    )
    return true
  }
  const observer = new win.MutationObserver(records => {
    const main = root.querySelector('main')
    const changes = records.filter(r => {
      const e = r.target.nodeType === 1 ? r.target : r.target.parentElement
      if (!e || e.closest('[data-stillframe-mirror]')) return false
      return (
        main?.contains(e) ||
        e.closest('footer,.fluid-background') ||
        (r.type === 'childList' &&
          [...r.addedNodes, ...r.removedNodes].some(
            n =>
              n.nodeType === 1 &&
              !n.matches('[data-stillframe-mirror]') &&
              (n.matches('main,footer,.fluid-background,video') ||
                n.querySelector('main,footer,.fluid-background,video'))
          ))
      )
    })
    for (const record of changes) {
      if (record.type === 'childList' || record.type === 'characterData') {
        dirty = true
        for (const item of lenses.values())
          for (const [source, tile] of item.tiles)
            if (source.contains(record.target)) {
              if (tile.every(t => syncText(record, t))) continue
              tile.forEach(t => t.copy.remove())
              item.tiles.delete(source)
            }
      } else if (record.type === 'attributes') {
        // Keep transition transforms/opacities and new image sources in lockstep.
        for (const item of lenses.values())
          for (const tile of item.tiles.values())
            for (const t of tile) {
              const copy = t.pairs.get(record.target)
              if (
                copy &&
                !(
                  copy.matches('video,video source') &&
                  ['src', 'autoplay', 'preload'].includes(record.attributeName)
                ) &&
                !['id', 'name', 'autofocus'].includes(record.attributeName) &&
                !record.attributeName.startsWith('on')
              ) {
                const value = record.target.getAttribute(record.attributeName)
                if (record.attributeName === 'style') t.geometry = null
                if (value === null) copy.removeAttribute(record.attributeName)
                else copy.setAttribute(record.attributeName, value)
                if (
                  copy.tagName === 'CANVAS' &&
                  ['style', 'width', 'height'].includes(record.attributeName)
                ) {
                  // Copying an inline style removes the crop positioning;
                  // assigning even the same canvas dimension clears pixels.
                  const canvas = t.canvases.find(entry => entry.copy === copy)
                  if (canvas) {
                    canvas.version = -1
                    canvas.crop = ''
                  }
                }
                if (t.collapsedTop && copy === t.copy.firstElementChild)
                  copy.style.setProperty('margin-top', '0px', 'important')
              }
            }
        dirty = true
      }
    }
    if (changes.length) schedule()
  })
  const main = root.querySelector('main')
  observer.observe(root, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
  })
  const resize = new win.ResizeObserver(() => {
    dirty = true
    schedule()
  })
  if (main) resize.observe(main)
  const invalidate = () => {
    dirty = true
    schedule()
  }
  const scroll = event => {
    if (event.target?.closest?.('[data-stillframe-mirror]')) return
    if (event.target?.nodeType === 1) {
      dirty = true
      for (const item of lenses.values())
        for (const tile of item.tiles.values())
          for (const t of tile) {
            const copy = t.pairs.get(event.target)
            if (copy) {
              copy.scrollTop = event.target.scrollTop
              copy.scrollLeft = event.target.scrollLeft
            }
          }
    }
    schedule()
  }
  const canvasFrame = event => {
    for (const item of lenses.values())
      for (const source of item.active || [])
        if (
          item.tiles
            .get(source)?.[0]
            .canvases.some(entry => entry.source === event.target)
        ) {
          schedule()
          return
        }
  }
  const visibility = () => {
    if (doc.hidden) {
      win.cancelAnimationFrame(frame)
      frame = 0
    } else invalidate()
  }
  win.addEventListener('scroll', scroll, { passive: true, capture: true })
  win.addEventListener('resize', invalidate, { passive: true })
  root.addEventListener('load', invalidate, true)
  root.addEventListener(CANVAS_FRAME_EVENT, canvasFrame)
  doc.addEventListener('visibilitychange', visibility)
  return {
    attach,
    detach,
    stop() {
      stopped = true
      win.cancelAnimationFrame(frame)
      if (idle) win.cancelIdleCallback?.(idle)
      observer.disconnect()
      resize.disconnect()
      win.removeEventListener('scroll', scroll, true)
      win.removeEventListener('resize', invalidate)
      root.removeEventListener('load', invalidate, true)
      root.removeEventListener(CANVAS_FRAME_EVENT, canvasFrame)
      doc.removeEventListener('visibilitychange', visibility)
      for (const element of lenses.keys()) detach(element)
      style.remove()
    },
  }
}
