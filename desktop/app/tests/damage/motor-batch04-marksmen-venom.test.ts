import { describe, expect, it } from 'vitest'
import type { CombatStats, ComboStep, Conditions } from '~/utils/damage/types'
import { calc, named, num, setup, spell, stat } from './motor-fixtures'

// Values are the 16.24 ones, ranks 1 to 5. Level 11, 100 base AD, 100 AP unless stated, 3000 health
// dummy without resists, so every figure is the file's arithmetic.
const scaled = (mDataValue: string) => ({ __type: 'StatByNamedDataValueCalculationPart', mStat: 0, mDataValue })
const jump = (mLevel: number) => ({ __type: 'Breakpoint', mLevel, mAdditionalBonusAtThisLevel: 1 })
const step = (key: ComboStep['key'], delay = 0, conditions: Conditions = {}): ComboStep => ({ key, delay, conditions })
const five = (value: number) => [value, value, value, value, value]

function subject(id: number, scripts: unknown[], bonus: Partial<CombatStats> = { abilityPower: 100 }) {
  const made = setup(id, scripts, bonus)
  const line = (key: ComboStep['key']) => made.run().line(key).total
  function play(...combo: ComboStep[]) {
    made.scenario.combo = combo
    return made.run().combo
  }
  return { ...made, line, play }
}

describe('Kog\'Maw', () => {
  const scripts = [
    spell('KogMawQ', { TotalDamage: calc(named('BaseDamage'), scaled('APRatio')) }, {
      BaseDamage: [80, 125, 170, 215, 260], APRatio: five(0.9), ShredAmount: [16, 20, 24, 28, 32], ShredDuration: five(4),
      AttackSpeed: [0.05, 0.1, 0.15, 0.2, 0.25],
    }),
    spell('KogMawBioArcaneBarrage', {
      TotalHealthDamage: { ...calc(named('MaxHealthDamage'), scaled('APRatio')), mMultiplier: num(0.01) },
    }, { MaxHealthDamage: [3, 3.75, 4.5, 5.25, 6], APRatio: five(0.015), Duration: five(8) }),
    spell('KogMawVoidOoze', { TotalDamage: calc(named('BaseDamage'), scaled('APRatio')) },
      { BaseDamage: [70, 110, 150, 190, 230], APRatio: five(0.65) }),
    spell('KogMawLivingArtillery', { BaseDamageCalc: calc(named('Damage'), scaled('APRatio'), stat(0.75, 2, 2)) }, {
      Damage: [100, 140, 180], APRatio: [0.35, 0.4, 0.45], TooltipMissingHealthDamageAmp: [0.83333, 0.83333, 0.83333],
      MidDamageMult: [1.5, 1.5, 1.5], FinalDamageMult: [2, 2, 2],
    }),
  ]
  const kogmaw = () => subject(96, scripts)

  it('takes a share of maximum health on every attack while W lasts', () => {
    // 100, then (3 + 0.015 x 100)% of 3000 = 135.
    expect(kogmaw().line('AA')).toBeCloseTo(100)
    expect(kogmaw().play(step('W'), step('AA')).total).toBeCloseTo(235)
    expect(kogmaw().play(step('W'), step('AA', 8.1)).total).toBeCloseTo(100)
    expect(kogmaw().play(step('AA', 0, { barrage: true })).total).toBeCloseTo(235)
  })

  it('lets a W declared on the attacker end eight seconds into the line', () => {
    const made = kogmaw()
    made.scenario.attacker.conditions = { barrage: true }
    expect(made.line('AA')).toBeCloseTo(235)
    expect(made.play(step('AA'), step('AA', 8.1)).total).toBeCloseTo(335)
    expect(made.play(step('AA', 8.1)).total).toBeCloseTo(100)
  })

  it('reduces resistances after Q lands, not for its own damage', () => {
    // Q 170 into 100 magic resist, then E 135 into 84.
    const made = kogmaw()
    made.scenario.targets = [{ kind: 'dummy', health: 3000, armor: 0, magicResist: 100 }]
    expect(made.play(step('Q'), step('E')).total).toBeCloseTo(85 + 13500 / 184, 2)
    expect(made.play(step('Q'), step('E', 4.5)).total).toBeCloseTo(85 + 67.5, 2)
  })

  it('grows R with the health missing when it lands, and doubles it under 40%', () => {
    // 100 + 0.35 x 100 = 135.
    const at = (currentHealth: number) => {
      const made = kogmaw()
      made.scenario.targets = [{ kind: 'dummy', health: 3000, currentHealth, armor: 0, magicResist: 0 }]
      return made.line('R')
    }
    expect(at(3000)).toBeCloseTo(135)
    expect(at(1500)).toBeCloseTo(191.25, 1)
    expect(at(1000)).toBeCloseTo(270)
    // 40 bonus AD adds 30.
    expect(subject(96, scripts, { abilityPower: 100, attackDamage: 40 }).line('R')).toBeCloseTo(165)
  })
})

describe('Twitch', () => {
  const scripts = [
    spell('TwitchDeadlyVenomMarker', {
      DamagePerSecond: calc(
        { __type: 'ByCharLevelBreakpointsCalculationPart', mLevel1Value: 1, mBreakpoints: [5, 9, 13, 17].map(jump) },
        scaled('APRatio'),
      ),
    }, { Duration: 6, MaxStacks: 6, APRatio: 0.03 }),
    spell('TwitchExpunge', {
      PhysicalDamagePerStack: calc(named('BasePhysicalDamagePerStack'), {
        __type: 'StatByNamedDataValueCalculationPart', mStat: 2, mStatFormula: 2, mDataValue: 'bADRatioPerStack',
      }),
      MagicDamagePerStack: calc(scaled('APRatioPerStack')),
    }, {
      BaseDamage: [20, 30, 40, 50, 60], BasePhysicalDamagePerStack: [15, 20, 25, 30, 35], bADRatioPerStack: five(0.35),
      APRatioPerStack: five(0.35),
    }),
    spell('TwitchFullAutomatic', {}, { BonusAD: [30, 45, 60], Duration: [6, 6, 6] }),
  ]
  const twitch = () => subject(29, scripts)

  it('ticks venom once a second for six seconds, per stack', () => {
    // Level 11: 3 + 0.03 x 100 = 6 a tick.
    expect(twitch().line('AA')).toBeCloseTo(136)
    // A second attack keeps the pace: one tick of 6, then six of 12.
    expect(twitch().play(step('AA'), step('AA', 1.5)).total).toBeCloseTo(278)
  })

  it('adds a stack a second to a target that stays in the cloud of W', () => {
    expect(twitch().line('W')).toBeCloseTo(36)
    // Two, three and then seven ticks of four stacks.
    expect(twitch().play(step('W', 0, { caskStacks: 4 })).total).toBeCloseTo(198)
  })

  it('reads the stacks on the target with E', () => {
    // 20 + 6 x 15 physical and 6 x 35 magic.
    const made = twitch()
    made.scenario.targets[0]!.marks = [{ key: 'venom', stacks: 6, remaining: 3 }]
    expect(made.play(step('E')).total).toBeCloseTo(320)
    expect(made.play(step('E', 3.5))).toMatchObject({ total: null, reason: 'stacks' })
    expect(twitch().play(step('E'))).toMatchObject({ total: null, reason: 'stacks' })
  })

  it('adds the attack damage of R to attacks and to E', () => {
    // 130, then 20 + 15 + 0.35 x 30 physical, 35 magic and six ticks of 6.
    expect(twitch().play(step('R'), step('AA'), step('E')).total).toBeCloseTo(246.5)
  })
})
