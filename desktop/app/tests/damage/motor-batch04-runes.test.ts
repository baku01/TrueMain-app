import { describe, expect, it } from 'vitest'
import { createResolveBuild } from '~/utils/damage/build'
import { shieldsSelf, unmarkedDash } from '~/utils/damage/build/rune-coverage'
import { runeOnCast } from '~/utils/damage/build/rune-impact'
import type { BuildContext, ComboStep, Conditions, EffectContext } from '~/utils/damage/types'
import { RUNE_TREE } from '../kit-fixtures'
import { calc, modified, named, num, setup, spell, stat } from './motor-fixtures'

// Values are the 16.24 ones at rank 1, level 11, 3000 health dummy without resists.
const all = (value: number) => Array<number>(5).fill(value)
const step = (key: ComboStep['key'], delay = 0, conditions: Conditions = {}): ComboStep => ({ key, delay, conditions })
const who = (championId: number, ...ids: number[]) => ({
  side: 'attacker', championId, base: { attackDamage: 0 }, build: { items: [], runes: ids.map(id => ({ id })), spells: [] },
}) as unknown as BuildContext
const press = (key: string) =>
  ({ key, conditions: {}, counters: {}, time: 0, step: 0, attacker: { attackDamage: 0 } }) as unknown as EffectContext

/** Real rune rules over the engine fixture, keeping the fixture's bonus stats. */
function withRune(made: ReturnType<typeof setup>, id: number, conditions: Conditions) {
  const [domination, sorcery, precision] = RUNE_TREE.styles
  const tree = {
    ...RUNE_TREE,
    styles: [domination!, sorcery!, { ...precision!, keystones: [8005, 8008, 8010] }],
    perks: { ...RUNE_TREE.perks, 8010: { id: 8010, name: 'Conqueror', iconUrl: '' } },
  }
  const bonus = made.data.resolveBuild!
  const resolve = createResolveBuild(made.data.patch, {}, tree, made.data.champions, 'en')
  made.data.resolveBuild = (context: BuildContext) => {
    const effects = resolve(context)
    return context.side === 'attacker' ? { ...effects, bonus: bonus(context).bonus } : effects
  }
  made.scenario.attacker = { ...made.scenario.attacker, runes: [{ id }], conditions }
  return (...combo: ComboStep[]) => {
    made.scenario.combo = combo
    return made.run().combo
  }
}

const warwick = () => setup(19, [
  spell('WarwickP', {
    OnHitDamage: calc(
      { __type: 'ByCharLevelInterpolationCalculationPart', mStartValue: 6, mEndValue: 55 },
      stat(0.15, 2, 2), stat(0.1),
    ),
  }),
  spell('WarwickW', {}, { PassiveASBonus: all(70), PassiveASDuration: all(1.25), Duration: all(8) }),
  spell('WarwickR', { DamageCumulative: calc(named('RBaseDamage'), stat(1.67, 2, 2)) },
    { RBaseDamage: [175, 350, 525, 700, 875], RDuration: all(1.5) }),
], { abilityPower: 100, attackDamage: 50 })

const pantheon = () => setup(80, [
  spell('PantheonQ', { TapDamageCalc: calc(named('TapDamage'), stat(1.15, 2, 2)) },
    { TapDamage: [70, 100, 130, 160, 190], CritHealthThreshold: all(0.2), TapCooldownRefund: all(0.6) }),
  spell('PantheonW', {
    'MaxHealthDamageCalc': calc(named('MaxHealthDamage')),
    '{1b016817}': calc({
      __type: 'StatBySubPartCalculationPart', mStat: 2,
      mSubpart: { __type: 'ByCharLevelInterpolationCalculationPart', mStartValue: 0.4, mEndValue: 0.55 },
    }),
    'EmpoweredDamageMultCalcModified': modified('{1b016817}', num(3)),
  }, { MaxHealthDamage: all(0.06), EmpoweredNumHits: all(3), BuffDuration: all(4) }),
  // His R also penetrates armor without being cast.
  spell('PantheonR', {}, { ArmorPenetration: [0.1, 0.2, 0.3] }),
], { attackDamage: 50 })

describe('the six hits of Warwick\'s R', () => {
  // 258.5 and three times 52.3235 of Eternal Hunger.
  const channel = 415.4705

  it('set Electrocute off with the third of them', () => {
    const combo = withRune(warwick(), 8112, { melee: true })(step('R'))
    // 70 + 100, a tenth of 50 bonus attack damage and a twentieth of 100 ability power.
    expect(combo.total).toBeCloseTo(channel + 180)
    expect(combo.events.find(event => event.source === '8112')?.time).toBeCloseTo(0.75)
  })

  it('fill Conqueror, Eternal Hunger left out', () => {
    // 12 stacks of 3.0941 ability power, a tenth of it on the hunger of the next attack.
    // The rune rules do not see the fixture's bonus stats, so the adaptive side is stated.
    const combo = withRune(warwick(), 8010, { melee: true, adaptive: 'magic' })(step('R'), step('AA', 1.5))
    expect(combo.total).toBeCloseTo(channel + 150 + 56.0364, 2)
  })
})

describe('the armed attack of Pantheon', () => {
  const armed = { melee: true, stacks: 5 }

  it('gives Electrocute three uses', () => {
    // 180 of W, 219.706 of the three strikes, and 70 + 100 + 5.
    const combo = withRune(pantheon(), 8112, armed)(step('W'), step('AA'))
    expect(combo.total).toBeCloseTo(180 + 219.706 + 175, 2)
  })

  it('gives Conqueror two stacks a strike', () => {
    // 1.8565 attack damage a stack: 2 behind the strikes, 8 behind the Q that follows.
    const combo = withRune(pantheon(), 8010, { ...armed, adaptive: 'physical' })(step('W'), step('AA'), step('Q'))
    expect(combo.total).toBeCloseTo(180 + 225.144 + 144.58, 1)
  })
})

describe('runes of the new fighters and marksmen', () => {
  it('asks Sudden Impact about the fighters\' dashes and knows their shields', () => {
    const dashes = [
      [5, 'E'], [19, 'Q'], [19, 'R'], [59, 'Q'], [59, 'R'], [80, 'W'], [80, 'R'], [92, 'Q'], [92, 'E'], [114, 'Q'],
      [164, 'E'], [164, 'R'], [266, 'E'],
    ] as const
    for (const [id, key] of dashes) expect(() => unmarkedDash(who(id), press(key)), id + key).toThrow()
    expect(shieldsSelf(who(59), press('W'))).toBe(true)
    expect(shieldsSelf(who(92), press('E'))).toBe(true)
  })

  it('does not count Lethal Tempo on Jhin, whose attack speed is fixed', () => {
    expect(() => runeOnCast(who(202, 8008), press('AA'), [])).toThrow(/Lethal Tempo|Ritmo Letal/)
    expect(() => runeOnCast(who(202, 8008), press('Q'), [])).not.toThrow()
  })
})
