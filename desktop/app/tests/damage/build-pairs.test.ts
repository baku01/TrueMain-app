import { expect, it } from 'vitest'
import { createResolveBuild } from '~/utils/damage/build'
import type { ActionKey, ComboStep, DamageBuild } from '~/utils/damage/types'
import { item, RUNE_TREE } from '../kit-fixtures'
import { calc, linear, num, setup, spell } from './motor-fixtures'

// One engine test for each item and rune pair that meets on the same impact.
// Stats are those of the 16.24.1 items, effects those of items.cdtb.bin.json and
// perks.cdtb.bin.json. Champions have 100 attack damage and level 11.
const row = (id: number, stats: string) => item(id, { description: '<stats>' + stats + '</stats><passive>Effect</passive>' })
const items = {
  3116: row(3116, '65 Ability Power<br>400 Health'),
  3124: row(3124, '30 Attack Damage<br>30 Ability Power<br>25% Attack Speed'),
  4633: row(4633, '70 Ability Power<br>350 Health<br>15 Ability Haste'),
  4645: row(4645, '110 Ability Power<br>15 Magic Penetration'),
  6333: row(6333, '60 Attack Damage<br>50 Armor<br>15 Ability Haste'),
  6653: row(6653, '60 Ability Power<br>300 Health'),
  6676: row(6676, '50 Attack Damage<br>10 Lethality<br>25% Critical Strike Chance'),
}
const [domination, sorcery, precision] = RUNE_TREE.styles
const tree = {
  ...RUNE_TREE,
  styles: [
    domination!, sorcery!, { ...precision!, keystones: [8005, 8008, 8010] },
    { styleId: 8300, name: 'Inspiration', iconUrl: '', keystones: [8369], subRows: [[8306], [8313], [8347]] },
  ],
}
const aa = (delay = 0): ComboStep => ({ key: 'AA', delay })
const q = (delay = 0): ComboStep => ({ key: 'Q', delay })

function play(
  build: Partial<DamageBuild>, combo: (ComboStep | ActionKey)[], championId = 25,
  spells: unknown[] = [spell('MorganaQ', { TotalDamage: calc(num(100)) })],
) {
  const fixture = setup(championId, spells)
  const { scenario, data } = fixture
  data.resolveBuild = createResolveBuild(data.patch, items, tree, data.champions, 'en')
  Object.assign(scenario.attacker, { conditions: { melee: true, adaptive: 'physical' }, ...build })
  scenario.combo = combo.map(step => typeof step === 'string' ? { key: step } : step)
  return fixture
}

it('lets the Collector execute on the health First Strike leaves', () => {
  const { scenario, run } = play({ items: [{ id: 6676 }], runes: [{ id: 8369 }] }, [aa()])
  Object.assign(scenario.targets[0]!, { health: 1000, currentHealth: 200 })
  // 150 leaves exactly 5% (50), 7% of it (10.5) at 0.4 s leaves 39.5.
  const { combo } = run()
  expect(combo.total).toBeCloseTo(160.5)
  expect(combo.events.map(h => [h.source, h.time])).toEqual([['AA', 0], ['8369', 0.4], ['6676', 0.4]])
  expect(combo.healthLost).toBeCloseTo(200)
})

it('adds Conqueror\'s power to the next cast and Liandry\'s ramp to both', () => {
  const spells = [spell('MorganaQ', { TotalDamage: linear(100, 1) })]
  const { run } = play({ items: [{ id: 6653 }], runes: [{ id: 8010 }] }, [q(), q(4)], 25, spells)
  // Level 11: 1.8 + 2.2 x 10/17 force per stack, two stacks from the first Q.
  const force = 2 * (1.8 + 2.2 * 10 / 17)
  // 60 AP. Ticks of 30 ramp 0, 1, 1, 2, 2, 3 seconds, then all at 6%.
  const first = 160 + 30 * (1 + 2 * 1.02 + 2 * 1.04 + 1.06)
  expect(run().combo.total).toBeCloseTo(first + (160 + force) * 1.06 + 6 * 30 * 1.06)
})

it('times Lethal Tempo\'s bolt with the attack speed of Guinsoo\'s stacks', () => {
  const build = { items: [{ id: 3124, stacks: 4 }], runes: [{ id: 8008, stacks: 6 }] }
  const { run, scenario } = play(build, [aa()])
  // 1 + 0.25 + 4 x 0.08 + 6 x 0.06 = 1.93. Bolt (9 + 21 x 10/17) x (1 + 0.93).
  expect(run().combo.total).toBeCloseTo(130 + 30 + (9 + 210 / 17) * 1.93)
  // Whether the phantom hit repeats the bolt is not known.
  scenario.combo = [aa(), aa(0.5), aa(0.5)]
  expect(run().combo.reason).toBe('effect')
})

it('repeats Guinsoo\'s on-hit on every third attack at four stacks', () => {
  const { combo } = play({ items: [{ id: 3124, stacks: 4 }] }, [aa(), aa(0.5), aa(0.5)]).run()
  expect(combo.total).toBeCloseTo(3 * 160 + 30)
  expect(combo.events.filter(h => h.source === '3124').map(h => h.time)).toEqual([0, 0.5, 1, 1.15])
})

it('stores part of an amplified hit on Death\'s Dance without amplifying it again', () => {
  const { scenario, run } = play({ items: [{ id: 4633, stacks: 4 }] }, [aa()])
  Object.assign(scenario.targets[0]!, { items: [{ id: 6333 }], conditions: { melee: true } })
  // 108 into 50 armor is 72: 30% comes back as three true ticks of 7.2.
  const { combo } = run()
  expect(combo.events.map(h => [h.time, h.type])).toEqual([[0, 'physical'], [1, 'true'], [2, 'true'], [3, 'true']])
  expect(combo.events.map(h => h.damage)).toEqual([50.4, 7.2, 7.2, 7.2].map(n => expect.closeTo(n)))
})

it('multiplies Shadowflame\'s critical on top of Coup de Grace', () => {
  const { scenario, run } = play({ items: [{ id: 4645 }], runes: [{ id: 8014 }] }, ['Q'])
  scenario.targets[0]!.currentHealth = 1000 // below 40% of 3000
  expect(run().combo.total).toBeCloseTo(100 * 1.08 * 1.2)
})

it('lets Cheap Shot see the slow Rylai left, never the one of its own hit', () => {
  const spells = [spell('CaitlynQ', { InitialDamage: calc(num(100)) })]
  const build = { items: [{ id: 3116 }], runes: [{ id: 8126 }], conditions: { impaired: false } }
  const { combo } = play(build, [q(), q(0.5)], 51, spells).run()
  // Level 11: 10 + 35 x 10/17 true damage, on the second Q only.
  expect(combo.total).toBeCloseTo(200 + 10 + 350 / 17)
  expect(combo.events.filter(h => h.source === '8126').map(h => h.time)).toEqual([0.5])
})

it('refuses First Strike only where an item would amplify its true damage', () => {
  const { scenario, run } = play({ items: [{ id: 4633, stacks: 4 }], runes: [{ id: 8369 }] }, [aa()])
  expect(run().combo.reason).toBe('effect')
  // No stack yet: the bonus damage at 0.4 s has had no full second of combat.
  scenario.attacker.items = [{ id: 4633 }]
  expect(run().combo.total).toBeCloseTo(107)
})
