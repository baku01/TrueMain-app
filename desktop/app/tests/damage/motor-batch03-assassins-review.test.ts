import { describe, expect, it } from 'vitest'
import { createResolveBuild } from '~/utils/damage/build'
import { shieldsSelf, unmarkedDash } from '~/utils/damage/build/rune-coverage'
import { zed } from '~/utils/damage/champions/batch03-assassins'
import { dianaPassive } from '~/utils/damage/champions/batch03-assassins-ap'
import type { BuildContext, CombatStats, ComboStep, Conditions, DamageTag, EffectContext, Impact, ImpactOutcome } from '~/utils/damage/types'
import { RUNE_TREE } from '../kit-fixtures'
import { calc, named, num, setup, spell, stat } from './motor-fixtures'

// Corrections of the batch 3 review. Values are the 16.24 ones at rank 1.
const scaled = (mDataValue: string, mStat = 0, mStatFormula = 0) =>
  ({ __type: 'StatByNamedDataValueCalculationPart', mStat, mStatFormula, mDataValue })
const levels = (values: number[]) => ({ __type: 'ByCharLevelFormulaCalculationPart', values })
const step = (key: ComboStep['key'], delay = 0, conditions: Conditions = {}): ComboStep => ({ key, delay, conditions })
const at11 = (value: number) => levels([...Array.from({ length: 11 }, () => 0), value])

function play(made: ReturnType<typeof setup>, ...combo: ComboStep[]) {
  made.scenario.combo = combo
  return made.run().combo
}

/** Real rune rules over the engine fixture, keeping the fixture's bonus stats. */
function withRunes(made: ReturnType<typeof setup>, ...ids: number[]) {
  const [domination, sorcery, precision] = RUNE_TREE.styles
  const tree = {
    ...RUNE_TREE,
    styles: [{ ...domination!, keystones: [8112] }, sorcery!, { ...precision!, keystones: [8005] }],
  }
  const bonus = made.data.resolveBuild!
  const resolve = createResolveBuild(made.data.patch, {}, tree, made.data.champions, 'en')
  made.data.resolveBuild = (context: BuildContext) => {
    const effects = resolve(context)
    return context.side === 'attacker' ? { ...effects, bonus: bonus(context).bonus } : effects
  }
  made.scenario.attacker = { ...made.scenario.attacker, runes: ids.map(id => ({ id })), conditions: { adaptive: 'physical' } }
  return made
}

const khazix = () => setup(121, [spell('KhazixPassive', { TotalDamage: calc(at11(92)) })], {})

const akali = () => setup(84, [
  spell('AkaliQ', { Damage: calc(named('Base')) }, { Base: 45 }),
  spell('AkaliP', { Damage: calc(at11(89)) }),
], {})

const zedSpells = () => [
  spell('ZedQ', { TotalDamage: calc(named('BaseDamage'), scaled('BonusADRatio', 2, 2)) }, { BaseDamage: 80, BonusADRatio: 1 }),
  spell('ZedE', { TotalDamage: calc(num(70)) }),
  spell('ZedW', {}, { ShadowDuration: 5.25 }),
  spell('ZedPassive', {}, { CurrentHealthThreshold: 0.5 }),
]

const katarina = () => setup(55, [
  spell('KatarinaQ', { TotalDamage: calc(num(80)) }),
  spell('KatarinaEWrapper', { TotalDamage: calc(num(20)) }),
  spell('KatarinaPassive', { TotalDamage: calc(num(100)) }, { DaggerDuration: 4 }),
], {})

describe('a spent passive (B1)', () => {
  it('gives Kha\'Zix one Unseen Threat attack, and one more after Void Assault', () => {
    const made = khazix()
    made.stats.attackdamage = 87.2
    made.scenario.attacker.conditions = { unseen: true }
    const five = Array.from({ length: 5 }, () => step('AA'))
    expect(play(made, ...five).total).toBeCloseTo(528)
    expect(play(made, step('AA'), step('R'), step('AA'), step('AA')).total).toBeCloseTo(3 * 87.2 + 2 * 92)
  })

  it('gives Akali one Mark attack, and one more after another ability hit', () => {
    const made = akali()
    made.stats.attackdamage = 91
    made.scenario.attacker.conditions = { ring: true }
    const five = Array.from({ length: 5 }, () => step('AA'))
    expect(play(made, ...five).total).toBeCloseTo(544)
    expect(play(made, step('AA'), step('Q'), step('AA'), step('AA')).total).toBeCloseTo(3 * 91 + 2 * 89 + 45)
  })
})

describe('Diana\'s permanent attack speed (B2)', () => {
  it('adds the level value times her ratio', () => {
    const made = setup(131, [spell('DianaPassive', {
      BonusAS: calc({ __type: 'ByCharLevelInterpolationCalculationPart', mStartValue: 0.15, mEndValue: 0.35 }),
      CleaveDamage: calc(num(0)),
    }, { AttackCount: 3 })], {})
    made.stats.attackspeedratio = 0.694
    // Her own attack speed at level 11, 0.625 and 2% growth.
    const stats = { attackSpeed: 0.746797 } as CombatStats
    dianaPassive(stats, made.scenario.attacker, made.data.champions[131]!)
    expect(stats.attackSpeed).toBeCloseTo(0.9325, 3)

    // The scenario reads it too: 1 + 0.694 x (0.15 + 0.2 x 10 / 17) = 1.18575, six attacks from 0 s in
    // a window of 5 s and seven in one of 5.1 s, where one attack a second gives five and six.
    for (const [duration, attacks] of [[5, 6], [5.1, 7]] as const) {
      made.scenario.duration = duration
      expect(made.run('AA').fight.total, `${duration} s`).toBeCloseTo(100 * attacks)
    }
  })
})

describe('Death Mark', () => {
  it('stores no true damage and nothing after it pops', () => {
    const counters = { deathCast: 0, deathFrom: 0.95, deathEnd: 3.95, deathShare: 0.25 }
    const seen = (type: string, time: number) => zed.afterImpact!({ counters, type, time, castTime: time, raw: 100 } as unknown as ImpactOutcome)
    expect(seen('true', 1)).toBeUndefined()
    expect(seen('magic', 1)).toEqual({ amend: [{ charge: 'deathmark', add: 25 }] })
    expect(seen('physical', 3.95)).toBeUndefined()
  })
})

describe('runes and the assassins (B4, B5, B6)', () => {
  it('counts each shuriken of Zed for Electrocute and refuses E with a shadow', () => {
    const made = withRunes(setup(238, zedSpells(), { attackDamage: 50 }), 8112)
    // Level 11: 70 + 10 * 10 + 10% of 50 bonus AD.
    expect(play(made, step('W'), step('Q', 0, { shurikens: 2 }), step('AA')).total).toBeCloseTo(260 + 150 + 175)
    expect(play(made, step('Q'), step('AA', 0.5)).total).toBeCloseTo(130 + 150)
    expect(play(made, step('W'), step('E'))).toMatchObject({ total: null, reason: 'effect' })
  })

  it('leaves the dagger out of Press the Attack', () => {
    const made = withRunes(katarina(), 8005)
    // W, E, dagger, AA: only E and the AA are contacts.
    expect(play(made, step('W'), step('E'), step('P', 2), step('AA')).total).toBeCloseTo(20 + 100 + 100)
  })

  it('lets Scorch see the dagger', () => {
    const made = withRunes(katarina(), 8237)
    // Level 11: 20 + 20 * 10 / 17.
    expect(play(made, step('W'), step('P', 2)).total).toBeCloseTo(100 + 20 + 200 / 17)
  })

  it('asks about Sudden Impact on the movement abilities of the group and knows the two shields', () => {
    const owner = (championId: number) => ({ championId }) as BuildContext
    const cast = (key: string) => ({ key, conditions: {} }) as EffectContext
    for (const id of ['238W', '238R', '91Q', '91E', '91R', '121E', '121R', '84W', '84E', '84R', '105Q', '105E', '131E', '245E', '245R', '55E'])
      expect(() => unmarkedDash(owner(Number(id.slice(0, -1))), cast(id.slice(-1))), id).toThrow()
    expect(shieldsSelf(owner(131), cast('W'))).toBe(true)
    expect(shieldsSelf(owner(245), cast('W'))).toBe(true)
  })
})

describe('refusals that were too wide (R1, R3)', () => {
  const lotus = () => setup(55, [spell('KatarinaR', {
    DamageCalc: calc(num(40)),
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
  }, { TicksPerSecond: 6, Duration: 2.5, OnHitRatio: [0.25, 0.3, 0.35] })], {})

  it('computes Death Lotus with plain stats and refuses it with a listed effect', () => {
    const made = lotus()
    const { attacker } = made.scenario
    attacker.items = [{ id: 3089 }]
    const asked = structuredClone(made.scenario)
    expect(made.run('R').line('R').total).toBeCloseTo(15 * 40)
    expect(made.scenario).toEqual(asked)
    attacker.items = [{ id: 6653 }]
    expect(made.run('R').line('R')).toMatchObject({ total: null, reason: 'effect' })
    attacker.items = []
    for (const rune of [8005, 8010, 8112, 8237, 9923]) {
      attacker.runes = [{ id: rune }]
      expect(made.run('R').line('R').reason, String(rune)).toBe('effect')
    }
  })

  it('returns Talon\'s Rake after 0.7 s on an isolated line with items', () => {
    const made = setup(91, [
      spell('TalonW', { TotalInitialDamage: calc(num(50)), TotalReturnDamage: calc(num(60)) }, { ReturnDelay: 0.7 }),
      spell('TalonPassive', {}, { StackDuration: 6 }),
    ], {})
    made.scenario.attacker.items = [{ id: 1036 }]
    expect(made.run('W').line('W').total).toBeCloseTo(110)
  })
})

describe('Ekko\'s Resonance ahead of the passive of Z-Drive', () => {
  const ekko = () => {
    const made = setup(245, [
      spell('EkkoW', {
        MissingHealthPercent: { ...calc(named('BaseOnHitDamage'), stat(0.03)), mMultiplier: num(0.01) },
      }, { BaseOnHitDamage: 3, BelowHealthThreshold: 0.3 }),
      spell('EkkoPassive', { ThreeHitDamage: calc(num(105), stat(0.8)) }, { LockoutTime: 4 }),
    ])
    made.scenario.targets = [{ kind: 'dummy', health: 3000, currentHealth: 950, armor: 0, magicResist: 0 }]
    return made
  }
  const three = [step('AA'), step('AA'), step('AA')]

  it('counts its damage as missing health', () => {
    // 850 then 621 health. Resonance leaves 436 before the last 6%.
    expect(play(ekko(), ...three).total).toBeCloseTo(300 + 129 + 185 + 0.06 * 2564)
  })

  it('refuses when items could change what Resonance takes', () => {
    const made = ekko()
    made.scenario.attacker.items = [{ id: 1036 }]
    expect(play(made, ...three)).toMatchObject({ total: null, reason: 'effect' })
  })
})

describe('passives that leave on an attack step', () => {
  function tags(made: ReturnType<typeof setup>, ...combo: ComboStep[]) {
    const seen: [string, DamageTag | undefined][] = []
    const resolve = made.data.resolveBuild!
    made.data.resolveBuild = context => ({
      ...resolve(context),
      ...(context.side === 'attacker' && { onImpact: (impact: Impact) => void seen.push([impact.source, impact.tag]) }),
    })
    play(made, ...combo)
    // Every button has its own line too, so only the passive's impacts are read.
    return seen.filter(([source]) => source === 'P')
  }

  it('says which of them the game reads as ability damage', () => {
    expect(tags(khazix(), step('AA', 0, { unseen: true }))).toEqual([['P', 'ability']])
    expect(tags(akali(), step('AA', 0, { ring: true }))).toEqual([['P', 'ability']])
    // The attack step lets out the attack and the passive, and nothing of Q.
    expect(play(akali(), step('AA', 0, { ring: true })).events.map(event => event.source)).toEqual(['AA', 'P'])
  })
})
