import {
  changesBackgroundSources,
  discoverBackgroundSources,
  internalHosts,
  isSourceAttribute,
} from './background-sources.js'
import { CANVAS_FRAME_EVENT, canvasFrameVersion } from './canvas-frames.js'

/** Live, clipped DOM mirrors. Never serialize the page or upload screenshots. */
export function createNavigationLayers(root) {
  const doc = root.ownerDocument,
    win = doc.defaultView
  const lenses = new Map()
  const registry = new Map()
  const containers = new Map()
  const pending = new Set()
  const viewportSources = new Set()
  let viewportScrolled = false
  let idle = 0
  let frame = 0,
    topologyDirty = true,
    geometryDirty = true,
    drawNeeded = true,
    stopped = false,
    sources = [],
    main = null,
    page = null,
    videos = []
  const bounds = new Map()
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
  function makeScene(parent) {
    const scene = doc.createElement('div')
    scene.className = `sf-scene ${page?.className || ''}`
    for (const name of page?.getAttributeNames() || [])
      if (name.startsWith('data-v-')) scene.setAttribute(name, '')
    parent.append(scene)
    return scene
  }
  function attach(element) {
    if (stopped || lenses.has(element) || !root.querySelector('main')) return
    if (!lenses.size)
      observer.observe(root, {
        subtree: true,
        childList: true,
        characterData: true,
        attributes: true,
        attributeOldValue: true,
        characterDataOldValue: true,
      })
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
    drawNeeded = true
    schedule()
  }
  function detach(element) {
    const item = lenses.get(element)
    if (item) {
      for (const source of item.tiles.keys()) removeTile(item, source)
      item.host.remove()
      lenses.delete(element)
      if (!lenses.size) releaseSources()
    }
    element.removeAttribute('data-stillframe-separated')
  }
  function releaseSources() {
    // No mirror consumes this route anymore. A future first attachment
    // discovers the current DOM, even if the route changed while idle.
    observer.disconnect()
    resize.disconnect()
    win.cancelAnimationFrame(frame)
    if (idle) win.cancelIdleCallback?.(idle)
    frame = idle = 0
    registry.clear()
    containers.clear()
    bounds.clear()
    pending.clear()
    viewportSources.clear()
    viewportScrolled = false
    sources = []
    videos = []
    main = page = null
    topologyDirty = geometryDirty = drawNeeded = true
  }
  function removeTile(item, source) {
    item.tiles.get(source)?.forEach(tile => tile.copy.remove())
    item.tiles.delete(source)
    registry.get(source)?.dependents.delete(item)
  }
  function* ownersOf(node) {
    for (let current = node; current; current = current.parentNode) {
      // A fluid/footer candidate can also belong to a containing main tile.
      // Follow both dependencies without visiting unrelated source tiles.
      if (registry.has(current)) yield registry.get(current)
      if (current === root) break
    }
  }
  function isActive(state) {
    for (const item of state.dependents.keys())
      if (item.active?.includes(state.source)) return true
    return false
  }
  function discover() {
    const discovered = discoverBackgroundSources(root)
    main = discovered.main
    page = discovered.page
    const next = discovered.sources
    for (const [source, state] of registry)
      if (!next.includes(source)) {
        for (const item of state.dependents.keys()) removeTile(item, source)
        if (!containers.has(source)) resize.unobserve(source)
        viewportSources.delete(source)
        registry.delete(source)
        bounds.delete(source)
        pending.delete(source)
      }
    for (const source of next)
      if (!registry.has(source)) {
        registry.set(source, {
          source,
          content: 0,
          structure: 0,
          geometry: 0,
          dependents: new Map(),
          observedSize: null,
        })
        resize.observe(source, { box: 'border-box' })
      }
    const nextContainers = new Set([root, main, page].filter(Boolean))
    for (const source of next) {
      const state = registry.get(source)
      state.external = discovered.registered.has(source)
      const suppressed = state.external
        ? discovered.special.filter(
            node => node !== source && source.contains(node)
          )
        : []
      if (
        state.suppressed &&
        (state.suppressed.length !== suppressed.length ||
          state.suppressed.some(node => !suppressed.includes(node)))
      )
        for (const item of state.dependents.keys()) removeTile(item, source)
      state.suppressed = suppressed
      if (state.external) {
        // An ancestor scrollport can resize without resizing the source.
        for (
          let ancestor = source.parentElement;
          ancestor && ancestor !== doc.documentElement;
          ancestor = ancestor.parentElement
        )
          nextContainers.add(ancestor)
      } else viewportSources.delete(source)
    }
    for (const element of containers.keys())
      if (!nextContainers.has(element)) {
        if (!registry.has(element)) resize.unobserve(element)
        containers.delete(element)
      }
    for (const element of nextContainers)
      if (!containers.has(element)) {
        containers.set(element, null)
        resize.observe(element, { box: 'border-box' })
      }
    sources = next
    for (const item of lenses.values()) item.orderDirty = true
    videos = Array.from(root.querySelectorAll('video')).filter(
      video => !video.closest(internalHosts)
    )
    topologyDirty = false
    geometryDirty = true
    drawNeeded = true
  }
  function externalClip(source, rect) {
    let left = -Infinity,
      top = -Infinity,
      right = Infinity,
      bottom = Infinity
    let viewportDependent = false
    let clipFrom = source
    for (
      let element = source;
      element && element !== doc.documentElement;
      element = element.parentElement
    ) {
      const css = win.getComputedStyle(element)
      if (css.position === 'fixed' || css.position === 'sticky')
        viewportDependent = true
      // An absolutely/fixed positioned subtree escapes overflow between it
      // and its containing block. A viewport-fixed block has no offsetParent.
      if (element !== clipFrom) continue
      if (element !== source && element !== doc.body) {
        const clipX = css.overflowX !== 'visible'
        const clipY = css.overflowY !== 'visible'
        if (clipX || clipY) {
          const box = element.getBoundingClientRect()
          const x = box.left + element.clientLeft - rect.left
          const y = box.top + element.clientTop - rect.top
          if (clipX) {
            left = Math.max(left, x)
            right = Math.min(right, x + element.clientWidth)
          }
          if (clipY) {
            top = Math.max(top, y)
            bottom = Math.min(bottom, y + element.clientHeight)
          }
        }
      }
      clipFrom =
        css.position === 'absolute' || css.position === 'fixed'
          ? element.offsetParent
          : element.parentElement
    }
    if (viewportDependent) viewportSources.add(source)
    else viewportSources.delete(source)
    if (![top, right, bottom, left].some(Number.isFinite)) return ''
    // Preserve an author's rect clip as well as their independent clip-path.
    const own = win.getComputedStyle(source)
    if (
      own.clip.startsWith('rect(') &&
      (own.position === 'absolute' || own.position === 'fixed')
    ) {
      const [t, r, b, l] = own.clip.slice(5, -1).split(',').map(parseFloat)
      if (Number.isFinite(t)) top = Math.max(top, t)
      if (Number.isFinite(r)) right = Math.min(right, r)
      if (Number.isFinite(b)) bottom = Math.min(bottom, b)
      if (Number.isFinite(l)) left = Math.max(left, l)
    }
    const offsets = [top, right, bottom, left].map(edge =>
      Number.isFinite(edge) ? edge + 'px' : 'auto'
    )
    return 'rect(' + offsets.join(',') + ')'
  }
  function measureSources(scrollX, scrollY) {
    const all = geometryDirty
    const measure = geometryDirty ? new Set(sources) : new Set(pending)
    const viewportOnly = viewportScrolled && !all ? new Set() : null
    if (viewportOnly)
      for (const source of viewportSources)
        if (!measure.has(source)) {
          measure.add(source)
          viewportOnly.add(source)
        }
    pending.clear()
    viewportScrolled = false
    geometryDirty = false
    // Read the full invalidated set before any tile geometry is written. A
    // changed block shifts later flow siblings even when main's size is stable.
    for (const source of measure) {
      const state = registry.get(source)
      if (!state) continue
      const r = source.getBoundingClientRect()
      const next = {
        x: r.x + scrollX,
        y: r.y + scrollY,
        width: r.width,
        height: r.height,
        clip: state.external ? externalClip(source, r) : '',
      }
      const previous = bounds.get(source)
      const changed =
        !previous || Object.keys(next).some(key => next[key] !== previous[key])
      bounds.set(source, next)
      if (!changed) continue
      state.geometry++
      drawNeeded = true
      if (all || viewportOnly?.has(source)) continue
      const parentDisplay = win.getComputedStyle(source.parentElement).display
      const start = /flex|grid/.test(parentDisplay)
        ? 0
        : sources.indexOf(source) + 1
      for (let i = start; i < sources.length; i++) measure.add(sources[i])
    }
  }
  function orderTiles(item) {
    for (let i = 0; i < item.scenes.length; i++) {
      let next = item.scenes[i].firstElementChild
      for (const source of sources) {
        const copy = item.tiles.get(source)?.[i].copy
        if (!copy) continue
        if (copy !== next) item.scenes[i].insertBefore(copy, next)
        next = copy.nextElementSibling
      }
    }
    item.orderDirty = false
  }
  function clone(source) {
    const suppressed = registry.get(source).suppressed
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
      if (a.matches(internalHosts)) {
        // A registered block can enclose a lens. Keep renderer-owned DOM out
        // of its mirror and canvas dependencies, including nested mirrors.
        b.remove()
        i += a.getElementsByTagName('*').length
        const texts = doc.createTreeWalker(a, originalText.whatToShow)
        while (texts.nextNode()) textNodes.delete(texts.currentNode)
        continue
      }
      // Keep the special child's full layout inside its enclosing mirror.
      // Its independent ambient/footer tile owns the paint and canvas copy.
      if (suppressed.includes(a))
        b.style.setProperty('opacity', '0', 'important')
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
      .filter(
        ([element]) =>
          element.tagName === 'CANVAS' &&
          !suppressed.some(node => node.contains(element))
      )
      .map(([source, copy]) => ({ source, copy, version: -1, crop: '' }))
    return { copy, pairs, textNodes, collapsedTop, canvases, suppressed }
  }
  function tileFor(item, source) {
    let tile = item.tiles.get(source)
    const created = !tile
    if (!tile) {
      tile = item.scenes.map(() => clone(source))
      tile.forEach((t, i) => item.scenes[i].append(t.copy))
      item.tiles.set(source, tile)
      registry.get(source).dependents.set(item, tile)
      item.orderDirty = true
    }
    const state = registry.get(source)
    for (const t of tile) {
      t.content = state.content
      t.structure = state.structure
    }
    const b = bounds.get(source)
    if (!b) return tile
    for (const t of tile) {
      const key = [b.x, b.y, b.width, b.height, b.clip].join(':')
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
      if (b.clip) values.clip = b.clip
      else if (t.clipped)
        t.copy.style.setProperty(
          'clip',
          source.style.getPropertyValue('clip'),
          source.style.getPropertyPriority('clip')
        )
      t.clipped = !!b.clip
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
    if (stopped || doc.hidden || topologyDirty || geometryDirty || pending.size)
      return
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
          removeTile(item, old)
        }
      tileFor(item, source)
      if (item.orderDirty) orderTiles(item)
      more = true
    }
    if (more) scheduleWarm()
  }
  function scheduleWarm() {
    if (lenses.size && !idle && win.requestIdleCallback)
      idle = win.requestIdleCallback(warm, { timeout: 400 })
  }
  function render() {
    frame = 0
    if (stopped || doc.hidden || !lenses.size) return
    const scrollX = win.scrollX,
      scrollY = win.scrollY,
      sceneWidth = `${doc.documentElement.clientWidth}px`
    if (topologyDirty) discover()
    measureSources(scrollX, scrollY)
    if (!drawNeeded) return
    drawNeeded = false
    {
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
          removeTile(item, source)
        }
      item.active = active
      item.range = { top: r.top + scrollY, bottom: r.bottom + scrollY }
      for (const source of active) tileFor(item, source)
      if (item.orderDirty) orderTiles(item)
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
                  ;(entry.context ||= copy.getContext('2d'))?.drawImage(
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
                  ;(entry.context ||= copy.getContext('2d'))?.drawImage(
                    source,
                    0,
                    0
                  )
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
    if (animatedCanvas && !doc.hidden) {
      drawNeeded = true
      schedule()
    }
  }
  function schedule() {
    if (lenses.size && !frame && !stopped && !doc.hidden)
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
  function patchAttribute(record, tile) {
    const { target, attributeName: name } = record
    const copy = tile.pairs.get(target)
    if (
      !copy ||
      (copy.matches('video,video source') &&
        ['src', 'autoplay', 'preload'].includes(name)) ||
      ['id', 'name', 'autofocus'].includes(name) ||
      name.startsWith('on') ||
      (name.startsWith('data-stillframe-') && !isSourceAttribute(name)) ||
      (copy.matches('a') && name === 'href')
    )
      return
    const value = target.getAttribute(name)
    if (name === 'style') tile.geometry = null
    if (value === null) copy.removeAttribute(name)
    else copy.setAttribute(name, value)
    if (
      copy.tagName === 'CANVAS' &&
      ['style', 'width', 'height'].includes(name)
    ) {
      // Assigning even the same canvas dimension clears its backing store.
      const canvas = tile.canvases.find(entry => entry.copy === copy)
      if (canvas) {
        canvas.version = -1
        canvas.crop = ''
      }
    }
    if (name === 'style' && tile.suppressed.includes(target))
      copy.style.setProperty('opacity', '0', 'important')
    if (tile.collapsedTop && copy === tile.copy.firstElementChild)
      copy.style.setProperty('margin-top', '0px', 'important')
  }
  function emptyBoundary(record) {
    if (record.type === 'characterData')
      return (
        record.target.nodeType === 3 && !record.oldValue !== !record.target.data
      )
    if (record.type !== 'childList') return false
    const hasText = nodes =>
      Array.from(nodes).some(
        node => node.nodeType === 3 && node.data.length > 0
      )
    return hasText(record.addedNodes) !== hasText(record.removedNodes)
  }
  const observer = new win.MutationObserver(records => {
    let changed = false
    for (const record of records) {
      const element =
        record.target.nodeType === 1
          ? record.target
          : record.target.parentElement
      if (!element || element.closest(internalHosts)) continue
      if (
        record.type === 'attributes' &&
        record.attributeName.startsWith('data-stillframe-') &&
        !isSourceAttribute(record.attributeName)
      )
        continue
      // Adding the host to its lens is our own mutation, not source topology.
      if (
        record.type === 'childList' &&
        [...record.addedNodes, ...record.removedNodes].every(
          node => node.nodeType === 1 && node.matches(internalHosts)
        )
      )
        continue
      const states = Array.from(ownersOf(record.target))
      const topology = changesBackgroundSources(record, main, page)
      if (topology) topologyDirty = true
      const ancestor =
        element === root ||
        element === main ||
        element === page ||
        (main && element.contains(main))
      changed = true
      for (const state of states) {
        state.content++
        pending.add(state.source)
        if (record.type === 'attributes') {
          for (const tile of state.dependents.values())
            for (const t of tile) {
              patchAttribute(record, t)
              t.content = state.content
            }
        } else {
          let structural =
            record.type === 'childList' &&
            [
              ...record.addedNodes,
              ...record.removedNodes,
              ...record.target.childNodes,
            ].some(node => node.nodeType !== 3)
          for (const [item, tile] of state.dependents) {
            if (!structural && tile.every(t => syncText(record, t))) {
              for (const t of tile) t.content = state.content
              continue
            }
            structural = true
            if (item.active?.includes(state.source)) drawNeeded = true
            removeTile(item, state.source)
          }
          if (structural) state.structure++
          // Empty Text nodes do not prevent :empty from matching. Preserve
          // local probes only when text stays on the same emptiness boundary.
          if (structural || emptyBoundary(record)) {
            geometryDirty = true
            drawNeeded = true
          }
        }
      }
      if (
        record.type === 'attributes' ||
        !states.length ||
        ancestor ||
        topology
      ) {
        // Arbitrary CSS selectors can affect siblings, ancestors and lens
        // positions. Keep conservative geometry checks without rediscovery.
        geometryDirty = true
        drawNeeded = true
      }
    }
    if (changed) schedule()
  })
  const resize = new win.ResizeObserver(entries => {
    let changed = false
    for (const entry of entries) {
      const state = registry.get(entry.target)
      const box = entry.borderBoxSize?.[0]
      const size = box
        ? `${box.inlineSize}:${box.blockSize}`
        : `${entry.contentRect.width}:${entry.contentRect.height}`
      if (state) {
        if (state.observedSize !== null && state.observedSize !== size) {
          pending.add(state.source)
          changed = true
        }
        state.observedSize = size
      }
      if (containers.has(entry.target)) {
        const previous = containers.get(entry.target)
        if (previous !== null && previous !== size) {
          geometryDirty = true
          drawNeeded = true
          changed = true
        }
        containers.set(entry.target, size)
      }
    }
    if (changed) schedule()
  })
  const invalidate = () => {
    geometryDirty = true
    drawNeeded = true
    schedule()
  }
  // Stylesheets, root theme classes and font availability can change layout
  // without a mutation within main or a change to main's total height.
  const environment = new win.MutationObserver(invalidate)
  environment.observe(doc.head, {
    subtree: true,
    childList: true,
    attributes: true,
    characterData: true,
  })
  for (
    let ancestor = root.parentElement;
    ancestor;
    ancestor = ancestor.parentElement
  )
    environment.observe(ancestor, { attributes: true })
  const loaded = event => {
    if (event.target?.closest?.('[data-stillframe-mirror]')) return
    invalidate()
  }
  const scroll = event => {
    if (event.target?.closest?.('[data-stillframe-mirror]')) return
    if (event.target?.nodeType === 1) {
      // A nested scrolling ancestor may move several candidate blocks.
      geometryDirty = true
      for (const state of ownersOf(event.target))
        for (const tile of state.dependents.values())
          for (const t of tile) {
            const copy = t.pairs.get(event.target)
            if (copy) {
              copy.scrollTop = event.target.scrollTop
              copy.scrollLeft = event.target.scrollLeft
            }
          }
    } else viewportScrolled = true
    drawNeeded = true
    schedule()
  }
  const canvasFrame = event => {
    for (const state of ownersOf(event.target))
      if (isActive(state)) {
        drawNeeded = true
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
  root.addEventListener('load', loaded, true)
  doc.fonts?.addEventListener('loadingdone', invalidate)
  root.addEventListener(CANVAS_FRAME_EVENT, canvasFrame)
  doc.addEventListener('visibilitychange', visibility)
  return {
    attach,
    detach,
    stop() {
      stopped = true
      environment.disconnect()
      win.removeEventListener('scroll', scroll, true)
      win.removeEventListener('resize', invalidate)
      root.removeEventListener('load', loaded, true)
      doc.fonts?.removeEventListener('loadingdone', invalidate)
      root.removeEventListener(CANVAS_FRAME_EVENT, canvasFrame)
      doc.removeEventListener('visibilitychange', visibility)
      for (const element of lenses.keys()) detach(element)
      style.remove()
    },
  }
}
