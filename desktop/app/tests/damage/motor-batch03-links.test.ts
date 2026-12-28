import { expect, it } from 'vitest'
import { calc, named, num, setup, spell } from './motor-fixtures'

// What the shared files do for the tanks: passives, slows and reactivations.

it("applies Death's Grasp to every hit, by the rank of E", () => {
  const { scenario, run } = setup(82, [
    spell('MordekaiserQ', { EmpoweredDamageTooltip: calc(named('QBaseDamage')) }, { QBaseDamage: [80, 115, 150, 185, 220] }),
    spell('MordekaiserPassive', {}, { CombatTrackingDuration: 4, MaximumStacks: 3 }),
    spell('MordekaiserE', {}, { MagicPen: [0.05, 0.075, 0.1, 0.125, 0.15] }),
  ])
  scenario.targets = [{ kind: 'dummy', health: 3000, armor: 0, magicResist: 100 }]
  // 80 against 95 magic resist, and against 85.
  expect(run('Q').combo.total).toBeCloseTo(80 / 1.95)
  scenario.attacker.ranks.E = 5
  expect(run('Q').combo.total).toBeCloseTo(80 / 1.85)
  scenario.attacker.ranks.E = 0
  expect(run('Q').combo.total).toBeCloseTo(40)
})

it('starts the slow of Volibear when each hit lands', () => {
  const { run } = setup(106, [
    spell('VolibearP', { AttackSpeedCalc: calc(num(0.05)) }, { BuffDuration: 6 }),
    spell('VolibearE', { TotalDamageTooltip: calc(num(80)) }, { PercentDamage: 0.11, SlowDuration: 2 }),
    spell('VolibearR', { SweetSpotDamageTooltip: calc(num(300)) }, { TransformDuration: 12, HealthAmount: 175, SlowDuration: 1 }),
  ])
  expect(run('E').combo.events[0]?.control).toEqual({ kind: 'slow', start: 2, end: 4 })
  expect(run('R').combo.events[0]?.control).toEqual({ kind: 'slow', start: 1, end: 2 })
})

it('counts one cast of Sion for the press and the release', () => {
  const { scenario, run } = setup(14, [
    spell('SionW', { TotalDamage: calc(num(40)) }, { MaxHPDamageRatio: 14, DetonateRecastCooldown: 3 }),
  ])
  // 40 + 14% of 3000. The second press is the detonation the first one already holds.
  scenario.combo = [{ key: 'W' }, { key: 'W', delay: 3 }]
  expect(run().combo.total).toBeCloseTo(460)
})
