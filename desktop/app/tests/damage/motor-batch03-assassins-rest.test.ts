import { describe, expect, it } from 'vitest'
import { createResolveBuild } from '~/utils/damage/build'
import type { ComboStep, CombatStats, Conditions } from '~/utils/damage/types'
import { item, RUNE_TREE } from '../kit-fixtures'
import { calc, modified, named, num, setup, spell, stat } from './motor-fixtures'

// Values are the 16.24 ones, ranks 1 to 5. Level 11 unless stated, 100 base + 50 bonus AD, 100 AP,
// 3000 health dummy without resists, so every figure is the file's arithmetic.
const scaled = (mDataValue: string, mStat = 0, mStatFormula = 0) =>
  ({ __type: 'StatByNamedDataValueCalculationPart', mStat, mStatFormula, mDataValue })
const effect = (mEffectIndex: number) => ({ __type: 'EffectValueCalculationPart', mEffectIndex })
const breakpoints = (mLevel1Value: number, mInitialBonusPerLevel: number, mBreakpoints: object[]) =>
  ({ __type: 'ByCharLevelBreakpointsCalculationPart', mLevel1Value, mInitialBonusPerLevel, mBreakpoints })
const step = (key: ComboStep['key'], delay = 0, conditions: Conditions = {}): ComboStep => ({ key, delay, conditions })

function subject(id: number, scripts: unknown[], extra: Partial<CombatStats> = {}) {
  const made = setup(id, scripts, { abilityPower: 100, attackDamage: 50, ...extra })
  const line = (key: ComboStep['key']) => made.run().line(key).total
  function play(...combo: ComboStep[]) {
    made.scenario.combo = combo
    return made.run().combo
  }
  return { ...made, line, play }
}

describe('Fizz', () => {
  const q = spell('FizzQ', { TotalDamage: calc(stat(1, 2)), QDamage: calc(effect(1), stat(0.55)) })
  const fizz = () => subject(105, [
    { ...q, mSpell: { ...q.mSpell, mEffectAmount: [{ value: [0, 10, 25, 40, 55, 70] }] } },
    spell('FizzW', {
      DoTDamage: calc(named('DoTBaseDamage'), scaled('DoTRatio')),
      ActiveDamage: calc(named('ActiveBaseDamage'), scaled('ActiveRatio')),
      OnHitBuffDamage: calc(named('OnHitBuffBaseDamage'), scaled('OnHitRatio')),
    }, {
      DoTBaseDamage: [30, 45, 60, 75, 90], DoTRatio: [0.25, 0.25, 0.25, 0.25, 0.25], BleedDuration: [3, 3, 3, 3, 3],
      DoTTicksPerSecond: [2, 2, 2, 2, 2], ActiveBaseDamage: [50, 75, 100, 125, 150], ActiveRatio: [0.45, 0.45, 0.45, 0.45, 0.45],
      OnHitBuffBaseDamage: [20, 25, 30, 35, 40], OnHitRatio: [0.3, 0.3, 0.3, 0.3, 0.3],
      ActiveDuration: [4, 4, 4, 4, 4], OnHitBuffDuration: [5, 5, 5, 5, 5],
    }),
    spell('FizzE', { EDamage: calc(named('BaseDamage'), stat(0.95)) }, { BaseDamage: [80, 130, 180, 230, 280] }),
    spell('FizzR', {
      'SmallSharkDamage': calc(named('SmallDamage'), scaled('SmallAPRatio')),
      '{262c3c02}': modified('SmallSharkDamage', named('MidDamageMulti')),
      'BigSharkDamage': modified('SmallSharkDamage', named('LargeDamageMulti')),
    }, {
      SmallDamage: [180, 300, 420], SmallAPRatio: [0.6, 0.6, 0.6], MidDamageMulti: [1.25, 1.25, 1.25],
      LargeDamageMulti: [1.5, 1.5, 1.5], DetonationTime: [2, 2, 2],
    }),
  ])

  it('rends on attacks and Q, and reads two ranks', () => {
    const { line, scenario } = fizz()
    expect(line('Q')).toBeCloseTo(150 + (10 + 55) + (30 + 25))
    expect(line('AA')).toBeCloseTo(150 + 55)
    expect(line('W')).toBeCloseTo(50 + 45)
    expect(line('E')).toBeCloseTo(80 + 95)
    expect(line('R')).toBeCloseTo(180 + 60)
    scenario.attacker.ranks = { Q: 5, W: 1, E: 1, R: 1 }
    expect(line('Q')).toBeCloseTo(150 + (70 + 55) + 55)
  })

  it('empowers one attack, then adds the on-hit bonus and keeps the ticks already due', () => {
    const { play } = fizz()
    // One tick of the first rend falls at 0.5 s, the second application brings six more.
    expect(play(step('W'), step('AA'), step('AA', 0.5)).total).toBeCloseTo(300 + 95 + 55 / 6 + 55 + 50)
    // Off the 0.5 s grid the ticks keep their pace: one before the refresh, six after it.
    expect(play(step('AA'), step('AA', 0.7)).total).toBeCloseTo(300 + 7 * 55 / 6)
    expect(play(step('W'), step('Q'))).toMatchObject({ total: null, reason: 'passive' })
  })

  it('holds the next action during E and asks how far the fish flew', () => {
    const { play } = fizz()
    expect(play(step('E'), step('AA'))).toMatchObject({ total: null, reason: 'timing' })
    expect(play(step('E'), step('AA', 1)).total).toBeCloseTo(175 + 205)
    expect(play(step('R'))).toMatchObject({ total: null, reason: 'variant' })
    expect(play(step('R', 0, { fish: 'mid' })).total).toBeCloseTo(240 * 1.25)
    expect(play(step('R', 0, { fish: 'big' })).total).toBeCloseTo(240 * 1.5)
  })
})

describe('Diana', () => {
  const diana = () => subject(131, [
    spell('DianaQ', { TotalDamage: calc(named('BaseDamage'), scaled('APRatio')) }, {
      BaseDamage: [70, 105, 140, 175, 210], APRatio: [0.7, 0.7, 0.7, 0.7, 0.7],
    }),
    spell('DianaOrbs', { TotalDamage: calc(named('OrbDamage'), scaled('OrbAPRatio')) }, {
      OrbDamage: [20, 32, 44, 56, 68], OrbAPRatio: [0.18, 0.18, 0.18, 0.18, 0.18],
    }),
    spell('DianaTeleport', { TotalDamage: calc(named('BaseDamage'), scaled('APRatio')) }, {
      BaseDamage: [50, 70, 90, 110, 130], APRatio: [0.6, 0.6, 0.6, 0.6, 0.6],
    }),
    spell('DianaR', {
      RExplosionDamage: calc(named('Damage'), stat(0.6)), RMultiHitAmplification: calc(named('MultiHitAmp'), stat(0.15)),
    }, { Damage: [200, 300, 400], MultihitAmp: [35, 60, 85], Delay: [1, 1, 1] }),
    spell('DianaPassive', {
      CleaveDamage: calc(breakpoints(20, 5, [
        { mLevel: 7, mBonusPerLevelAtAndAfter: 10 }, { mLevel: 12, mBonusPerLevelAtAndAfter: 15 },
      ]), scaled('APRatio')),
      BonusAS: calc({ __type: 'ByCharLevelInterpolationCalculationPart', mStartValue: 0.15, mEndValue: 0.35 }),
    }, { APRatio: 0.5, AttackCount: 3 }),
  ])

  it('reads two ranks, the orbs and the pulled champions', () => {
    const { line, play, scenario } = diana()
    expect(line('Q')).toBeCloseTo(70 + 70)
    expect(line('W')).toBeCloseTo(20 + 18)
    expect(line('E')).toBeCloseTo(50 + 60)
    expect(line('R')).toBeCloseTo(200 + 60)
    expect(play(step('W'))).toMatchObject({ total: null, reason: 'variant' })
    expect(play(step('W', 0, { orbs: 3 })).total).toBeCloseTo(3 * 38)
    expect(play(step('R', 0, { pulled: 3 })).total).toBeCloseTo(260 + 2 * (35 + 15))
    scenario.attacker.ranks = { Q: 5, W: 1, E: 1, R: 1 }
    expect(line('Q')).toBeCloseTo(210 + 70)
  })

  it('cleaves on the third attack, by level', () => {
    const { play, scenario } = diana()
    // Level 11: 20 + 5 * 5 + 10 * 5 = 95, plus half of 100 AP.
    expect(play(step('AA'), step('AA'), step('AA')).total).toBeCloseTo(450 + 145)
    expect(play(step('AA'), step('AA'), step('AA', 6)).total).toBeCloseTo(450)
    scenario.attacker.level = 6
    expect(play(step('AA'), step('AA'), step('AA')).total).toBeCloseTo(450 + 95)
  })
})

describe('Ekko', () => {
  const ekko = () => subject(245, [
    spell('EkkoQ', {
      InitialDamage: calc(named('OutgoingDamage'), stat(0.3)), RecallDamage: calc(named('ReturnDamage'), stat(0.7)),
    }, { OutgoingDamage: [80, 95, 110, 125, 140], ReturnDamage: [40, 65, 90, 115, 140], ExpandDuration: [1.75, 1.75, 1.75, 1.75, 1.75] }),
    spell('EkkoW', {
      MissingHealthPercent: { ...calc(named('BaseOnHitDamage'), stat(0.03)), mMultiplier: num(0.01) },
    }, { BaseOnHitDamage: [3, 3, 3, 3, 3], BelowHealthThreshold: [0.3, 0.3, 0.3, 0.3, 0.3] }),
    spell('EkkoE', { TotalDamage: calc(named('BaseDamage'), stat(0.4)) }, { BaseDamage: [50, 75, 100, 125, 150], BuffDuration: [3, 3, 3, 3, 3] }),
    spell('EkkoR', { TotalDamage: calc(named('Damage'), stat(1.75)) }, { Damage: [200, 350, 500] }),
    spell('EkkoPassive', {
      ThreeHitDamage: calc(breakpoints(30, 10, [{ mLevel: 7, mBonusPerLevelAtAndAfter: 5 }]), stat(0.8)),
    }, { LockoutTime: 4 }),
  ])
  // Level 11: 30 + 10 * 5 + 5 * 5 = 105, plus 80% of 100 AP.
  const resonance = 105 + 80

  it('reads both passes of Q at two ranks, E and R', () => {
    const { line, scenario } = ekko()
    expect(line('Q')).toBeCloseTo((80 + 30) + (40 + 70))
    expect(line('E')).toBeCloseTo(50 + 40)
    expect(line('R')).toBeCloseTo(200 + 175)
    expect(line('AA')).toBeCloseTo(150)
    scenario.attacker.ranks = { Q: 5, W: 1, E: 1, R: 1 }
    expect(line('Q')).toBeCloseTo((140 + 30) + (140 + 70))
  })

  it('procs on the third hit and waits for Timewinder to come back', () => {
    const { play, scenario } = ekko()
    const q = step('Q', 0, { returnAfter: 2 })
    expect(play(step('AA'), step('AA'), step('AA')).total).toBeCloseTo(450 + resonance)
    expect(play(q, step('AA', 2)).total).toBeCloseTo(220 + 150 + resonance)
    expect(play(q, step('AA', 1))).toMatchObject({ total: null, reason: 'timing' })
    expect(play(step('Q'), step('AA', 3))).toMatchObject({ total: null, reason: 'timing' })
    expect(play(step('E'), step('AA', 1)).total).toBeCloseTo(150 + 90)
    // A hit inside the lockout may or may not leave a stack.
    expect(play(step('AA'), step('AA'), step('AA'), step('AA', 1), step('AA', 3.5))).toMatchObject({ total: null, reason: 'passive' })
    scenario.attacker.level = 18
    expect(play(step('AA'), step('AA'), step('AA')).total).toBeCloseTo(450 + 140 + 80)
  })

  it('adds the missing-health damage only under 30% health', () => {
    const { play, scenario } = ekko()
    scenario.targets[0]!.health = 500
    // R leaves 125 of 500: 6% of the 375 missing.
    expect(play(step('R'), step('AA', 1)).total).toBeCloseTo(375 + 150 + 0.06 * 375)
  })
})

describe('Katarina', () => {
  const katarina = (attackSpeed = 0) => subject(55, [
    spell('KatarinaQ', { TotalDamage: calc(named('BaseDamage'), scaled('QAPRatio')) }, {
      BaseDamage: [80, 115, 150, 185, 220], QAPRatio: [0.4, 0.4, 0.4, 0.4, 0.4],
    }),
    spell('KatarinaEWrapper', { TotalDamage: calc(named('BaseDamage'), scaled('EAPRatio'), scaled('EADRatio', 2)) }, {
      BaseDamage: [20, 30, 40, 50, 60], EAPRatio: [0.25, 0.25, 0.25, 0.25, 0.25], EADRatio: [0.4, 0.4, 0.4, 0.4, 0.4],
    }),
    spell('KatarinaPassive', {
      TotalDamage: calc({
        __type: 'ByCharLevelFormulaCalculationPart',
        values: [0, 68.18462, 72.13846, 76.86154, 82.35384, 88.61539, 95.64616, 103.44615, 112.01538, 121.35384, 131.46153, 142.33846],
      }, scaled('BonusADRatio', 2, 2), {
        __type: 'StatBySubPartCalculationPart', mSubpart: breakpoints(0.7, 0, [
          { mLevel: 6, mAdditionalBonusAtThisLevel: 0.1 }, { mLevel: 11, mAdditionalBonusAtThisLevel: 0.1 },
        ]),
      }),
    }, { BonusADRatio: 0.6, DaggerDuration: 4 }),
    spell('KatarinaR', {
      DamageCalc: calc(named('DamagePerTick'), scaled('RAPRatio')),
      ADDamageCalc: calc({
        __type: 'StatBySubPartCalculationPart', mStat: 2, mStatFormula: 2,
        mSubpart: {
          __type: 'SumOfSubPartsCalculationPart', mSubparts: [{
            __type: 'ProductOfSubPartsCalculationPart', mPart1: num(0.16),
            mPart2: {
              __type: 'SumOfSubPartsCalculationPart',
              mSubparts: [num(1), { __type: 'StatByCoefficientCalculationPart', mStat: 4, mStatFormula: 2, mCoefficient: 3.125 }],
            },
          }],
        },
      }),
    }, { DamagePerTick: [25, 37.5, 50], RAPRatio: [0.19, 0.19, 0.19], TicksPerSecond: [6, 6, 6], Duration: [2.5, 2.5, 2.5], OnHitRatio: [0.25, 0.3, 0.35] }),
  ], { attackSpeed })
  // Level 11: the level value, 60% of 50 bonus AD and 90% of 100 AP.
  const dagger = 142.33846 + 30 + 90

  it('reads Q and E at two ranks and the dagger by level', () => {
    const { line, play, scenario } = katarina()
    expect(line('Q')).toBeCloseTo(80 + 40)
    expect(line('E')).toBeCloseTo(20 + 25 + 0.4 * 150)
    expect(play(step('P'))).toMatchObject({ total: null, reason: 'passive' })
    expect(play(step('Q'), step('P', 2)).total).toBeCloseTo(120 + dagger)
    expect(play(step('Q'), step('P', 5))).toMatchObject({ total: null, reason: 'timing' })
    scenario.attacker.level = 6
    expect(play(step('Q'), step('P', 2)).total).toBeCloseTo(120 + 95.64616 + 30 + 80)
    scenario.attacker.ranks = { Q: 3, W: 1, E: 1, R: 1 }
    expect(line('Q')).toBeCloseTo(150 + 40)
  })

  it('throws fifteen knives, the physical part growing with bonus attack speed', () => {
    // 25 + 19% of 100 AP, and 16% of 50 bonus AD.
    expect(katarina().line('R')).toBeCloseTo(15 * (44 + 8))
    // 50% bonus attack speed: 8 * (1 + 3.125 * 0.5).
    expect(katarina(0.5).line('R')).toBeCloseTo(15 * (44 + 8 * 2.5625))
    expect(katarina().play(step('R', 0, { knives: 3 })).total).toBeCloseTo(3 * 52)
  })

  it('gives a knife the plain on-hit damage at the share of the file', () => {
    const { data, scenario, play } = katarina()
    const row = (id: number, stats: string) => item(id, { description: `<stats>${stats}</stats><passive>Effect</passive>` })
    data.resolveBuild = createResolveBuild(data.patch, {
      3124: row(3124, '30 Attack Damage<br>30 Ability Power<br>25% Attack Speed'),
      3153: row(3153, '40 Attack Damage<br>25% Attack Speed<br>10% Life Steal'),
    }, RUNE_TREE, data.champions, 'en')
    scenario.attacker.conditions = { melee: true }
    scenario.attacker.items = [{ id: 3153 }]
    // 25 magic, 16% of 40 bonus AD grown by 25% bonus attack speed, and 9% of 3000 at 25%.
    expect(play(step('R', 0, { knives: 1 })).total).toBeCloseTo(25 + 11.4 + 67.5)
    // On-attack effects take the share too, and their stacks are not counted.
    scenario.attacker.items = [{ id: 3124, stacks: 4 }]
    expect(play(step('R', 0, { knives: 1 })).reason).toBe('effect')
  })
})
