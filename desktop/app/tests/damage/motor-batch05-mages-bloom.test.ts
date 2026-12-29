import { describe, expect, it } from 'vitest'
import type { ComboStep, Conditions } from '~/utils/damage/types'
import { calc, named, num, setup, spell, stat } from './motor-fixtures'

// Values are the 16.24 ones, ranks 1 to 5 (R 1 to 3). Level 11, 100 base AD, 100 AP unless stated,
// 3000 health dummy without resists, so every figure is the file's arithmetic.
const step = (key: ComboStep['key'], delay = 0, conditions: Conditions = {}): ComboStep => ({ key, delay, conditions })
const three = (value: number) => [value, value, value]
const five = (value: number) => [value, value, value, value, value]
const plus = (value: string, coefficient: number) => calc(named(value), stat(coefficient))
const ranged = (mStartValue: number, mEndValue: number) =>
  ({ __type: 'ByCharLevelInterpolationCalculationPart', mStartValue, mEndValue })

function subject(id: number, scripts: unknown[], bonus = {}) {
  const made = setup(id, scripts, { abilityPower: 100, ...bonus })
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

describe('Zyra', () => {
  const zyra = () => subject(143, [
    spell('ZyraQ', { InitialDamage: plus('BaseDamage', 0.65) }, { BaseDamage: [60, 100, 140, 180, 220] }),
    spell('ZyraE', { TotalDamage: plus('BaseDamage', 0.6) }, { BaseDamage: [60, 95, 130, 165, 200] }),
    spell('ZyraR', { TotalDamage: plus('BaseDamage', 0.7) }, { BaseDamage: [200, 300, 400], PlantDamageBonus: three(50) }),
    spell('ZyraP', { PlantDamage: calc(ranged(15, 75), stat(0.2)) }),
  ])
  // 15 + 60 x 10 / 17 + 20 at level 11.
  const plant = 35 + 600 / 17

  it('deals the file damage of Q, E and R without plants, at two ranks', () => {
    const made = zyra()
    expect(made.line('Q')).toBeCloseTo(125)
    expect(made.line('W')).toBeCloseTo(0)
    expect(made.line('E')).toBeCloseTo(120)
    expect(made.line('R')).toBeCloseTo(270)
    made.maxed()
    expect(made.line('Q')).toBeCloseTo(285)
    expect(made.line('E')).toBeCloseTo(260)
    expect(made.line('R')).toBeCloseTo(470)
  })

  it('adds only the plant attacks told, half for every plant after the first', () => {
    expect(zyra().play(step('E', 0, { plantHits: 2 })).total).toBeCloseTo(120 + 2 * plant)
    expect(zyra().play(step('E', 0, { plantHits: 2, otherPlantHits: 2 })).total).toBeCloseTo(120 + 3 * plant)
    expect(zyra().play(step('E', 0, { plantHits: 1, enragedPlants: true })).total).toBeCloseTo(120 + 1.5 * plant)
  })

  it('spends plant attacks declared for the whole line once', () => {
    const made = zyra()
    made.scenario.attacker.conditions = { plantHits: 2 }
    expect(made.play(step('Q'), step('E')).total).toBeCloseTo(245 + 2 * plant)
  })
})

describe('Aurora', () => {
  const scripts = [
    spell('AuroraQ', { 'Damage': plus('BaseDamage', 0.4), '{f7c018c7}': plus('Q2BaseDamage', 0.4) }, {
      BaseDamage: [45, 70, 95, 120, 145], Q2BaseDamage: [45, 70, 95, 120, 145], MarkDuration: five(3.5),
      MissingHealthPercentMod: five(0.5),
    }),
    spell('AuroraPassive', { ProcDamage: calc(num(0.01), stat(0.00027)) }, { DebuffDuration: 4 }),
    spell('AuroraE', { DamageCalc: plus('BaseDamage', 0.7) }, { BaseDamage: [80, 120, 160, 200, 240] }),
    spell('AuroraR', { DamageCalc: plus('BaseDamage', 0.7) }, { BaseDamage: [175, 275, 375], AreaDuration: three(2.5) }),
  ]
  const aurora = (bonus = {}) => subject(893, scripts, bonus)
  // The return grows by half the share of health missing: here only the 85 of the first bolt.
  const hex = 85 + 85 * (1 + 0.5 * 85 / 3000)

  it('grows the return of Q with the health missing, at two ranks', () => {
    const made = aurora()
    expect(made.line('Q')).toBeCloseTo(hex)
    expect(made.line('E')).toBeCloseTo(150)
    expect(made.line('R')).toBeCloseTo(245)
    made.maxed()
    expect(made.line('Q')).toBeCloseTo(185 + 185 * (1 + 0.5 * 185 / 3000))
    expect(made.line('E')).toBeCloseTo(310)
    expect(made.line('R')).toBeCloseTo(445)
  })

  it('calls the return back on the next press, without a second curse', () => {
    expect(aurora().play(step('Q'), step('Q', 1)).total).toBeCloseTo(hex)
    expect(aurora().play(step('R'), step('R', 1)).total).toBeCloseTo(245)
  })

  it('takes 3.7% of maximum health on the third hit, at 100 AP', () => {
    // 111. The bolt and its return are two hits, so the attack after them is the third.
    expect(aurora().play(step('Q'), step('AA', 3.6)).total).toBeCloseTo(hex + 100 + 111)
    // The return comes third: it grows with the 235 already missing.
    expect(aurora().play(step('Q'), step('E')).total).toBeCloseTo(85 + 150 + 85 * (1 + 0.5 * 235 / 3000) + 111)
    const marked = aurora()
    marked.scenario.targets[0]!.marks = [{ key: 'abjuration', stacks: 2, remaining: 4 }]
    expect(marked.play(step('AA')).total).toBeCloseTo(211)
  })

  it('keeps a line of averaged crits, since only the return reads the health left', () => {
    const made = aurora({ critChance: 0.5 })
    made.scenario.crit = 'average'
    const combo = made.play(step('AA'), step('E'))
    expect(combo.reason).toBeNull()
    expect(combo.healthLost).toBeNull()
    expect(combo.total).toBeCloseTo(150 + 150)
  })
})
