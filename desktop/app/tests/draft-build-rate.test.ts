import { describe, expect, it } from 'vitest'
import { draftBuildWinRate, SHRINK_PRIOR_GAMES, weightedWinRate } from '../app/utils/sources/normalize'

describe('draftBuildWinRate', () => {
  it('pulls a small draft-similar sample toward the matchup, and says so', () => {
    const { winRate, lowSample } = draftBuildWinRate(60, 110, 0.508)
    expect(lowSample).toBe(true)
    expect(winRate).toBeCloseTo((60 + 0.508 * SHRINK_PRIOR_GAMES) / (110 + SHRINK_PRIOR_GAMES), 6)
    expect(winRate!).toBeLessThan(60 / 110)
    expect(winRate!).toBeGreaterThan(0.508)
  })

  it('keeps a full sample as measured', () => {
    expect(draftBuildWinRate(545, 1000, 0.508)).toEqual({ winRate: 0.545, lowSample: false })
  })

  it('has no rate without games', () => {
    expect(draftBuildWinRate(0, 0, 0.5)).toEqual({ winRate: null, lowSample: false })
  })

  it('keeps the raw rate, marked thin, when nothing measures a baseline', () => {
    expect(draftBuildWinRate(6, 10, null)).toEqual({ winRate: 0.6, lowSample: true })
  })
})

describe('weightedWinRate', () => {
  it('weighs each build by its games', () => {
    expect(weightedWinRate([{ games: 300, winRate: 0.5 }, { games: 100, winRate: 0.6 }])).toBeCloseTo(0.525, 6)
  })

  it('is null without a measured game', () => {
    expect(weightedWinRate([{ games: 0, winRate: 0.6 }])).toBeNull()
  })
})
