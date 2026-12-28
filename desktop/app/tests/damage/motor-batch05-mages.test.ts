import { describe, expect, it } from 'vitest'
import type { ComboStep, Conditions } from '~/utils/damage/types'
import { calc, named, setup, spell, stat } from './motor-fixtures'

// Values are the 16.24 ones, ranks 1 to 5 (R 1 to 3). Level 11, 100 AP, 3000 health dummy without
// resists, so every figure is the file's arithmetic.
const scaled = (mDataValue: string) => ({ __type: 'StatByNamedDataValueCalculationPart', mDataValue })
const step = (key: ComboStep['key'], delay = 0, conditions: Conditions = {}): ComboStep => ({ key, delay, conditions })
const three = (value: number) => [value, value, value]
const five = (value: number) => [value, value, value, value, value]
const plus = (value: string, coefficient: number) => calc(named(value), stat(coefficient))

function subject(id: number, scripts: unknown[]) {
  const made = setup(id, scripts)
  const line = (key: ComboStep['key']) => made.run().line(key).total
  function play(...combo: ComboStep[]) {
    made.scenario.combo = combo
    return made.run().combo
  }
  /** Level 18 with every rank at its top. */
  function full() {
    made.scenario.attacker.level = 18
    made.scenario.attacker.ranks = { Q: 5, W: 5, E: 5, R: 3 }
    return made
  }
  return { ...made, line, play, full }
}

describe('Lissandra', () => {
  const lissandra = () => subject(127, [
    spell('LissandraQ', { TotalDamage: plus('Damage', 0.75) }, { damage: [80, 115, 150, 185, 220] }),
    spell('LissandraW', { TotalDamage: plus('BaseDamage', 0.7) }, { BaseDamage: [70, 105, 140, 175, 210] }),
    spell('LissandraE', { TotalDamage: plus('BaseDamage', 0.6) }, { BaseDamage: [70, 105, 140, 175, 210] }),
    spell('LissandraR', { CalculatedDamage: calc(named('BaseDamage'), scaled('APRatio')) },
      { BaseDamage: [150, 250, 350], APRatio: three(0.75) }),
  ])

  it('reads its four abilities at two ranks', () => {
    const { line, full } = lissandra()
    const read = (totals: number[]) => (['Q', 'W', 'E', 'R'] as const)
      .forEach((key, i) => expect(line(key), key).toBeCloseTo(totals[i]!))
    read([155, 140, 130, 225])
    full()
    read([295, 280, 270, 425])
  })

  it('only moves on the second press of E', () => {
    expect(lissandra().play(step('E'), step('E', 0.5)).total).toBeCloseTo(130)
  })
})

const leblancScripts = [
  spell('LeblancQ', { Damage: plus('BaseDamage', 0.35), MarkDamage: plus('BaseMarkDamage', 0.35) },
    { BaseDamage: [65, 90, 115, 140, 165], BaseMarkDamage: [65, 90, 115, 140, 165], MarkDuration: five(3.5) }),
  spell('LeblancW', { TotalDamage: plus('BaseDamage', 0.9) },
    { BaseDamage: [75, 115, 155, 195, 235], SnapbackTimeAllowed: five(4) }),
  spell('LeblancE', { InitialDamage: plus('BaseInitialDamage', 0.4), DelayedDamage: plus('BaseDelayedDamage', 0.85) },
    { BaseInitialDamage: [50, 70, 90, 110, 130], BaseDelayedDamage: [80, 120, 160, 200, 240], TetherDuration: five(1.5) }),
  spell('LeblancR', {
    RQ1Damage: plus('RQ1Base', 0.4), RQ2Damage: plus('RQ2Base', 0.8), RWDamage: plus('RWBase', 0.9),
    RE1Damage: plus('RE1Base', 0.4), RE2Damage: plus('RE2Base', 0.85),
  }, {
    RQ1Base: [70, 150, 230], RQ2Base: [140, 300, 460], RWBase: [150, 315, 480], RE1Base: [70, 150, 230],
    RE2Base: [140, 300, 460], RQMarkDuration: three(3.5),
  }),
]

describe('LeBlanc', () => {
  const leblanc = () => subject(7, leblancScripts)

  it('sets off the sigil with the next damaging ability, never with an attack', () => {
    // Q 65 + 35 = 100 for the orb and again for the mark; W 75 + 90 = 165.
    expect(leblanc().line('Q')).toBeCloseTo(100)
    expect(leblanc().play(step('Q'), step('W')).total).toBeCloseTo(365)
    expect(leblanc().play(step('Q'), step('W', 4)).total).toBeCloseTo(265)
    expect(leblanc().play(step('Q'), step('AA')).total).toBeCloseTo(200)
    expect(leblanc().play(step('Q'), step('W'), step('W', 5)).total).toBeCloseTo(530)
  })

  it('breaks the chains after 1.5 seconds unless the tether is told broken', () => {
    // 50 + 40 = 90, then 80 + 85 = 165. The first of the two takes the mark of Q.
    expect(leblanc().line('E')).toBeCloseTo(255)
    expect(leblanc().play(step('E', 0, { tether: false })).total).toBeCloseTo(90)
    expect(leblanc().play(step('Q'), step('E')).total).toBeCloseTo(455)
  })

  it('mimics the last basic ability, and asks which when none was used', () => {
    expect(leblanc().play(step('R'))).toMatchObject({ total: null, reason: 'variant' })
    expect(leblanc().play(step('R', 0, { mimic: 'W' })).total).toBeCloseTo(240)
    expect(leblanc().play(step('R', 0, { mimic: 'E' })).total).toBeCloseTo(110 + 225)
    // Q 100, mimicked orb 110 sets off its mark of 100, W 165 sets off the mimicked mark of 220.
    expect(leblanc().play(step('Q'), step('R'), step('W')).total).toBeCloseTo(695)
    // The second press after a mimicked W returns to the pad.
    expect(leblanc().play(step('W'), step('R'), step('R', 1)).total).toBeCloseTo(405)
  })

  it('lets a declared mimic give way to what the line used', () => {
    const made = leblanc()
    made.scenario.attacker.conditions = { mimic: 'W' }
    expect(made.line('R')).toBeCloseTo(240)
    expect(made.play(step('Q'), step('R')).total).toBeCloseTo(310)
  })

  it('reads the higher ranks', () => {
    const made = leblanc().full()
    // Q 165 + 35; mimicked orb 230 + 40.
    expect(made.line('Q')).toBeCloseTo(200)
    expect(made.play(step('R', 0, { mimic: 'Q' })).total).toBeCloseTo(270)
  })
})
