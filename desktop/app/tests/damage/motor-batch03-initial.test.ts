import { expect, it } from 'vitest'
import { calc, num, setup, spell } from './motor-fixtures'

// 100 AD and nothing else, no resists. Every attack is 100 on its own.
it('Diana cleaves at once with two stacks declared, and not once they run out', () => {
  const { scenario, run } = setup(131, [spell('DianaPassive', {
    CleaveDamage: calc(num(100)), BonusAS: calc(num(0)),
  }, { AttackCount: 3 })], {})
  const none = 'Diana starts without Moonsilver stacks'
  expect(run('AA').combo.total).toBeCloseTo(100)
  expect(run('AA').combo.assumptions).toContain(none)
  scenario.attacker.initial = [{ key: 'moon', stacks: 2, remaining: 1.5 }]
  expect(run('AA').combo.assumptions).not.toContain(none)
  expect(run('AA', 'AA').combo.total).toBeCloseTo(300)
  scenario.combo = [{ key: 'AA', delay: 2 }]
  expect(run().combo.total).toBeCloseTo(100)
})

it('Talon bleeds a target that starts with three wounds', () => {
  const { scenario, run } = setup(91, [spell('TalonPassive', { BleedDamage: calc(num(80)) },
    { StackDuration: 6, BleedDuration: 2 })], {})
  expect(run('AA').combo.total).toBeCloseTo(100)
  scenario.targets[0]!.marks = [{ key: 'wounds', stacks: 3, remaining: 6 }]
  expect(run('AA').combo.total).toBeCloseTo(180)
  // An attack adds no wound: two are not enough.
  scenario.targets[0]!.marks[0]!.stacks = 2
  expect(run('AA').combo.total).toBeCloseTo(100)
})

it('Ekko pops Resonance on the first attack with two stacks declared', () => {
  const { scenario, run } = setup(245, [
    spell('EkkoPassive', { ThreeHitDamage: calc(num(105)) }, { LockoutTime: 4 }),
    spell('EkkoW', {}, { BelowHealthThreshold: 0.3 }),
  ], {})
  expect(run('AA').combo.total).toBeCloseTo(100)
  scenario.targets[0]!.marks = [{ key: 'resonance', stacks: 2, remaining: 1 }]
  expect(run('AA').combo.total).toBeCloseTo(205)
  scenario.combo = [{ key: 'AA', delay: 1.5 }]
  expect(run().combo.total).toBeCloseTo(100)
})
