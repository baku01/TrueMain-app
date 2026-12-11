import { describe, expect, it } from 'vitest'
import { combineRows, combineTrends } from '~/utils/sources/combined-rows'
import { sharesOf } from '~/utils/draft-lanes'

const row = (championId: number, position: string, games: number, pickRate: number, banRate: number | null) =>
  ({ championId, position, games, wins: Math.round(games * 0.5), winRate: 0.5, pickRate, lanePlayRate: 0.9, banRate, trueMainCount: 0, tier: 'A', tierScore: 10, patchVersion: '16.22', lastUpdatedAtUtc: '', topBuild: null })

describe('a share only Blitz measured (audit)', () => {
  // Ahri mid on both (lolalytics 11.48%, Blitz 6.13%: Blitz's scale 0.534); Jayce top on lolalytics only, jungle on Blitz only.
  const lolalytics = [row(103, 'MIDDLE', 264372, 0.1148, 0.0365), row(126, 'TOP', 50_000, 0.05, 0.02)]
  const blitz = [row(103, 'MIDDLE', 244970, 0.0613, 0.0196), row(126, 'JUNGLE', 30_000, 0.027, 0.0107)]

  it('is brought onto the first source\'s scale by Blitz\'s measured ratio', () => {
    const rows = combineRows([lolalytics, blitz])
    const jungle = rows.find(entry => entry.championId === 126 && entry.position === 'JUNGLE')!
    const ratio = 0.0613 / 0.1148
    // Before: 2.7%, Blitz's own scale beside lolalytics' 5% top.
    expect(jungle.pickRate).toBeCloseTo(0.027 / ratio, 4)
    expect(jungle.banRate).toBeCloseTo(0.0107 / (0.0196 / 0.0365), 4)
    // The lane solver's shares: 0.35 jungle before, 0.50 now — both rates on one scale.
    const share = sharesOf(rows)
    expect(share(126, 'JUNGLE')).toBeCloseTo((0.027 / ratio) / (0.05 + 0.027 / ratio), 3)
    expect(share(126, 'JUNGLE')).toBeGreaterThan(0.45)
  })

  it('leaves the rows both measured pooled over the sources alike, as before', () => {
    const ahri = combineRows([lolalytics, blitz]).find(entry => entry.championId === 103)!
    expect(ahri.pickRate).toBeCloseTo(0.1148)
    expect(ahri.banRate).toBeCloseTo(0.0365)
  })

  it('rescales a trend\'s patch only Blitz measured the same way', () => {
    const point = (patch: string, games: number, pickRate: number, banRate: number | null) => ({ patch, games, winRate: 0.5, pickRate, banRate })
    const trend = combineTrends(103, 'MIDDLE', [
      { championId: 103, position: 'MIDDLE', points: [point('16.21', 250_000, 0.1148, 0.0365)] },
      { championId: 103, position: 'MIDDLE', points: [point('16.21', 245_000, 0.0613, 0.0196), point('16.20', 240_000, 0.05, 0.02)] },
    ])
    const older = trend.points.find(entry => entry.patch === '16.20')!
    expect(older.pickRate).toBeCloseTo(0.05 / (0.0613 / 0.1148), 4)
  })
})
