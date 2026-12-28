import { expect, it } from 'vitest'
import { simple, trial } from './batch-cases'
import { calc, card, linear, modified, named, num, spell, stat } from './motor-fixtures'

it('Karthus: isolated Q and one second of E', () => {
  const { check, run } = trial(30, [
    spell('KarthusLayWasteA1', { QDamage: linear(40, 0.35), QSingleTargetDamage: modified('QDamage', num(2)) }),
    spell('KarthusDefile', { TotalDPS: linear(30, 0.2), '{57456bbc}': modified('TotalDPS', num(0.25)) }),
    simple('KarthusFallenOne', 200, 0.7),
  ])
  check(2 * (40 + 35), 0, 4 * (30 + 20) / 4, 200 + 70, 120)
  expect(run('W', 'Q').combo.reason).toBe('effect')
})

it('Velkoz: both W parts and third-stack true damage', () => {
  const { check, run } = trial(161, [
    simple('VelkozQ', 80, 0.9), simple('VelkozE', 70, 0.3),
    spell('VelkozW', { InitialDamage: linear(30, 0.2), SecondaryDamage: linear(45, 0.25) }), simple('VelkozR', 450, 1.25),
    spell('VelkozPassive', { TotalDamage: calc(stat(0.65),
      { __type: 'ByCharLevelInterpolationCalculationPart', mStartValue: 35, mEndValue: 205 }) }, { Duration: 7, MaxStacks: 3 }),
  ])
  // R = 450+125 in ten ticks, and the passive once during the beam.
  check(80 + 90, 30 + 20 + 45 + 25, 70 + 30, 575 + 65 + 35 + 10 * 170 / 17, 120)
  expect(run('Q', 'E', 'Q').combo.byType?.true).toBeCloseTo(65 + 35 + 10 * 170 / 17)
})

it('Vex: one Gloom proc and one recast', () => {
  const { check, run } = trial(711, [
    simple('VexQ', 70, 0.7, 'QDamageCalc'), simple('VexW', 80, 0.3, 'WDamageCalc'), simple('VexE', 50, 0.4, 'EDamageCalc'),
    spell('VexR', { RDamageCalc: linear(75, 0.2), RecastDamageCalc: linear(150, 0.5) }, { R2Duration: 4 }),
    spell('VexP', { GloomProcCalc: calc(stat(0.25),
      { __type: 'ByCharLevelInterpolationCalculationPart', mStartValue: 40, mEndValue: 150 }) }, { GloomDuration: 6 }),
  ])
  check(70 + 70, 80 + 30, 50 + 40, 75 + 20, 120)
  expect(run('E', 'Q', 'AA').combo.total).toBeCloseTo(90 + 140 + 120 + 25 + 40 + 110 * 10 / 17)
  expect(run('R', 'R').combo.total).toBe(95 + 150 + 50)
})

it('Syndra: level-only splinters, three to seven spheres', () => {
  const { check, run, scenario } = trial(134, [
    spell('SyndraPassive', { StacksPerProc: calc(num(2)) }, {
      MarkDuration: 4, PassiveMarkCooldown: 8, PassiveStacksPerLevel: 5,
      WUpgradeThreshold: 60, RUpgradeThreshold: 100, MaxStackAmount: 120,
    }),
    simple('SyndraQ', 90, 0.7), simple('SyndraW', 70, 0.65, 'ThrowDamage'), simple('SyndraE', 60, 0.6),
    spell('SyndraR', { DamageCalc: linear(80, 0.2) }, { MinSpheresToUse: 3, MaxSpheresToUse: 7 }),
  ])
  check(90 + 70, 70 + 65, 60 + 60, 3 * (80 + 20), 120)
  expect(run('Q', 'R').combo.total).toBeNull()
  scenario.attacker.conditions = { spheres: 7 }
  expect(run().line('R').total).toBe(7 * 100)
  expect(run('Q', 'R').combo.total).toBe(160 + 7 * 100)
})

it('Zoe: level breakpoints and both Q endpoints', () => {
  const { check, run, scenario } = trial(142, [
    spell('ZoeQ', {
      TotalDamageTooltip: calc(num(50), {
        __type: 'ByCharLevelBreakpointsCalculationPart', mLevel1Value: 2, mInitialBonusPerLevel: 2,
        mBreakpoints: [{ mLevel: 10, mBonusPerLevelAtAndAfter: 3 }],
      }, stat(0.6)),
      MaxDamageTooltip: modified('TotalDamageTooltip', num(2.5)),
    }),
    simple('ZoeW', 15, 0.1, 'MissileDamageTooltip'),
    spell('ZoeE', { TotalDamageTooltip: linear(70, 0.45), BreakDamageTooltip: linear(70, 0.45) },
      { DrowsyDuration: 1.4, SleepDuration: 2.25, BrittleLinger: 1, PercentPen: 0.3 }),
  ])
  check(50 + 2 + 8 * 2 + 2 * 3 + 60, 3 * (15 + 10), 70 + 45, 0, 120)
  scenario.attacker.conditions = { maxRange: true }
  expect(run('Q').combo.total).toBe(134 * 2.5)
})

it('Kennen: fifth attack and six escalating pulses', () => {
  const { check, run } = trial(85, [
    spell('KennenPassive', {}, { MarkDuration: 6 }),
    simple('KennenShurikenHurlMissile1', 75, 0.75), simple('KennenLightningRush', 80, 0.8),
    spell('KennenBringTheLight', { TotalDamageActive: linear(70, 0.8), TotalDamagePassive: linear(35, 0.35, 0, 0.8) }),
    spell('KennenShurikenStorm', { PerTickDamageCalculated: linear(50, 0.25) },
      { KennenRTickRate: 0.5, KennenRDuration: 3, DamageAmp: 0.1 }),
  ])
  check(75 + 75, 70 + 80, 80 + 80, (50 + 25) * (6 + 0.1 * 15), 120)
  expect(run('AA', 'AA', 'AA', 'AA', 'AA').combo.total).toBe(5 * 120 + 35 + 35 + 16)
})

it('Viktor: the Q attack replaces physical damage', () => {
  const { check, run } = trial(112, [
    spell('ViktorQ', { TotalMissileDamage: linear(60, 0.4), AttackTotalDMG: linear(20, 0.5, 1) }, { BuffDuration: 2.5 }),
    simple('ViktorE', 70, 0.5, 'LaserDamage'),
    spell('ViktorR', { InitialBurstDamage: linear(100, 0.6), SubsequentBurstDamage: linear(65, 0.35) },
      { MaxTicks: 6, TickCadence: 1, StormDuration: 6.5 }),
  ])
  check(60 + 40, 0, 70 + 50, 100 + 60 + 6 * (65 + 35), 120)
  expect(run('Q', 'AA', 'AA').combo.byType).toEqual({ magic: 100 + 20 + 50 + 120, physical: 120, true: 0 })
})

it('Twisted Fate: one chosen card with no Stacked Deck proc', () => {
  const { check, scenario, run } = trial(4, [
    simple('WildCards', 60, 0.85, 'TotalDamage', 0, 0.5), spell('CardmasterStack', { BonusDamage: linear(65, 0.4, 0, 0.2) }, { AttackSpeedBonus: 15 }),
    spell('PickACard', { GoldDamage: card('Gold', 0.5), RedDamage: card('Red', 0.7), BlueDamage: card('Blue', 1) }, {
      GoldBase: 15, GoldCritMultiplier: 0.25, RedBase: 30, RedCritMultiplier: 0.35, BlueBase: 40, BlueCritMultiplier: 0.575,
    }),
  ], 0.5)
  check(60 + 10 + 85, (15 + 120 + 50) * 1.125, 65 + 4 + 40, 0, 120)
  scenario.attacker.conditions = { card: 'Red' }
  expect(run().line('W').total).toBeCloseTo(220 * 1.175)
  scenario.attacker.conditions = { card: 'Blue' }
  expect(run().line('W').total).toBeCloseTo(260 * 1.2875)
})

it('Corki: passive true damage and third missile', () => {
  const { check, run } = trial(42, [
    simple('RapidReload', 0, 0, 'BasicAttackTOOLTIP', 0.2), simple('PhosphorusBomb', 60, 1, 'TotalDamage', 0, 1.25),
    spell('CarpetBomb', { MaximumDamage: linear(150, 1.5, 0, 2) }, { MaximumTicks: 5, TicksPerSecond: 2 }),
    spell('MissileBarrage', { RSmallMissileDamage: linear(100, 0, 0, 0.9), RBigMissileDamage: modified('RSmallMissileDamage', num(2)) }),
    spell('GGun', { TotalDamage: linear(80, 0, 0, 2.4) },
      { SprayDuration: 4, TicksPerSecond: 4, ShredMax: -12, ShredCap: 4, ShredDuration: 2 }),
  ])
  // E is 16 ticks of 8. The target has no armor to lose.
  check(60 + 25 + 100, 150 + 150 + 40, 16 * 8, 100 + 18, 120 + 24)
  expect(run('W').combo.events.map(e => e.time)).toEqual([0, 0.5, 1, 1.5, 2])
  expect(run('AA').combo.byType?.true).toBe(24)
  expect(run('R', 'R', 'R').combo.total).toBe(118 * 4)
})

it('Lulu: two Q bolts and three Pix projectiles', () => {
  const { check, run, scenario } = trial(117, [
    spell('LuluPassive', { TotalDamage: calc({ __type: 'ByCharLevelInterpolationCalculationPart', mStartValue: 5, mEndValue: 39 }, stat(0.05)) }, { NumberOfBolts: 3 }),
    spell('LuluQ', { TotalDamage: linear(60, 0.5), BonusMissileDamage: modified('TotalDamage', num(0.5)) }),
    spell('LuluE', { TotalDamage: linear(70, 0.5) }, { PixOnEnemyDuration: 4 }),
  ])
  // Pix at level 11 = 5 + 34*10/17 + 5 per bolt.
  check(110 + 55, 0, 70 + 50, 0, 120 + 3 * 30)
  expect(run('AA').combo.byType).toEqual({ physical: 120, magic: 90, true: 0 })
  expect(run('E', 'AA').combo.reason).toBe('variant')
  scenario.combo = [{ key: 'E' }, { key: 'AA', delay: 5 }]
  expect(run().combo.total).toBe(120 + 120 + 3 * 30)
})

it('Karma: Mantra consumed once, second W hit in two seconds', () => {
  const { check, run } = trial(43, [
    simple('KarmaQ', 60, 0.7),
    spell('KarmaSpiritBind', { InitialDamage: linear(40, 0.45) }, { TetherDuration: 2 }),
    spell('KarmaMantra', { RQImpactDamage: linear(40, 0.3), RQFieldDamage: linear(40, 0.5) }, { RQSlowDuration: 1.5 }),
  ])
  check(60 + 70, 2 * (40 + 45), 0, 0, 120)
  expect(run('R', 'Q', 'Q').combo.total).toBe(2 * 130 + 40 + 30 + 40 + 50)
  expect(run('W').combo.events.map(e => e.time)).toEqual([0, 2])
})

it('Milio: no estimated fire after buffs', () => {
  const { check, run } = trial(902, [simple('MilioQ', 80, 1.2, 'Damage')])
  check(80 + 120, 0, 0, 0, 120)
  expect(run('E', 'AA').combo.reason).toBe('passive')
})

it('Renata: first attack against an unmarked enemy', () => {
  const { check, run, scenario } = trial(888, [
    spell('RenataPassive', { PercentAmpCalcSelf: calc({
      __type: 'ByCharLevelBreakpointsCalculationPart', mLevel1Value: 0.01, mInitialBonusPerLevel: 0.0012,
      mBreakpoints: [{ mLevel: 6, mBonusPerLevelAtAndAfter: 0.0013 }, { mLevel: 9, mAdditionalBonusAtThisLevel: 0.0013 }],
    }, stat(0.0002)) }, { PassiveDuration: 6 }),
    simple('RenataQ', 80, 0.8), simple('RenataE', 65, 0.55),
  ])
  check(80 + 80, 0, 65 + 55, 0, 120 + 3000 * (0.01 + 4 * 0.0012 + 7 * 0.0013 + 0.02))
  expect(run('AA', 'AA').combo.total).toBeNull()
  scenario.combo = [{ key: 'AA' }, { key: 'AA', delay: 6 }]
  expect(run().combo.total).toBeCloseTo(2 * (120 + 131.7))
})

it('Rakan: one hit for first contact', () => {
  trial(497, [simple('RakanQ', 70, 0.7), simple('RakanW', 70, 0.8), simple('RakanR', 100, 0.5, 'TotalDamageTooltip')])
    .check(70 + 70, 70 + 80, 0, 100 + 50, 120)
})

it('Thresh: fully charged Flay without collected souls', () => {
  trial(412, [
    simple('ThreshQ', 100, 0.9), simple('ThreshRPenta', 200, 1),
    spell('ThreshE', { TotalDamage: linear(65, 0.6), PAttackDamageMax: calc(
      { __type: 'BuffCounterByCoefficientCalculationPart', mCoefficient: 1.7 }, stat(0.9, 2),
    ) }, { FullChargeDuration: 10 }),
  ]).check(100 + 90, 0, 65 + 60, 200 + 100, 120 + 0 * 1.7 + 0.9 * 120)
})

it('Braum: Q applies one of four stacks and follow-up attacks get 40%', () => {
  const { check, run } = trial(201, [
    spell('BraumQ', { TotalDamage: calc(num(75), stat(0.025, 12)) }), simple('BraumRWrapper', 150, 0.6),
    spell('BraumPassive', {
      TotalDamage: calc({ __type: 'ByCharLevelFormulaCalculationPart', values: [16, 26, 36, 46, 56, 66, 76, 86, 96, 106, 116, 126] }),
      StunCD: calc(num(4)), OnHitDamage: modified('TotalDamage', num(0.4)),
    }, { StackDuration: 4, StackCap: 4 }),
  ])
  check(75 + 0.025 * 1000, 0, 0, 150 + 60, 120)
  expect(run('Q', 'AA', 'AA', 'AA', 'AA').combo.byType?.magic).toBeCloseTo(100 + 126 + 126 * 0.4)
})

it('Alistar: full E, no inferred follow-up proc', () => {
  const { check, run } = trial(12, [simple('Pulverize', 60, 0.8), simple('Headbutt', 55, 1), spell('AlistarE', { TotalDamage: linear(80, 0.7) }, { Duration: 5, FullChargeDuration: 5 })])
  check(60 + 80, 55 + 100, 80 + 70, 0, 120)
  expect(run('E', 'AA').combo.total).toBeNull()
})

it('Maokai: Q scales off target max HP, sapling off own bonus HP', () => {
  trial(57, [
    spell('MaokaiQ', { TotalDamage: linear(75, 0.5), TotalPercentHealth: calc(named('BasePercentHealth')) }, { BasePercentHealth: 0.025 }),
    simple('MaokaiW', 60, 0.4), simple('MaokaiR', 150, 0.75),
    spell('MaokaiE', { TotalDamage: calc(num(50), stat(0.25), stat(0.05, 12, 2)) }),
  ]).check(75 + 50 + 0.025 * 3000, 60 + 40, 50 + 25 + 0.05 * 0, 150 + 75, 120)
})

it('Sejuani: both swings use total HP, no assumed Icebreaker', () => {
  const { check, run, scenario } = trial(113, [
    simple('SejuaniQ', 90, 0.75, 'TotalDamageTooltip'),
    spell('SejuaniE', { TotalDamage: linear(55, 0.7) }, { CCDuration: 1, MaxStacks: 4 }),
    spell('SejuaniR', { MinorDamageTooltip: linear(125, 0.4) }, { BaseStunDuration: 1 }),
    spell('SejuaniPassive', { PercentHPDamage: calc(num(0.1)) }),
    spell('SejuaniW', { FirstHitDamageTooltip: calc(num(5), stat(0.3), stat(0.04, 12)),
      SecondHitDamageTooltip: calc(num(5), stat(0.6), stat(0.08, 12)) }),
  ])
  check(90 + 75, 5 + 30 + 40 + 5 + 60 + 80, 55 + 70, 125 + 40, 120)
  const swings = run('W').combo
  expect(swings.events.map(e => [e.type, e.damage])).toEqual([['physical', 75], ['physical', 145]])
  expect(swings.byType).toEqual({ physical: 220, magic: 0, true: 0 })
  // R stuns, so the next attack shatters. With the four stacks declared, R also shatters the stun of E.
  expect(run('R', 'AA').combo.total).toBeCloseTo(165 + 120 + 300)
  scenario.targets[0]!.marks = [{ key: 'freeze', stacks: 4, remaining: 5 }]
  expect(run('E', 'R').combo.total).toBeCloseTo(125 + 165 + 300)
  expect(run('E', 'E').combo.reason).toBe('stacks')
})
