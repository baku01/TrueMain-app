import { describe, expect, it } from 'vitest'
import { blitzPickScale } from '~/utils/blitz/directory'
import { laneRecord } from '~/utils/sources/opgg'

describe('blitzPickScale', () => {
  it('brings a whole roster\'s picks to ten a game, and leaves a partial list alone', () => {
    const rows = Array.from({ length: 870 }, () => ({ pick_rate: 5.355 / 870 }))
    expect(blitzPickScale(rows)).toBeCloseTo(1 / 0.5355, 4)
    expect(blitzPickScale(rows.slice(0, 5))).toBe(1)
  })
})

describe('laneRecord', () => {
  const summary = {
    average_stats: { play: 242_659, win_rate: 0.51 },
    positions: [{ name: 'MID', stats: { play: 232_093, win_rate: 0.51 }, roles: [{ stats: { play: 217_648, win: 111_751 } }] }],
  }

  it('reads the lane\'s games and the win rate from the games won, not the rounded one', () => {
    const record = laneRecord({ summary }, 'MIDDLE')
    expect(record.games).toBe(232_093)
    expect(record.winRate).toBeCloseTo(0.5134, 4)
  })

  it('keeps the rate op.gg gives where it does not count the wins', () => {
    expect(laneRecord({ summary: { average_stats: summary.average_stats } }, 'MIDDLE')).toEqual({ games: 242_659, winRate: 0.51 })
    expect(laneRecord(null, 'MIDDLE')).toEqual({ games: 0, winRate: 0 })
  })
})
