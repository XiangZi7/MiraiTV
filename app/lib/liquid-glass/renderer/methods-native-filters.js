const NS = 'http://www.w3.org/2000/svg'

export function createSvgNode(doc, name, attrs = {}) {
  const n = doc.createElementNS(NS, name)
  for (const [key, value] of Object.entries(attrs))
    n.setAttribute(key, String(value))
  return n
}

export function applyNativeField(filter, field, width, height) {
  const node = (name, attrs) => createSvgNode(filter.ownerDocument, name, attrs)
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
  const warp = field.focus
    ? applyNavigationWarp(node, filter, imageX, imageY, field.scale)
    : applyAxisWarp(node, filter, imageX, imageY, alphaMap, field.scale)
  if (!field.focus && field.blur > 0) {
    warp.setAttribute('result', 'refractedBackdrop')
    filter.append(
      node('feGaussianBlur', {
        in: 'refractedBackdrop',
        stdDeviation: field.blur,
        edgeMode: 'duplicate',
      })
    )
  }
  if (field.focus) {
    warp.setAttribute('result', 'textWarp')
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
    const rim = node('feGaussianBlur', {
      in: 'textWarp',
      stdDeviation: field.rimBlur || 0,
      edgeMode: 'duplicate',
      result: 'softRim',
    })
    const sharp = node('feComposite', {
      in: 'softRim',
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
    filter.append(focus, blur, rim, sharp, body, blend)
  }
}
function applyNavigationWarp(node, filter, imageX, imageY, scale) {
  // Read displacement from PNG alpha, then combine the two numeric channels.
  // One lookup keeps the horizontal and vertical components at the same pixel.
  const channel = (input, result, row) => {
    const value = [0, 0, 0, 255 / 254, -1 / 254]
    const zero = [0, 0, 0, 0, 0]
    return node('feColorMatrix', {
      in: input,
      type: 'matrix',
      values: [
        row === 0 ? value : zero,
        row === 1 ? value : zero,
        zero,
        [0, 0, 0, 0, 1],
      ]
        .flat()
        .join(' '),
      result,
    })
  }
  const red = channel('xAlpha', 'rimX', 0)
  const green = channel('yAlpha', 'rimY', 1)
  const vector = node('feComposite', {
    in: 'rimX',
    in2: 'rimY',
    operator: 'arithmetic',
    k2: 1,
    k3: 1,
    result: 'rimVector',
  })
  const warp = node('feDisplacementMap', {
    in: 'SourceGraphic',
    in2: 'rimVector',
    scale,
    xChannelSelector: 'R',
    yChannelSelector: 'G',
  })
  filter.replaceChildren(imageX, imageY, red, green, vector, warp)
  return warp
}
function applyAxisWarp(node, filter, imageX, imageY, alphaMap, scale) {
  const xMap = alphaMap('xAlpha', 'xMap'),
    yMap = alphaMap('yAlpha', 'yMap')
  // Displace using alpha only. Constant black in the unused axis is cancelled
  // by an exact offset, so monitor ICC transforms cannot move the flat body.
  const up = node('feOffset', {
    in: 'SourceGraphic',
    dy: -scale / 2,
    result: 'up',
  })
  const xWarp = node('feDisplacementMap', {
    in: 'up',
    in2: 'xMap',
    scale: scale,
    xChannelSelector: 'A',
    yChannelSelector: 'B',
    result: 'xWarp',
  })
  const left = node('feOffset', {
    in: 'xWarp',
    dx: -scale / 2,
    result: 'left',
  })
  const warp = node('feDisplacementMap', {
    in: 'left',
    in2: 'yMap',
    scale: scale,
    xChannelSelector: 'B',
    yChannelSelector: 'A',
  })
  filter.replaceChildren(imageX, imageY, xMap, yMap, up, xWarp, left, warp)
  return warp
}
