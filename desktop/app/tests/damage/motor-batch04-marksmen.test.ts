import { describe, expect, it } from 'vitest'
import type { Cast } from '~/utils/damage/champions/rule'
import type { CombatStats, ComboStep, Conditions } from '~/utils/damage/types'
import { xayah as kit } from '~/utils/damage/champions/batch04-marksmen'
import { calc, modified, named, num, setup, spell, stat } from './motor-fixtures'

// Values are the 16.24 ones, ranks 1 to 5. Level 11 unless stated, 100 base AD, 3000 health dummy
// without resists, so every figure is the file's arithmetic.
const scaled = (mDataValue: string, mStat = 0, mStatFormula = 0) =>
  ({ __type: 'StatByNamedDataValueCalculationPart', mStat, mStatFormula, mDataValue })
const effect = (mEffectIndex: number) => ({ __type: 'EffectValueCalculationPart', mEffectIndex })
const ranged = (mStartValue: number, mEndValue: number) =>
  ({ __type: 'ByCharLevelInterpolationCalculationPart', mStartValue, mEndValue })
const step = (key: ComboStep['key'], delay = 0, conditions: Conditions = {}): ComboStep => ({ key, delay, conditions })

/** mEffectAmount rows, each a number for every rank or the five ranks. */
function withEffects(made: ReturnType<typeof spell>, ...amounts: (number | number[])[]) {
  const rows = amounts.map(value => ({ value: [0, ...(typeof value === 'number' ? Array<number>(5).fill(value) : value)] }))
  return { ...made, mSpell: { ...made.mSpell, mEffectAmount: rows } }
}

function subject(id: number, scripts: unknown[], bonus: Partial<CombatStats>) {
  const made = setup(id, scripts, bonus)
  const line = (key: ComboStep['key']) => made.run().line(key).total
  function play(...combo: ComboStep[]) {
    made.scenario.combo = combo
    return made.run().combo
  }
  return { ...made, line, play }
}

describe('Kai\'Sa', () => {
  const scripts = [
    withEffects(spell('KaisaQ', {
      TotalIndividualMissileDamage: calc(named('BaseDamage'), scaled('BonusADRatio', 2, 2), scaled('APRatio')),
    }, {
      BaseDamage: [35, 50, 65, 80, 95], BonusADRatio: [0.55, 0.55, 0.55, 0.55, 0.55],
      APRatio: [0.15, 0.15, 0.15, 0.15, 0.15], ExtraHitReduction: [0.25, 0.25, 0.25, 0.25, 0.25],
    }),
    0, 6, 0, 0, 0, 100, 12),
    withEffects(spell('KaisaW', { TotalDamage: calc(effect(1), stat(1.3, 2), stat(0.45)) }),
      [30, 55, 80, 105, 130], 100, 75, 2, 3),
    spell('KaisaPassive', {
      PBaseDamage: calc(ranged(4, 30), scaled('PAPRatioBase')),
      PCurrentPerStackDamage: calc(ranged(1, 8), scaled('PAPRatioPerStack')),
      PExecutePercentage: calc(named('PExecuteRatio'), scaled('PExecuteAPRatio')),
    }, { PMaxStacks: 4, PDuration: 4, PAPRatioBase: 0.12, PAPRatioPerStack: 0.03, PExecuteRatio: 0.15, PExecuteAPRatio: 0.0006 }),
  ]
  const kaisa = () => subject(145, scripts, { attackDamage: 50, abilityPower: 50 })
  // Level 11, 50 AP.
  const base = 4 + 260 / 17 + 6
  const per = 1 + 70 / 17 + 1.5

  it('keeps a line of averaged crits, since only the burst reads the health left', () => {
    const made = subject(145, scripts, { attackDamage: 50, abilityPower: 50, critChance: 0.5 })
    made.scenario.crit = 'average'
    const combo = made.play(step('AA'), step('AA'))
    expect(combo.reason).toBeUndefined()
    expect(combo.total).toBeCloseTo(450 + 2 * base + per)
  })

  it('lands every missile on a lone target, at two ranks', () => {
    const { line, play, scenario } = kaisa()
    const each = 35 + 27.5 + 7.5
    expect(line('Q')).toBeCloseTo(each * 2.25)
    expect(play(step('Q', 0, { qMissiles: 2 })).total).toBeCloseTo(each * 1.25)
    scenario.attacker.level = 18
    scenario.attacker.ranks = { Q: 5, W: 1, E: 1, R: 1 }
    expect(line('Q')).toBeCloseTo((95 + 35) * 2.25)
  })

  it('refuses Q with Black Cleaver, which each missile would stack', () => {
    const { play, scenario } = kaisa()
    scenario.attacker.items = [{ id: 3071 }]
    expect(play(step('Q'))).toMatchObject({ total: null, reason: 'effect' })
  })

  it('asks about the evolution only when her stats could reach it', () => {
    const { play, line } = subject(145, scripts, { attackDamage: 110, abilityPower: 50 })
    expect(line('Q')).toBeNull()
    expect(play(step('Q', 0, { evolvedQ: true })).total).toBeCloseTo((35 + 60.5 + 7.5) * 3.75)
    expect(kaisa().play(step('Q', 0, { evolvedQ: true }))).toMatchObject({ total: null, reason: 'variant' })
  })

  it('applies Plasma one stack at a time', () => {
    const { line, play } = kaisa()
    expect(line('AA')).toBeCloseTo(150 + base)
    expect(play(step('AA'), step('AA')).total).toBeCloseTo(300 + 2 * base + per)
    // W: 30 + 130% of 150 AD + 45% of 50 AP, then two applications.
    expect(line('W')).toBeCloseTo(247.5 + 2 * base + per)
    expect(play(step('AA'), step('AA', 5)).total).toBeCloseTo(300 + 2 * base)
  })

  it('bursts for missing health past the fourth stack', () => {
    const { play, scenario } = kaisa()
    scenario.targets[0]!.currentHealth = 1000
    const flat = base + 4 * per
    scenario.targets[0]!.marks = [{ key: 'plasma', stacks: 4, remaining: 4 }]
    // 15% + 6% per 100 AP of what is missing after the flat damage, ahead of the attack.
    expect(play(step('AA')).total).toBeCloseTo(flat + 150 + 0.18 * (2000 + flat))
    // Past its time left the mark is gone.
    expect(play(step('AA', 4.5)).total).toBeCloseTo(150 + base)
  })

  it('rolls the stacks of W over the burst', () => {
    const { play, scenario } = kaisa()
    const flat = base + 4 * per
    scenario.targets[0]!.marks = [{ key: 'plasma', stacks: 4, remaining: 4 }]
    expect(play(step('W')).total).toBeCloseTo(247.5 + flat + 0.18 * (247.5 + flat) + base)
  })
})

describe('Xayah', () => {
  const xayah = (bonus: Partial<CombatStats> = {}) => subject(498, [
    spell('XayahQ', {
      TotalDamage: calc(named('BaseDamage'), stat(0.5, 2, 2)),
      MultiHitDamage: modified('TotalDamage', named('MultiHitRatio')),
    }, { BaseDamage: [45, 60, 75, 90, 105], MultiHitRatio: [0.5, 0.5, 0.5, 0.5, 0.5] }),
    spell('XayahW', {}, { BonusDamagePercent: [25, 25, 25, 25, 25], WAttackSpeedDuration: [4, 4, 4, 4, 4] }),
    spell('XayahE', {
      FeatherDamage: {
        ...calc(named('BaseDamage'), scaled('bADRatio', 2, 2)),
        mMultiplier: {
          __type: 'SumOfSubPartsCalculationPart', mSubparts: [num(1), {
            __type: 'ProductOfSubPartsCalculationPart', mPart1: scaled('CritRatio', 8),
            mPart2: { __type: 'SumOfSubPartsCalculationPart', mSubparts: [stat(1, 9), num(-1)] },
          }],
        },
      },
    }, {
      BaseDamage: [50, 65, 80, 95, 110], bADRatio: [0.4, 0.4, 0.4, 0.4, 0.4],
      CritRatio: [0.5, 0.5, 0.5, 0.5, 0.5], FeatherFalloff: [0.05, 0.05, 0.05, 0.05, 0.05],
    }),
    spell('XayahR', { Damage: calc(named('RBaseDamage'), stat(1, 2, 2)) }, { RBaseDamage: [200, 300, 400], RAttackDelay: [1, 1, 1] }),
  ], { attackDamage: 50, ...bonus })

  it('throws two daggers, halved behind another enemy, at two ranks', () => {
    const { line, play, scenario } = xayah()
    expect(line('Q')).toBeCloseTo(2 * 70)
    expect(play(step('Q', 0, { behindEnemy: true })).total).toBeCloseTo(70)
    scenario.attacker.level = 18
    scenario.attacker.ranks = { Q: 5, W: 1, E: 1, R: 1 }
    expect(line('Q')).toBeCloseTo(2 * 130)
  })

  it('counts the feathers she is told of, each 5% weaker down to 10%', () => {
    const { play } = xayah()
    expect(play(step('E'))).toMatchObject({ total: null, reason: 'stacks' })
    expect(play(step('E', 0, { feathersHit: 3 })).total).toBeCloseTo(70 * 2.85)
    expect(play(step('E', 0, { feathersHit: 22 })).total).toBeCloseTo(70 * 10.75)
    expect(xayah({ critChance: 0.5 }).play(step('E', 0, { feathersHit: 1 })).total).toBeCloseTo(70 * 1.25)
  })

  it('refuses E with Black Cleaver, which each feather would stack', () => {
    const { play, scenario } = xayah()
    scenario.attacker.items = [{ id: 3071 }]
    expect(play(step('E', 0, { feathersHit: 3 }))).toMatchObject({ total: null, reason: 'effect' })
  })

  it('marks the second blade as a proc of W', () => {
    const cast = {
      time: 0, counters: { plumageUntil: 4 }, ranks: { W: 1 }, crit: 'never', value: () => 25,
      stats: { attackDamage: 150, critDamage: 2, critChance: 0 },
    } as unknown as Cast
    expect(kit.AA!(cast)[1]).toMatchObject({ source: 'W', tag: 'proc', amount: 37.5, canCrit: true })
  })

  it('adds the second blade during W and holds her during R', () => {
    const { play } = xayah()
    expect(play(step('W'), step('AA')).total).toBeCloseTo(150 + 37.5)
    expect(play(step('W'), step('AA', 5)).total).toBeCloseTo(150)
    expect(play(step('R'), step('AA', 1.25))).toMatchObject({ total: null, reason: 'timing' })
    expect(play(step('R'), step('AA', 1.5)).total).toBeCloseTo(250 + 150)
  })
})

describe('Draven', () => {
  const draven = () => subject(119, [
    spell('DravenSpinning', { TotalDamage: calc(named('BaseDamage'), scaled('ADScaling', 2, 2)) }, {
      BaseDamage: [40, 45, 50, 55, 60], ADScaling: [0.75, 0.85, 0.95, 1.05, 1.15],
    }),
    spell('DravenDoubleShot', { TotalDamage: calc(named('BaseDamage'), stat(0.5, 2, 2)) }, { BaseDamage: [75, 110, 145, 180, 215] }),
    spell('DravenRCast', { RCalculatedDamage: calc(named('RBaseDamage'), scaled('RCoefficient', 2, 2)) }, {
      RBaseDamage: [200, 300, 400], RCoefficient: [1.1, 1.3, 1.5],
    }),
  ], { attackDamage: 50 })

  it('throws the axe with Q and asks whether he caught it', () => {
    const { line, play, scenario } = draven()
    expect(line('Q')).toBeCloseTo(150 + 77.5)
    expect(line('AA')).toBeCloseTo(150)
    expect(play(step('Q'), step('AA'))).toMatchObject({ total: null, reason: 'passive' })
    expect(play(step('Q'), step('AA', 2, { spinningAxe: true })).total).toBeCloseTo(2 * 227.5)
    expect(play(step('Q'), step('AA', 2, { spinningAxe: false })).total).toBeCloseTo(227.5 + 150)
    scenario.attacker.level = 18
    scenario.attacker.ranks = { Q: 5, W: 1, E: 1, R: 1 }
    expect(line('Q')).toBeCloseTo(150 + 60 + 1.15 * 50)
  })

  it('spends a declared axe on the first attack only', () => {
    const { line, play, scenario } = draven()
    scenario.attacker.conditions = { spinningAxe: true }
    expect(line('AA')).toBeCloseTo(227.5)
    expect(play(step('AA'), step('AA', 2))).toMatchObject({ total: null, reason: 'passive' })
    expect(play(step('AA'), step('AA', 2, { spinningAxe: true })).total).toBeCloseTo(2 * 227.5)
  })

  it('reads E and both passes of R at two ranks', () => {
    const { line, play, scenario } = draven()
    expect(line('E')).toBeCloseTo(75 + 25)
    expect(line('R')).toBeCloseTo(2 * 255)
    expect(play(step('R', 0, { passes: 1 })).total).toBeCloseTo(255)
    scenario.attacker.level = 18
    scenario.attacker.ranks = { Q: 1, W: 1, E: 1, R: 3 }
    expect(line('R')).toBeCloseTo(2 * 475)
  })
})
