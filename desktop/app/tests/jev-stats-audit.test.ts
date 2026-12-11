import { describe, expect, it } from 'vitest'
import type { BuildOptions, ItemOption } from '~/utils/sources/model'
import type { JevOption, JevSlot } from '~/utils/jev-build'
import { measuredPool } from '~/utils/jev-build'
import { itemSetOf } from '~/utils/jev-recommend'
import { addedWinProbability } from '~/utils/jev-stats'

const option = (key: string, itemIds: number[], fields: Partial<JevOption> = {}): JevOption => ({ key, label: key, itemIds, games: 900, pickRate: 0.3, winRate: 0.5, ...fields })

describe('the matchup\'s WPA (audit)', () => {
  it('moves the lane\'s estimate by its deviation from the lane\'s measured WPA, not from the shrunk one', () => {
    // +3 points on the lane over 500 games, the same +3 against the opponent over 400: the opponent changes nothing.
    // Before: 0.01 + (0.03 − 0.01) × 400 / 1400 = 0.0157, the lane's games counted a second time through the matchup's.
    const same = addedWinProbability(option('o0', [1], { wpa: 0.03, wpaGames: 500, vsWpa: 0.03, vsGames: 400 }))
    const lane = addedWinProbability(option('o0', [1], { wpa: 0.03, wpaGames: 500 }))
    expect(lane).toBeCloseTo(0.01)
    expect(same).toBeCloseTo(lane!)
  })
})

describe('a residual WPA (audit)', () => {
  it('reads at most ten points when two snapshots of nearly the same games drift', () => {
    // +2 points over 10,000 lane games, +2.1 over 9,990 at the slot: the 10 games left read −97.9 points.
    // Before (bounded at ±1): 0.0183; bounded at ±0.1 the slot's +2.1 carries it.
    const drifted = addedWinProbability(option('o0', [1], { wpa: 0.02, wpaGames: 10_000, slotWpa: 0.021, slotGames: 9_990 }))
    expect(drifted).toBeCloseTo(0.01905, 4)
    expect(drifted).toBeGreaterThan(0.0185)
  })
})

describe('the item set\'s situational order (audit)', () => {
  it('ranks by how far an item sits above its own slot\'s most played, not by totals of different slots', () => {
    const slot = (name: string, options: JevOption[]): JevSlot => ({ name, kind: 'item', lane: false, options })
    const scored = (totals: Record<string, number>) => Object.fromEntries(Object.entries(totals).map(([key, total]) => [key, { total, parts: {}, answers: [], misfit: false }]))
    // Slot A's options all read high (0.8 its standard), slot B's low (0.4): B's 3156 beats its standard by 0.2, A's 3161 trails by 0.05.
    const a = slot('item1', [option('o0', [6692]), option('o1', [3161])])
    const b = slot('item4', [option('o0', [3071]), option('o1', [3156])])
    const ranked = [
      { slot: a, pick: a.options[0]!, standard: a.options[0]!, scored: scored({ o0: 0.8, o1: 0.75 }) },
      { slot: b, pick: b.options[0]!, standard: b.options[0]!, scored: scored({ o0: 0.4, o1: 0.6 }) },
    ]
    const build = { runePage: null, summonerSpells: null, starterItems: null, skillOrder: null, boots: null, order: [6692, 3071] }
    // Before: [3161, 3156] (0.75 > 0.6).
    expect(itemSetOf(ranked, build).situational).toEqual([3156, 3161])
  })
})

describe('measuredPool (audit)', () => {
  const m = (games: number, itemIds: number[]): ItemOption => ({ games, winRate: 0.5, pickRate: 0.1, itemIds })
  it('counts a lane-wide follow-up once, not once per core', () => {
    const laneWide = [{ slot: 4, options: [m(300, [3071])] }]
    const options: BuildOptions = { patch: null, games: 5000, pages: [], shares: null, spells: [], starters: [], boots: [], skills: [], cores: [m(900, [3142, 6691]), m(600, [3142, 6692])], followUps: () => laneWide }
    const pool = measuredPool(options)
    // Before: 600 games, the same 300 counted for each of the two cores.
    expect(pool.find(entry => entry.itemIds[0] === 3071)!.games).toBe(300)
    expect(pool.find(entry => entry.itemIds[0] === 3142)!.games).toBe(1500)
  })

  it('still adds follow-ups measured after different cores: other games', () => {
    const options: BuildOptions = { patch: null, games: 5000, pages: [], shares: null, spells: [], starters: [], boots: [], skills: [], cores: [m(900, [3142, 6691]), m(600, [3142, 6692])], followUps: core => [{ slot: 4, options: [m(core!.games / 3, [3071])] }] }
    expect(measuredPool(options).find(entry => entry.itemIds[0] === 3071)!.games).toBe(500)
  })
})
