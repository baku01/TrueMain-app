import { expect, it } from 'vitest'
import { simple, trial } from './batch-cases'
import { calc, card, linear, modified, num, spell, stat } from './motor-fixtures'

it('Kennen consumes the third mark and crits on the fifth attack', () => {
  const { scenario, run } = trial(85, [
    spell('KennenPassive', {}, { MarkDuration: 6 }),
    simple('KennenShurikenHurlMissile1', 75, 0.75),
    spell('KennenBringTheLight', {
      TotalDamageActive: linear(70, 0.8), TotalDamagePassive: linear(35, 0.35, 0, 0.8),
      TotalDamagePassiveCrit: modified('TotalDamagePassive', num(1.4)),
    }),
  ])
  expect(run('Q', 'W').combo.total).toBe(150 + 150)
  expect(run('Q', 'W', 'Q', 'W').combo.reason).toBe('passive')
  scenario.combo = [{ key: 'Q' }, { key: 'W', delay: 6 }]
  expect(run().combo.reason).toBe('passive')
  scenario.crit = 'always'
  expect(run('AA', 'AA', 'AA', 'AA', 'AA').combo.total).toBeCloseTo(5 * 240 + (35 + 35 + 16) * 1.4)
})

it('Twisted Fate counts one attack per card and applies the E attack speed ratio', () => {
  const { scenario, stats, run } = trial(4, [
    spell('CardmasterStack', { BonusDamage: linear(65, 0.4, 0, 0.2) }, { AttackSpeedBonus: 15 }),
    spell('PickACard', { GoldDamage: card('Gold', 0.5) }, { GoldBase: 15, GoldCritMultiplier: 0.25 }),
  ])
  stats.attackspeedratio = 0.5
  // 1 + .5*.15 = 1.075. Seven attacks in six seconds, one 109 proc.
  expect(run().fight.total).toBe(7 * 120 + 109)
  scenario.duration = 9
  // ceil(9 * 1.075) = 10, not ceil(9 * 1.15) = 11.
  expect(run().fight.total).toBe(10 * 120 + 2 * 109)
  scenario.attacker.conditions = { deckStacks: 3 }
  expect(run('W', 'AA').combo.byType).toEqual({ physical: 120, magic: 185 + 109, true: 0 })
  // E is a passive: as a step it adds nothing.
  expect(run('E', 'AA').combo.byType).toEqual({ physical: 120, magic: 109, true: 0 })
})

it('Thresh souls affect spell AP and the fully charged attack exactly once', () => {
  const { scenario, run } = trial(412, [
    spell('ThreshPassiveSouls', {}, { StatValuePerSoul: 1 }), simple('ThreshQ', 100, 0.9),
    spell('ThreshE', { PAttackDamageMax: calc({ __type: 'BuffCounterByCoefficientCalculationPart', mCoefficient: 1.7 },
      stat(0.9, 2)) }, { FullChargeDuration: 10 }),
  ])
  scenario.attacker.conditions = { souls: 10 }
  expect(run('Q', 'AA').combo.total).toBe(100 + 0.9 * 110 + 120 + 17 + 108)
  expect(run('AA', 'AA').combo.total).toBeNull()
  scenario.combo = [{ key: 'AA' }, { key: 'AA', delay: 10 }]
  expect(run().combo.total).toBe(2 * (120 + 125))
  scenario.attacker.ranks.E = 0
  expect(run('AA', 'AA').combo.total).toBe(240)
})

it('Alistar completes E before one empowered attack', () => {
  const { scenario, run } = trial(12, [
    spell('AlistarE', { TotalDamage: linear(80, 0.7), AttackBonusDamage: calc({
      __type: 'ByCharLevelBreakpointsCalculationPart', mLevel1Value: 20, mInitialBonusPerLevel: 15, mBreakpoints: [],
    }) }, { Duration: 5, FullChargeDuration: 5 }),
  ])
  scenario.combo = [{ key: 'E' }, { key: 'AA', delay: 5 }, { key: 'AA' }]
  expect(run().combo.events.map(e => e.damage)).toEqual([150, 120, 20 + 10 * 15, 120])
})

it('Maokai and Sejuani select the empowered total instead of adding the weaker variant', () => {
  const tree = trial(57, [spell('MaokaiE', { TotalEmpoweredDamage: calc(num(100), stat(0.5), stat(0.1, 12, 2)) }, { EmpoweredDoTDuration: 2 })])
  tree.scenario.attacker.conditions = { brush: true }
  expect(tree.run().line('E').total).toBe(100 + 50)
  tree.data.resolveBuild = ({ side }) => side === 'attacker' ? { bonus: { health: 500, abilityPower: 100 } } : {}
  expect(tree.run().line('E').total).toBe(100 + 50 + 50)
  const boar = trial(113, [simple('SejuaniR', 200, 0.8, 'TotalDamageTooltip')])
  boar.scenario.attacker.conditions = { maxRange: true }
  expect(boar.run().line('R').total).toBe(200 + 80)
})

it('Velkoz accounts for both W marks in impact order only', () => {
  const { scenario, run } = trial(161, [
    simple('VelkozQ', 80, 0.9),
    spell('VelkozW', { InitialDamage: linear(30, 0.2), SecondaryDamage: linear(45, 0.25) }),
    spell('VelkozPassive', { TotalDamage: linear(135, 0.65) }, { Duration: 7, MaxStacks: 3 }),
  ])
  expect(run('Q', 'W').combo.total).toBeNull()
  scenario.attacker.conditions = { secondHit: 1 }
  expect(run('Q', 'W').combo.events.map(e => [e.time, e.damage])).toEqual([[0, 170], [0, 50], [1, 70], [1, 200]])
  expect(run('W', 'Q').combo.total).toBeNull()
})

it('Zoe consumes the immediate spell proc once', () => {
  const { run } = trial(142, [simple('ZoePassive', 66, 0.2, 'PassiveDamage')])
  expect(run('R', 'AA', 'AA').combo.total).toBe(2 * 120 + 16 + 5 * 4 + 5 * 6 + 20)
})
