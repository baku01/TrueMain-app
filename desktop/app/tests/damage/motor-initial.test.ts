import { expect, it } from 'vitest'
import { calculateDamage, headshotWindow } from '~/utils/damage'
import { trial } from './batch-cases'
import { calc, linear, num, setup, spell, stat } from './motor-fixtures'

it('initial marks belong to one target, expire at equality, and are consumed once', () => {
  const { scenario, data, run } = setup(67, [
    spell('VayneSilveredBolts', { TotalDamage: calc(num(0.04)) }, { DamageFloor: 40, DebuffDuration: 3.5 }),
  ])
  const first = scenario.targets[0]!
  scenario.targets.push({ ...first })
  first.marks = [{ key: 'vayne', stacks: 2, remaining: 1.2 }]
  scenario.combo = [{ key: 'AA', delay: 1.199 }, { key: 'AA' }]
  // Only target one takes 4% of 3000 once.
  expect(calculateDamage(scenario, data).targets.map(t => t.combo.total)).toEqual([320, 200])
  scenario.combo[0]!.delay = 1.2
  expect(run().combo.total).toBe(200)
  first.marks[0]!.stacks = 3
  expect(run().combo.reason).toBe('stacks')
  first.marks[0]!.stacks = 2
  first.marks[0]!.remaining = 4
  expect(run().combo.reason).toBe('timing')
})

it('Ziggs shortens the remaining cooldown on each cast, then starts a new one', () => {
  const passive = spell('ZiggsPassiveBuff', { TotalDamage: linear(80, 0.5), SpellCdr: calc(num(5)) })
  Object.assign(passive.mSpell, { cooldownTime: [12, 12] })
  const { scenario, run } = setup(115, [passive, spell('ZiggsQ', { TotalDamage: linear(80, 0.6) })])
  scenario.attacker.initial = [{ key: 'fuse', stacks: 1, remaining: 6 }]
  scenario.combo = [{ key: 'Q' }, { key: 'AA', delay: 1 }, { key: 'AA', delay: 11 }, { key: 'AA', delay: 1 }]
  // Ready at 6-5=1 and 1+12=13.
  expect(run().combo.total).toBe(140 + 300 + 2 * 130)
})

it('Caitlyn distinguishes trap and net headshots and charges twice in brush', () => {
  const { scenario, run } = trial(51, [
    spell('CaitlynPassive', { HeadShotBonusDamage: calc(stat(0.7, 2)) }, { AttacksPerHeadshot: 5, BrushStackBonus: 1 }),
    spell('CaitlynW', { HeadShotBonusDamage: linear(35, 0, 0, 0.3) }),
  ])
  const target = scenario.targets[0]!
  target.marks = [{ key: 'trap', stacks: 1, remaining: 1 }]
  expect(run('AA', 'AA').combo.total).toBe(240 + 0.7 * 120 + 35 + 0.3 * 20)
  target.marks[0]!.key = 'net'
  expect(run('AA').combo.total).toBe(120 + 84)
  delete target.marks
  scenario.attacker.initial = [{ key: 'headshot', stacks: 3 }]
  scenario.attacker.conditions = { brush: true }
  expect(run('AA', 'AA').combo.total).toBe(240 + 84)
  scenario.attacker.initial[0]!.stacks = 4
  expect(run('AA').combo.total).toBe(204)
  scenario.attacker.initial[0]!.stacks = 0
  expect(run('AA', 'AA', 'AA').combo.total).toBe(360 + 84)
  scenario.attacker.conditions = {}
  scenario.attacker.initial[0]!.stacks = 4
  target.marks = [{ key: 'net', stacks: 1, remaining: 1.8 }]
  expect(run('AA', 'AA').combo.total).toBe(2 * (120 + 84))
  target.marks[0]!.remaining = 3
  expect(run('AA').combo.reason).toBe('timing')
  delete target.marks
  // The published limit is the longest mark the kit accepts.
  scenario.attacker.initial[0]!.stacks = 0
  scenario.attacker.conditions = { trapped: true, markSeconds: headshotWindow }
  scenario.combo = [{ key: 'W' }, { key: 'AA', delay: 1.799 }]
  expect(run().combo.total).toBeCloseTo(120 + 84 + 41)
  scenario.combo[1]!.delay = 1.8
  expect(run().combo.total).toBe(120)
  scenario.attacker.conditions.markSeconds = headshotWindow + 0.001
  expect(run().combo.reason).toBe('timing')
})
