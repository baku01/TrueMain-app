import { expect, it } from 'vitest'
import { after, compareTime, elapsed, ticks } from '~/utils/damage/clock'
import { linear, setup, spell } from './motor-fixtures'

it('adds and subtracts original decimal offsets, including nonzero origins', () => {
  expect(after(0.1, 0.2)).toBe(0.3)
  expect(after(after(2.3, 2.4), 1.3)).toBe(6)
  expect(elapsed(2.3, 0.3)).toBe(2)
  expect(after(1.1, 1.5)).toBe(2.6)
  expect(after(0.3333333, 0.3333333)).toBe(0.6666666)
  expect(compareTime(0.1 + 0.2, 0.3)).toBe(0)
  expect(compareTime(0.4999996, 0.5)).toBe(-1)
  expect(ticks(0.000001)).toBe(1)
  expect(() => ticks(Infinity)).toThrow('timing')
})

it('flushes a delayed tick at exactly the next cast before testing its HP threshold', () => {
  const { scenario, data, run } = setup(99)
  data.resolveBuild = ({ side }) => side === 'target' ? {} : {
    onCast: ({ step, currentHealth }) => step === 0
      ? { hits: [{ type: 'magic', amount: 50, delay: 0.2 }] }
      : { multipliers: { physical: currentHealth <= 2850 ? 2 : 1 } },
  }
  scenario.combo = [{ key: 'AA', delay: 0.1 }, { key: 'AA', delay: 0.2 }]
  // First 100 then 50 at .3, so the .3 attack deals 200.
  expect(run().combo.events.map(e => [e.time, e.damage])).toEqual([[0.1, 100], [0.3, 50], [0.3, 200]])
})

it('expires a Lux mark at a split six-second delay', () => {
  const { scenario, run } = setup(99, [
    spell('LuxLightBinding', { TotalDamageTT: linear(80, 0.75) }),
    spell('LuxIlluminationPassive', { TotalDamage: linear(130, 0.35) }, { DebuffDuration: 6 }),
  ])
  scenario.combo = [{ key: 'Q' }, { key: 'W', delay: 2.3 }, { key: 'W', delay: 2.4 }, { key: 'AA', delay: 1.3 }]
  // At 6 seconds no 165 passive.
  expect(run().combo.total).toBe(155 + 100)
})

it('ends the full channel when its last impact lands, preserving the analytic AA cadence', () => {
  const { run, scenario } = setup(21, [
    spell('MissFortuneBulletTime', { PhysicalDamagePerWave: linear(20, 0.25, 0.6) }, { BaseWaves: 14, BaseChannelDuration: 3 }),
  ], { abilityPower: 100, attackSpeed: 2 })
  scenario.attacker.conditions = { sameTarget: true }
  scenario.combo = [{ key: 'R', delay: 0.1 }, { key: 'AA', delay: 3 }]
  scenario.duration = 1
  // 14 * (20+25+60) + 100. Attack times are not multiples of a rounded 1/3.
  const { combo, fight } = run()
  expect(combo.total).toBe(1570)
  expect(fight.events.map(e => e.time)).toEqual([0, 1 / 3, 2 / 3])
  scenario.combo[1]!.delay = 2.999
  expect(run().combo.reason).toBe('timing')
})

it('expires preset Silver Bolts from time zero, then restarts the window on each attack', () => {
  const { run, scenario } = setup(67, [
    spell('VayneSilveredBolts', { TotalDamage: linear(0.04, 0) }, { DamageFloor: 40, DebuffDuration: 3.5 }),
    spell('VayneInquisition', {}, { BaseDuration: 8, BonusAttackDamage: 35 }),
  ])
  scenario.attacker.conditions = { silverStacks: 2 }
  // 2 preset stacks + 1 attack at 3.499 proc 4% * 3000 = 120 true.
  scenario.combo = [{ key: 'AA', delay: 3.499 }]
  expect(run().combo.total).toBe(100 + 120)
  scenario.combo[0]!.delay = 3.5
  expect(run().combo.total).toBe(100)
  scenario.combo[0]!.delay = 4
  expect(run().combo.total).toBe(100)
  // R is not a Silver Bolts hit. First AA at 3.5 starts a fresh stack.
  scenario.combo = [{ key: 'R', delay: 1.2 }, { key: 'AA', delay: 2.3 }, { key: 'AA', delay: 3.4 }, { key: 'AA', delay: 0.1 }]
  expect(run().combo.events.filter(e => e.source === 'W').map(e => [e.step, e.damage])).toEqual([[3, 120]])
})

it('keeps an earlier echo ahead of a true tie but behind a distinct sub-microsecond attack', () => {
  const { scenario, data, run } = setup(25, [spell('MorganaQ', { TotalDamage: linear(300, 0.9) })])
  scenario.targets[0]!.health = 2000
  scenario.attacker.spells = [4]
  data.resolveBuild = ({ side }) => side === 'target' ? {} : {
    bonus: { abilityPower: 100, attackDamage: 40 },
    onCast: c => ({
      hits: c.key === 'Q'
        ? Array.from({ length: 6 }, (_, i) => ({ source: '6655', amount: i ? 16 : 80, delay: i / 4, type: 'magic' as const }))
        : c.key === 'AA' ? [{ source: '3153', type: 'physical', amount: c.currentHealth * 0.06 }] : [],
    }),
  }
  scenario.combo = [{ key: 'Q' }, { key: 'E', delay: 0.3333333 }, { key: 'D', delay: 0.3333333 }, { key: 'AA', delay: 0.3333334 }]
  // 3333333 + 3333333 + 3333334 = 10^7. Four echoes have already landed.
  const tie = run().combo
  expect(tie.events.find(e => e.source === '3153')?.damage).toBeCloseTo(1466 * 0.06)
  expect(tie.total).toBeCloseTo(777.96)
  scenario.combo = [{ key: 'Q' }, { key: 'AA', delay: 0.4999996 }]
  // 4999996 < 5000000. Only the first echo lands before the attack.
  expect(run().combo.events.find(e => e.source === '3153')?.damage).toBeCloseTo(1514 * 0.06)
})
