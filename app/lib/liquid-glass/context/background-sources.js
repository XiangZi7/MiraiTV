// Registration is by attribute presence. Ordinary external blocks use DOM
// order. The existing fluid layer and footer retain their first/last positions.
const sourceAttribute = 'data-stillframe-source'
const pageAttribute = 'data-stillframe-source-root'
export const internalHosts =
  '[data-stillframe-mirror],[data-stillframe-native-root]'

export function isSourceAttribute(name) {
  return name === sourceAttribute || name === pageAttribute
}

function isLive(element) {
  return !element.closest(internalHosts)
}

function eligible(element) {
  return !element.matches('script,style,.sr-only') && isLive(element)
}

function pageFor(main) {
  if (main.hasAttribute(pageAttribute)) return main
  // A nested marker in a more complex layout stays inside its enclosing
  // tile. Hoisting only its children would lose siblings or wrapper styling.
  if (main.children.length !== 1) return null
  const wrapper = main.firstElementChild
  return isLive(wrapper) &&
    (wrapper.hasAttribute(pageAttribute) || wrapper.children.length > 1)
    ? wrapper
    : null
}

export function discoverBackgroundSources(root) {
  let main = root.querySelector('main')
  if (main && !isLive(main))
    main = Array.from(root.querySelectorAll('main')).find(isLive)
  if (!main)
    return {
      main: null,
      page: null,
      sources: [],
      registered: new Set(),
      special: [],
    }

  const page = pageFor(main)
  const blocks = Array.from((page || main).children).filter(eligible)
  const external = []
  let fluid, footer
  for (const node of root.querySelectorAll(
    `.fluid-background,footer,[${sourceAttribute}]`
  )) {
    if (!isLive(node)) continue
    if (!fluid && node.matches('.fluid-background')) fluid = node
    if (!footer && node.matches('footer')) footer = node
    if (
      node.hasAttribute(sourceAttribute) &&
      !main.contains(node) &&
      !node.contains(main)
    )
      external.push(node)
  }

  const special = [fluid, footer].filter(node => node && eligible(node))
  const covered = new Set(special)
  const registered = new Set()
  const before = [],
    after = []
  for (const node of external) {
    if (!eligible(node)) continue
    // querySelectorAll visits parents before children. A nested marker is
    // already represented by its ancestor's tile and its live node mappings.
    let parent = node
    while (parent && !covered.has(parent)) parent = parent.parentElement
    if (parent && parent !== node) continue
    registered.add(node)
    if (parent) continue
    covered.add(node)
    if (node.compareDocumentPosition(main) & Node.DOCUMENT_POSITION_FOLLOWING)
      before.push(node)
    else after.push(node)
  }
  const sources = [...before, ...blocks, ...after]
  if (fluid && eligible(fluid)) sources.unshift(fluid)
  if (footer && eligible(footer)) sources.push(footer)
  // An enclosed special still owns its dedicated first/last paint position.
  // It inherits the registered region's coordinate and clipping contract.
  for (const node of special)
    if (external.some(outer => registered.has(outer) && outer.contains(node)))
      registered.add(node)
  return { main, page, sources, registered, special }
}

const topologySelector = `main,footer,.fluid-background,video,[${sourceAttribute}],[${pageAttribute}]`

export function changesBackgroundSources(record, main, page) {
  const target = record.target
  if (record.type === 'attributes') {
    if (isSourceAttribute(record.attributeName)) return true
    if (record.attributeName !== 'class') return false
    const previous = (record.oldValue || '').split(/\s+/)
    return (
      target.classList.contains('fluid-background') ||
      previous.includes('fluid-background') ||
      ((target.parentElement === main ||
        target.parentElement === page ||
        target.hasAttribute(sourceAttribute)) &&
        (target.classList.contains('sr-only') || previous.includes('sr-only')))
    )
  }
  if (record.type !== 'childList') return false
  const elements = [...record.addedNodes, ...record.removedNodes].filter(
    node => node.nodeType === 1 && !node.matches(internalHosts)
  )
  if (!elements.length) return false
  if (target === main || target === page) return true
  const wrapper = main?.children.length === 1 ? main.firstElementChild : null
  if (target === wrapper && wrapper.children.length > 1) return true
  return elements.some(
    node =>
      node.matches(topologySelector) || node.querySelector(topologySelector)
  )
}
