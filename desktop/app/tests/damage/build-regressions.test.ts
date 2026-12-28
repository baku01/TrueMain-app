import { describe, expect, it } from 'vitest'
import { createDamageShop, createResolveBuild, searchBuilds } from '~/utils/damage/build'
import { calculateDamage } from '~/utils/damage'
import type { ComboStep, DamageBuild, DamageTarget } from '~/utils/damage/types'
import { item, RUNE_TREE } from '../kit-fixtures'
import { calc, num, setup, spell } from './motor-fixtures'

// Relevant rows of Data Dragon 16.24.1 en_US/item.json. Keep passive
// headers outside <stats> to exercise both parsing and effect review.
function row(id: number, stats: string, passive = '') {
  const effect = passive ? '<passive>' + passive + '</passive>' : ''
  return item(id, { description: '<mainText><stats>' + stats + '</stats>' + effect + '</mainText>' })
}
const items = {
  1038: row(1038, '40 Attack Damage'),
  1058: row(1058, '65 Ability Power'),
  3003: row(3003, '70 Ability Power<br>600 Mana<br>25 Ability Haste', 'Awe'),
  3004: row(3004, '35 Attack Damage<br>500 Mana<br>15 Ability Haste', 'Awe'),
  3031: row(3031, '75 Attack Damage<br>25% Critical Strike Chance<br>30% Critical Strike Damage'),
  3119: row(3119, '550 Health<br>500 Mana', 'Awe'),
  3115: row(3115, '', 'Icathian Bite'),
  3145: row(3145, '', 'Revved'),
  3158: row(3158, '10 Ability Haste<br>45 Move Speed', 'Ionian Insight'),
  4005: row(4005, '60 Ability Power<br>15 Ability Haste<br>150% Base Mana Regen', 'Control'),
  4401: row(4401, '', 'Absorb'),
  4628: row(4628, '', 'Hypershot'),
  4645: row(4645, '110 Ability Power<br>15 Magic Penetration', 'Cinderbloom'),
  6655: row(6655, '', 'Echo'),
  6657: row(6657, '', 'Timeless'),
  6665: row(6665, '50 Armor', 'Voidborn Resilience'),
  6697: row(6697, '', 'Eminence'),
  8010: row(8010, '', 'Vile Decay'),
}
const ids = (...list: number[]) => list.map(id => ({ id }))
const aa = (delay = 0): ComboStep => ({ key: 'AA', delay })
const q = (delay = 0): ComboStep => ({ key: 'Q', delay })
const d = (delay = 0): ComboStep => ({ key: 'D', delay })

function fixture(build: Partial<DamageBuild>, combo: ComboStep[], target: Partial<DamageTarget> = {}, level = 1) {
  const { scenario, data, run } = setup(25, [spell('MorganaQ', { TotalDamage: calc(num(100)) })])
  scenario.attacker = { ...scenario.attacker, level, ranks: { Q: 1, W: 0, E: 0, R: 0 }, ...build }
  scenario.targets = [{ kind: 'dummy', armor: 0, magicResist: 0, health: 1000, ...target }]
  scenario.combo = combo
  data.resolveBuild = createResolveBuild(data.patch, items, RUNE_TREE, data.champions, 'en')
  return { run, data, scenario }
}

describe('damage type, modifiers and proc timing', () => {
  it('never scores an unknown Imperial Mandate mark as a neutral purchase', async () => {
    // Root at 0: the next AA would be 100 * 1.07 at 1 s and 100 at 5 s.
    // Neither total is certified without knowing whether Q itself benefits.
    for (const delay of [1, 5]) {
      const steps = [q(), aa(delay)]
      expect(fixture({}, steps).run().combo.total).toBe(200)
      const { combo } = fixture({ items: ids(4005) }, steps).run()
      expect(combo.total).toBeNull()
      expect(combo.reason).toContain('4005')
    }
    const { scenario, data } = fixture({}, [q(), aa(1)])
    const result = await searchBuilds({ pool: [4005, 1038], budget: 3000, slots: 1, objective: 'combo' },
      createDamageShop(items), scenario, data, calculateDamage)
    expect(result?.best).toEqual([{ ids: [1038], cost: 3000, score: 240 }]) // Q + AA + 40 AD
    expect(result?.skipped).toBe(1)
    expect(result?.reasons[0]).toContain('4005')
  })

  it('chooses Electrocute resistance by contribution, with magic on ties', () => {
    const steps = [aa(), aa(1), aa(1)]
    const result = fixture({ items: ids(1038, 1058), runes: ids(8112) }, steps, { armor: 100 }, 10).run()
    // 70 + 9 * 10 + 40 * .1 + 65 * .05 = 167.25. 4 > 3.25, so armor halves it.
    expect(result.combo.events.find(e => e.source === '8112')).toMatchObject({
      type: 'physical', raw: 167.25, damage: 83.625, time: 2.25,
    })
    expect(result.combo.total).toBe(3 * 140 / 2 + 83.625)
    const tie = fixture({ runes: ids(8112), conditions: { adaptive: 'physical' } }, steps, { armor: 100 }).run()
    expect(tie.combo.byType?.magic).toBe(70)
  })

  it('expires both Electrocute hits together even if the second was recent', () => {
    const build = { runes: ids(8112) }
    const steps = [aa(), aa(2), aa(1.5), aa(1)] // 0, 2 expire at 3. New group at 3.5, 4.5.
    expect(fixture(build, steps).run().combo.total).toBe(400)
    const result = fixture(build, [...steps, aa(0.5)]).run()
    expect(result.combo.total).toBe(500 + 70)
    expect(result.combo.events.at(-1)?.time).toBe(5.25)
  })

  it('scales only the Cinderbloom bonus with Infinity Edge', () => {
    const target = { currentHealth: 300, magicResist: 15 } // 15 - 15 = 0
    const build = { items: ids(4645, 3031) }
    expect(fixture(build, [q()], target).run().combo.total).toBeCloseTo(100 * (1 + 0.2 * 1.3))
    expect(fixture({ items: ids(4645) }, [q()], target).run().combo.total).toBe(120)
    expect(fixture(build, [q()], { ...target, currentHealth: 400 }).run().combo.total).toBe(100)
  })
})

describe('snapshot boundaries', () => {
  it('ages initial stacks before even the first magic hit or incoming attack', () => {
    const curse = { items: [{ id: 8010, stacks: 4 }] }
    expect(fixture(curse, [q()], { magicResist: 100 }).run().combo.total).toBeCloseTo(10000 / 170)
    expect(fixture(curse, [q(7)], { magicResist: 100 }).run().combo.total).toBe(50)
    const force = { items: [{ id: 4401, stacks: 8 }] }
    const build = { items: ids(3115), conditions: { impaired: false } }
    expect(fixture(build, [aa()], force).run().combo.byType?.magic).toBeCloseTo(1500 / 170)
    expect(fixture(build, [aa(8)], force).run().combo.byType?.magic).toBe(15)
    const jak = { items: [{ id: 6665, stacks: 5 }] }
    expect(fixture({}, [aa()], jak).run().combo.total).toBeCloseTo(10000 / (100 + 50 * 1.3))
    expect(fixture({}, [aa(6)], jak).run().combo.total).toBeCloseTo(10000 / 150)
  })

  it('keeps the first Manamune hit but never reuses pre-transformation AD', () => {
    const build = { items: [{ id: 3004, stacks: 354 }], conditions: { baseMana: 1000 } }
    const result = fixture(build, [aa(), aa(3)]).run()
    expect(result.line('AA').total).toBeCloseTo(100 + 35 + 0.02 * 1854)
    // 354 + 6 = 360. Muramana could give 100 + 35 + .02 * 2000 + 24 = 199 next.
    expect(result.combo.total).toBeNull()
    expect(result.combo.reason).toContain('Mana')
    expect(result.fight.dps).toBeNull()
    expect(result.fight.timeToKill).toBeNull()
    expect(fixture({ ...build, items: [{ id: 3004, stacks: 0 }] }, [aa(), aa()]).run().combo.total).toBeNull()
  })

  it('also guards ability mana gains and Winter’s Approach contacts', () => {
    const build = { items: [{ id: 3003, stacks: 350 }], runes: [{ id: 8226, stacks: 9 }] }
    // 350 + 10 transforms the staff. Band can also add 25 mana (.25 AP).
    expect(fixture(build, [q(), q(10)]).run().combo.reason).toContain('Mana')
    expect(fixture(build, [aa(), aa()]).run().combo.total).toBe(200)
    // 354 + 6 = 360 on the first attack.
    const winter = { items: [{ id: 3119, stacks: 354 }] }
    expect(fixture(winter, [aa(), aa(3)]).run().combo.reason).toContain('Mana')
  })

  it('never moves a delayed damage trigger to the cast frame', () => {
    const { data, scenario, run } = setup(76, [spell('Bushwhack', { DamagePerSecond: calc(num(10)) }, { DotDuration: 4 })])
    data.resolveBuild = createResolveBuild(data.patch, items, RUNE_TREE, data.champions, 'en')
    scenario.attacker.conditions = { form: 'human', distance: 650 }
    expect(run().line('W').total).toBe(4 * 10)
    // First hit at 1 s. Neither a proc nor its cooldown may start at 0.
    for (const id of [3145, 6655]) {
      scenario.attacker.items = ids(id)
      expect(run().line('W').reason).toBe('timing')
    }
    // Horizon Focus is read by each impact: every tick from 650 units gets 10%.
    scenario.attacker.items = ids(4628)
    expect(run().line('W').total).toBeCloseTo(4 * 11)
    scenario.attacker.items = []
    scenario.attacker.runes = [{ id: 8143, active: true }]
    expect(run().line('W').reason).toBe('timing')
  })

  it('leaves slot-specific haste to the rotation: a combo reads no cooldown', () => {
    const build = { runes: [{ id: 9105, stacks: 10 }] }
    expect(fixture(build, [q(), q(9)]).run().combo.total).toBe(200)
    expect(fixture(build, [q(), aa(9)]).run().combo.total).toBe(100 + 100)
    expect(fixture({ runes: ids(8106) }, [q(), q(9)]).run().combo.total).toBe(200)
  })

  it('stops when a temporary stat would expire or a timed stack would change it', () => {
    const hubris = { items: [{ id: 6697, stacks: 1, active: true }], conditions: { melee: true } }
    expect(fixture(hubris, [aa(89)]).run().combo.total).toBe(100 + 15 + 3)
    expect(fixture(hubris, [aa(90)]).run().combo.reason).toBe('timing')
    // Another minute would add 3 AP and 30 mana unless already capped.
    const rod = (stacks: number) => ({ items: [{ id: 6657, stacks }] })
    expect(fixture(rod(9), [q(60)]).run().combo.reason).toBe('timing')
    expect(fixture(rod(10), [q(60)]).run().combo.total).toBe(100)
  })
})

describe('summoner cooldowns', () => {
  it('requires Flash itself to be ready before rearming Sudden Impact', () => {
    const build = { spells: [4], runes: ids(8143) }
    expect(fixture(build, [d(), aa(), aa(11)]).run().combo.total).toBe(200 + 20)
    const invalid = fixture(build, [d(), aa(), d(11), aa()]).run()
    expect(invalid.combo.total).toBeNull() // 300 - 11 = 289 s remaining, never 200 + 40
    expect(invalid.combo.reason).toBe('timing')
    const valid = fixture(build, [d(), aa(), aa(100), aa(100), d(100), aa()]).run()
    expect(valid.combo.total).toBe(400 + 2 * 20)
  })

  it('applies Ionian Insight once and tracks D and F separately', () => {
    const spells = [14, 4]
    const steps = [d(), { key: 'F' } as const, aa(90), d(75)]
    // Ignite at 165 s: 18000 / 110 = 163.636 s with boots, 180 without.
    expect(fixture({ spells, items: ids(3158) }, steps).run().combo.total).toBe(2 * 5 * 14 + 100)
    expect(fixture({ spells }, steps).run().combo.reason).toBe('timing')
    expect(fixture({ spells, items: ids(3158) }, [d(), aa(90), d(70)]).run().combo.reason).toBe('timing')
    expect(fixture({ spells: [12] }, [d(), d(120)]).run().combo.reason).toBe('timing')
  })
})
