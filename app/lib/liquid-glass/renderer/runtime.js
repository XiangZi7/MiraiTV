import html2canvas from 'html2canvas-pro'
import {
  OpticalRenderer,
  curvedLensProfile,
  glassDispersion,
  layer,
} from '../../../../packages/stillframe-glass/dist/index.js'
import { createCaptureQueue } from '../context/capture-queue.js'
import {
  prepareCaptureClone,
  isClippedAccessibilityElement,
} from '../context/capture-clone.js'
import {
  visibleBounds,
  snapshotRegion,
  opticalCandidates,
  captureBounds,
  opticalRenderBounds,
} from '../shapes/geometry.js'

const sessions = new WeakMap()
// Limit GPU work to focal surfaces. Repeated media cards remain CSS materials.
export const LENS_SELECTOR =
  '.glass-surface.glass-refract, .glass-indicator.is-ready, .glass-surface.glass-popover'
const OWNED =
  '[data-stillframe-canvas], [data-stillframe-capture-root], .html2canvas-container, nuxt-devtools, nuxt-devtools-anchor, #nuxt-devtools-container'
const MAX_LENSES = 12

export function watchLiquidGlass(root = document.body) {
  let session = sessions.get(root)
  if (!session) {
    session = { watcher: createWatcher(root), users: 0 }
    sessions.set(root, session)
  }
  session.users++
  let released = false
  return {
    stop() {
      if (released) return
      released = true
      if (--session.users === 0) {
        session.watcher.stop()
        sessions.delete(root)
      }
    },
  }
}

function createWatcher(root) {
  const doc = root.ownerDocument,
    win = doc.defaultView
  const preference = win.matchMedia('(prefers-reduced-transparency: reduce)')
  const lenses = new Map()
  const gpu = doc.createElement('canvas')
  const viewport = doc.createElement('canvas')
  const captureHost = doc.createElement('div')
  captureHost.setAttribute('data-stillframe-capture-root', '')
  captureHost.setAttribute('data-html2canvas-ignore', '')
  captureHost.setAttribute('aria-hidden', 'true')
  captureHost.style.cssText =
    'position:fixed;width:0;height:0;overflow:hidden;pointer-events:none;left:0;top:0;z-index:-2147483648'
  doc.body.append(captureHost)
  let capturing = false,
    nestedScrollDuringCapture = false
  let lastScrollX = win.scrollX,
    lastScrollY = win.scrollY
  let renderer,
    snapshot,
    pendingBackdrop,
    stopped = false,
    failed = false
  let frame = 0,
    refreshTimer = 0,
    animateUntil = 0,
    captureFailures = 0,
    scrollUntil = 0

  function fallback() {
    for (const element of lenses.keys())
      element.removeAttribute('data-stillframe-ready')
  }
  function release() {
    fallback()
    renderer?.dispose()
    renderer = undefined
    snapshot = undefined
    gpu.width = gpu.height = viewport.width = viewport.height = 1
    for (const canvas of lenses.values()) canvas.width = canvas.height = 1
  }
  function fail(error) {
    release()
    failed = true
    if (import.meta.dev)
      console.warn('[StillFrame glass] Using CSS fallback:', error)
  }

  function schedule() {
    if (!frame && !stopped && !preference.matches && !doc.hidden && !failed)
      frame = win.requestAnimationFrame(paint)
  }
  function refresh(delay = 100) {
    if (stopped || preference.matches || failed || doc.hidden) return
    win.clearTimeout(refreshTimer)
    refreshTimer = win.setTimeout(() => {
      refreshTimer = 0
      const quietIn = Math.max(scrollUntil, animateUntil) - performance.now()
      if (quietIn > 0) {
        refresh(quietIn + 40)
        return
      }
      void captures.refresh()
    }, delay)
  }

  function syncLenses() {
    const candidates = Array.from(root.querySelectorAll(LENS_SELECTOR))
    if (root.matches(LENS_SELECTOR)) candidates.unshift(root)
    const visibleEntries = candidates
      .filter(element => {
        const rect = element.getBoundingClientRect(),
          style = win.getComputedStyle(element)
        return (
          !element.hasAttribute('inert') &&
          !element.parentElement?.closest('[inert], [aria-hidden="true"]') &&
          (element.getAttribute('aria-hidden') !== 'true' ||
            element.classList.contains('glass-indicator')) &&
          visibleBounds(rect, win.innerWidth, win.innerHeight) &&
          rect.width * rect.height <= 500_000 &&
          style.display !== 'none' &&
          style.visibility !== 'hidden' &&
          Number(style.opacity) > 0
        )
      })
      .slice(0, MAX_LENSES)
    const visible = opticalCandidates(
      visibleEntries.map(element => ({
        element,
        rect: element.getBoundingClientRect(),
      }))
    ).map(entry => entry.element)
    const wanted = new Set(visible)
    for (const [element, canvas] of lenses) {
      if (!wanted.has(element)) {
        element.removeAttribute('data-stillframe-ready')
        canvas.remove()
        sizes.unobserve(element)
        lenses.delete(element)
      }
    }
    for (const element of visible) {
      if (lenses.has(element)) {
        const canvas = lenses.get(element)
        if (canvas.parentElement !== element) element.append(canvas)
        continue
      }
      const canvas = doc.createElement('canvas')
      canvas.setAttribute('data-stillframe-canvas', '')
      canvas.setAttribute('data-html2canvas-ignore', '')
      canvas.setAttribute('aria-hidden', 'true')
      element.append(canvas)
      lenses.set(element, canvas)
      sizes.observe(element)
    }
    return visible
  }

  const captures = createCaptureQueue(
    async () => {
      if (stopped || preference.matches || failed || doc.hidden) return null
      if (!syncLenses().length) return null
      const candidate =
        snapshot && pendingBackdrop?.isConnected ? pendingBackdrop : null
      const rect = candidate?.getBoundingClientRect()
      const patch =
        rect &&
        rect.width > 0 &&
        rect.height > 0 &&
        snapshotRegion(
          snapshot,
          rect.x + win.scrollX,
          rect.y + win.scrollY,
          rect.width,
          rect.height
        )
          ? candidate
          : null
      const { x, y, width, height, scale } = patch
        ? {
            x: rect.x + win.scrollX,
            y: rect.y + win.scrollY,
            width: rect.width,
            height: rect.height,
            scale: snapshot.image.width / snapshot.width,
          }
        : captureBounds(
            win.innerWidth,
            win.innerHeight,
            Math.max(doc.documentElement.scrollHeight, doc.body.scrollHeight),
            win.scrollX,
            win.scrollY
          )
      let image
      const initialScrollX = win.scrollX,
        initialScrollY = win.scrollY
      capturing = true
      nestedScrollDuringCapture = false
      try {
        image = await html2canvas(patch || doc.body, {
          iframeContainer: captureHost,
          x: patch ? 0 : x,
          y: patch ? 0 : y,
          width,
          height,
          scale,
          scrollX: win.scrollX,
          scrollY: win.scrollY,
          windowWidth: win.innerWidth,
          windowHeight: win.innerHeight,
          backgroundColor: patch
            ? '#f3f5fa'
            : win.getComputedStyle(doc.body).backgroundColor || '#ffffff',
          useCORS: true,
          allowTaint: false,
          imageTimeout: 1500,
          logging: false,
          ignoreElements: element =>
            element.matches(OWNED) || isClippedAccessibilityElement(element),
          onclone: clone => {
            const style = clone.createElement('style')
            // Visibility preserves layout; excluding DOM nodes would shift page geometry.
            style.textContent =
              `${LENS_SELECTOR} { visibility: hidden !important; }\n` +
              '[data-stillframe-canvas] { display: none !important; }' +
              '.fluid-background { z-index: 0 !important; }' +
              '.app-shell > main, .app-shell > footer { position: relative; z-index: 1; }'
            clone.head.append(style)
            prepareCaptureClone(clone, initialScrollX, initialScrollY)
            // A captured fade must represent the settled active slide, not a
            // frozen intermediate opacity from the outgoing image.
            for (const slide of clone.querySelectorAll(
              '.hero-carousel .swiper-slide'
            )) {
              slide.style.setProperty('transition', 'none', 'important')
              slide.style.setProperty(
                'opacity',
                slide.classList.contains('swiper-slide-active') ? '1' : '0',
                'important'
              )
            }
          },
        })
      } finally {
        // html2canvas only removes its iframe on success; scope failure cleanup to this watcher.
        captureHost.replaceChildren()
        capturing = false
        if (
          nestedScrollDuringCapture ||
          (!patch &&
            !snapshotRegion(
              { x, y, width, height },
              win.scrollX,
              win.scrollY,
              win.innerWidth,
              win.innerHeight
            ))
        )
          refresh(140)
      }
      return { image, x, y, width, height, patch }
    },
    result => {
      if (!result || preference.matches) return
      if (result.patch && snapshot) {
        const scale = snapshot.image.width / snapshot.width
        const context = snapshot.image.getContext('2d')
        const left = (result.x - snapshot.x) * scale
        const top = (result.y - snapshot.y) * scale
        const width = result.width * scale,
          height = result.height * scale
        const radius =
          parseFloat(win.getComputedStyle(result.patch).borderTopLeftRadius) ||
          0
        context.save()
        context.beginPath()
        context.roundRect(left, top, width, height, radius * scale)
        context.clip()
        context.drawImage(result.image, left, top, width, height)
        context.restore()
      } else {
        snapshot = result
      }
      if (pendingBackdrop === result.patch || !result.patch)
        pendingBackdrop = undefined
      captureFailures = 0
      schedule()
    },
    error => {
      // A transient capture failure must not permanently disable a healthy GPU.
      // Keep the last successful optical frame while retrying a transient capture.
      // Only GPU loss or an explicit transparency preference changes material mode.
      if (++captureFailures <= 2) refresh(1000)
      if (import.meta.dev)
        console.warn(
          '[StillFrame glass] Backdrop capture failed; retaining previous frame:',
          error
        )
    }
  )

  function paint(time) {
    frame = 0
    if (stopped || preference.matches || failed || doc.hidden) return
    const elements = syncLenses()
    if (!elements.length) {
      release()
      return
    }
    const width = win.innerWidth,
      height = win.innerHeight
    const region =
      snapshot &&
      snapshotRegion(snapshot, win.scrollX, win.scrollY, width, height)
    if (!region) {
      // Retain the displayed optical frame until a replacement covers this viewport.
      // A redraw while the first capture is pending must not invalidate it.
      if (!capturing) refresh()
      return
    }
    try {
      const rects = elements.map(element => element.getBoundingClientRect())
      // Optical rays can reach about four times the capsule height beyond it.
      const padding = Math.ceil(
        Math.max(...rects.map(r => Math.min(r.width, r.height) * 4))
      )
      const area = opticalRenderBounds(rects, width, height, padding)
      const context = viewport.getContext('2d')
      if (!context) throw new Error('Backdrop canvas unavailable')
      if (viewport.width !== area.width) viewport.width = area.width
      if (viewport.height !== area.height) viewport.height = area.height
      const scale = snapshot.image.width / snapshot.width
      context.clearRect(0, 0, area.width, area.height)
      context.drawImage(
        snapshot.image,
        (region.x + area.x) * scale,
        (region.y + area.y) * scale,
        area.width * scale,
        area.height * scale,
        0,
        0,
        area.width,
        area.height
      )
      renderer ??= new OpticalRenderer(
        gpu,
        false,
        Math.min(win.devicePixelRatio || 1, 1.5)
      )
      const geometries = elements.map(element => {
        const rect = element.getBoundingClientRect(),
          style = win.getComputedStyle(element)
        const radius = parseFloat(style.borderTopLeftRadius) || 0
        const selection = element.classList.contains('glass-indicator')
        const popover = element.classList.contains('glass-popover')
        const navigation = element.matches('.header-shell,.mobile-dock')
        return {
          element,
          rect,
          material: layer(
            {
              x: rect.x - area.x,
              y: rect.y - area.y,
              width: rect.width,
              height: rect.height,
            },
            {
              radius: Math.min(radius, rect.width / 2, rect.height / 2),
              clearGlass: 1,
              clarity: popover ? 0.82 : 1,
              blur: popover ? 10 : 0,
              edgeDepth: Math.min(22, rect.height / 3),
              relief: popover ? 10 : rect.height / 4,
              thickness: popover ? 12 : rect.height * (28 / 36),
              tint: [0.96, 0.98, 1, popover ? 0.72 : selection ? 0.1 : 0.025],
              saturation: 1.04,
              reflection: 0.28,
              dispersion: 0.12,
              ...(navigation
                ? {
                    ...curvedLensProfile(rect.height),
                    backdropGap: rect.height / 8,
                    clearGlass: 0,
                    volume: 1,
                    blur: 12,
                    clarity: 0.2,
                    dispersion: glassDispersion,
                  }
                : {}),
            }
          ),
        }
      })
      // One context, one coherent optical scene, accessible foreground stays in Vue.
      renderer.render(
        area.width,
        area.height,
        viewport,
        geometries.map(item => item.material),
        true
      )
      const dpr = gpu.width / area.width
      for (const { element, rect } of geometries) {
        const canvas = lenses.get(element),
          output = canvas.getContext('2d')
        if (!output) continue
        const w = Math.max(1, Math.round(rect.width * dpr)),
          h = Math.max(1, Math.round(rect.height * dpr))
        if (canvas.width !== w) canvas.width = w
        if (canvas.height !== h) canvas.height = h
        output.clearRect(0, 0, w, h)
        output.drawImage(
          gpu,
          (rect.x - area.x) * dpr,
          (rect.y - area.y) * dpr,
          rect.width * dpr,
          rect.height * dpr,
          0,
          0,
          w,
          h
        )
        element.setAttribute('data-stillframe-ready', '')
      }
    } catch (error) {
      fail(error)
      return
    }
    if (time < animateUntil) schedule()
  }

  const sizes = new ResizeObserver(() => {
    schedule()
    refresh()
  })
  const mutations = new MutationObserver(records => {
    const relevant = records.some(record => {
      const target =
        record.target.nodeType === 1
          ? record.target
          : record.target.parentElement
      if (target?.closest(OWNED)) return false
      // Focal foreground is excluded from the source texture. Its selection,
      // text and geometry changes need a redraw, not another document capture.
      if (target?.closest(LENS_SELECTOR) || target?.matches('.site-header'))
        return false
      if (record.type === 'childList')
        return [...record.addedNodes, ...record.removedNodes].some(
          node => node.nodeType !== 1 || !node.matches(OWNED)
        )
      return true
    })
    schedule()
    if (relevant) {
      const backdrop = records
        .map(record => {
          const target =
            record.target.nodeType === 1
              ? record.target
              : record.target.parentElement
          return target?.closest?.('.hero-carousel')
        })
        .find(Boolean)
      if (backdrop) pendingBackdrop = backdrop
      refresh()
    }
  })
  function scroll(event) {
    if (event.target?.nodeType === 1 && event.target.closest(OWNED)) return
    const windowScroll = event.target === doc || event.target === win
    if (windowScroll) {
      if (lastScrollX === win.scrollX && lastScrollY === win.scrollY) return
      lastScrollX = win.scrollX
      lastScrollY = win.scrollY
    } else {
      // Nested scrollers change source pixels, not the material. Replace the
      // texture asynchronously while keeping the current optical output visible.
      if (capturing) nestedScrollDuringCapture = true
    }
    scrollUntil = performance.now() + 180
    schedule()
    // The cloner restores the owning window's scroll position. Do not feed
    // those synthetic scroll events back into another background capture.
    if (
      !capturing &&
      (!windowScroll ||
        !snapshot ||
        !snapshotRegion(
          snapshot,
          win.scrollX,
          win.scrollY,
          win.innerWidth,
          win.innerHeight
        ))
    )
      refresh(140)
  }
  function animate(event) {
    if (event.target?.closest?.(OWNED)) return
    animateUntil = performance.now() + 600
    schedule()
    refresh(650)
  }
  function backdropChanged(event) {
    const target = event.target?.closest?.('.hero-carousel')
    if (!target) return
    pendingBackdrop = target
    if (event.detail?.settled === false) {
      animateUntil = Math.max(
        animateUntil,
        performance.now() + (event.detail.duration || 0)
      )
    } else {
      animateUntil = 0
    }
    refresh(0)
  }
  function changed(event) {
    if (event?.target?.closest?.(OWNED)) return
    const backdrop = event?.target?.closest?.('.hero-carousel')
    if (backdrop) pendingBackdrop = backdrop
    schedule()
    refresh()
  }
  function preferenceChanged() {
    win.clearTimeout(refreshTimer)
    release()
    if (!preference.matches) {
      failed = false
      refresh(0)
    }
  }
  function visibilityChanged() {
    if (doc.hidden) {
      win.cancelAnimationFrame(frame)
      frame = 0
    } else {
      schedule()
      refresh(0)
    }
  }
  gpu.addEventListener('webglcontextlost', event => {
    event.preventDefault()
    fail(new Error('WebGL context lost'))
  })
  gpu.addEventListener('webglcontextrestored', () => {
    failed = false
    refresh(0)
  })
  mutations.observe(root, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeFilter: [
      'class',
      'style',
      'src',
      'srcset',
      'hidden',
      'open',
      'inert',
      'aria-hidden',
    ],
  })
  sizes.observe(root)
  win.addEventListener('scroll', scroll, { capture: true, passive: true })
  win.addEventListener('resize', changed, { passive: true })
  root.addEventListener('stillframe:backdrop-change', backdropChanged)
  root.addEventListener('load', changed, true)
  root.addEventListener('error', changed, true)
  root.addEventListener('transitionrun', animate, true)
  root.addEventListener('animationstart', animate, true)
  preference.addEventListener('change', preferenceChanged)
  doc.addEventListener('visibilitychange', visibilityChanged)
  void doc.fonts.ready.then(() => {
    if (!stopped) refresh(0)
  })
  refresh(0)
  return {
    stop() {
      stopped = true
      win.cancelAnimationFrame(frame)
      win.clearTimeout(refreshTimer)
      captures.stop()
      mutations.disconnect()
      sizes.disconnect()
      win.removeEventListener('scroll', scroll, true)
      win.removeEventListener('resize', changed)
      root.removeEventListener('stillframe:backdrop-change', backdropChanged)
      root.removeEventListener('load', changed, true)
      root.removeEventListener('error', changed, true)
      root.removeEventListener('transitionrun', animate, true)
      root.removeEventListener('animationstart', animate, true)
      preference.removeEventListener('change', preferenceChanged)
      doc.removeEventListener('visibilitychange', visibilityChanged)
      release()
      for (const canvas of lenses.values()) canvas.remove()
      lenses.clear()
      captureHost.remove()
    },
  }
}
