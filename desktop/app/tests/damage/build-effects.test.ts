import { describe, expect, it } from 'vitest'
import { calculateDamage } from '~/utils/damage'
import type { ComboStep, DamageBuild, DamageScenario, DamageTarget } from '~/utils/damage/types'
import { createResolveBuild } from '~/utils/damage/build'
import { item, RUNE_TREE } from '../kit-fixtures'
import { calc, champion, num, setup, spell } from './motor-fixtures'

const patch = '16.24.1'
const champions = {
  1: champion({
    hp: 1000, hpperlevel: 0, armor: 0, armorperlevel: 0, spellblock: 0, spellblockperlevel: 0,
    attackdamage: 100, attackdamageperlevel: 0, attackspeed: 1, attackspeedperlevel: 0,
    attackspeedratio: 0.625, critdamage: 2, crit: 0, critperlevel: 0,
  }),
}
const items = Object.fromEntries([1043, 3094, 3087, 4633, 4401, 6665, 3047, 3057, 3071, 3077, 3115, 3153, 3145, 4645, 3748].map(id =>
  [id, item(id, { description: '<stats></stats><passive>Fixture</passive>' })]))
const data = { patch, champions, resolveBuild: createResolveBuild(patch, items, RUNE_TREE, champions) }
const aa: ComboStep = { key: 'AA' }
const dummy: DamageTarget = { kind: 'dummy', health: 1000, armor: 0, magicResist: 0 }
const ids = (...list: number[]) => list.map(id => ({ id }))
function simulate(build: Partial<DamageBuild>, combo: ComboStep[], target = dummy, level = 1) {
  const input: DamageScenario = {
    patch, targets: [target], combo, crit: 'never', duration: 4,
    attacker: {
      championId: 1, level, ranks: { Q: 0, W: 0, E: 1, R: 0 },
      items: [], spells: [], runes: [], conditions: { reflect: false, adaptive: 'physical' }, ...build,
    },
  }
  return calculateDamage(input, data).targets[0]!
}

describe('one timeline per line and target', () => {
  it('consumes Spellblade once and starts cooldown on the attack, not the ability', () => {
    const e: ComboStep = { key: 'E' }
    const result = simulate({ items: ids(3057) }, [e, { ...aa, delay: 2 }, e, aa, { ...e, delay: 1.5 }, aa])
    expect(result.combo.total).toBe(500) // 3 * 100 AA + 2 * 100 base AD
    expect(result.combo.events.filter(h => h.source === '3057').map(h => h.time)).toEqual([2, 3.5])
    expect(result.fight.total).toBe(400) // no E in the sustained attacks
  })

  it('expires a precharged Sheen and primes Sudden Impact with a non-damaging Flash', () => {
    const charged = { items: [{ id: 3057, active: true }] }
    expect(simulate(charged, [aa, aa]).combo.total).toBe(300)
    expect(simulate(charged, [{ ...aa, delay: 10 }]).combo.total).toBe(100)
    const flash = simulate({ spells: [4], runes: ids(8143) }, [{ key: 'D' }, aa, aa])
    expect(flash.combo.byType?.true).toBe(20)
  })

  it('reads current health at each on-hit and recomputes armor after each physical cast', () => {
    const blade = simulate({ items: ids(3153), conditions: { melee: false } }, [aa, aa])
    expect(blade.combo.total).toBeCloseTo(200 + 0.06 * (1000 + 840))
    const cleaver = simulate({ items: ids(3071) }, [aa, aa, { ...aa, delay: 6 }], { ...dummy, armor: 100 })
    // A basic attack already counts its own stack: 1, 2, then 1 again after 6 s.
    expect(cleaver.combo.total).toBeCloseTo(10000 / 194 + 10000 / 188 + 10000 / 194)
    expect(cleaver.lines.find(line => line.key === 'AA')?.total).toBeCloseTo(10000 / 194)
  })

  it('counts the Cleaver stack of each basic attack on that attack', () => {
    const five = simulate({ items: ids(3071) }, [aa, aa, aa, aa, aa], { ...dummy, armor: 100 })
    // 100 AD against 94, 88, 82, 76 and 70 armor.
    expect(five.combo.total).toBeCloseTo(10000 / 194 + 10000 / 188 + 10000 / 182 + 10000 / 176 + 10000 / 170)
  })

  it('counts the Cleaver stack on an on-hit ability, which is basic damage', () => {
    const ezreal = setup(81, [spell('EzrealQ', { Damage: calc(num(200)) })])
    ezreal.data.resolveBuild = createResolveBuild(patch, items, RUNE_TREE, ezreal.data.champions, 'en')
    ezreal.scenario.attacker.items = ids(3071)
    ezreal.scenario.targets[0]!.armor = 100
    // 200 against 94 armor: 103.09.
    expect(ezreal.run('Q').combo.total).toBeCloseTo(20000 / 194)
  })

  it('expires initial Cleaver, Press the Attack and Riftmaker stacks from time zero', () => {
    const first = (delay: number) => [{ ...aa, delay }]
    const cleaver = { items: [{ id: 3071, stacks: 5 }] }
    const armored = { ...dummy, armor: 100 }
    expect(simulate(cleaver, first(1), armored).combo.total).toBeCloseTo(10000 / (100 + 100 * 0.7))
    // Expired: only the stack of the attack itself, 100 * 100 / (100 + 94).
    expect(simulate(cleaver, first(7), armored).combo.total).toBeCloseTo(10000 / 194)
    const press = { runes: [{ id: 8005, stacks: 2 }] }
    expect(simulate(press, first(1)).combo.total).toBe(100 + 40)
    expect(simulate(press, first(5)).combo.total).toBe(100)
    const rift = { items: [{ id: 4633, stacks: 4 }] }
    expect(simulate(rift, first(1)).combo.total).toBeCloseTo(100 * 1.08)
    // Items/4633 BuffCounterDuration: still up before 4 s, gone at 4 s.
    expect(simulate(rift, first(3.5)).combo.total).toBeCloseTo(100 * 1.08)
    expect(simulate(rift, first(4)).combo.total).toBe(100)
    expect(simulate({ items: ids(4633) }, first(2)).combo.total).toBe(100)
  })

  it('keeps Plating off magic procs and rejects a mixed physical damage class', () => {
    const target = { ...dummy, items: ids(3047) }
    expect(simulate({ items: ids(3115) }, [aa], target).combo.total).toBe(105) // 90 AA + 15 magic
    expect(simulate({ items: ids(1043) }, [aa], target).combo.total).toBeNull()
  })

  it('stacks Riftmaker only in combat, with no extra damage on the initial attack', () => {
    const result = simulate({ items: ids(4633) }, [aa, { ...aa, delay: 1 }, { ...aa, delay: 5 }])
    expect(result.combo.total).toBeCloseTo(100 + 102 + 100)
    expect(result.fight.total).toBeCloseTo(100 + 102 + 104 + 106)
    // 2.3 - 1.3 must count as exactly one second on the simulation clock.
    const fractional = simulate({ items: ids(4633) }, [{ ...aa, delay: 1.3 }, { ...aa, delay: 1 }])
    expect(fractional.combo.total).toBeCloseTo(100 + 102)
  })

  it('applies Force of Nature to the next magic hit at eight stacks and expires after seven seconds', () => {
    const target = { ...dummy, items: [{ id: 4401, stacks: 7 }] }
    const result = simulate({ items: ids(3115), conditions: { impaired: false } }, [aa, aa, { ...aa, delay: 7 }], target)
    expect(result.combo.byType?.magic).toBeCloseTo(15 + 1500 / 170 + 15)
    expect(result.combo.byType?.physical).toBe(300)
  })

  it('consumes a shared Energized charge once for both sources', () => {
    const items = [{ id: 3094, stacks: 100 }, { id: 3087 }]
    expect(simulate({ items }, [aa, aa]).combo.total).toBe(300) // 200 physical + 40 + 60 magic
    expect(simulate({ items: ids(3094) }, [aa]).combo.reason).toBe('stacks')
  })

  it('checks activation ownership and cooldown, and replaces normal Titanic Cleave once', () => {
    const use: ComboStep = { key: 'item', itemId: 3077 }
    expect(simulate({}, [use]).combo.total).toBeNull()
    expect(simulate({ items: ids(3077) }, [use, use]).combo.reason).toBe('timing')
    expect(simulate({ items: ids(3077) }, [use, { ...use, delay: 10 }]).combo.total).toBe(150)
    const hydra = simulate({ items: ids(3748), conditions: { melee: true } }, [{ ...use, itemId: 3748 }, aa, aa])
    expect(hydra.combo.total).toBe(250) // 2 * 100 + 1000 * (.04 + .01)
  })

  it('does not share Alternator cooldown with a different line', () => {
    const result = simulate({ items: ids(3145) }, [aa, aa, { ...aa, delay: 40 }])
    expect(result.combo.total).toBe(430)
    expect(result.fight.total).toBe(465)
    expect(result.lines.find(line => line.key === 'AA')?.total).toBe(165)
  })
})

describe('runes and summoner slots', () => {
  it('counts Electrocute casts once even with several damage sources and expires old stacks', () => {
    const result = simulate({ items: ids(1043), runes: ids(8112) }, [aa, aa, { ...aa, delay: 4 }, aa, aa, aa])
    expect(result.combo.total).toBe(6 * 115 + 70)
    expect(result.combo.events.filter(h => h.source === '8112').map(h => h.time)).toEqual([4.25])
  })

  it('applies Press the Attack after the triggering attack and Cut Down only above 60%', () => {
    expect(simulate({ runes: ids(8005) }, [aa, aa, aa, aa]).combo.total).toBeCloseTo(300 + 40 + 108)
    expect(simulate({ runes: ids(8017) }, [aa], { ...dummy, currentHealth: 600 }).combo.total).toBe(100)
    expect(simulate({ runes: ids(8017) }, [aa], { ...dummy, currentHealth: 601 }).combo.total).toBeCloseTo(108)
  })

  it('uses D and F in order, five Ignite ticks, no resistance or Shadowflame bonus', () => {
    const result = simulate({ spells: [4, 14], items: ids(4645) }, [{ key: 'D' }, { key: 'F' }],
      { ...dummy, currentHealth: 300, magicResist: 500 }, 18)
    expect(result.combo.byType?.true).toBe(475) // five ticks of 95
    expect(result.combo.events).toHaveLength(5)
    expect(result.combo.events.at(-1)?.time).toBeCloseTo(4 * 1.056)
    expect(result.lines.find(line => line.key === 'D')?.state).toBe('noDamage')
    expect(simulate({ spells: [14] }, [{ key: 'D' }]).combo.total).toBe(70)
    expect(simulate({ spells: [14] }, [{ key: 'D' }, { key: 'D' }]).combo.total).toBeNull()
  })

  it('never uses monster damage on a champion', () => {
    expect(simulate({ spells: [11] }, [{ key: 'D' }]).combo.total).toBeNull()
    expect(simulate({ spells: [11], conditions: { smite: 'primal' } }, [{ key: 'D' }]).combo.total).toBe(40)
    expect(simulate({ spells: [14, 14] }, [aa]).combo.total).toBeNull()
  })
})
