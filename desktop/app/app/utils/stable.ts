/**
 * Structural equality for the small values derived from champion select and
 * the game: their sources (the client's draft, the live game) are replaced
 * whole on every push, the timer ticking included, so a computed built on them
 * hands out a new array each second even when nothing it shows changed.
 * Plain values compare with `Object.is`, arrays element by element, plain
 * objects key by key, a Map or a Set by its entries. Meant for rows of a few
 * fields — the walk is cheap there, never for a large tree.
 */
export function sameShape(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((value, index) => sameShape(value, b[index]))
  if (a instanceof Map) {
    if (!(b instanceof Map) || a.size !== b.size) return false
    for (const [key, value] of a) {
      if (!b.has(key) || !sameShape(value, b.get(key))) return false
    }
    return true
  }
  if (a instanceof Set) {
    if (!(b instanceof Set) || a.size !== b.size) return false
    for (const value of a) {
      if (!b.has(value)) return false
    }
    return true
  }
  if (Array.isArray(b) || b instanceof Map || b instanceof Set) return false
  const keys = Object.keys(a)
  if (keys.length !== Object.keys(b).length) return false
  return keys.every(key => key in b && sameShape((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]))
}

/**
 * The previous value when the next one has the same shape (`sameShape`): what
 * a `computed(previous => …)` returns so that, its value unchanged by identity,
 * nothing downstream runs again.
 */
export function keepIfSame<T>(previous: T | undefined, next: T): T {
  return previous !== undefined && sameShape(previous, next) ? previous : next
}
