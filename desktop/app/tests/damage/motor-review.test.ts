import { expect, it } from 'vitest'
import { compareDamage } from '~/utils/damage'
import { calc, named, num, setup, spell } from './motor-fixtures'

it('M01: consumes a fractional pool exactly without rounding real HP away', () => {
  const { scenario, run } = setup(99)
  const target = scenario.targets[0]!
  Object.assign(target, { armor: 50, health: 200 })
  // 3 * (100 * 100/150) = 200. The third attack lands at t=2 in both windows.
  for (const duration of [3, 6]) {
    scenario.duration = duration
    const { fight } = run()
    expect(fight.timeToKill).toBe(2)
    expect(fight.events[2]?.healthAfter).toBe(0)
    expect(fight.healthLost).toBe(200)
  }
  scenario.duration = 3
  target.health = 200.001
  expect(run().fight.events[2]?.healthAfter).toBeCloseTo(0.001, 10)
  expect(run().fight.timeToKill).toBeNull()
  target.shield = 200
  // The same three attacks exhaust the shield exactly without consuming HP.
  const { fight } = run()
  expect(fight.healthLost).toBe(0)
  expect(fight.events[2]?.absorbed).toBeCloseTo(200 / 3)
  scenario.duration = 4
  expect(run().fight.events[3]?.absorbed).toBe(0)
})

it('M02: expected potential survives but HP, shield balances and thresholds require branches', () => {
  const { scenario, run } = setup(99, [], { critChance: 0.25 })
  scenario.crit = 'average'
  const target = scenario.targets[0]!
  target.health = 150
  // Potential=.75*100+.25*200=125. Actual expected loss=.75*100+.25*150=112.5.
  const { combo, line, fight } = run()
  for (const row of [combo, line('AA')]) {
    expect(row).toMatchObject({ total: 125, healthLost: null, healthLostPercent: null })
    expect(row.assumptions).toContain('randomHealth')
    expect(row.events[0]).toMatchObject({ damage: 125, healthAfter: null, healthLost: null, absorbed: null })
  }
  expect(fight).toMatchObject({ dps: 125, healthLost: null, timeToKill: null })
  target.shield = 120
  // Shield: .75*0+.25*80=20 expected HP loss, not max(0,125-120)=5.
  expect(run().combo.healthLost).toBeNull()
  expect(run().combo.events[0]?.absorbed).toBeNull()
  const garen = setup(86, [spell('GarenR', {}, { BaseDamage: 125, ExecuteDamage: 0.25 })], { critChance: 0.25 })
  garen.scenario.crit = 'average'
  expect(garen.run('AA', 'R').combo.reason).toBe('randomHealth')
})

it('M02: deterministic 0% and 100% critical chance retain balances and lethal timings', () => {
  for (const critChance of [0, 1]) {
    const { scenario, run } = setup(99, [], { critChance })
    scenario.crit = 'average'
    Object.assign(scenario.targets[0]!, { health: 150, shield: 120 })
    // At 0%: 3*100 >= 270. At 100%: 2*200 >= 270.
    const { combo, fight } = run()
    expect(combo.healthLost).toBe(critChance ? 80 : 0)
    expect(combo.events[0]?.absorbed).toBe(critChance ? 120 : 100)
    expect(fight.timeToKill).toBe(critChance ? 1 : 2)
  }
})

it('M01: Ezreal at 18 lands the 95th attack before the 106-second cutoff', () => {
  const { scenario, stats, run } = setup(81)
  scenario.attacker.level = 18
  Object.assign(stats, { attackdamage: 60, attackdamageperlevel: 3.75, attackspeed: 0.625,
    attackspeedratio: 0.625, attackspeedperlevel: 2.5 })
  const target = scenario.targets[0]!
  Object.assign(target, { armor: 185, health: 4125 })
  // (60+17*3.75)*100/285 = 825/19. Exactly 95 hits consume 4125.
  for (const duration of [106, 107]) {
    scenario.duration = duration
    expect(run().fight.timeToKill).toBeCloseTo(94 / 0.890625, 10)
  }
  scenario.duration = 106
  target.health = 4125.001
  expect(run().fight.timeToKill).toBeNull()
  scenario.duration = 107
  expect(run().fight.timeToKill).toBeCloseTo(95 / 0.890625, 10)
  target.health = 4124.999
  expect(run().fight.timeToKill).toBeCloseTo(94 / 0.890625, 10)
})

it('M01: many fractional hits preserve both sides of a large lethal and shield boundary', () => {
  const { scenario, stats, run } = setup(99)
  // 300 * 1,000,000.125 * 100/150 = 200,000,025 exactly. 300th attack at 299/3.
  Object.assign(stats, { attackdamage: 1000000.125, attackspeed: 3 })
  scenario.duration = 100
  const target = scenario.targets[0]!
  const exact = 200000025
  for (const offset of [-0.001, 0, 0.001]) {
    Object.assign(target, { health: exact + offset, armor: 50 })
    const { fight } = run()
    expect(fight.events).toHaveLength(300)
    expect(fight.timeToKill).toBe(offset > 0 ? null : 299 / 3)
  }
  // A split across two pools also requires 300 hits, not 301.
  Object.assign(target, { health: exact / 2, shield: exact / 2 })
  expect(run().fight.timeToKill).toBe(299 / 3)
  target.shield = exact / 2 + 0.001
  expect(run().fight.timeToKill).toBeNull()
})

it('M04: duplicate scripts, calculation names and values cannot depend on insertion order', () => {
  const record = (n: number) => spell('AhriQ', { TotalDamage: calc(num(n)) })
  const first = record(35)
  const second = record(60)
  const variants = [
    [first, second],
    [spell('AhriQ', { TotalDamage: calc(num(35)), totaldamage: calc(num(60)) })],
    [spell('AhriQ', { TotalDamage: calc(named('BASE')) }, { Base: 35, base: 60 })],
  ]
  const repeated = spell('AhriQ', { TotalDamage: calc(named('Base')) }, { Base: 35 })
  repeated.mSpell.DataValues.push({ name: 'Base', values: [0, 60] })
  variants.push([repeated])
  // Ahri's passes total 2*35=70 or 2*60=120. Neither answer is justified.
  for (const records of variants) {
    for (const order of [records, [...records].reverse()]) {
      const { scenario, data, run } = setup(103, order)
      scenario.combo = [{ key: 'Q' }]
      expect(run().combo).toMatchObject({ reason: 'ambiguous', total: null, events: [] })
      expect(run().line('AA').total).toBe(100)
      expect(compareDamage(scenario, scenario, data).differences[0]?.combo).toBeNull()
    }
  }
})
