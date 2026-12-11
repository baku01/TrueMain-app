import { describe, expect, it } from 'vitest'
import type { ChampionAnalytics } from '~/utils/sources/analytics'
import { emptyAnalytics } from '~/utils/sources/analytics'
import { combineAnalytics } from '~/utils/sources/analytics-combined'
import { weighedWinRate } from '~/utils/sources/model'
import { weightOf } from '~/utils/sources/combined'

const header = (games: number, winRate: number, tier: string | null = null): ChampionAnalytics['header'] => ({ games, winRate, pickRate: 0.1, banRate: null, tier, rank: null, rankTotal: null, averageWinRate: null, previous: null })
const page = (fields: Partial<ChampionAnalytics>): ChampionAnalytics => ({ ...emptyAnalytics(), ...fields })

describe('combineAnalytics', () => {
  // Ahri's mid lane, Emerald+: lolalytics (its bracket lift taken off) and Mobalytics over the same games.
  const lolalytics = page({
    patch: '16.22',
    header: header(264372, 0.5128, 'S'),
    matchups: [{ position: 'MIDDLE', rows: [{ championId: 238, winRate: 0.4979, pickRate: 0.042, games: 11229, delta1: 3, delta2: -1.7 }, { championId: 7, winRate: 0.49, pickRate: 0.03, games: 8252 }] }],
    objectives: [{ key: 'dragon', secure: null, conceded: null }],
  })
  const mobalytics = page({
    patch: '16.22',
    header: header(263049, 0.513),
    matchups: [{ position: 'MIDDLE', rows: [{ championId: 238, winRate: 0.5, pickRate: null, games: 11262 }, { championId: 8, winRate: 0.4875, pickRate: null, games: 5735 }] }],
  })

  it('pools the header: the games the largest source\'s, the win rate by weight, the grade the source\'s that gives one', () => {
    const merged = combineAnalytics([lolalytics, mobalytics])
    expect(merged.header).toMatchObject({ games: 264372, tier: 'S' })
    expect(merged.header!.winRate).toBeCloseTo((0.5128 * weightOf(264372) + 0.513 * weightOf(263049)) / (weightOf(264372) + weightOf(263049)))
  })

  it('pools the matchups opponent by opponent, keeps lolalytics\' deltas, and an opponent only one source met', () => {
    const rows = combineAnalytics([lolalytics, mobalytics]).matchups[0]!.rows
    const zed = rows.find(row => row.championId === 238)!
    expect(zed).toMatchObject({ games: 11262, pickRate: 0.042, delta1: 3, delta2: -1.7 })
    expect(zed.winRate).toBeGreaterThan(0.4979)
    expect(zed.winRate).toBeLessThan(0.5)
    expect(rows.map(row => row.championId).sort((a, b) => a - b)).toEqual([7, 8, 238])
  })

  it('keeps what only one source measures as that source\'s', () => {
    expect(combineAnalytics([lolalytics, mobalytics]).objectives).toEqual(lolalytics.objectives)
  })

  it('leaves out a source counting another bracket\'s games', () => {
    const goldAlone = page({ header: header(80000, 0.47), matchups: [{ position: 'MIDDLE', rows: [{ championId: 238, winRate: 0.4, pickRate: null, games: 3500 }] }] })
    const merged = combineAnalytics([lolalytics, goldAlone])
    expect(merged.header).toMatchObject({ games: 264372, winRate: 0.5128 })
    expect(merged.matchups[0]!.rows.find(row => row.championId === 238)!.winRate).toBeCloseTo(0.4979)
  })

  it('against an opponent, pools only the sources that read the matchup; the first lane\'s figures when none did', () => {
    const versus = page({ versus: 238, header: header(11229, 0.4979) })
    const blitz = page({ versus: 238, header: header(11617, 0.4932) })
    expect(combineAnalytics([versus, mobalytics, blitz], 238).header!.games).toBe(11617)
    expect(combineAnalytics([mobalytics], 238)).toBe(mobalytics)
  })
})

describe('the winning lists (audit)', () => {
  // A rare item winning 56% over 2,000 games, a common one 52% over 20,000: the rare one's edge is mostly who buys it.
  const rare = { itemIds: [3157], games: 2_000, winRate: 0.56, pickRate: 0.02 }
  const common = { itemIds: [3089], games: 20_000, winRate: 0.52, pickRate: 0.2 }
  const lists = { popular: [], winning: [rare, common], all: [] }
  const a = page({ patch: '16.22', header: header(264372, 0.5128), itemLists: lists })
  const b = page({ patch: '16.22', header: header(263049, 0.513), itemLists: lists })

  it('rank by the win probability the items add where Blitz measured every one, the figures shown unchanged', () => {
    const effects = new Map([[3157, { wpa: -0.004 }], [3089, { wpa: 0.011 }]])
    const winning = combineAnalytics([a, b], null, effects).itemLists.winning
    // Before (and without the measure): the rare item first, by its win rate's lower bound.
    expect(winning.map(option => option.itemIds[0])).toEqual([3089, 3157])
    expect(winning.find(option => option.itemIds[0] === 3157)!.winRate).toBeCloseTo(0.56)
  })

  it('fall back to the win rate\'s lower bound when an option was not measured', () => {
    const winning = combineAnalytics([a, b], null, new Map([[3089, { wpa: 0.011 }]])).itemLists.winning
    expect(weighedWinRate(rare)).toBeGreaterThan(weighedWinRate(common))
    expect(winning.map(option => option.itemIds[0])).toEqual([3157, 3089])
    expect(combineAnalytics([a, b]).itemLists.winning.map(option => option.itemIds[0])).toEqual([3157, 3089])
  })

  it('take the winning build\'s core by the same rule', () => {
    const core = (itemIds: number[], games: number, winRate: number) => ({ itemIds, games, winRate, pickRate: games / 50_000 })
    const options = { patch: '16.22', games: 50_000, pages: [], shares: null, spells: [], starters: [], boots: [], skills: [], cores: [core([3089, 4645], 20_000, 0.52), core([3157, 4645], 2_000, 0.56)], followUps: () => [] }
    const effects = new Map([[3157, { wpa: -0.004 }], [3089, { wpa: 0.011 }], [4645, { wpa: 0.002 }]])
    const withOptions = (answer: typeof a) => ({ ...answer, options })
    expect(combineAnalytics([withOptions(a), withOptions(b)]).summary.winning!.core!.itemIds).toEqual([3157, 4645])
    expect(combineAnalytics([withOptions(a), withOptions(b)], null, effects).summary.winning!.core!.itemIds).toEqual([3089, 4645])
  })
})
