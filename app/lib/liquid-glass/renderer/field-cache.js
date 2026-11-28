const maxEntries = 48
const maxBytes = 32 * 1024 * 1024

/** Bounds estimated cache retention. Live SVG filters and browser/GPU allocations
 * have separate lifetimes. Eviction drops only the cache's reference. */
export function createFieldCache() {
  const entries = new Map()
  let bytes = 0

  function remove(key, entry) {
    entries.delete(key)
    bytes -= entry.bytes
  }

  return {
    get(key) {
      const entry = entries.get(key)
      if (!entry) return
      entries.delete(key)
      entries.set(key, entry)
      return entry.field
    },
    set(key, field, width, height) {
      const previous = entries.get(key)
      if (previous) remove(key, previous)
      // Charge each PNG data URL as UTF-16 and one RGBA bitmap per channel.
      const characters =
        field.x.length + field.y.length + (field.focus?.length ?? 0)
      const weight = characters * 2 + width * height * 4 * (field.focus ? 3 : 2)
      if (weight > maxBytes) return
      entries.set(key, { field, bytes: weight })
      bytes += weight
      while (bytes > maxBytes || entries.size > maxEntries) {
        const [oldest, entry] = entries.entries().next().value
        remove(oldest, entry)
      }
    },
    deleteIfSame(key, field) {
      const entry = entries.get(key)
      if (entry?.field === field) remove(key, entry)
    },
    clear() {
      entries.clear()
      bytes = 0
    },
  }
}
