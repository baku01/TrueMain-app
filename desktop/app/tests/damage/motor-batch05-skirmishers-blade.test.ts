import { expect, it } from 'vitest'
import { calc, modified, named, num, setup, spell, stat } from './motor-fixtures'

const all = (value: number) => Array<number>(5).fill(value)
const byName = (mDataValue: string, mStat = 0, mStatFormula = 0) =>
  ({ __type: 'StatByNamedDataValueCalculationPart', mStat, mDataValue, mStatFormula })

// Every champion: 100 base + 50 bonus AD, 100 AP, level 11, 3000 HP dummy, no resists.
const gwen = () => setup(887, [
  spell('GwenP', { Share: calc(num(1), stat(0.006)), PercentHealth1000Cuts: modified('Share', num(0.01)) }),
  spell('GwenQ', {
    MiniSwipeDamage: calc(named('MiniSwipeBaseDamage'), byName('MiniSwipeAPRatio')),
    FinalSwipeDamage: calc(named('SwipeDamageBase'), byName('APRatio')),
  }, {
    MiniSwipeBaseDamage: [10, 14, 18, 22, 26], MiniSwipeAPRatio: all(0.05), SwipeDamageBase: [60, 85, 110, 135, 160],
    APRatio: all(0.35), TrueDamageConversion: all(0.5), BuffDuration: all(6),
  }),
  spell('GwenE', { BonusAttackSpeed: calc(num(0.3)), OnHitDamage: calc(named('BaseDamage'), stat(0.2)) },
    { BaseDamage: all(15), BuffDuration: all(4), CDRefund: [0.25, 0.35, 0.45, 0.55, 0.65] }),
  spell('GwenR', { TotalDamage: calc(named('BaseDamage'), stat(0.1)) },
    { BaseDamage: [30, 50, 70, 90, 110], LockoutTime: all(1) }),
], { abilityPower: 100, attackDamage: 50 })

// (1% + 0.6% per 100 AP) of 3000.
const cut = 48

it('Gwen spends her Snippy stacks on Snip Snip!', () => {
  const { scenario, run } = gwen()
  expect(run('AA').combo.total).toBeCloseTo(150 + cut)
  expect(run().line('E').total).toBeCloseTo(150 + cut + 35)
  // Two snips without stacks, of 15 and 95, each with its Thousand Cuts in the centre.
  expect(run('Q').combo.total).toBeCloseTo(110 + 2 * cut)
  expect(run('Q').combo.byType?.true).toBeCloseTo(55)
  expect(run('AA', 'AA', 'AA', 'AA', 'AA', 'Q').combo.total).toBeCloseTo(5 * (150 + cut) + 170 + 6 * cut)
  scenario.combo = [{ key: 'Q', conditions: { center: false } }]
  expect(run().combo.total).toBeCloseTo(110)
  scenario.combo = [{ key: 'AA' }, { key: 'Q', delay: 6 }]
  expect(run().combo.total).toBeCloseTo(150 + cut + 110 + 2 * cut)
  expect(run('Q', 'AA').combo.total).toBeCloseTo(110 + 2 * cut + 150 + cut)
  scenario.combo = [{ key: 'Q' }, { key: 'AA', delay: 0.4 }]
  expect(run().combo.reason).toBe('timing')
  scenario.combo = [{ key: 'Q' }, { key: 'AA', delay: 0.5 }]
  expect(run().combo.total).toBeCloseTo(110 + 2 * cut + 150 + cut)
})

it('Gwen throws one, three and five needles', () => {
  const { scenario, run } = gwen()
  const needle = 40 + cut
  expect(run('R').combo.total).toBeCloseTo(needle)
  scenario.combo = [{ key: 'R' }, { key: 'R', delay: 1 }, { key: 'R', delay: 1 }]
  expect(run().combo.total).toBeCloseTo(9 * needle)
  scenario.combo = [{ key: 'R' }, { key: 'R', delay: 0.5 }]
  expect(run().combo.reason).toBe('timing')
  // Between 6 and 8 s the sources disagree on whether the recast is still open.
  scenario.combo = [{ key: 'R' }, { key: 'R', delay: 6.5 }]
  expect(run().combo.reason).toBe('timing')
  scenario.combo = [{ key: 'R' }, { key: 'R', delay: 8 }]
  expect(run().combo.total).toBeCloseTo(2 * needle)
})

const viego = () => setup(234, [
  spell('ViegoQ', {
    TotalDamage: calc(named('Damage'), byName('ActiveADRatio', 2)),
    Share: calc(named('PercentHealthOnHit')),
    TotalPercentHealthOnHit: modified('Share', num(0.01)),
    SecondAttackDamage: calc(stat(0.2, 2), byName('SecondAttackAPRatio')),
  }, {
    Damage: [25, 40, 55, 70, 85], ActiveADRatio: all(0.7), PercentHealthOnHit: [2, 3, 4, 5, 6],
    MinDamageOnHit: [10, 15, 20, 25, 30], HealthCritMod: all(0.7), MarkDuration: all(4), SecondAttackAPRatio: all(0.15),
  }),
  spell('ViegoW', { TotalDamage: calc(named('Damage'), byName('APRatio')) },
    { Damage: [80, 135, 190, 245, 300], APRatio: all(1) }),
  spell('ViegoE', {}, { AttackSpeed: [0.3, 0.35, 0.4, 0.45, 0.5], MistDuration: all(8) }),
  spell('ViegoR', {
    TotalDamage: calc(byName('ADRatio', 2)), TotalPercentHealth: calc(named('MaxHealthDamage'), stat(0.05, 2, 2)),
  }, { ADRatio: all(1.2), MaxHealthDamage: [12, 16, 20, 24, 28] }),
], { abilityPower: 100, attackDamage: 50 })

it('Viego strikes a marked target twice, with current health on each hit', () => {
  const { scenario, run } = viego()
  // 2% of 3000 on the attack. Q = 25 + 0.7 x 150. W = 80 + 100.
  expect(run('AA').combo.total).toBeCloseTo(210)
  expect(run('Q').combo.total).toBeCloseTo(130)
  expect(run('W').combo.total).toBeCloseTo(180)
  // 2% of 2870 on the attack, then 45 of 20% AD and 15% AP with 2% of the 2662.6 left.
  expect(run('Q', 'AA').combo.total).toBeCloseTo(130 + 150 + 57.4 + 45 + 53.252)
  // The mark is gone: 2% of 2564.348.
  expect(run('Q', 'AA', 'AA').combo.total).toBeCloseTo(435.652 + 150 + 51.287, 2)
  scenario.combo = [{ key: 'Q' }, { key: 'AA', delay: 4 }]
  expect(run().combo.total).toBeCloseTo(130 + 150 + 57.4)
  // A target the first strike kills still shows the line: 130, then 150, the floor of 10 and 45.
  scenario.targets[0]!.health = 250
  expect(run('Q', 'AA').combo.total).toBeCloseTo(130 + 150 + 10 + 45)
  scenario.targets[0]!.health = 3000
  scenario.crit = 'always'
  expect(run('AA').combo.total).toBeCloseTo(300 + 60 * 1.7)
  scenario.crit = 'never'
  // The on-hit has a floor of 10.
  scenario.targets[0]!.currentHealth = 200
  expect(run('AA').combo.total).toBeCloseTo(160)
})

it('Viego takes missing health with Heartbreaker once it lands', () => {
  const { scenario, run } = viego()
  // 120% of 150 AD and the on-hit. Nothing is missing yet.
  expect(run('R').combo.total).toBeCloseTo(240)
  // The attack waits for R to land: 2% of the 2760 left.
  expect(run('R', 'AA').combo.total).toBeCloseTo(240 + 150 + 55.2)
  scenario.combo = [{ key: 'R' }, { key: 'AA', delay: 0.4 }]
  expect(run().combo.reason).toBe('timing')
  scenario.targets[0]!.currentHealth = 1500
  // 14.5% of the 1500 missing, and 2% of the 1500 left.
  expect(run('R').combo.total).toBeCloseTo(180 + 217.5 + 30)
})
