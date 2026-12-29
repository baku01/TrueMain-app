import { expect, it } from 'vitest'
import { calc, named, setup, spell, stat } from './motor-fixtures'

const all = (value: number) => Array<number>(5).fill(value)
const byName = (mDataValue: string, mStat = 0, mStatFormula = 0) =>
  ({ __type: 'StatByNamedDataValueCalculationPart', mStat, mDataValue, mStatFormula })

// Every champion: 100 base + 50 bonus AD, level 11, 3000 HP dummy, no resists.
const nocturne = () => setup(56, [
  spell('NocturneP', {}, {
    Cooldown: all(12), AAChampMonsterCDR: all(3), TotalDamageNoCritADRatio: all(1.2), TotalDamageCritADRatio: all(1.1),
  }),
  spell('NocturneDuskbringer', { TotalDamage: calc(named('BaseDamage'), stat(0.85, 2, 2)) },
    { BaseDamage: [65, 105, 145, 185, 225], BonusTrailAD: [15, 25, 35, 45, 55], TrailDuration: all(5) }),
  spell('NocturneShroudofDarkness', {}, { ActiveAS: [30, 35, 40, 45, 50], DoubleASDuration: all(5) }),
  spell('NocturneUnspeakableHorror', { TotalDamage: calc(named('DamageToDeal'), stat(1)) },
    { DamageToDeal: [80, 125, 170, 215, 260], LeashDuration: all(2) }),
  spell('NocturneParanoia', { Damage: calc(named('BaseDamage'), stat(1.2, 2, 2)) },
    { BaseDamage: [150, 275, 400, 525, 650], ParanoiaDuration: all(6) }),
], { abilityPower: 100, attackDamage: 50 })

it('Nocturne recharges Umbra Blades with attacks', () => {
  const { scenario, run } = nocturne()
  // Just spent: 12 s, less 3 per attack on a champion.
  expect(run('AA').combo.total).toBeCloseTo(150)
  scenario.combo = [{ key: 'AA' }, { key: 'AA', delay: 8.9 }]
  expect(run().combo.total).toBeCloseTo(300)
  scenario.combo = [{ key: 'AA' }, { key: 'AA', delay: 9 }]
  expect(run().combo.total).toBeCloseTo(150 + 180)
  scenario.attacker.conditions = { passiveReady: true }
  expect(run('AA').combo.total).toBeCloseTo(180)
  // Whether the slash shortens the wait it starts is unknown.
  scenario.combo = [{ key: 'AA' }, { key: 'AA', delay: 10 }]
  expect(run().combo.reason).toBe('timing')
  // A critical strike is 110% AD times the critical damage.
  scenario.crit = 'always'
  expect(run('AA').combo.total).toBeCloseTo(330)
})

it('Nocturne follows the trail, tethers, and dashes on the second R', () => {
  const { scenario, run } = nocturne()
  // Q = 65 + 0.85 x 50. The trail adds 15 attack damage, which a second Q does not use.
  expect(run('Q').combo.total).toBeCloseTo(107.5)
  expect(run('Q', 'AA').combo.total).toBeCloseTo(107.5 + 165)
  expect(run('Q', 'Q').combo.total).toBeCloseTo(215)
  scenario.combo = [{ key: 'Q', conditions: { trail: false } }, { key: 'AA' }]
  expect(run().combo.total).toBeCloseTo(257.5)
  // E = 80 + 100. R = 150 + 1.2 x 50.
  expect(run('E').combo.total).toBeCloseTo(180)
  scenario.combo = [{ key: 'E', conditions: { tether: false } }]
  expect(run().combo.reason).toBe('variant')
  expect(run().line('R').total).toBeCloseTo(210)
  expect(run('R', 'R').combo.reason).toBe('timing')
  expect(run('R').combo.assumptions).toContain('R: this press only darkens; the dash is the recast')
  scenario.combo = [{ key: 'Q' }, { key: 'R' }, { key: 'R', delay: 0.25 }]
  expect(run().combo.total).toBeCloseTo(107.5 + 150 + 1.2 * 65)
})

const trundle = () => setup(48, [
  spell('TrundleTrollSmash', { TotalDamage: calc(named('BonusDamage'), byName('ADScaling', 2)) }, {
    BonusDamage: [10, 30, 50, 70, 90], ADScaling: [1.15, 1.25, 1.35, 1.45, 1.55], BonusAD: [20, 25, 30, 35, 40],
    SapDebuffDuration: all(5), PrepDuration: all(7),
  }),
  spell('TrundlePain', { TotalPercentHPDamage: calc(named('PercentHPDamage'), byName('PercentHPDamageAPRatio')) }, {
    PercentHPDamage: [0.2, 0.25, 0.3, 0.35, 0.4], PercentHPDamageAPRatio: all(0.0002),
    PercentOfDamageAndShredUpfront: all(0.5), NumberOfTicks: all(4), ArmorMRShred: all(0.4), ShredDuration: all(8),
  }),
], { abilityPower: 100, attackDamage: 50 })

it('Trundle chomps on his next attack and keeps the attack damage', () => {
  const { scenario, run } = trundle()
  // Q = 10 + 115% of 150. Then 20 more attack damage for 5 s.
  expect(run().line('Q').total).toBeCloseTo(182.5)
  expect(run('Q').combo.assumptions).toContain('Q: its damage comes with the next attack')
  expect(run('Q', 'AA', 'AA').combo.total).toBeCloseTo(182.5 + 170)
  scenario.combo = [{ key: 'Q' }, { key: 'AA' }, { key: 'AA', delay: 5 }]
  expect(run().combo.total).toBeCloseTo(182.5 + 150)
  // Only the attack itself takes the critical strike.
  scenario.crit = 'always'
  expect(run().line('Q').total).toBeCloseTo(332.5)
})

it('Trundle drains health and resistances with Subjugate', () => {
  const { scenario, run } = trundle()
  // 20% + 2% of 3000, half at once.
  expect(run('R').combo.total).toBeCloseTo(660)
  scenario.targets[0]!.magicResist = 100
  // Nothing, then 20%, 25%, 30% and 35% off the 100.
  const drained = 165 + 82.5 * (100 / 180 + 100 / 175 + 100 / 170 + 100 / 165)
  expect(run('R').combo.total).toBeCloseTo(drained)
  scenario.targets[0]!.magicResist = 0
  scenario.targets[0]!.armor = 100
  expect(run('R', 'AA').combo.total).toBeCloseTo(660 + 150 * 100 / 180)
  scenario.combo = [{ key: 'R' }, { key: 'AA', delay: 4 }]
  expect(run().combo.total).toBeCloseTo(660 + 150 * 100 / 160)
  scenario.combo = [{ key: 'R' }, { key: 'AA', delay: 8 }]
  expect(run().combo.total).toBeCloseTo(660 + 75)
})
