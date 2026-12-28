import { describe, expect, it, vi } from 'vitest'
import { calculateDamage, compareDamage, damageReason, loadDamageData } from '~/utils/damage'
import { baseStats, effectiveResistance, growth, multiplier } from '~/utils/damage/stats'
import { calc, champion, named, setup, spell } from './motor-fixtures'

describe('static data and calculation guards', () => {
  it('loads only selected champion files for the exact patch and retries a failed bin', async () => {
    const { stats } = setup(99)
    const roster = { data: { Lux: { id: 'Lux', key: '99', stats }, Annie: { id: 'Annie', key: '1', stats } } }
    let bins = 0
    const fetch = vi.fn(async (url: string) => {
      if (url.endsWith('/champion.json')) return roster
      if (!url.endsWith('.bin.json') || url.endsWith('/items.cdtb.bin.json')) return []
      if (!bins++) throw new Error('offline')
      return {}
    })
    const asked = (end: string) => fetch.mock.calls.map(([url]) => url).filter(url => url.endsWith(end))
    vi.stubGlobal('$fetch', fetch)
    try {
      const first = await loadDamageData('16.24.1', [99, 99])
      expect(first.champions[99]?.bin).toBeUndefined()
      const second = await loadDamageData('16.24.1', [99])
      expect(Object.keys(second.champions)).toEqual(['99'])
      expect(second.champions[99]?.bin).toEqual({})
      expect(asked('/champion.json')).toEqual(['https://ddragon.leagueoflegends.com/cdn/16.24.1/data/en_US/champion.json'])
      const lux = 'https://raw.communitydragon.org/16.24/game/data/characters/lux/lux.bin.json'
      expect(asked('/lux.bin.json')).toEqual([lux, lux])
      expect(asked('/annie.bin.json')).toEqual([])
      expect(asked('/items.cdtb.bin.json')).toHaveLength(1)
    }
    finally {
      vi.unstubAllGlobals()
    }
  })

  it('uses nonlinear growth and the champion attack speed ratio', () => {
    const { stats } = setup(99)
    Object.assign(stats, { attackspeedperlevel: 2, hpperlevel: 100 })
    const numbers = champion(stats, [], { attackSpeedRatioModifiable: { baseValue: 0.625 }, critDamageMultiplier: 1.75 })
    const result = baseStats(numbers, 2)
    // Level 2 gains .72 of one increment. Level 18 gains all 17.
    expect(result.health).toBeCloseTo(1072)
    expect(result.attackSpeed).toBeCloseTo(1 + 0.625 * 0.02 * 0.72)
    expect(result.critDamage).toBe(1.75)
    expect(growth(18)).toBeCloseTo(17)
    expect(() => growth(19)).toThrow('level')
  })

  it('reduces before penetrating and never penetrates past zero', () => {
    // (200-20)*.75*.8*(1-.5*.5)-10 = 71.
    expect(effectiveResistance(200, 100, {
      reduction: 20, reductionPercent: 0.25, penetrationPercent: 0.2, bonusPenetrationPercent: 0.5, penetration: 10,
    })).toBeCloseTo(71)
    expect(effectiveResistance(20, 0, { penetration: 30 })).toBe(0)
    expect(effectiveResistance(20, 0, { reduction: 40, penetration: 30 })).toBe(-20)
    expect(multiplier(-100)).toBe(1.5)
    expect(multiplier(100)).toBe(0.5)
  })

  it('does not fall back to the last known rank or a partial sum', () => {
    const { scenario, run } = setup(103, [
      spell('AhriQ', { TotalDamage: calc(named('Base')) }, { Base: [35] }),
      spell('AhriE', { TotalDamage: calc(named('Base'), { __type: 'UnsupportedPart' }) }, { Base: 80 }),
    ])
    scenario.attacker.ranks.Q = 2
    scenario.attacker.ranks.R = 0
    const { line, combo } = run('AA', 'Q')
    expect(line('Q').reason).toBe('formula')
    expect(line('E').total).toBeNull()
    expect(line('R').state).toBe('unlearned')
    expect(combo).toMatchObject({ state: 'unsupported', reason: 'formula', events: [], byType: null, total: null })
    expect(line('AA').total).toBe(100)
    expect(run('R').combo.state).toBe('unsupported')
    scenario.attacker.level = 1
    expect(run().combo.reason).toBe('rank')
  })

  it('refuses unknown patches, champions, builds and invalid targets explicitly', () => {
    const { scenario, data, run } = setup(99)
    scenario.targets[0]!.currentHealth = 3001
    expect(run().combo.reason).toBe('target')
    delete data.resolveBuild
    scenario.attacker.items = [{ id: 1 }]
    expect(run().combo.reason).toBe('build')
    scenario.attacker.championId = 9999
    expect(run().combo.reason).toBe('champion')
    data.patch = scenario.patch = '16.25.1'
    expect(run().combo.reason).toBe('patch')
    expect(damageReason('patch', 'pt-BR')).toBe('Patch não revisado')
    expect(damageReason('patch', 'en')).toBe('Patch not reviewed')
  })
})

describe('isolated simulations', () => {
  it('does not carry counters across targets, single actions, combos or fights', () => {
    const { scenario, data } = setup(99)
    scenario.attacker.spells = [14]
    scenario.combo = [{ key: 'D' }, { key: 'AA', delay: 1 }]
    scenario.targets = Array.from({ length: 6 }, () => ({ kind: 'champion' as const, championId: 99, level: 1 }))
    data.resolveBuild = ({ side }) => side === 'target' ? { bonus: { armor: 100 } } : {
      onCast: ({ key, counters }) => {
        counters.n = (counters.n ?? 0) + 1
        if (key === 'D') return { hits: [{ type: 'true', amount: 25, delay: 2 }] }
        return { multipliers: { physical: counters.n } }
      },
    }
    const result = calculateDamage(scenario, data)
    expect(result.targets).toHaveLength(6)
    for (const { lines, combo, fight } of result.targets) {
      // AA #2 = 100*2/(1+100/100). The first cast lands after that attack.
      expect(combo.events.map(e => [e.key, e.time, e.damage])).toEqual([['AA', 1, 100], ['D', 2, 25]])
      expect(combo.total).toBe(125)
      expect(lines.find(line => line.key === 'AA')?.total).toBe(50)
      expect(fight.events[0]?.damage).toBe(50)
    }
    scenario.targets.push({ ...scenario.targets[0]! })
    expect(calculateDamage(scenario, data).targets[0]?.combo.reason).toBe('target')
  })

  it('propagates a failed proc and rejects an unequipped active', () => {
    const { scenario, data, run } = setup(99)
    data.resolveBuild = ({ side }) => side === 'target' ? {} : {
      onCast: ({ step }) => step ? { reason: 'effect' } : {},
    }
    expect(run('AA', 'AA').combo).toMatchObject({ reason: 'effect', total: null, events: [] })
    scenario.combo = [{ key: 'item', itemId: 10 }]
    expect(run().combo.reason).toBe('build')
    scenario.combo = [{ key: 'AA', delay: -1 }]
    expect(run().combo.reason).toBe('timing')
  })

  it('uses the first lethal event and a half-open DPS window, including overkill', () => {
    const { scenario, run } = setup(99, [], { attackSpeed: 0.5 })
    Object.assign(scenario.targets[0]!, { health: 150, shield: 60 })
    scenario.duration = 2
    // 1.5 attacks/s at 0, 2/3, 4/3. 300 potential, 150 HP and 60 shield lost.
    const { fight } = run()
    expect(fight.dps).toBe(150)
    expect(fight.healthLost).toBe(150)
    expect(fight.healthLostPercent).toBe(1)
    expect(fight.timeToKill).toBeCloseTo(4 / 3)
    expect(fight.events.map(e => e.healthLost)).toEqual([40, 100, 10])
    scenario.duration = 1
    expect(run().fight).toMatchObject({ reason: 'horizon', timeToKill: null })
    scenario.duration = 0
    expect(run().fight.dps).toBeNull()
  })

  it('separates expected damage from deterministic lethal timings', () => {
    const { run, scenario } = setup(99, [], { critChance: 0.25 })
    scenario.targets[0]!.health = 150
    // 75% * 100 + 25% * 200 = 125 mean, no deterministic killing hit.
    scenario.crit = 'average'
    expect(run().fight).toMatchObject({ dps: 125, timeToKill: null, reason: 'average' })
    scenario.crit = 'never'
    expect(run().fight.timeToKill).toBe(1)
    scenario.crit = 'always'
    expect(run().fight).toMatchObject({ dps: 200, timeToKill: 0 })
  })

  it('does not feed zero or averaged health into conditional procs', () => {
    const { data, scenario, run } = setup(99)
    data.resolveBuild = ({ side }) => side === 'target' ? {} : {
      bonus: { critChance: 0.25 },
      onCast: c => ({ hits: [{ type: 'magic', amount: c.currentHealth * 0.1 }] }),
    }
    scenario.targets[0]!.health = 100
    // The second attack has no health to read, so the line stops at the kill.
    expect(run('AA', 'AA').combo).toMatchObject({ reason: null, total: 100 })
    expect(run('AA', 'AA').combo.assumptions).toContain('killStep:1')
    scenario.targets[0]!.health = 1000
    scenario.crit = 'average'
    expect(run('AA', 'AA').combo.reason).toBe('randomHealth')
    expect(run('AA').combo.total).toBe(125 + 100)
  })

  it('compares A minus B only on the same target, keeping real zero differences', () => {
    const { scenario, data } = setup(99)
    scenario.targets[0]!.health = 250
    const b = { ...scenario, crit: 'always' as const }
    // A: 100 at 0,1,2. B: 200 at 0,1. TTK difference +1 s.
    expect(compareDamage(scenario, b, data).differences[0]).toMatchObject({ combo: -100, dps: -100, timeToKill: 1 })
    expect(compareDamage(scenario, scenario, data).differences[0]?.combo).toBe(0)
    expect(compareDamage(scenario, { ...b, duration: 2 }, data).differences[0]?.dps).toBeNull()
    expect(compareDamage(scenario, { ...b, combo: [{ key: 'Q' }] }, data).differences[0]?.combo).toBeNull()
    const targets = [{ ...scenario.targets[0]!, armor: 50 }]
    expect(compareDamage(scenario, { ...b, targets }, data).differences[0]).toEqual({
      combo: null, dps: null, timeToKill: null, rotationDps: null, rotationTimeToKill: null,
    })
  })
})
