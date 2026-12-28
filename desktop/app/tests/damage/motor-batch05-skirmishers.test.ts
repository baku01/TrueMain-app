import { expect, it } from 'vitest'
import { calc, modified, named, num, setup, spell, stat } from './motor-fixtures'

const all = (value: number) => Array<number>(5).fill(value)
const byName = (mDataValue: string, mStat = 0, mStatFormula = 0) =>
  ({ __type: 'StatByNamedDataValueCalculationPart', mStat, mDataValue, mStatFormula })

// Every champion: 100 base + 50 bonus AD, level 11, 3000 HP dummy, no resists.
const yi = () => setup(11, [
  spell('MasterYiPassive', { TotalDamage: calc(stat(0.5, 2)) }, { AttackCount: all(4), StackDuration: all(4) }),
  spell('AlphaStrike', {
    TotalDamage: calc(named('BaseDamage'), byName('AttackDamageRatio', 2)),
    SubesquentDamage: modified('TotalDamage', named('SubsequentHitMultiplier')),
  }, {
    BaseDamage: [20, 40, 60, 80, 100], AttackDamageRatio: all(0.6), SubsequentHitMultiplier: all(0.25),
    AlphaStrikeBounces: all(4), BonusCritDamageRatio: all(1), BaseOnHitMultiplier: all(0.75), BasicAttackCDR: all(1),
  }),
  spell('WujuStyle', { TotalDamage: calc(named('BaseDamage'), byName('ADRatio', 2, 2)) },
    { BaseDamage: [20, 25, 30, 35, 40], ADRatio: all(0.35), Duration: all(5) }),
  spell('Highlander', {}, { RASBonus: [25, 45, 65, 85, 105], RDuration: all(7) }),
], { attackDamage: 50 })

it('Master Yi strikes twice on every fourth attack', () => {
  const { scenario, run } = yi()
  expect(run('AA').combo.total).toBeCloseTo(150)
  expect(run('AA', 'AA', 'AA', 'AA').combo.total).toBeCloseTo(600 + 75)
  // The second strike is the first stack of the next count: the seventh attack is double again.
  expect(run('AA', 'AA', 'AA', 'AA', 'AA', 'AA', 'AA').combo.total).toBeCloseTo(1050 + 150)
  scenario.combo = [{ key: 'AA' }, { key: 'AA' }, { key: 'AA' }, { key: 'AA', delay: 4.5 }]
  expect(run().combo.total).toBeCloseTo(600)
  scenario.attacker.initial = [{ key: 'doubleStrike', stacks: 3, remaining: 4 }]
  expect(run('AA').combo.total).toBeCloseTo(225)
})

it('Master Yi marks four times with Alpha Strike, carrying Wuju Style at the on-hit share', () => {
  const { scenario, run } = yi()
  // Q = 20 + 0.6 x 150 = 110, then three times a quarter.
  expect(run('Q').combo.total).toBeCloseTo(192.5)
  // Wuju Style = 20 + 0.35 x 50 = 37.5: 75% on the first mark, a quarter of that on the rest.
  expect(run().line('E').total).toBeCloseTo(187.5)
  expect(run('E', 'Q').combo.total).toBeCloseTo(192.5 + 28.125 + 21.09375)
  // A step without a delay waits for the strikes to end. A stated one is kept, and he cannot attack then.
  expect(run('Q', 'AA').combo.total).toBeCloseTo(342.5)
  scenario.combo = [{ key: 'Q' }, { key: 'AA', delay: 1 }]
  expect(run().combo.reason).toBe('timing')
  scenario.combo = [{ key: 'Q' }, { key: 'AA', delay: 1.1 }]
  expect(run().combo.total).toBeCloseTo(342.5)
  // Alpha Strike refreshes Wuju Style: it still holds 10 s after E.
  scenario.combo = [{ key: 'E' }, { key: 'Q', delay: 4 }, { key: 'AA', delay: 6 }]
  expect(run().combo.total).toBeCloseTo(192.5 + 28.125 + 21.09375 + 187.5)
  expect(run('E', 'E').combo.reason).toBe('timing')
  scenario.crit = 'always'
  expect(run('Q').combo.total).toBeCloseTo(385)
  scenario.attacker.items = [{ id: 3153 }]
  expect(run('Q').combo.reason).toBe('effect')
})

const tryndamere = () => setup(23, [
  spell('TryndamerePassive', { PassiveCritConversionTooltip: calc(num(0.5)) }),
  spell('TryndamereE', { TotalDamage: calc(named('Damage'), byName('ADRatio', 2, 2), byName('APRatio')) }, {
    Damage: [80, 120, 160, 200, 240], ADRatio: all(1), APRatio: all(0.8), ChampFuryGain: all(5), ChampCDRefund: all(1.5),
  }),
  spell('UndyingRage', {}, { TryndRFuryGain: [50, 75, 100, 125, 150] }),
], { attackDamage: 50 })

it('Tryndamere turns Fury into critical chance, followed attack by attack', () => {
  const { scenario, run } = tryndamere()
  scenario.crit = 'average'
  expect(run('AA').combo.total).toBeCloseTo(150)
  scenario.attacker.conditions = { fury: 40 }
  // 20% on the first attack. Then 50 Fury one time in five, 45 the rest: 23% on average.
  expect(run('AA').combo.total).toBeCloseTo(180)
  expect(run('AA', 'AA').combo.total).toBeCloseTo(180 + 184.5)
  scenario.attacker.conditions = { fury: 100 }
  expect(run('AA').combo.total).toBeCloseTo(225)
  // Bloodlust spends it all.
  expect(run('Q', 'AA').combo.total).toBeCloseTo(150)
  scenario.attacker.conditions = { fury: 7 }
  expect(run('AA').combo.reason).toBe('stacks')
  scenario.attacker.conditions = { fury: 40 }
  scenario.combo = [{ key: 'AA', delay: 9 }]
  expect(run().combo.reason).toBe('timing')
})

it('Tryndamere gains Fury from Spinning Slash and Undying Rage', () => {
  const { scenario, run } = tryndamere()
  // E = 80 + 50. Five Fury add 2.5%, fifty add 25%.
  expect(run('E').combo.total).toBeCloseTo(130)
  scenario.crit = 'average'
  expect(run('E', 'AA').combo.total).toBeCloseTo(130 + 153.75)
  expect(run('R', 'AA').combo.total).toBeCloseTo(187.5)
  scenario.crit = 'always'
  expect(run('AA').combo.total).toBeCloseTo(300)
  scenario.attacker.ranks.E = 5
  expect(run('E').combo.total).toBeCloseTo(290)
})
