import { expect, it } from 'vitest'
import type { BuildEffects } from '~/utils/damage'
import { prepare } from '~/utils/damage/prepare'
import { calc, named, num, setup, spell } from './motor-fixtures'

// What the shared files do for these champions: passives applied with the build, a kit's own critical
// chance and controls. 100 AD, level 11, one attack a second, 3000 HP dummy, no resists.

type Input = ReturnType<typeof setup>

const speed = ({ data, scenario }: Input) => prepare(scenario, scenario.targets[0]!, data).own.stats.attackSpeed

const tryndamere = () => setup(23, [
  spell('TryndamerePassive', { PassiveCritConversionTooltip: calc(num(0.5)) }),
  spell('TryndamereQ', {}, { MaximumBonusAD: [20, 35, 50, 65, 80], RemainingHealthThreshold: 0.1 }),
], {})

it('gives Tryndamere attack damage for his missing health, all of it at 10%', () => {
  const { scenario, run } = tryndamere()
  const at = (attackerHealthFraction?: number) => {
    scenario.attacker.conditions = attackerHealthFraction == null ? {} : { attackerHealthFraction }
    return run('AA').combo
  }
  expect(at().total).toBeCloseTo(100)
  expect(at().assumptions).toContain('Own health: full, not declared')
  expect(at(1).total).toBeCloseTo(100)
  expect(at(1).assumptions).not.toContain('Own health: full, not declared')
  expect(at(0.55).total).toBeCloseTo(110)
  expect(at(0.1).total).toBeCloseTo(120)
  expect(at(0.05).total).toBeCloseTo(120)
  // It is read once, so no step can state another.
  scenario.attacker.conditions = { attackerHealthFraction: 0.55 }
  scenario.combo = [{ key: 'AA', conditions: { attackerHealthFraction: 0.1 } }]
  expect(run().combo.reason).toBe('variant')
  scenario.attacker.ranks.Q = 0
  expect(at(0.1).total).toBeCloseTo(100)
})

it('says that Fury makes a strike random although the build gives no critical chance', () => {
  const { scenario, run } = tryndamere()
  scenario.attacker.conditions = { fury: 40 }
  expect(run('AA').combo.assumptions).not.toContain('expected')
  scenario.crit = 'average'
  const { combo } = run('AA')
  expect(combo.total).toBeCloseTo(120)
  expect(combo.healthLost).toBeNull()
  expect(combo.assumptions).toEqual(expect.arrayContaining(['expected', 'randomHealth']))
  scenario.attacker.conditions = { fury: 0 }
  expect(run('AA').combo.healthLost).toBeCloseTo(100)
})

it('gives Olaf attack speed for his missing health, all of it at 30%', () => {
  const input = setup(2, [
    spell('OlafBerzerkerRage', { MaxAttackSpeed: calc(num(0.5)) }, { MaxStatsThreshold: 0.3 }),
  ])
  expect(speed(input)).toBeCloseTo(1)
  input.scenario.attacker.conditions = { attackerHealthFraction: 0.65 }
  expect(speed(input)).toBeCloseTo(1.25)
  input.scenario.attacker.conditions = { attackerHealthFraction: 0.2 }
  expect(speed(input)).toBeCloseTo(1.5)
})

it('gives Nocturne the permanent attack speed of W once it is learned', () => {
  const input = setup(56, [spell('NocturneShroudofDarkness', {}, { ActiveAS: [30, 35, 40, 45, 50] })])
  expect(speed(input)).toBeCloseTo(1.3)
  input.scenario.attacker.ranks.W = 0
  expect(speed(input)).toBeCloseTo(1)
})

it('turns the bonus move speed of Hecarim into attack damage', () => {
  const { scenario, stats, data, run } = setup(120, [
    spell('HecarimPassive', {
      BonusAD: calc({ __type: 'StatBySubPartCalculationPart', mStat: 7, mStatFormula: 2, mSubpart: num(0.2) }),
    }),
  ], {})
  Object.assign(stats, { movespeed: 345 })
  const wear = (effects: BuildEffects) => {
    data.resolveBuild = ({ side }) => side === 'attacker' ? effects : {}
    return run('AA').combo
  }
  expect(wear({}).total).toBeCloseTo(100)
  expect(wear({}).assumptions).toContain('Warpath counts no bonus move speed')
  scenario.attacker.conditions = { bonusMoveSpeed: 45 }
  expect(wear({}).total).toBeCloseTo(109)
  // The build knows better: 345 + 45, then 390 x 1.1 = 429, which the first cap turns into 426.2.
  expect(wear({ moveSpeedFlat: 45, moveSpeedPercent: 0 }).total).toBeCloseTo(109)
  expect(wear({ moveSpeedFlat: 45, moveSpeedPercent: 0.1 }).total).toBeCloseTo(100 + 0.2 * 81.2)
  // Speed that comes and goes stays out, and the line says so.
  const standing = wear({ standingSpeed: { flat: 45, percent: 0 } })
  expect(standing.total).toBeCloseTo(109)
  expect(standing.assumptions).toContain('Warpath leaves out move speed that items and runes only give for a time')
})

it('times the root of Zyra E from its own hit', () => {
  const { run } = setup(143, [spell('ZyraE', { TotalDamage: calc(named('Base')) }, { Base: 60, RootDuration: [1, 1.25, 1.5, 1.75, 2] })])
  expect(run('E').combo.events[0]!.control).toMatchObject({ kind: 'root', start: 0, end: 1 })
})
