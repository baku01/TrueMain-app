import { expect, it } from 'vitest'
import { calc, modified, named, setup, spell, stat } from './motor-fixtures'

const all = (value: number) => Array<number>(5).fill(value)
const byName = (mDataValue: string, mStatFormula = 0) =>
  ({ __type: 'StatByNamedDataValueCalculationPart', mStat: 2, mDataValue, mStatFormula })

// 100 base + 50 bonus AD, level 11, 3000 HP dummy, no resists.
const camille = () => setup(164, [
  spell('CamilleQ', {
    BonusDamage: calc(byName('TADRatio')),
    EmpoweredBonusDamage: modified('BonusDamage', named('QEmpoweredAmp')),
    // 40%, then 4 points a level, capped from level 16.
    DamageConversionPercentage: calc({
      __type: 'ByCharLevelBreakpointsCalculationPart', mLevel1Value: 0.4, mInitialBonusPerLevel: 0.04,
      mBreakpoints: [{ mLevel: 17 }],
    }),
  }, {
    TADRatio: [0.2, 0.25, 0.3, 0.35, 0.4], QEmpoweredAmp: all(2), QTotalRecastTime: all(3.5), QRampUpTime: all(1.5),
  }),
  spell('CamilleW', {
    BaseDamageTotal: calc(named('BaseDamage'), byName('BADRatio', 2)),
    OuterEdgeTooltip: calc(named('OuterConeMaxHPDamage'), byName('ADRequiredTooltipOnly', 2)),
  }, {
    BaseDamage: [60, 85, 110, 135, 160], BADRatio: all(0.6), OuterConeMaxHPDamage: [0.07, 0.075, 0.08, 0.085, 0.09],
    ADRequiredTooltipOnly: all(0.00025), ChargeDuration: all(0.75),
  }),
  spell('CamilleE', { TotalDamage: calc(named('BaseDamage'), byName('BADRatio', 2)) },
    { BaseDamage: [60, 90, 120, 150, 180], BADRatio: all(0.75), ASBuff: [0.4, 0.45, 0.5, 0.55, 0.6], ASDuration: all(5) }),
  spell('CamilleR', {}, { RPercentCurrentHPDamage: [4, 6, 8, 10, 12], RDuration: [2.5, 3.25, 4, 4.75, 5.5] }),
], { attackDamage: 50 })

it('Camille turns the empowered recast into true damage after the wait', () => {
  const { scenario, run } = camille()
  // Q = 150 + 0.2 x 150 = 180.
  expect(run('Q').combo.total).toBeCloseTo(180)
  expect(run('Q', 'Q').combo.reason).toBe('timing')
  scenario.combo = [{ key: 'Q' }, { key: 'Q', delay: 1 }]
  expect(run().combo.total).toBeCloseTo(360)
  scenario.combo = [{ key: 'Q' }, { key: 'Q', delay: 1.6 }]
  expect(run().combo.reason).toBe('timing')
  // The recast: 150 + 60 = 210, of which 80% is true at level 11.
  scenario.combo = [{ key: 'Q' }, { key: 'Q', delay: 2 }]
  expect(run().combo.total).toBeCloseTo(390)
  expect(run().combo.byType?.true).toBeCloseTo(168)
  scenario.targets[0]!.armor = 100
  expect(run().combo.total).toBeCloseTo(90 + 168 + 21)
  scenario.attacker.level = 16
  scenario.attacker.ranks.Q = 5
  // Rank five: 150 + 120, all of it true from level 16.
  expect(run().combo.byType?.true).toBeCloseTo(270)
  scenario.attacker.items = [{ id: 3057 }]
  expect(run().combo.reason).toBe('effect')
})

it('Camille adds maximum health on the outer half of W and current health inside R', () => {
  const { scenario, run } = camille()
  // W = 60 + 30 = 90, outer half + (7% + 1.25%) of 3000. E = 60 + 37.5.
  expect(run('W').combo.total).toBeCloseTo(90)
  expect(run('E').combo.total).toBeCloseTo(97.5)
  scenario.combo = [{ key: 'W', conditions: { edge: true } }]
  expect(run().combo.total).toBeCloseTo(337.5)
  // R: nothing during the 0.5 s leap, which a step without a delay waits for. Then 4% of 3000, and of the 2730 left.
  expect(run('R', 'AA').combo.total).toBeCloseTo(270)
  scenario.combo = [{ key: 'R' }, { key: 'AA', delay: 0.4 }]
  expect(run().combo.reason).toBe('timing')
  scenario.combo = [{ key: 'R' }, { key: 'AA', delay: 0.5 }]
  expect(run().combo.total).toBeCloseTo(270)
  scenario.combo.push({ key: 'AA' })
  expect(run().combo.total).toBeCloseTo(270 + 259.2)
  // The 2.5 s zone lasts from 0.5 s to 3 s.
  scenario.combo = [{ key: 'R' }, { key: 'AA', delay: 2.8 }]
  expect(run().combo.total).toBeCloseTo(270)
  scenario.combo = [{ key: 'R' }, { key: 'AA', delay: 3 }]
  expect(run().combo.total).toBeCloseTo(150)
  scenario.attacker.level = 16
  scenario.attacker.ranks.W = 5
  // W = 160 + 30.
  expect(run('W').combo.total).toBeCloseTo(190)
})

it('Camille keeps the R bonus until the zone ends after her landing', () => {
  const { scenario, stats, run } = camille()
  // 161.34 attack damage and 4% of 3000.
  stats.attackdamage = 111.34
  scenario.combo = [{ key: 'R' }, { key: 'AA', delay: 2.8 }]
  expect(run().combo.total).toBeCloseTo(281.34)
})

const fiora = () => setup(114, [
  spell('FioraPassive', { PassiveDamageTotal: calc(named('PassiveDamageBase'), byName('PassiveDamageADRatio', 2)) },
    { PassiveDamageBase: all(0.03), PassiveDamageADRatio: all(0.0004) }),
  spell('FioraQ', { TotalDamage: calc(named('Damage'), byName('BADRatio', 2)) },
    { Damage: [70, 80, 90, 100, 110], BADRatio: [0.9, 0.95, 1, 1.05, 1.1], CDRefundPercent: all(0.5) }),
  spell('FioraW', { StabDamage: calc(named('BaseDamage'), stat(1)) }, { BaseDamage: [110, 150, 190, 230, 270] }),
  spell('FioraE', {}, { ASPercent: [0.5, 0.6, 0.7, 0.8, 0.9], AttackTwoPercentTAD: [1.6, 1.7, 1.8, 1.9, 2] }),
  spell('FioraR', {}, { MarkDuration: all(8) }),
], { abilityPower: 100, attackDamage: 50 })

// (3% + 4% per 100 bonus AD) of 3000.
const vital = 150
const struck = { key: 'AA' as const, conditions: { vital: true } }

it('Fiora crits on the second Bladework attack', () => {
  const { scenario, run } = fiora()
  // Q = 70 + 0.9 x 50 = 115. W = 110 + 100. The second E attack is 160% of 150.
  expect(run('Q').combo.total).toBeCloseTo(115)
  expect(run('W').combo.total).toBeCloseTo(210)
  expect(run('E', 'AA', 'AA').combo.total).toBeCloseTo(390)
  expect(run('E', 'AA', 'AA', 'AA').combo.total).toBeCloseTo(540)
  expect(run().line('E').total).toBeCloseTo(240)
  scenario.attacker.level = 18
  scenario.attacker.ranks.E = 5
  scenario.attacker.ranks.Q = 5
  expect(run('E', 'AA', 'AA').combo.total).toBeCloseTo(450)
  // Q = 110 + 1.1 x 50.
  expect(run('Q').combo.total).toBeCloseTo(165)
})

it('Fiora strikes Vitals when told, four of them during Grand Challenge', () => {
  const { scenario, run } = fiora()
  scenario.combo = [struck]
  expect(run().combo.total).toBeCloseTo(150 + vital)
  scenario.combo = [struck, struck]
  expect(run().combo.reason).toBe('timing')
  scenario.combo = [struck, { ...struck, delay: 2 }]
  expect(run().combo.total).toBeCloseTo(2 * (150 + vital))
  scenario.combo = [{ key: 'R' }, struck]
  expect(run().combo.reason).toBe('timing')
  scenario.combo = [{ key: 'R' }, { ...struck, delay: 0.5 }, struck, struck, struck]
  expect(run().combo.total).toBeCloseTo(4 * (150 + vital))
  scenario.combo.push(struck)
  expect(run().combo.reason).toBe('stacks')
})

it('Fiora guards with W before its stab marks the Vital', () => {
  const { scenario, run } = fiora()
  scenario.combo = [{ key: 'W' }, { key: 'AA', delay: 0.5 }]
  expect(run().combo.reason).toBe('timing')
  // The stab strikes the Vital at 0.5 s, so it is back at 2.25 s.
  const guard = { key: 'W' as const, conditions: { vital: true } }
  scenario.combo = [guard, { ...struck, delay: 2 }]
  expect(run().combo.reason).toBe('timing')
  scenario.combo = [guard, { ...struck, delay: 2.25 }]
  expect(run().combo.total).toBeCloseTo(210 + vital + 150 + vital)
  scenario.attacker.conditions = { vital: true }
  expect(run().line('E').total).toBeCloseTo(240 + vital)
})
