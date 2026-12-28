import { describe, expect, it } from 'vitest'
import type { ComboStep, Conditions } from '~/utils/damage/types'
import { calc, modified, named, num, setup, spell, stat } from './motor-fixtures'

// Values are the 16.24 ones, ranks 1 to 5. Level 11 unless stated, 100 base + 50 bonus AD, 100 AP,
// 3000 health dummy without resists, so every figure is the file's arithmetic.
const bonus = { abilityPower: 100, attackDamage: 50 }
const scaled = (mDataValue: string, mStat = 0, mStatFormula = 0) =>
  ({ __type: 'StatByNamedDataValueCalculationPart', mStat, mStatFormula, mDataValue })
const effect = (mEffectIndex: number) => ({ __type: 'EffectValueCalculationPart', mEffectIndex })
const ranged = (mStartValue: number, mEndValue: number) =>
  ({ __type: 'ByCharLevelInterpolationCalculationPart', mStartValue, mEndValue })
const step = (key: ComboStep['key'], delay = 0, conditions: Conditions = {}): ComboStep => ({ key, delay, conditions })

function withEffect(script: string, calculations: Record<string, unknown>, amounts: number[], values = {}) {
  const made = spell(script, calculations, values)
  return { ...made, mSpell: { ...made.mSpell, mEffectAmount: [{ value: [0, ...amounts] }] } }
}

function subject(id: number, scripts: unknown[]) {
  const made = setup(id, scripts, bonus)
  const line = (key: ComboStep['key']) => made.run().line(key).total
  function play(...combo: ComboStep[]) {
    made.scenario.combo = combo
    return made.run().combo
  }
  return { ...made, line, play }
}

describe('Zed', () => {
  const zed = () => subject(238, [
    spell('ZedQ', { TotalDamage: calc(named('BaseDamage'), scaled('BonusADRatio', 2, 2)) }, {
      BaseDamage: [80, 120, 160, 200, 240], BonusADRatio: [1, 1, 1, 1, 1],
    }),
    spell('ZedE', { TotalDamage: calc(named('BaseDamage'), scaled('ADRatio', 2, 2)) }, {
      BaseDamage: [70, 92.5, 115, 137.5, 160], ADRatio: [0.7, 0.7, 0.7, 0.7, 0.7],
    }),
    spell('ZedR', { RCalculatedDamage: calc(stat(1, 2)) }, {
      RDeathMarkDuration: [3, 3, 3], RDamageAmp: [0.25, 0.4, 0.55], RShadowDurationDisplayed: [7.5, 7.5, 7.5],
    }),
    spell('ZedW', {}, { ShadowDuration: [5.25, 5.25, 5.25, 5.25, 5.25] }),
    spell('ZedPassive', {
      '{6a1a62e9}': calc({
        __type: 'ByCharLevelBreakpointsCalculationPart', mLevel1Value: 0.05,
        mBreakpoints: [{ mLevel: 7, mAdditionalBonusAtThisLevel: 0.025 }, { mLevel: 17, mAdditionalBonusAtThisLevel: 0.025 }],
      }),
    }, { CurrentHealthThreshold: 0.5, PerUnitCD: 10 }),
  ])

  it('adds the bonus AD ratios at two ranks and keeps one E slash', () => {
    const { line, scenario } = zed()
    expect(line('Q')).toBeCloseTo(80 + 50)
    expect(line('E')).toBeCloseTo(70 + 0.7 * 50)
    expect(line('R')).toBeCloseTo(150) // total AD
    expect(line('AA')).toBeCloseTo(150)
    scenario.attacker.level = 18
    scenario.attacker.ranks = { Q: 5, W: 1, E: 5, R: 1 }
    expect(line('Q')).toBeCloseTo(240 + 50)
    expect(line('E')).toBeCloseTo(160 + 35)
  })

  it('counts the shurikens the player states once a shadow is out', () => {
    const { play } = zed()
    expect(play(step('W'), step('Q'))).toMatchObject({ total: null, reason: 'variant' })
    expect(play(step('W'), step('Q', 0, { shurikens: 2 })).total).toBeCloseTo(2 * 130)
    expect(play(step('Q', 0, { shurikens: 2 }))).toMatchObject({ total: null, reason: 'variant' })
  })

  it('adds Contempt under half health, by level, once per cooldown', () => {
    const { scenario, play } = zed()
    scenario.targets[0]!.health = 250 // 250 - 130 leaves 120, under 125
    expect(play(step('Q'), step('AA'), step('AA')).total).toBeCloseTo(130 + 150 + 0.075 * 250 + 150)
    scenario.attacker.level = 6
    expect(play(step('Q'), step('AA')).total).toBeCloseTo(130 + 150 + 0.05 * 250)
    scenario.attacker.level = 18
    expect(play(step('Q'), step('AA')).total).toBeCloseTo(130 + 150 + 0.1 * 250)
  })

  it('stores a share of what lands before Death Mark pops', () => {
    const { play, scenario } = zed()
    const q = step('Q', 0, { shurikens: 1 })
    // Q 130 and AA 150 give 25% of 280 to the 150 of the mark.
    expect(play(step('R'), q, step('AA')).total).toBeCloseTo(130 + 150 + 150 + 70)
    // The mark holds from 0.95 s to 3.95 s.
    expect(play(step('R'), step('AA', 3.9)).total).toBeCloseTo(150 + 150 + 37.5)
    expect(play(step('R'), step('AA', 4)).total).toBeCloseTo(300)
    scenario.attacker.ranks = { Q: 1, W: 1, E: 1, R: 2 }
    expect(play(step('R'), q).total).toBeCloseTo(130 + 150 + 0.4 * 130)
  })
})

describe('Talon', () => {
  const critical = modified('LeapDamage', {
    __type: 'SumOfSubPartsCalculationPart', mSubparts: [named('EnhancedDamageMod'), stat(1, 9, 2)],
  })
  const talon = () => subject(91, [
    spell('TalonQ', { LeapDamage: calc(named('BaseDamage'), scaled('BonusADRatio', 2, 2)), CriticalDamage: critical }, {
      BaseDamage: [65, 85, 105, 125, 145], BonusADRatio: [1, 1, 1, 1, 1], EnhancedDamageMod: [1.5, 1.5, 1.5, 1.5, 1.5],
    }),
    spell('TalonW', {
      TotalInitialDamage: calc(named('InitialBaseDamage'), scaled('InitialBonusADRatio', 2, 2)),
      TotalReturnDamage: calc(named('ReturnBaseDamage'), scaled('ReturnBonusADRatio', 2, 2)),
    }, {
      InitialBaseDamage: [50, 60, 70, 80, 90], InitialBonusADRatio: [0.4, 0.4, 0.4, 0.4, 0.4],
      ReturnBaseDamage: [60, 90, 120, 150, 180], ReturnBonusADRatio: [0.9, 0.9, 0.9, 0.9, 0.9], ReturnDelay: 0.7,
    }),
    spell('TalonR', { Damage: calc(named('BaseDamage'), stat(1, 2, 2)) }, { BaseDamage: [90, 135, 180], Duration: [2.5, 2.5, 2.5] }),
    spell('TalonPassive', { BleedDamage: calc(ranged(80, 280), scaled('BonusADRatio', 2, 2)) }, {
      BonusADRatio: 2.1, StackDuration: 6, BleedDuration: 2,
    }),
  ])
  const leap = { closeRange: false }
  // Level 11: 80 + 200 * 10 / 17, plus 2.1 * 50.
  const bleed = 80 + 2000 / 17 + 105

  it('reads both ways of Q and both passes of W and R', () => {
    const { line, scenario } = talon()
    expect(line('Q')).toBeNull()
    scenario.attacker.conditions = leap
    expect(line('Q')).toBeCloseTo(65 + 50)
    expect(line('W')).toBeCloseTo((50 + 0.4 * 50) + (60 + 0.9 * 50))
    expect(line('R')).toBeCloseTo(2 * (90 + 50))
    scenario.attacker.conditions = { closeRange: true }
    expect(line('Q')).toBeCloseTo(115 * 1.5)
  })

  it('bleeds on the attack that finds three wounds, by level', () => {
    const { scenario, play } = talon()
    scenario.attacker.conditions = leap
    expect(play(step('Q'), step('AA')).total).toBeCloseTo(115 + 150)
    const three = [step('Q'), step('W', 0, { returnAfter: 0.7 }), step('AA', 1)]
    expect(play(...three).total).toBeCloseTo(115 + 175 + 150 + bleed)
    scenario.attacker.level = 6
    expect(play(...three).total).toBeCloseTo(115 + 175 + 150 + (80 + 1000 / 17 + 105))
  })

  it('keeps the second wave of R where the player puts it', () => {
    const { scenario, play } = talon()
    scenario.attacker.conditions = leap
    expect(play(step('R'), step('AA'))).toMatchObject({ total: null, reason: 'timing' })
    const early = step('R', 0, { returnAfter: 1 })
    // The attack that calls the blades back lands before them: two wounds only.
    expect(play(step('Q'), early, step('AA', 1)).total).toBeCloseTo(115 + 280 + 150)
    expect(play(step('Q'), early, step('AA', 1), step('AA', 1)).total).toBeCloseTo(115 + 280 + 300 + bleed)
  })
})

describe('Kha\'Zix', () => {
  const khazix = () => subject(121, [
    withEffect('KhazixQ', {
      BaseDamage: calc(effect(1), scaled('BonusADRatio', 2, 2)), IsoDamage: modified('BaseDamage', num(2.1)),
    }, [80, 105, 130, 155, 180], { BonusADRatio: [1.05, 1.05, 1.05, 1.05, 1.05] }),
    withEffect('KhazixW', { BaseDamage: calc(effect(1), stat(1, 2, 2)) }, [75, 105, 135, 165, 195]),
    withEffect('KhazixE', { TotalDamage: calc(effect(1), stat(0.4, 2, 2)) }, [65, 100, 135, 170, 205]),
    spell('KhazixPassive', {
      TotalDamage: calc({
        __type: 'ByCharLevelFormulaCalculationPart', values: [15, 22, 29, 36, 43, 50, 57, 64, 71, 78, 85, 92],
      }, scaled('BonusADRatio', 2, 2)),
    }, { BonusADRatio: 0.5 }),
  ])

  it('asks whether the target is isolated and reads two ranks', () => {
    const { line, scenario } = khazix()
    expect(line('Q')).toBeNull()
    scenario.attacker.conditions = { isolation: false }
    expect(line('Q')).toBeCloseTo(80 + 52.5)
    expect(line('W')).toBeCloseTo(75 + 50)
    expect(line('E')).toBeCloseTo(65 + 20)
    scenario.attacker.conditions = { isolation: true }
    expect(line('Q')).toBeCloseTo(132.5 * 2.1)
    scenario.attacker.ranks = { Q: 5, W: 1, E: 1, R: 1 }
    expect(line('Q')).toBeCloseTo((180 + 52.5) * 2.1)
  })

  it('takes Unseen Threat only when the player states it', () => {
    const { scenario, play } = khazix()
    expect(play(step('AA')).total).toBeCloseTo(150)
    expect(play(step('AA', 0, { unseen: true })).total).toBeCloseTo(150 + 92 + 25)
    expect(play(step('R'), step('AA'))).toMatchObject({ total: null, reason: 'passive' })
    scenario.attacker.level = 6
    expect(play(step('R'), step('AA', 0, { unseen: true })).total).toBeCloseTo(150 + 57 + 25)
  })
})

describe('Akali', () => {
  const total = (ratio: number) => ({
    ...calc(named('BaseDamage'), scaled('TotalADRatio', 2), scaled('TotalAPRatio')), mMultiplier: num(ratio),
  })
  const akali = () => subject(84, [
    spell('AkaliQ', { Damage: calc(named('BaseDamageNamed'), scaled('tADRatio', 2), scaled('APRatio')) }, {
      BaseDamageNamed: [45, 70, 95, 120, 145], tADRatio: [0.65, 0.65, 0.65, 0.65, 0.65], APRatio: [0.6, 0.6, 0.6, 0.6, 0.6],
    }),
    spell('AkaliE', { E1Damage: total(0.3), E2DamageCalc: total(0.7) }, {
      BaseDamage: [70, 140, 210, 280, 350], TotalADRatio: [1, 1, 1, 1, 1], TotalAPRatio: [1.1, 1.1, 1.1, 1.1, 1.1],
    }),
    spell('AkaliR', {
      Cast1Damage: calc(named('BaseDamage'), scaled('R1ADRatio', 2, 2), scaled('R1APRatio')),
      Cast2DamageMin: calc(named('R2BaseDamage'), scaled('R2APRatio')),
      Cast2DamageMax: modified('Cast2DamageMin', num(3)),
    }, {
      BaseDamage: [110, 220, 330], R2BaseDamage: [70, 140, 210], R1ADRatio: [0.5, 0.5, 0.5], R1APRatio: [0.3, 0.3, 0.3],
      R2APRatio: [0.3, 0.3, 0.3], MaxExecuteThreshold: [0.3, 0.3, 0.3], CooldownBetweenCasts: [2.5, 2.5, 2.5],
    }),
    spell('AkaliP', {
      Damage: calc({
        __type: 'ByCharLevelBreakpointsCalculationPart', mLevel1Value: 35, mInitialBonusPerLevel: 3,
        mBreakpoints: [{ mLevel: 8, mBonusPerLevelAtAndAfter: 9 }, { mLevel: 14, mBonusPerLevelAtAndAfter: 15 }],
      }, scaled('PassiveBADRatio', 2, 2), scaled('PassiveAPRatio')),
    }, { PassiveBADRatio: 0.6, PassiveAPRatio: 0.55 }),
  ])

  it('splits E over two presses and reads the first cast of R', () => {
    const { line, play } = akali()
    expect(line('Q')).toBeCloseTo(45 + 0.65 * 150 + 60)
    expect(line('E')).toBeCloseTo(0.3 * (70 + 150 + 110))
    expect(line('R')).toBeCloseTo(110 + 25 + 30)
    expect(play(step('E'), step('E', 1)).total).toBeCloseTo(330)
  })

  it('grows the recast of R with missing health', () => {
    const { scenario, play } = akali()
    scenario.targets[0]!.health = 600
    // 165 of 600 missing is 27.5%, out of the 70% that gives the 200% more.
    expect(play(step('R'), step('R', 2.5)).total).toBeCloseTo(165 + 100 + 200 * (165 / 600) / 0.7)
    expect(play(step('R'), step('R', 1))).toMatchObject({ total: null, reason: 'timing' })
  })

  it('adds Assassin\'s Mark by level only when she leaves the ring', () => {
    const { scenario, play } = akali()
    const opening = 45 + 0.65 * 150 + 60
    expect(play(step('Q'), step('AA'))).toMatchObject({ total: null, reason: 'passive' })
    expect(play(step('Q'), step('AA', 1, { ring: true })).total).toBeCloseTo(opening + 150 + 89 + 30 + 55)
    scenario.attacker.level = 6
    expect(play(step('Q'), step('AA', 1, { ring: true })).total).toBeCloseTo(opening + 150 + 50 + 30 + 55)
  })
})
