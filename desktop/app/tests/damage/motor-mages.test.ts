import { expect, it } from 'vitest'
import { calc, linear, modified, named, num, setup, spell, stat } from './motor-fixtures'

it('Annie applies the learned R passive even to non-ultimate damage', () => {
  const { scenario, run } = setup(1, [
    spell('AnnieQ', { TotalDamage: linear(80, 0.8) }),
    spell('AnnieW', { TotalDamage: linear(70, 0.8) }),
    spell('AnnieE', { DamageReturn: linear(25, 0.4) }),
    spell('AnnieR', { InitialBurstDamage: linear(150, 0.75) }, { RPercentPenBuff: 0.1 }),
  ])
  scenario.targets[0]!.magicResist = 100
  scenario.attacker.conditions = { reflect: true }
  const { line, combo } = run('Q', 'R')
  // 100 MR * .9 = 90. At 100 AP raw hits are 80+80, 70+80, 25+40 and 150+75.
  expect(line('Q').total).toBeCloseTo(160 / 1.9)
  expect(line('W').total).toBeCloseTo(150 / 1.9)
  expect(line('E').total).toBeCloseTo(65 / 1.9)
  expect(line('R').total).toBeCloseTo(225 / 1.9)
  expect(line('R').assumptions).toContain('burst')
  expect(combo.total).toBeCloseTo(385 / 1.9) // The summon only, without the attacks of Tibbers.
  scenario.attacker.conditions = {} // Nobody attacks the shield.
  expect(run('Q', 'E', 'R').combo.total).toBeCloseTo(385 / 1.9)
})

it('Ahri separates return damage, reduces repeat flames and limits dashes', () => {
  const { run, scenario } = setup(103, [
    spell('AhriQ', { TotalDamage: calc(named('BaseDamage'), stat(0.5)) }, { BaseDamage: [35, 60, 85] }),
    spell('AhriW', {
      SingleFireDamage: linear(40, 0.4), MultiFireDamage: modified('SingleFireDamage', named('RepeatDamageMod')),
    }, { RepeatDamageMod: 0.4 }),
    spell('AhriE', { TotalDamage: linear(80, 0.85) }),
    spell('AhriR', { RCalculatedDamage: calc(num(75), { __type: 'StatByNamedDataValueCalculationPart', mDataValue: 'rAPCoefficient' }) },
      { RMaxCasts: 3, RAPCoefficient: 0.35 }),
  ])
  scenario.attacker.ranks.Q = 3
  scenario.targets[0]!.magicResist = 100
  const { line, combo } = run('Q', 'W', 'E', 'R')
  // Q3 = 85+50 each way. W = 80+32+32, E = 80+85, R = 75+35. Only magic is halved.
  expect(line('Q').byType).toEqual({ physical: 0, magic: 67.5, true: 135 })
  expect(line('W').total).toBeCloseTo(72)
  expect(combo.total).toBeCloseTo((135 + 144 + 165 + 110) / 2 + 135)
  scenario.attacker.conditions = { pass: 'back', flames: 1 }
  expect(run('Q', 'W').combo.total).toBe(135 + 40)
  expect(run('R', 'R', 'R', 'R').combo.reason).toBe('timing')
})

it('Lux consumes, reapplies and expires illumination per target', () => {
  const { scenario, run } = setup(99, [
    spell('LuxLightBinding', { TotalDamageTT: linear(80, 0.75) }),
    spell('LuxLightStrikeKugel', { TotalDamageTT: linear(65, 0.8) }),
    spell('LuxR', { TotalDamage: linear(300, 1.2) }),
    spell('LuxIlluminationPassive', {
      TotalDamage: calc({ __type: 'ByCharLevelFormulaCalculationPart', values: [20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120, 130] }, stat(0.35)),
    }, { DebuffDuration: 6 }),
  ])
  const { line, combo } = run('Q', 'W', 'E', 'R', 'AA', 'AA')
  // Level 11 passive 130+35. Q=80+75, E=65+80, R=300+120. R and only the next attack proc P.
  expect(line('P').total).toBe(165)
  expect(line('W').state).toBe('noDamage')
  expect(combo.total).toBe(155 + 145 + 420 + 165 * 2 + 200)
  expect(line('AA').total).toBe(100)
  scenario.combo = [{ key: 'Q' }, { key: 'AA', delay: 6 }]
  expect(run().combo.total).toBe(255)
  expect(run('Q', 'P').combo.reason).toBe('passive')
})

it('Morgana interleaves attacks between the two tether hits', () => {
  const { run, scenario } = setup(25, [
    spell('MorganaQ', { TotalDamage: linear(80, 0.9) }),
    spell('MorganaR', { TotalDamage: linear(200, 0.8) }, { ChainDuration: 3 }),
  ])
  expect(run('R').combo.reason).toBe('variant')
  scenario.attacker.conditions = { tether: true }
  scenario.combo = [{ key: 'R' }, { key: 'Q', delay: 1 }, { key: 'AA', delay: 1 }]
  const { combo, line } = run()
  // R = 2*(200+80), Q = 80+90, AA = 100. E is a shield.
  expect(combo.total).toBe(560 + 170 + 100)
  expect(combo.events.map(e => e.time)).toEqual([0, 1, 2, 3])
  expect(line('E').state).toBe('noDamage')
  scenario.attacker.conditions = { tether: false }
  expect(run('R').combo.total).toBe(280)
})

it('Brand adds the Blaze burn of each ability and empowers W against it', () => {
  const { run, scenario } = setup(63, [
    spell('BrandQ', { TotalDamage: linear(70, 0.65) }),
    spell('BrandW', { TotalDamage: linear(75, 0.7), EmpoweredDamage: modified('TotalDamage', num(1.25)) }),
    spell('BrandE', { EDamageCalc: linear(55, 0.6) }),
    spell('BrandR', { TotalDamage: linear(100, 0.3) }),
    spell('BrandPassive', { ExplosionDamage: calc(num(0.1)) }, { PercentHealthDamage: 2 }),
  ])
  // At 100 AP, direct hits are 70+65, 75+70, 55+60 and 100+30. One stack burns 2% of 3000 health.
  const { combo, line } = run('Q', 'W')
  expect(combo.total).toBeCloseTo(135 + 145 * 1.25 + 2 * 60)
  expect([line('Q').total, line('W').total, line('E').total, line('R').total].map(Math.round)).toEqual([195, 205, 175, 190])
  scenario.attacker.conditions = { ablaze: true }
  expect(run().line('W').total).toBeCloseTo(145 * 1.25 + 60)
})

it('Ziggs uses the actual rank ratio, passive breakpoint and selected blast zone', () => {
  const { run, scenario } = setup(115, [
    spell('ZiggsQ', { TotalDamage: calc(named('Base'), { __type: 'StatByNamedDataValueCalculationPart', mDataValue: 'AP' }) },
      { Base: [80, 130], AP: [0.6, 0.65] }),
    spell('ZiggsW', { TotalDamage: linear(70, 0.5) }),
    spell('ZiggsE', { TotalDamage: linear(30, 0.25), ReducedDamage: modified('TotalDamage', num(0.4)) }),
    spell('ZiggsR', { EmpoweredDamage: linear(300, 1), BlastDamage: modified('EmpoweredDamage', num(0.65)) }),
    spell('ZiggsPassiveBuff', { TotalDamage: calc({
      __type: 'ByCharLevelBreakpointsCalculationPart', mLevel1Value: 20, mInitialBonusPerLevel: 4,
      mBreakpoints: [{ mLevel: 7, mBonusPerLevelAtAndAfter: 8 }],
    }, stat(0.5)) }),
  ])
  scenario.attacker.ranks.Q = 2
  scenario.attacker.conditions = { mines: 1, center: false, shortFuse: true }
  const { combo, line } = run('Q', 'W', 'E', 'R')
  // Q2=130+65, W=70+50, E=30+25, R=(300+100)*.65. P11=20+5*4+5*8+50.
  expect(combo.total).toBe(195 + 120 + 55 + 260)
  expect(line('P').total).toBe(130)
  expect(line('AA').total).toBe(230)
  scenario.attacker.conditions = { center: true, mines: 2 }
  expect(run('R').combo.total).toBe(400)
  expect(run('E').combo.total).toBe(55 + 55 * 0.4)
  scenario.attacker.conditions = { mines: 12 }
  expect(run('E').combo.total).toBeNull()
})
