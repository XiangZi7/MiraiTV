/** One scratch surface per watcher; encoded PNG strings own their pixels. */
export function createFieldEncoder(doc) {
  let canvas, context, image
  return {
    encode(field, channel) {
      canvas ??= doc.createElement('canvas')
      if (canvas.width !== field.width) canvas.width = field.width
      if (canvas.height !== field.height) canvas.height = field.height
      context ??= canvas.getContext('2d')
      if (!context) throw new Error('Canvas 2D field encoding unavailable')
      if (image?.width !== field.width || image?.height !== field.height)
        image = new doc.defaultView.ImageData(field.width, field.height)
      // RGB stays zero. Only alpha carries coordinates, without ICC changes.
      for (let i = 3; i < image.data.length; i += 4)
        image.data[i] = field.pixels[i - 3 + channel]
      context.putImageData(image, 0, 0)
      return canvas.toDataURL()
    },
    dispose() {
      if (canvas) canvas.width = canvas.height = 1
      canvas = context = image = undefined
    },
  }
}
