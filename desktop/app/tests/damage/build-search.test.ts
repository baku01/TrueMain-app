import { describe, expect, it, vi } from 'vitest'
import type { DamageScenario } from '~/utils/damage/types'
import { calculateDamage } from '~/utils/damage'
import { createDamageShop, createResolveBuild, searchBuilds, type Search } from '~/utils/damage/build'
import { item } from '../kit-fixtures'
import { champion } from './motor-fixtures'

// Synthetic shop. Real AA, mitigation and fight code, no patch downloads.
function setup() {
  const patch = '16.24.1'
  const champions = { 1: champion({
    hp: 1000, hpperlevel: 0, armor: 0, armorperlevel: 0, spellblock: 0, spellblockperlevel: 0,
    attackdamage: 100, attackdamageperlevel: 0, attackspeed: 1, attackspeedperlevel: 0,
    attackspeedratio: 1, critdamage: 2, crit: 0, critperlevel: 0,
  }) }
  const items = {
    101: item(101, { totalGold: 100, description: '<stats>20 Attack Damage</stats>' }),
    102: item(102, { totalGold: 200, description: '<stats>20 Attack Damage</stats>' }),
    103: item(103, { totalGold: 300, description: '<stats>50% Attack Speed</stats>' }),
    104: item(104, { totalGold: 500, from: [101], description: '<stats>100 Attack Damage</stats>' }),
    105: item(105, { totalGold: 100, description: '<stats>1 Unknown</stats>' }),
    3153: item(3153, { totalGold: 300, description: '<stats>40 Attack Damage</stats>' }),
    ...Object.fromEntries([106, 107, 108, 109].map(id =>
      [id, item(id, { totalGold: 100, description: '<stats>10 Attack Damage</stats>' })])),
  }
  const data = { patch, champions, resolveBuild: createResolveBuild(patch, items, null, champions) }
  const scenario: DamageScenario = {
    patch, crit: 'never', duration: 2, combo: [{ key: 'AA' }],
    attacker: { championId: 1, level: 1, items: [], spells: [], runes: [], ranks: { Q: 0, W: 0, E: 0, R: 0 } },
    targets: [{ kind: 'dummy', armor: 0, magicResist: 0, health: 200 }],
  }
  const query: Search = { pool: [103, 102, 101, 101, 104, 105], slots: 1, budget: 300, objective: 'combo' }
  const shop = createDamageShop(items)
  const search = (options: Partial<Search>) => searchBuilds({ ...query, ...options }, shop, scenario, data, calculateDamage)
  return { query, shop, scenario, data, search }
}

describe('bounded search over one target', () => {
  it('leaves out items that changed in this patch and says which', async () => {
    const { search, data } = setup()
    Object.assign(data, {
      review: { rules: '16.24', items: new Set([101, 103]), runes: new Set(), spells: new Set() },
    })
    const result = await search({})
    expect(result?.best.map(row => row.ids)).toEqual([[101], [103]])
    expect(result?.evaluated).toBe(2)
    expect(result?.reasons).toEqual(['changedItem:102', 'changedItem:104', 'changedItem:105'])
  })

  it('enumerates distinct legal inventories, omits unsupported totals and breaks ties by price', async () => {
    const { search } = setup()
    const result = await search({})
    expect(result?.best).toEqual([
      { ids: [101], cost: 100, score: 120 },
      { ids: [102], cost: 200, score: 120 },
      { ids: [103], cost: 300, score: 100 },
    ])
    expect(result?.evaluated).toBe(3)
    expect(result?.skipped).toBe(1)
    expect(result?.reasons).toHaveLength(1)
  })

  it('leaves out a combo cut at the kill, which would rank the stronger build as less damage', async () => {
    const { search, scenario } = setup()
    scenario.attacker.conditions = { melee: true }
    scenario.combo = [{ key: 'AA' }, { key: 'AA' }]
    scenario.targets[0]!.health = 100
    // The first attack with 3153 kills, and the second one would read the health of a dead target.
    const result = await search({ pool: [101, 3153] })
    expect(result?.best).toEqual([{ ids: [101], cost: 100, score: 240 }])
    expect(result?.reasons).toEqual(['untilKill'])
  })

  it('maximizes DPS and minimizes time to kill, including time zero', async () => {
    const { search, scenario } = setup()
    // Three attacks of 100 in [0, 2) versus two of 120.
    expect((await search({ objective: 'dps' }))?.best[0]).toEqual({ ids: [103], cost: 300, score: 150 })
    expect((await search({ objective: 'timeToKill' }))?.best[0]?.score).toBeCloseTo(2 / 3)
    expect((await search({ objective: 'timeToKill', budget: 500 }))?.best[0]?.score).toBe(0)
    scenario.targets[0]!.health = 301
    const result = await search({ objective: 'timeToKill', exclude: [105] })
    expect(result?.best).toEqual([])
    expect(result?.reasons).toEqual(['horizon'])
  })

  it('applies budget to fixed purchases too, without modifying the scenario', async () => {
    const { search, scenario } = setup()
    scenario.attacker.items = [{ id: 101 }]
    const result = await search({ require: [101, 102], exclude: [103, 105] })
    expect(result?.best).toEqual([{ ids: [102], cost: 300, score: 140 }])
    expect(scenario.attacker.items).toEqual([{ id: 101 }])
    expect((await search({ budget: 299, require: [102] }))?.best).toEqual([])
  })

  it('repeats only components when explicitly allowed and visits no permutations', async () => {
    const { search } = setup()
    const result = await search({ pool: [102, 101], repeatComponents: true, slots: 2, budget: 400 })
    expect(result?.best.map(row => row.ids)).toEqual([[101, 101], [101, 102]])
  })

  it.each([
    { budget: 500, elapsed: 0, expected: 8 },
    { budget: 500, elapsed: 9, expected: 1 },
    { budget: 0, elapsed: 0, expected: 0 },
  ])('yields and cancels between frames with budget $budget and cost $elapsed ms', async ({ budget, elapsed, expected }) => {
    const { query, shop, scenario, data } = setup()
    const pool = [101, 102, 103, 104, 105, 106, 107, 108, 109]
    const frames: FrameRequestCallback[] = []
    let clock = 0
    const evaluate = vi.fn((...args: Parameters<typeof calculateDamage>) => {
      clock += elapsed
      return calculateDamage(...args)
    })
    let cancelled = false
    vi.useFakeTimers()
    try {
      vi.stubGlobal('performance', { now: () => clock })
      vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => frames.push(callback))
      const result = searchBuilds({ ...query, pool, budget }, shop, scenario, data, evaluate, () => cancelled)
      expect(frames).toHaveLength(1)
      expect(evaluate).not.toHaveBeenCalled()
      frames.shift()!(0)
      await Promise.resolve()
      expect(evaluate).not.toHaveBeenCalled() // Even the frame microtasks must be free to paint.
      await vi.advanceTimersByTimeAsync(1)
      expect(evaluate).toHaveBeenCalledTimes(expected)
      expect(frames).toHaveLength(1) // A ninth branch remains even if every price was rejected.
      cancelled = true
      frames.shift()!(16)
      await vi.advanceTimersByTimeAsync(1)
      expect(await result).toBeNull()
      expect(evaluate).toHaveBeenCalledTimes(expected)
      expect(vi.getTimerCount()).toBe(0)
    }
    finally {
      vi.unstubAllGlobals()
      vi.useRealTimers()
    }
  })

  it('cancels between evaluations and never publishes a partial winner', async () => {
    const { query, shop, scenario, data } = setup()
    let calls = 0
    const result = await searchBuilds(query, shop, scenario, data, (trial, numbers) => {
      calls++
      return calculateDamage(trial, numbers)
    }, () => calls > 0)
    expect(calls).toBe(1)
    expect(result).toBeNull()
  })
})
