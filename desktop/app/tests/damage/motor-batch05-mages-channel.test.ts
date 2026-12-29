import { describe, expect, it } from 'vitest'
import type { CombatStats, ComboStep, Conditions } from '~/utils/damage/types'
import { calc, modified, named, num, setup, spell, stat } from './motor-fixtures'

// Values are the 16.24 ones, ranks 1 to 5 (R 1 to 3). Level 11, 100 base AD, 100 AP unless stated,
// 3000 health dummy without resists, so every figure is the file's arithmetic.
const scaled = (mDataValue: string) => ({ __type: 'StatByNamedDataValueCalculationPart', mDataValue })
const step = (key: ComboStep['key'], delay = 0, conditions: Conditions = {}): ComboStep => ({ key, delay, conditions })
const three = (value: number) => [value, value, value]
const five = (value: number) => [value, value, value, value, value]
const plus = (value: string, coefficient: number) => calc(named(value), stat(coefficient))

function subject(id: number, scripts: unknown[], bonus: Partial<CombatStats> = { abilityPower: 100 }) {
  const made = setup(id, scripts, bonus)
  const line = (key: ComboStep['key']) => made.run().line(key).total
  function play(...combo: ComboStep[]) {
    made.scenario.combo = combo
    return made.run().combo
  }
  return { ...made, line, play }
}

describe('Swain', () => {
  const swain = () => subject(50, [
    spell('SwainQ', {
      InitialDamage: calc(named('BaseDamage'), scaled('FirstBoltAPRatio')),
      ExtraBoltDamage: modified('InitialDamage', named('ExtraBoltRatio')),
    }, { BaseDamage: [60, 90, 120, 150, 180], FirstBoltAPRatio: five(0.45), ExtraBoltRatio: five(0.25) }),
    spell('SwainW', { TotalDamage: plus('BaseDamage', 0.6) }, { BaseDamage: [70, 115, 160, 205, 250] }),
    spell('SwainE', { SecondaryDamage: plus('E2Damage', 0.7) }, { E2Damage: [90, 130, 170, 210, 250] }),
    spell('SwainR', {
      DamageCalc: calc(named('DamagePerSecond'), scaled('DamageAPRatio')),
      DemonflareDamageTotal: calc(named('DemonflareDamageBase'), scaled('DemonflareDamageRatio')),
    }, {
      DamagePerSecond: [15, 25, 35], DamageAPRatio: three(0.04), TimeBetweenTicks: three(0.5),
      DemonflareDamageBase: [150, 250, 350], DemonflareDamageRatio: three(0.4), DemonflareCastDelay: three(2),
      DemonflareCooldownTooltip: three(8),
    }),
  ])

  it('adds a quarter for each bolt of Q after the first, at two ranks', () => {
    // 60 + 45 = 105, and four more of 26.25.
    const made = swain()
    expect(made.line('Q')).toBeCloseTo(210)
    expect(made.play(step('Q', 0, { bolts: 1 })).total).toBeCloseTo(105)
    expect(made.line('W')).toBeCloseTo(130)
    expect(made.line('E')).toBeCloseTo(160)
    made.scenario.attacker.level = 18
    made.scenario.attacker.ranks = { Q: 5, W: 5, E: 5, R: 3 }
    expect(made.line('Q')).toBeCloseTo(450)
    // (35 + 4) a second for five seconds.
    expect(made.line('R')).toBeCloseTo(195)
  })

  it('drains each half second with R, for the seconds asked', () => {
    // (15 + 4) x 0.5 = 9.5 a tick.
    expect(swain().line('R')).toBeCloseTo(95)
    expect(swain().play(step('R', 0, { rSeconds: 10 })).total).toBeCloseTo(190)
  })

  it('casts Demonflare on the next press, two seconds in and eight apart', () => {
    // 150 + 40 = 190.
    expect(swain().play(step('R'), step('R', 2)).total).toBeCloseTo(285)
    expect(swain().play(step('R'), step('R', 1))).toMatchObject({ total: null, reason: 'timing' })
    expect(swain().play(step('R'), step('R', 2), step('R', 2))).toMatchObject({ total: null, reason: 'timing' })
    expect(swain().play(step('R'), step('R', 2), step('R', 8)).total).toBeCloseTo(475)
  })
})

describe('Galio', () => {
  const scripts = [
    spell('GalioPassive', {
      TotalDamage: calc(
        { __type: 'ByCharLevelInterpolationCalculationPart', mStartValue: 15, mEndValue: 115 },
        stat(1, 2), stat(0.4), stat(0.6, 6, 2),
      ),
    }, { ChargeRatePerHit: 3, PassiveCooldown: 5 }),
    spell('GalioQ', {
      'QMissileDamage': plus('BaseDamage', 0.7),
      '{85f4c0e9}': calc(named('SuperQBasePercentage'), stat(0.01)),
    }, { BaseDamage: [70, 105, 140, 175, 210], SuperQBasePercentage: five(2), TornadoTicks: five(4), SuperQDuration: five(2) }),
    spell('GalioW', {
      MinTotalDamage: plus('MinimumWBaseDamage', 0.3),
      MaxTotalDamage: modified('MinTotalDamage', num(3)),
    }, { MinimumWBaseDamage: [20, 30, 40, 50, 60] }),
    spell('GalioE', { TotalDamage: plus('BaseDamage', 1) }, { BaseDamage: [100, 135, 170, 205, 240] }),
    spell('GalioR', { TotalDamage: calc(named('BaseDamage'), stat(0.7), stat(1, 6, 2)) }, { BaseDamage: [150, 250, 350] }),
  ]
  const galio = (bonus: Partial<CombatStats> = {}) => subject(3, scripts, { abilityPower: 100, magicResist: 50, ...bonus })
  function ready(bonus: Partial<CombatStats> = {}) {
    const made = galio(bonus)
    made.scenario.attacker.conditions = { passiveReady: true }
    return made
  }
  // Level 11: 15 + 100 x 10 / 17, then 100 AD, 40% of 100 AP and 60% of 50 bonus magic resistance.
  const smash = 15 + 1000 / 17 + 170

  it('reads Q with its tornado, W at both charges, E and R with bonus magic resistance', () => {
    const made = galio()
    // 140, then four ticks of 3% of 3000.
    expect(made.line('Q')).toBeCloseTo(500)
    expect(made.line('W')).toBeCloseTo(50)
    expect(made.play(step('W', 0, { charged: true })).total).toBeCloseTo(150)
    expect(made.line('E')).toBeCloseTo(200)
    expect(made.line('R')).toBeCloseTo(270)
    made.scenario.attacker.level = 18
    made.scenario.attacker.ranks = { Q: 5, W: 5, E: 5, R: 3 }
    expect(made.line('E')).toBeCloseTo(340)
    expect(made.line('R')).toBeCloseTo(470)
  })

  it('puts Colossal Smash in place of the attack once it is ready', () => {
    expect(galio().line('AA')).toBeCloseTo(100)
    expect(galio().play(step('AA', 5)).total).toBeCloseTo(smash)
    expect(ready().line('AA')).toBeCloseTo(smash)
    expect(ready().play(step('AA'), step('AA')).total).toBeCloseTo(smash + 100)
    expect(ready().play(step('AA'), step('AA', 5)).total).toBeCloseTo(2 * smash)
  })

  it('takes three seconds off for an ability that hits, once per cast', () => {
    expect(ready().play(step('AA'), step('Q'), step('AA', 2)).total).toBeCloseTo(2 * smash + 500)
    expect(ready().play(step('AA'), step('Q'), step('AA', 1)).total).toBeCloseTo(smash + 500 + 100)
  })

  it('refuses between the hasted cooldown and the static one, and crits the attack damage share', () => {
    expect(ready({ abilityHaste: 100 }).play(step('AA'), step('AA', 3))).toMatchObject({ total: null, reason: 'timing' })
    const made = ready({ critChance: 1 })
    made.scenario.crit = 'always'
    expect(made.line('AA')).toBeCloseTo(smash + 100)
  })
})
