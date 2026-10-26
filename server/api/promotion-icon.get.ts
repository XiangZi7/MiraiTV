import { isPromotionIconSource } from '~/utils/promotion-icon'

export default defineEventHandler(async event => {
  const source = getQuery(event).src
  if (typeof source !== 'string' || !isPromotionIconSource(source))
    throw createError({
      statusCode: 400,
      statusMessage: 'Invalid promotion icon',
    })
  try {
    const response = await $fetch.raw<ArrayBuffer>(source, {
      responseType: 'arrayBuffer',
      redirect: 'error',
      timeout: 5000,
      retry: 0,
    })
    const type = response.headers.get('content-type') || ''
    const bytes = response._data
    if (
      !/^image\/(?:png|webp|jpeg)(?:;|$)/i.test(type) ||
      !bytes ||
      bytes.byteLength > 4_000_000
    )
      throw new Error('Unsupported icon response')
    setResponseHeader(event, 'content-type', type)
    setResponseHeader(event, 'cache-control', 'public, max-age=86400')
    setResponseHeader(event, 'x-content-type-options', 'nosniff')
    return send(event, new Uint8Array(bytes))
  } catch {
    throw createError({
      statusCode: 502,
      statusMessage: 'Promotion icon unavailable',
    })
  }
})
