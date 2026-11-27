/** html2canvas restores scrollTo() before onclone. A cloned page that inherits
 * scroll-behavior:smooth is still in motion while its DOM is measured, although
 * the texture is labelled with the final document coordinates. Settle it first. */
export function prepareCaptureClone(clone, left, top) {
  clone.documentElement.style.setProperty(
    'scroll-behavior',
    'auto',
    'important'
  )
  clone.defaultView.scrollTo({ left, top, behavior: 'instant' })
}

/** html2canvas does not implement the clip-path used by Tailwind's sr-only.
 * Exclude only fully clipped instances, not the keyboard-focused visible link.
 * This affects the sampling clone, never the accessible original DOM. */
export function isClippedAccessibilityElement(element) {
  if (!element.matches('.sr-only')) return false
  const style = element.ownerDocument.defaultView.getComputedStyle(element)
  return (
    /^inset\(50%(?:\s+50%){0,3}\)$/.test(style.clipPath) ||
    /^rect\(0px,?\s+0px,?\s+0px,?\s+0px\)$/.test(style.clip)
  )
}
