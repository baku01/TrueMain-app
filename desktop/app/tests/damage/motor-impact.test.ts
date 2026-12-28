import { describe, expect, it } from 'vitest'
import type { BuildEffects, DamageHit, ImpactChange, ImpactEffect } from '~/utils/damage'
import { controlEnd, tenacity } from '~/utils/damage/control'
import { calc, linear, num, setup, spell } from './motor-fixtures'

/** Hooks on both sides of a Lux (99) with 100 AD and 1 attack per second against 3000 HP. */
function duel(own: BuildEffects, enemy: BuildEffects = {}) {
  const input = setup(99, [
    spell('LuxLightBinding', { TotalDamageTT: linear(80, 0.75) }, { RootDuration: 2 }),
    spell('LuxIlluminationPassive', { TotalDamage: calc(num(50)) }, { DebuffDuration: 6 }),
  ])
  input.data.resolveBuild = ({ side }) => side === 'attacker' ? own : enemy
  return input
}
const row = (hits: { source: string, time: number, damage: number }[]) => hits.map(h => [h.source, h.time, h.damage])

describe('order inside one impact', () => {
  it('sums the bonuses of cast and impact into one factor and multiplies the rest', () => {
    const { run } = duel(
      { onCast: () => ({ amplify: { physical: 0.16 }, multipliers: { physical: 0.5 } }), onImpact: () => ({ amplify: 0.06 }) },
      { onImpact: () => ({ multiplier: 0.9 }) },
    )
    // 100 x 1.22 x 0.5 x 0.9, never 1.16 x 1.06.
    expect(run('AA').combo.total).toBeCloseTo(100 * 1.22 * 0.5 * 0.9)
  })

  it('adds flat resistances of both sides, composes percent reductions, then penetrates', () => {
    const input = duel(
      { bonus: { armorPenPercent: 0.2 }, onImpact: () => ({ armorReductionPercent: 0.3, armor: -10, penetration: { armorPen: 5 } }) },
      { onImpact: () => ({ armorReductionPercent: 0.1, armor: 40 }) },
    )
    input.scenario.targets[0]!.armor = 100
    // (100 - 10 + 40) x 0.7 x 0.9 x 0.8 - 5 = 60.52
    expect(input.run('AA').combo.total).toBeCloseTo(100 * 100 / 160.52)
  })

  it('stores a share after the flat block and pays it back past the shield as true damage', () => {
    const store = { source: '6333', fraction: 0.3, ticks: 3, every: 1 }
    const input = duel({}, { onImpact: () => ({ flat: 10, store }) })
    input.scenario.targets[0]!.armor = 100
    input.scenario.targets[0]!.shield = 20
    // 50 after armor, 40 after the block. 28 now, 4 a second for 3 s.
    const { combo } = input.run('AA')
    expect(row(combo.events)).toEqual([['AA', 0, 28], ['6333', 1, 4], ['6333', 2, 4], ['6333', 3, 4]])
    expect(combo.events.map(e => [e.absorbed, e.healthLost])).toEqual([[20, 8], [0, 4], [0, 4], [0, 4]])
    expect(combo).toMatchObject({ total: 40, byType: { physical: 28, true: 12 }, healthLost: 20 })
  })

  it('cuts a shield before the hit or after it', () => {
    const before = duel({ onImpact: () => ({ shieldKept: 0.5 }) })
    before.scenario.targets[0]!.shield = 100
    expect(before.run('AA').combo.healthLost).toBe(50)
    const later = duel({ afterImpact: () => ({ shieldKept: 0.5 }) })
    later.scenario.targets[0]!.shield = 180
    // 180 - 100 = 80, halved to 40. The second attack costs 60 health.
    expect(later.run('AA', 'AA').combo.healthLost).toBe(60)
  })

  it('lands `before` hits first and lets them share the added penetration', () => {
    const input = duel({
      onImpact: impact => impact.source === 'AA'
        ? { penetration: { armorPen: 50 }, before: [{ type: 'physical', amount: 75, source: '6699' }] }
        : { penetration: { armorPen: 50 }, multiplier: 1 },
    })
    input.scenario.targets[0]!.armor = 100
    const { events } = input.run('AA').combo
    expect(events.map(e => e.source)).toEqual(['6699', 'AA'])
    expect(events[0]!.damage).toBeCloseTo(50)
    expect(events[1]!.damage).toBeCloseTo(100 / 1.5)
  })
})

describe('what an impact sets off', () => {
  const strike = (extra: Partial<DamageHit> = {}): ImpactEffect =>
    ({ hits: [{ type: 'magic', amount: 40, source: '4646', delay: 2, ...extra }] })

  it('schedules a hit from its own instant and gives it a turn of its own', () => {
    const { run } = duel({
      onImpact: () => ({ multiplier: 1 }),
      afterImpact: outcome => outcome.origin === 'cast' && outcome.step === 1 ? strike() : undefined,
    })
    expect(row(run('AA', 'AA').combo.events)).toEqual([['AA', 0, 100], ['AA', 0, 100], ['4646', 2, 40]])
    expect(run('AA', 'AA').fight.events.filter(e => e.source === '4646').map(e => e.time)).toEqual([3])
  })

  it('refuses a born hit that an equipped side does not answer for', () => {
    const silent = duel({ afterImpact: o => o.origin === 'cast' ? strike() : undefined })
    expect(silent.run('AA').combo.total).toBe(140)
    silent.scenario.targets[0]!.items = [{ id: 3047 }]
    expect(silent.run('AA').combo).toMatchObject({ total: null, reason: 'effect' })
  })

  it('executes below the threshold without adding damage', () => {
    const input = duel({ afterImpact: () => ({ execute: { source: '6676', below: 0.05 } }) })
    Object.assign(input.scenario.targets[0]!, { health: 1000, currentHealth: 149 })
    const { combo, fight } = input.run('AA')
    // 49 left of 1000 is under 50.
    expect(combo).toMatchObject({ total: 100, healthLost: 149 })
    expect(combo.events.at(-1)).toMatchObject({ source: '6676', execute: true, damage: 0, healthLost: 49, healthAfter: 0 })
    expect(fight.timeToKill).toBe(0)
    input.scenario.targets[0]!.currentHealth = 150
    expect(input.run('AA').combo.healthLost).toBe(100)
  })

  it('never decides a threshold with averaged critical strikes', () => {
    const { scenario, run } = duel({
      bonus: { critChance: 0.25 },
      afterImpact: () => ({ execute: { source: '6676', below: 0.05 } }),
    })
    scenario.crit = 'average'
    scenario.targets[0]!.health = 125
    expect(run('AA').combo).toMatchObject({ total: 125, healthLost: null })
    expect(run('AA').combo.assumptions).toContain('executeSkipped')
    const reader = duel({ bonus: { critChance: 0.25 }, afterImpact: o => o.healthAfter < 1 ? {} : undefined })
    reader.scenario.crit = 'average'
    expect(reader.run('AA').combo.reason).toBe('randomHealth')
  })

  it('states the assumed order only when a balance was read among simultaneous hits', () => {
    const extra: BuildEffects['onCast'] = () => ({ hits: [{ type: 'true', amount: 1, source: '1' }] })
    expect(duel({ onCast: extra }).run('AA').combo.assumptions).not.toContain('sameInstant')
    const reader = duel({ onCast: extra, onImpact: (i): ImpactChange => ({ multiplier: i.healthBefore > 0 ? 1 : 0 }) })
    expect(reader.run('AA').combo.assumptions).toContain('sameInstant')
  })
})

describe('burns that replace', () => {
  const ticks = (delay = 0): DamageHit[] => [1, 2, 3].map(n =>
    ({ type: 'magic', amount: 10, source: '6653', delay: delay + n, renew: { group: 'burn', delay } }))

  it('drops the ticks still to come, keeping the one that lands with the new application', () => {
    const { scenario, run } = duel({ onCast: () => ({ hits: ticks() }) })
    scenario.combo = [{ key: 'AA' }, { key: 'AA', delay: 1 }]
    expect(run().combo.events.filter(e => e.source === '6653').map(e => e.time)).toEqual([1, 2, 3, 4])
  })

  it('orders applications by when they land, not by when they were cast', () => {
    // The first cast applies at 2 s, the second at 0.5 s.
    const { scenario, run } = duel({ onCast: c => ({ hits: ticks(c.step ? 0 : 2) }) })
    scenario.combo = [{ key: 'AA' }, { key: 'AA', delay: 0.5 }]
    // 1.5 from the second. Its 2.5 and 3.5 are gone, then 3, 4, 5 from the first.
    expect(run().combo.events.filter(e => e.source === '6653').map(e => e.time)).toEqual([1.5, 3, 4, 5])
  })
})

describe('stats between actions', () => {
  it('reads stacks before the action and times the next attack after it', () => {
    const { run } = duel({
      statsAt: ({ counters }) => ({ attackSpeedRatio: counters.stacks ?? 0, bonus: { attackDamage: 10 * (counters.stacks ?? 0) } }),
      onCast: ({ counters }) => {
        counters.stacks = Math.min(1, (counters.stacks ?? 0) + 1)
        return {}
      },
    })
    const { fight } = run()
    // One attack a second becomes two once the first has granted the stack.
    expect(fight.events.slice(0, 4).map(e => [e.time, e.damage])).toEqual([[0, 100], [0.5, 110], [1, 110], [1.5, 110]])
    expect(fight.events).toHaveLength(12)
  })

  it('caps attack speed unless told otherwise and forbids writing while measuring', () => {
    const fast = (uncapped: boolean) => duel({ statsAt: () => ({ attackSpeedRatio: 3, uncapped }) }).run().fight
    expect(fast(false)).toMatchObject({ dps: null, reason: 'fight' })
    expect(fast(true).events).toHaveLength(24)
    const writer = duel({
      statsAt: ({ counters }) => {
        counters.n = 1
        return {}
      },
    })
    expect(writer.run('AA').combo.total).toBe(100)
    expect(writer.run().fight.total).toBeNull()
  })
})

describe('tenacity', () => {
  it('shortens what it may, down to 0.3 s, and composes one group', () => {
    const both = tenacity({ items: [{ id: 3111 }], runes: [{ id: 5013 }] })
    expect(both).toBeCloseTo(1 - 0.7 * 0.85)
    expect(controlEnd('root', 1, 2, both)).toBeCloseTo(1 + 2 * 0.595)
    expect(controlEnd('stun', 0, 0.4, 0.5)).toBe(0.3)
    expect(controlEnd('slow', 0, 0.25, 0.5)).toBe(0.25)
    for (const kind of ['airborne', 'suppress', 'drowsy', 'nearsight', 'stasis'] as const)
      expect(controlEnd(kind, 0, 2, both)).toBe(2)
  })

  it('reaches the control of a champion and of an effect', () => {
    const seen: unknown[] = []
    const input = duel({
      onCast: c => c.key === 'AA' && !c.step ? { controls: [{ kind: 'silence', seconds: 1, source: 'x' }] } : {},
      onImpact: (impact) => {
        seen.push([impact.time, [...impact.controls], impact.immobilized])
        return undefined
      },
    })
    input.scenario.combo = [{ key: 'AA' }, { key: 'AA', delay: 0.6 }, { key: 'AA', delay: 0.2 }]
    input.run()
    // Isolated lines run first, so only the timed combo carries these instants.
    // Lux's attacks control nothing and the silence states its kind and length,
    // so every source is known. A silence is no immobilization.
    expect(seen).toContainEqual([0.6, ['silence'], false])
    input.scenario.targets[0]!.items = [{ id: 3111 }]
    seen.length = 0
    input.run()
    expect(seen).toContainEqual([0.8, [], false])
    // The slow of Blade of the Ruined King has no declared length here, so nothing proves an absence.
    input.scenario.attacker.items = [{ id: 3153 }]
    seen.length = 0
    input.run()
    expect(seen).toContainEqual([0.8, [], undefined])
    expect(seen).not.toContainEqual([0.8, [], false])
    input.scenario.attacker.items = []
    input.scenario.combo = [{ key: 'Q' }]
    expect(input.run().combo.events[0]?.control).toEqual({ kind: 'root', start: 0, end: expect.closeTo(1.4) })
  })

  it('ends sleep on the first hit above 10 that is not periodic', () => {
    const states: unknown[] = []
    const play = (extra: Partial<DamageHit>) => {
      const input = duel({
        onCast: c => c.step === 0
          ? { controls: [{ kind: 'sleep', seconds: 5, source: 'x' }] }
          : c.step === 1 ? { hits: [{ type: 'true', amount: 20, source: 'y', ...extra }] } : {},
        onImpact: (impact) => {
          if (impact.step === 2 && impact.time === 2) states.push(impact.immobilized)
          return undefined
        },
      })
      // The second step deals only the hit under test. The fight must not reach a third.
      input.scenario.attacker.spells = [14]
      input.scenario.duration = 1
      input.scenario.combo = [{ key: 'AA' }, { key: 'D', delay: 1 }, { key: 'AA', delay: 1 }]
      input.run()
    }
    play({ periodic: true })
    play({})
    expect(states).toEqual([true, false])
  })

  it('wakes the target with a hit that carries its own control', () => {
    const states: unknown[] = []
    const input = duel({
      onCast: c => c.step === 0 ? { controls: [{ kind: 'sleep', seconds: 5, source: 'x' }] } : {},
      onImpact: (impact) => {
        if (impact.step === 2) states.push(impact.immobilized)
        return undefined
      },
    })
    input.scenario.duration = 1
    // Lux Q at 1 s ends the sleep and roots until 3 s.
    for (const delay of [1.5, 2.5]) {
      input.scenario.combo = [{ key: 'AA' }, { key: 'Q', delay: 1 }, { key: 'AA', delay }]
      input.run()
    }
    // Lux's own mark adds a second impact to each attack.
    expect([...new Set(states)]).toEqual([true, false])
  })

  it('knows that the silence of Garen Q is the only control of his kit', () => {
    const states: unknown[] = []
    const input = setup(86, [spell('GarenQ', { TotalDamage: linear(30, 0, 1.5) }, { SilenceDuration: 1.5 })], {})
    input.data.resolveBuild = ({ side }) => side === 'attacker' ? {
      onImpact: ({ step, controls, controlsKnown }) => {
        if (step) states.push([controls, controlsKnown])
        return undefined
      },
    } : {}
    input.scenario.duration = 0.5
    input.scenario.combo = [{ key: 'Q' }, { key: 'AA', delay: 1 }, { key: 'AA', delay: 1 }]
    input.run()
    expect(states).toEqual([[['silence'], true], [[], true]])
  })
})
