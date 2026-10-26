/** Only the fixed public promotion icon origin is eligible for the image proxy. */
export function isPromotionIconSource(source: string): boolean {
  try {
    const url = new URL(source)
    return (
      url.origin === 'https://images.yxcr.top' &&
      !url.search &&
      !url.hash &&
      !url.username &&
      !url.password &&
      /^\/apps\/[a-z0-9-]{1,64}\/icon\.(?:png|webp|jpe?g)$/.test(url.pathname)
    )
  } catch {
    return false
  }
}
export function promotionIconUrl(source: string): string {
  return isPromotionIconSource(source)
    ? `/api/promotion-icon?src=${encodeURIComponent(source)}`
    : source
}
