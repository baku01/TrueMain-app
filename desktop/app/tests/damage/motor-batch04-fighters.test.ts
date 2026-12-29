import { expect, it } from 'vitest'
import { calc, modified, named, num, setup, spell, stat } from './motor-fixtures'

const all = (value: number) => Array<number>(5).fill(value)
const byName = (mDataValue: string, mStatFormula = 0) =>
  ({ __type: 'StatByNamedDataValueCalculationPart', mStat: 2, mDataValue, mStatFormula })
const interp = (mStartValue: number, mEndValue: number) =>
  ({ __type: 'ByCharLevelInterpolationCalculationPart', mStartValue, mEndValue })
const sum = (...mSubparts: unknown[]) => ({ __type: 'SumOfSubPartsCalculationPart', mSubparts })

// 100 base + 50 bonus AD, level 11, 3000 HP dummy, no resists.
const aatrox = () => setup(266, [
  spell('AatroxPassive', { PDamage: calc(interp(0.04, 0.1)), PCooldown: calc(interp(22, 10)) },
    { PChargeRate: all(2) }),
  spell('AatroxQ', {
    QDamage: calc(named('QBaseDamage'), byName('QTotalADRatio')),
    QEdgeDamage: modified('QDamage', sum(num(1), named('QSweetSpotBonus'))),
  }, {
    QBaseDamage: [10, 25, 40, 55, 70], QTotalADRatio: [0.6, 0.675, 0.75, 0.825, 0.9],
    QSweetSpotBonus: all(0.75), QRampBonus: all(0.25), QExtensionTime: all(4),
  }),
  spell('AatroxW', { WDamage: calc(named('WBaseDamage'), byName('WTotalADRatio')) }, {
    WBaseDamage: [30, 40, 50, 60, 70], WTotalADRatio: all(0.4), WSlowDuration: all(1.5),
  }),
  spell('AatroxR', {}, { RTotalADAmp: [0.2, 0.3, 0.4, 0.5, 0.6], RDuration: all(10) }),
], { attackDamage: 50 })

// Level 11: 0.04 + 0.06 x 10/17 of 3000. The recharge is 22 - 12 x 10/17 = 14.94 s.
const stance = 225.882

it('Aatrox ramps the three casts of Q and widens them on the Sweetspot', () => {
  const { scenario, run } = aatrox()
  // Q = 10 + 0.6 x 150 = 100, then 125 and 150. A fourth press starts over.
  expect(run('Q').combo.total).toBeCloseTo(100)
  expect(run('Q', 'Q', 'Q').combo.total).toBeCloseTo(375)
  expect(run('Q', 'Q', 'Q', 'Q').combo.total).toBeCloseTo(475)
  scenario.combo = [{ key: 'Q', conditions: { edge: true } }]
  expect(run().combo.total).toBeCloseTo(175)
  scenario.attacker.ranks.Q = 5
  // 70 + 0.9 x 150 = 205, and 1.75 times that.
  expect(run().combo.total).toBeCloseTo(358.75)
})

it('Aatrox pulls with W only when told whether the chain holds, and R adds attack damage', () => {
  const { scenario, run } = aatrox()
  expect(run('W').combo.reason).toBe('variant')
  // W = 30 + 0.4 x 150 = 90.
  scenario.combo = [{ key: 'W', conditions: { tether: false } }]
  expect(run().combo.total).toBeCloseTo(90)
  scenario.combo = [{ key: 'W', conditions: { tether: true } }]
  expect(run().combo.total).toBeCloseTo(180)
  // R: 180 AD. Q = 10 + 108.
  expect(run('R', 'AA').combo.total).toBeCloseTo(180)
  expect(run('R', 'Q').combo.total).toBeCloseTo(118)
  scenario.combo = [{ key: 'R' }, { key: 'Q', delay: 11 }]
  expect(run().combo.total).toBeCloseTo(100)
})

it('Aatrox recharges Deathbringer Stance faster with hits', () => {
  const { scenario, run } = aatrox()
  // Just spent: the first attack is plain and takes 2 s off the wait.
  expect(run('AA').combo.total).toBeCloseTo(150)
  scenario.combo = [{ key: 'AA' }, { key: 'AA', delay: 12 }]
  expect(run().combo.total).toBeCloseTo(300)
  scenario.combo = [{ key: 'AA' }, { key: 'AA', delay: 13 }]
  expect(run().combo.total).toBeCloseTo(300 + stance)
  scenario.attacker.conditions = { passiveReady: true }
  expect(run('AA').combo.total).toBeCloseTo(150 + stance)
  // Whether the spending hit shortens the new wait is unknown: 12.94 to 14.94 s.
  scenario.combo = [{ key: 'AA' }, { key: 'AA', delay: 13.5 }]
  expect(run().combo.reason).toBe('timing')
  scenario.attacker.level = 18
  expect(run('AA').combo.total).toBeCloseTo(150 + 300)
})

const riven = () => setup(92, [
  spell('RivenPassive', {
    TotalDamage: calc({ __type: 'StatBySubPartCalculationPart', mStat: 2, mSubpart: interp(0.3, 0.45) }),
  }, { Charges: all(3) }),
  spell('RivenTriCleave', { FirstSlashDamage: calc(named('BaseDamage'), byName('ADRatio', 2)) },
    { BaseDamage: [45, 75, 105, 135, 165], ADRatio: [0.6, 0.65, 0.7, 0.75, 0.8] }),
  spell('RivenMartyr', { TotalDamage: calc(named('BaseDamage'), stat(1, 2, 2)) },
    { BaseDamage: [65, 95, 125, 155, 185] }),
  spell('RivenFengShuiEngine', { MinDamage: calc(named('MinBase'), stat(0.55, 2, 2)) },
    { MinBase: [100, 150, 200, 250, 300], PercentBonusAD: all(0.2), Duration: all(15) }),
], { attackDamage: 50 })

// Level 11: 0.3 + 0.15 x 10/17 of 150 AD.
const blade = 58.235

it('Riven spends one charge of Runic Blade per attack, three at most', () => {
  const { scenario, run } = riven()
  expect(run('AA').combo.total).toBeCloseTo(150)
  // Q = 45 + 0.6 x 50 = 75. W = 65 + 50 = 115.
  expect(run('Q', 'AA').combo.total).toBeCloseTo(75 + 150 + blade)
  expect(run('E', 'AA', 'AA').combo.total).toBeCloseTo(300 + blade)
  expect(run('Q', 'Q', 'Q', 'W', 'AA', 'AA', 'AA', 'AA').combo.total)
    .toBeCloseTo(3 * 75 + 115 + 4 * 150 + 3 * blade)
  scenario.combo = [{ key: 'Q' }, { key: 'AA', delay: 7 }]
  expect(run().combo.total).toBeCloseTo(75 + 150)
  // Spending a charge refreshes the rest: the second attack, at 7 s, still has one.
  scenario.combo = [{ key: 'Q' }, { key: 'Q' }, { key: 'AA', delay: 4 }, { key: 'AA', delay: 3 }]
  expect(run().combo.total).toBeCloseTo(150 + 300 + 2 * blade)
  scenario.attacker.initial = [{ key: 'runic', stacks: 2, remaining: 6 }]
  expect(run('AA', 'AA', 'AA').combo.total).toBeCloseTo(450 + 2 * blade)
  scenario.attacker.initial = [{ key: 'runic', stacks: 2, remaining: 1 }]
  scenario.combo = [{ key: 'AA', delay: 2 }]
  expect(run().combo.total).toBeCloseTo(150)
  scenario.attacker.initial = []
  scenario.attacker.level = 18
  scenario.attacker.ranks.Q = 5
  // Q = 165 + 0.8 x 50 = 205, blade 45% of 150.
  expect(run('Q').combo.total).toBeCloseTo(205)
  expect(run('Q', 'AA').combo.total).toBeCloseTo(205 + 150 + 67.5)
})

it('Riven casts Wind Slash on the second R, stronger on a wounded target', () => {
  const { scenario, run } = riven()
  // R: 180 AD, 80 bonus. Wind Slash = 100 + 0.55 x 80 = 144.
  expect(run('R', 'R').combo.total).toBeCloseTo(144)
  expect(run('R', 'AA').combo.total).toBeCloseTo(180 + 69.882)
  expect(run('R', 'R', 'R').combo.reason).toBe('timing')
  scenario.targets[0]!.health = 500
  // W = 145, so 29% is missing: 144 x (1 + 2 x 0.29 / 0.75).
  expect(run('R', 'W', 'R').combo.total).toBeCloseTo(145 + 255.36)
})
