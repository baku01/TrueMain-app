import { describe, expect, it } from 'vitest'
import type { ComboStep, Conditions } from '~/utils/damage/types'
import { calc, named, setup, spell } from './motor-fixtures'

// Values are the 16.24 ones, ranks 1 to 5. Level 11, 100 base AD and 40 bonus AD, 3000 health dummy
// without resists, so every figure is the file's arithmetic.
const scaled = (mDataValue: string, mStat = 2, mStatFormula = 0) =>
  ({ __type: 'StatByNamedDataValueCalculationPart', mStat, mStatFormula, mDataValue })
const bonusAd = (mCoefficient: number) =>
  ({ __type: 'StatByCoefficientCalculationPart', mStat: 2, mStatFormula: 2, mCoefficient })
const step = (key: ComboStep['key'], delay = 0, conditions: Conditions = {}): ComboStep => ({ key, delay, conditions })
const five = (value: number) => [value, value, value, value, value]

function subject(id: number, scripts: unknown[]) {
  const made = setup(id, scripts, { attackDamage: 40 })
  const line = (key: ComboStep['key']) => made.run().line(key).total
  function play(...combo: ComboStep[]) {
    made.scenario.combo = combo
    return made.run().combo
  }
  return { ...made, line, play }
}

describe('Samira', () => {
  const scripts = [
    spell('SamiraPassive', {
      BonusMeleeDamage: calc(
        { __type: 'ByCharLevelBreakpointsCalculationPart', mLevel1Value: 2, mInitialBonusPerLevel: 1 },
        {
          __type: 'StatBySubPartCalculationPart', mStat: 2,
          mSubpart: { __type: 'ByCharLevelInterpolationCalculationPart', mStartValue: 0.035, mEndValue: 0.105 },
        },
      ),
    }),
    spell('SamiraQ', { DamageCalc: calc(named('BaseDamage'), scaled('QADRatio')) },
      { BaseDamage: [0, 5, 10, 15, 20], QADRatio: five(1.1), CritDamageMod: five(0.5) }),
    spell('SamiraW', { DamageCalc: calc(named('BaseDamage'), bonusAd(0.5)) },
      { BaseDamage: [20, 35, 50, 65, 80], SlashDuration: five(0.75) }),
    spell('SamiraE', { DashDamage: calc(named('BaseDamage'), bonusAd(0.2)) },
      { BaseDamage: [50, 60, 70, 80, 90], BonusAttackSpeed: [0.2, 0.25, 0.3, 0.35, 0.4], AttackSpeedDuration: five(5) }),
    spell('SamiraR', { DamageCalc: calc(named('BaseDamage'), scaled('ADRatio')) },
      { BaseDamage: [20, 40, 60], ADRatio: [0.3, 0.3, 0.3] }),
  ]
  const samira = () => subject(360, scripts)
  /** With Style S already held for two more seconds. */
  function styled() {
    const made = samira()
    made.scenario.attacker.initial = [{ key: 'style', stacks: 6, remaining: 2 }]
    return made
  }

  it('adds the blade damage after a hit in melee, more on missing health', () => {
    // Q 1.1 x 140 = 154. Blade: 12 + 7.6176% of 140 = 22.665, times 1 + 154 of 3000 missing.
    expect(samira().line('Q')).toBeCloseTo(154)
    expect(samira().play(step('Q', 0, { inMelee: true })).total).toBeCloseTo(177.828, 2)
  })

  it('keeps a line of averaged crits, since only the blade reads the health left', () => {
    const made = setup(360, scripts, { attackDamage: 40, critChance: 0.5 })
    made.scenario.crit = 'average'
    made.scenario.combo = [step('AA'), step('AA')]
    // Two ranged attacks of 140 x 1.5.
    expect(made.run().combo.reason).toBeUndefined()
    expect(made.run().combo.total).toBeCloseTo(420)
  })

  it('crits Q for half of the bonus and R in full', () => {
    const made = samira()
    made.scenario.crit = 'always'
    expect(made.line('Q')).toBeCloseTo(231)
    // 10 shots of 20 + 0.3 x 140 = 62, doubled.
    expect(made.line('R')).toBeCloseTo(1240)
  })

  it('slashes twice with W and always with the blade, as E does', () => {
    // 20 + 20 bonus = 40 a slash, each followed by the blade.
    expect(samira().line('W')).toBeCloseTo(126.41, 1)
    // E 50 + 8 = 58 magic, then 22.665 x (1 + 58 / 3000).
    expect(samira().line('E')).toBeCloseTo(81.1, 1)
    expect(samira().play(step('W'), step('AA'))).toMatchObject({ total: null, reason: 'timing' })
  })

  it('needs Style S for R, which the moves of the line build', () => {
    expect(samira().play(step('AA'), step('AA'), step('R'))).toMatchObject({ total: null, reason: 'stacks' })
    expect(styled().play(step('R')).total).toBeCloseTo(620)
    expect(styled().play(step('R', 0, { rShots: 4 })).total).toBeCloseTo(248)
    expect(styled().play(step('R', 2.5))).toMatchObject({ total: null, reason: 'stacks' })
    const six = ['AA', 'Q', 'E', 'AA', 'Q', 'E', 'R'] as const
    expect(samira().play(...six.map(key => step(key))).total).not.toBeNull()
  })

  it('drops the second slash when R ends W', () => {
    // The first slash with its blade, 62.97, then the ten shots.
    expect(styled().play(step('W'), step('R')).total).toBeCloseTo(682.97, 1)
  })
})

describe('Kalista', () => {
  const scripts = [
    spell('KalistaMysticShot', { TotalDamage: calc(named('BaseDamage'), scaled('TotalADRatio')) },
      { BaseDamage: [10, 75, 140, 205, 270], TotalADRatio: five(1.05) }),
    spell('KalistaExpungeWrapper', {
      NormalDamage: calc(named('BaseDamage'), scaled('BaseADRatio'), scaled('APRatio', 0)),
      AdditionalDamage: calc(named('AdditionalBaseDamage'), scaled('AdditionalADRatio'), scaled('AdditionalAPRatio', 0)),
    }, {
      BaseDamage: [5, 15, 25, 35, 45], BaseADRatio: five(0.7), APRatio: five(0.65), MaxSpears: five(254),
      AdditionalBaseDamage: [7, 14, 21, 28, 35], AdditionalADRatio: [0.2, 0.275, 0.35, 0.425, 0.5],
      AdditionalAPRatio: five(0.5),
    }),
    spell('KalistaW', {}, { MaxHealthDamage: [0.1, 0.12, 0.14, 0.16, 0.18] }),
  ]
  const kalista = () => subject(429, scripts)

  it('tears out the spears of attacks and Q', () => {
    // Q 10 + 1.05 x 140 = 157. E 5 + 0.7 x 140 = 103, then 7 + 0.2 x 140 = 35 for each spear more.
    expect(kalista().line('Q')).toBeCloseTo(157)
    expect(kalista().play(step('AA'), step('AA'), step('AA'), step('E')).total).toBeCloseTo(593)
    expect(kalista().play(step('Q'), step('E')).total).toBeCloseTo(260)
    const made = kalista()
    made.scenario.targets[0]!.marks = [{ key: 'spears', stacks: 10, remaining: 2 }]
    expect(made.play(step('E')).total).toBeCloseTo(418)
    expect(made.play(step('E', 2.5))).toMatchObject({ total: null, reason: 'stacks' })
  })

  it('has nothing to tear without a spear, or after four seconds', () => {
    expect(kalista().play(step('E'))).toMatchObject({ total: null, reason: 'stacks' })
    expect(kalista().play(step('AA'), step('E', 4.5))).toMatchObject({ total: null, reason: 'stacks' })
  })

  it('sets off the Oathsworn mark once', () => {
    const made = kalista()
    made.scenario.attacker.conditions = { soulMark: true }
    // 140 and 10% of 3000, then a plain attack.
    expect(made.play(step('AA'), step('AA')).total).toBeCloseTo(580)
  })
})
