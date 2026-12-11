import { describe, expect, it } from 'vitest'
import { keepIfSame, sameShape } from '~/utils/stable'

describe('stable derived values', () => {
  it('compares rows by their fields, not their identity', () => {
    expect(sameShape([{ championId: 1, lane: 'TOP' }], [{ championId: 1, lane: 'TOP' }])).toBe(true)
    expect(sameShape([{ championId: 1, lane: 'TOP' }], [{ championId: 1, lane: 'MIDDLE' }])).toBe(false)
    expect(sameShape([{ championId: 1 }], [{ championId: 1, lane: null }])).toBe(false)
    expect(sameShape([1, 2], [1, 2, 3])).toBe(false)
    expect(sameShape(null, {})).toBe(false)
    expect(sameShape(Number.NaN, Number.NaN)).toBe(true)
  })

  it('compares maps and sets by their entries', () => {
    expect(sameShape(new Map([[1, [{ winRate: 0.5 }]]]), new Map([[1, [{ winRate: 0.5 }]]]))).toBe(true)
    expect(sameShape(new Map([[1, [{ winRate: 0.5 }]]]), new Map([[1, [{ winRate: 0.6 }]]]))).toBe(false)
    expect(sameShape(new Set([1, 2]), new Set([2, 1]))).toBe(true)
    expect(sameShape(new Set([1, 2]), new Set([1, 3]))).toBe(false)
    expect(sameShape(new Set([1]), [1])).toBe(false)
  })

  it('keeps the previous value when the next one has the same shape', () => {
    const previous = [{ championId: 1 }]
    expect(keepIfSame(previous, [{ championId: 1 }])).toBe(previous)
    const next = [{ championId: 2 }]
    expect(keepIfSame(previous, next)).toBe(next)
    expect(keepIfSame(undefined, next)).toBe(next)
  })
})
