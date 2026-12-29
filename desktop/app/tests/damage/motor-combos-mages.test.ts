import { describe, expect, it } from 'vitest'
import type { ActionKey, ComboStep, Conditions, DamageHit } from '~/utils/damage/types'
import { calc, linear, num, setup, spell } from './motor-fixtures'

// Level 11, 100 AP, 3000 health dummy without resists, rank one.
const step = (key: ActionKey, delay = 0, conditions: Conditions = {}): ComboStep => ({ key, delay, conditions })

function subject(id: number, scripts: unknown[]) {
  const made = setup(id, scripts)
  function play(...combo: ComboStep[]) {
    made.scenario.combo = combo
    return made.run().combo
  }
  return { ...made, play }
}

describe('Brand', () => {
  const brand = () => subject(63, [
    spell('BrandQ', { TotalDamage: linear(70, 0.65) }),
    spell('BrandW', { TotalDamage: linear(75, 0.7), EmpoweredDamage: linear(100, 0.7) }),
    spell('BrandE', { EDamageCalc: linear(55, 0.6) }),
    spell('BrandR', { TotalDamage: linear(100, 0.3) }),
    spell('BrandPassive', { ExplosionDamage: calc(num(0.1)) }, { PercentHealthDamage: 2 }),
  ])

  it('burns three stacks until they explode, then burns the one the explosion leaves', () => {
    const combo = brand().play(step('Q'), step('E'), step('R'))
    // Direct 135+115+130. Three stacks burn for 2 of their 4 s (30 each), the explosion deals 300 and its stack 60.
    expect(combo.total).toBeCloseTo(380 + 90 + 300 + 60)
    expect(combo.events.filter(event => event.damage === 300).map(event => event.time)).toEqual([2])
  })

  it('adds no stack until 4 s after the explosion', () => {
    const { play } = brand()
    const first = [step('W'), step('E'), step('R')]
    const damage = 145 + 115 + 130 + 90 + 300 + 60
    // The blast lands at 2 s. Q hits during the lockout, then at its exact end in a fresh combo.
    expect(play(...first, step('Q', 3)).total).toBeCloseTo(damage + 135)
    expect(play(...first, step('Q', 6)).total).toBeCloseTo(damage + 135 + 60)
  })

  it('lets a stack run out before W', () => {
    expect(brand().play(step('Q'), step('W', 5)).total).toBeCloseTo(135 + 60 + 145 + 60)
  })
})

describe('Veigar', () => {
  const veigar = () => subject(45, [
    spell('VeigarBalefulStrike', { TotalDamage: linear(80, 0.5) }),
    spell('VeigarDarkMatter', { TotalDamage: linear(85, 0.7) }, { ImpactDelay: 1.2 }),
    spell('VeigarR', { MinDamage: linear(175, 0.65), MaxDamage: linear(350, 1.3) }),
  ])

  it('grows R with the stacks of Q and E and with the health missing', () => {
    // Q = 130. R reads 102 AP and 130 of 3000 health missing, 1.5% more for each 1%.
    const r = (175 + 0.65 * 102) * (1 + 1.5 * 130 / 3000)
    expect(veigar().play(step('Q'), step('E'), step('R')).total).toBeCloseTo(130 + r)
  })

  it('takes the stack of W when it lands', () => {
    const { play } = veigar()
    const w = 85 + 0.7 * 101
    expect(play(step('Q'), step('W'), step('Q')).total).toBeCloseTo(130 + w + 80 + 0.5 * 101)
    expect(play(step('Q'), step('W'), step('Q', 1.5)).total).toBeCloseTo(130 + w + 80 + 0.5 * 102)
    expect(play(step('W'), step('W'))).toMatchObject({ total: null, reason: 'timing' })
  })

  it('multiplies the stacks by the Deathcap and refuses them with Blackfire', () => {
    const { play, scenario } = veigar()
    scenario.attacker.items = [{ id: 3089 }]
    expect(play(step('Q'), step('Q')).total).toBeCloseTo(130 + 80 + 0.5 * 101.3)
    scenario.attacker.items = [{ id: 2503 }]
    expect(play(step('Q'), step('Q'))).toMatchObject({ total: null, reason: 'effect' })
  })
})

it('Velkoz: R turns to true damage once its passive goes off', () => {
  const { play, scenario } = subject(161, [
    spell('VelkozQ', { TotalDamage: linear(80, 0.9) }),
    spell('VelkozE', { TotalDamage: linear(70, 0.3) }),
    spell('VelkozR', { TotalDamage: linear(450, 1.25) }),
    spell('VelkozPassive', { TotalDamage: calc(num(200)) }, { Duration: 7, MaxStacks: 3 }),
  ])
  scenario.targets[0]!.magicResist = 100
  // Q and E leave two stacks, the third comes 0.7 s into the beam. Three of its ten ticks are before that.
  expect(play(step('Q'), step('E'), step('R')).byType)
    .toMatchObject({ magic: 85 + 50 + 3 * 57.5 / 2, true: 200 + 7 * 57.5 })
  // Alone, the passive goes off at 2.1 s, with two ticks left.
  expect(play(step('R')).byType).toMatchObject({ magic: 8 * 57.5 / 2, true: 200 + 2 * 57.5 })
})

describe('Zoe', () => {
  const zoe = () => subject(142, [
    // More Sparkles at level 11: 16 + 5 × 4 + 5 × 6, plus 20% AP.
    spell('ZoePassive', { PassiveDamage: linear(66, 0.2) }),
    spell('ZoeQ', { TotalDamageTooltip: linear(134, 0) }),
    spell('ZoeE', { TotalDamageTooltip: linear(70, 0.45), BreakDamageTooltip: linear(70, 0.45) },
      { DrowsyDuration: 1.4, SleepDuration: 2.25, BrittleLinger: 1, PercentPen: 0.3 }),
  ])

  it('wakes the sleeping target once, for at most the damage of E', () => {
    const { play } = zoe()
    expect(play(step('E'), step('Q', 2)).total).toBeCloseTo(115 + 134 + 115)
    expect(play(step('E'), step('Q')).total).toBeCloseTo(115 + 134)
    expect(play(step('E'), step('Q', 5)).total).toBeCloseTo(115 + 134)
    // Neither the attack nor its passive damage can wake the target a second time.
    expect(play(step('E'), step('Q', 2), step('AA')).total).toBeCloseTo(115 + 134 + 115 + 100 + 86)
  })

  it('takes the magic resistance of the sleep into the waking hit', () => {
    const { play, scenario } = zoe()
    scenario.targets[0]!.magicResist = 100
    expect(play(step('E'), step('Q', 2)).total).toBeCloseTo(57.5 + 2 * 134 / 1.7)
  })

  it('wakes with items too, and refuses when the hit of an item comes first', () => {
    const { play, scenario, data } = zoe()
    // A build whose E leaves a burn tick 2 s later, and whose R fires an item hit.
    const fired: Record<string, DamageHit> = {
      E: { source: '6653', type: 'magic', amount: 30, delay: 2, periodic: true },
      R: { source: '3152', type: 'magic', amount: 100 },
    }
    data.resolveBuild = ({ side }) => side === 'attacker'
      ? {
          bonus: { abilityPower: 100 },
          onImpact: () => ({ multiplier: 1 }),
          onCast: cast => (fired[cast.key] ? { hits: [fired[cast.key]!] } : {}),
        }
      : {}
    scenario.attacker.items = [{ id: 1036 }]
    // The tick lands on the sleeping target and wakes nobody: Q still takes the bonus.
    expect(play(step('E'), step('Q', 3)).total).toBeCloseTo(115 + 30 + 134 + 115)
    // The item hit of R lands first on the sleeping target.
    expect(play(step('E'), step('R', 2))).toMatchObject({ total: null, reason: 'effect' })
  })
})

it('Ekko: R before Q is back counts its hit with the return', () => {
  const { play } = subject(245, [
    spell('EkkoQ', { InitialDamage: linear(110, 0), RecallDamage: linear(110, 0) }, { ExpandDuration: 1.75 }),
    spell('EkkoE', {}, { BuffDuration: 3 }),
    spell('EkkoR', { TotalDamage: linear(375, 0) }),
    spell('EkkoPassive', { ThreeHitDamage: calc(num(185)) }, { LockoutTime: 4 }),
  ])
  const q = step('Q', 0, { returnAfter: 1.75 })
  const early = play(q, step('E'), step('R'))
  expect(early.total).toBeCloseTo(220 + 375 + 185)
  expect(early.events.filter(event => event.source === 'P').map(event => event.time)).toEqual([1.75])
  expect(play(q, step('E'), step('R', 2)).total).toBeCloseTo(220 + 375 + 185)
})
