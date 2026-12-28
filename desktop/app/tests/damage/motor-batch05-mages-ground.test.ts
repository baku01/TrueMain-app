import { describe, expect, it } from 'vitest'
import type { ComboStep, Conditions } from '~/utils/damage/types'
import { calc, modified, named, setup, spell, stat } from './motor-fixtures'

// Values are the 16.24 ones, ranks 1 to 5 (R 1 to 3). Level 11, 100 base AD, 100 AP, 3000 health dummy
// without resists, so every figure is the file's arithmetic.
const step = (key: ComboStep['key'], delay = 0, conditions: Conditions = {}): ComboStep => ({ key, delay, conditions })
const five = (value: number) => [value, value, value, value, value]
const plus = (value: string, coefficient: number) => calc(named(value), stat(coefficient))

function subject(id: number, scripts: unknown[]) {
  const made = setup(id, scripts)
  const line = (key: ComboStep['key']) => made.run().line(key).total
  function play(...combo: ComboStep[]) {
    made.scenario.combo = combo
    return made.run().combo
  }
  function maxed() {
    made.scenario.attacker.level = 18
    made.scenario.attacker.ranks = { Q: 5, W: 5, E: 5, R: 3 }
  }
  return { ...made, line, play, maxed }
}

describe('Gragas', () => {
  const gragas = () => subject(79, [
    spell('GragasQ', { MinDamage: plus('BaseDamage', 0.8) },
      { BaseDamage: [80, 120, 160, 200, 240], BarrelCookMaxAmp: five(150), BarrelCookMaxTime: five(2) }),
    spell('GragasW', { TotalDamage: plus('BaseDamage', 0.7) },
      { BaseDamage: [20, 50, 80, 110, 140], MaxHPPercentDamage: five(7), AttackDuration: five(5) }),
    spell('GragasE', { TotalDamage: plus('BaseDamage', 0.6) }, { BaseDamage: [80, 125, 170, 215, 260] }),
    spell('GragasR', { DamageDone: plus('BaseDamage', 0.8) }, { BaseDamage: [200, 300, 400] }),
  ])

  it('deals the file damage of Q, E and R, at two ranks', () => {
    const made = gragas()
    // 80 + 80, 80 + 60 and 200 + 80.
    expect(made.line('Q')).toBeCloseTo(160)
    expect(made.line('E')).toBeCloseTo(140)
    expect(made.line('R')).toBeCloseTo(280)
    made.maxed()
    expect(made.line('Q')).toBeCloseTo(320)
    expect(made.line('E')).toBeCloseTo(320)
    expect(made.line('R')).toBeCloseTo(480)
  })

  it('grows the cask only when told it ferments, and bursts it once', () => {
    // 160 x 150%.
    expect(gragas().play(step('Q', 0, { charged: true })).total).toBeCloseTo(240)
    expect(gragas().play(step('Q'), step('Q', 1)).total).toBeCloseTo(160)
  })

  it('empowers one attack with W, within its five seconds', () => {
    // 20 + 70 + 7% of 3000 = 300 on top of the 100 of the attack.
    const made = gragas()
    expect(made.play(step('W'), step('AA')).total).toBeCloseTo(400)
    expect(made.play(step('W'), step('AA'), step('AA')).total).toBeCloseTo(500)
    expect(made.play(step('W'), step('AA', 5.8)).total).toBeCloseTo(100)
    made.maxed()
    // 140 + 70 + 210.
    expect(made.play(step('W'), step('AA')).total).toBeCloseTo(520)
  })
})

describe('Taliyah', () => {
  const taliyah = () => subject(163, [
    spell('TaliyahQ', {
      RockDamage: plus('BaseDamage', 0.5),
      BigRockDamage: modified('RockDamage', named('BigRockDamageMult')),
    }, {
      BaseDamage: [55, 72.5, 90, 107.5, 125], ExtraMissileReducedDamagePercent: five(60), BigRockDamageMult: five(1.8),
    }),
    spell('TaliyahE', {
      ScatterDamage: plus('BaseScatter', 0.7), DetonationDamage: plus('BaseDetonation', 0.3),
    }, {
      BaseScatter: [70, 115, 160, 205, 250], BaseDetonation: [30, 45, 60, 75, 90], MineDamageFalloff: five(0.25),
      MineLifetime: five(4),
    }),
  ])

  it('lands five stones of Q, the later ones at 40%, at two ranks', () => {
    const made = taliyah()
    // 55 + 50 = 105, then four of 42.
    expect(made.line('Q')).toBeCloseTo(273)
    expect(made.play(step('Q', 0, { rocks: 1 })).total).toBeCloseTo(105)
    made.maxed()
    // 175, then four of 70.
    expect(made.line('Q')).toBeCloseTo(455)
    expect(made.line('E')).toBeCloseTo(320)
  })

  it('asks where the second Q is cast from', () => {
    // The boulder is 105 x 1.8 = 189.
    expect(taliyah().play(step('Q'), step('Q'))).toMatchObject({ total: null, reason: 'variant' })
    expect(taliyah().play(step('Q'), step('Q', 0, { workedGround: true })).total).toBeCloseTo(462)
    expect(taliyah().play(step('Q'), step('Q', 0, { workedGround: false })).total).toBeCloseTo(546)
    const made = taliyah()
    made.scenario.attacker.conditions = { workedGround: true }
    expect(made.line('Q')).toBeCloseTo(189)
  })

  it('sets off the stones of E only as many as told', () => {
    // Scatter 140, stones 60 then 45, 30 and 15.
    expect(taliyah().line('E')).toBeCloseTo(140)
    expect(taliyah().play(step('E'), step('W'))).toMatchObject({ total: null, reason: 'stacks' })
    expect(taliyah().play(step('E'), step('W', 0, { stones: 2 })).total).toBeCloseTo(245)
    expect(taliyah().play(step('W'), step('E', 0, { stones: 4 })).total).toBeCloseTo(290)
    expect(taliyah().play(step('E'), step('W', 5)).total).toBeCloseTo(140)
  })
})
