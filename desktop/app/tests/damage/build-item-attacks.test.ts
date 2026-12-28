import { expect, it } from 'vitest'
import { createResolveBuild } from '~/utils/damage/build'
import type { DamageBuild } from '~/utils/damage/types'
import { item, RUNE_TREE } from '../kit-fixtures'
import { calc, num, setup, spell } from './motor-fixtures'

// Data Dragon 16.24.1 stats, fixed 100 AD and 100 magic damage Q.
const row = (id: number, stats: string) => item(id, { description: '<stats>' + stats + '</stats><passive>Effect</passive>' })
const items = {
  6672: row(6672, '45 Attack Damage<br>40% Attack Speed<br>4% Move Speed'),
  3181: row(3181, '40 Attack Damage<br>500 Health<br>4% Move Speed'),
  3095: row(3095, '50 Attack Damage<br>25% Attack Speed<br>25% Critical Strike Chance'),
  3179: row(3179, '60 Attack Damage<br>18 Lethality<br>15 Ability Haste'),
  3742: row(3742, '350 Health<br>55 Armor<br>4% Move Speed'),
  6610: row(6610, '40 Attack Damage<br>400 Health<br>10 Ability Haste'),
  2510: row(2510, '300 Health<br>60 Ability Power<br>20 Ability Haste<br>20% Attack Speed'),
  3115: row(3115, '80 Ability Power<br>50% Attack Speed<br>15 Ability Haste'),
  3877: row(3877, '200 Health<br>75% Base Health Regen<br>75% Base Mana Regen<br>9 Gold Per 10 Seconds'),
}
const ids = (...list: number[]) => list.map(id => ({ id }))

function fixture(build: Partial<DamageBuild>) {
  const input = setup(25, [spell('MorganaQ', { TotalDamage: calc(num(100)) })])
  const { scenario, data } = input
  Object.assign(scenario.attacker, build)
  data.resolveBuild = createResolveBuild(data.patch, items, RUNE_TREE, data.champions, 'en')
  return input
}

it('samples missing health at the third Kraken contact and expires a fresh pair', () => {
  const { scenario, run } = fixture({ items: ids(6672), conditions: { melee: false } })
  const third = run('AA', 'AA', 'AA').combo
  // Level 11: 150 + 3 * 5, ranged 80%. Two prior hits of 145.
  expect(third.total).toBeCloseTo(435 + 165 * 0.8 * (1 + 0.75 * 290 / 3000))
  scenario.attacker.items = [{ id: 6672, stacks: 2 }]
  scenario.attacker.conditions = { melee: true }
  scenario.targets[0]!.currentHealth = 1500
  expect(run('AA').combo.total).toBeCloseTo(145 + 165 * 1.375)
  scenario.combo = [{ key: 'AA', delay: 4 }]
  expect(run().combo.total).toBe(145)
})

it('uses base AD and maximum health on Hullbreaker and consumes Momentum once', () => {
  const { scenario, run } = fixture({ items: ids(3181), conditions: { melee: false } })
  expect(run('AA', 'AA', 'AA', 'AA', 'AA').combo.total).toBeCloseTo(5 * 140 + 0.7 * (120 + 0.05 * 1500))
  scenario.attacker.items = [{ id: 3742, stacks: 50 }]
  expect(run('AA', 'AA').combo.total).toBe(200 + (40 + 100) / 2)
})

it('consumes charged Stormrazor and the unseen bonus independently', () => {
  const { scenario, run } = fixture({ items: [{ id: 3095, stacks: 100 }, { id: 3179, active: true }] })
  expect(run('AA', 'AA').combo.byType).toEqual({ physical: 420, magic: 100, true: 50 + 1.5 * 18 })
  scenario.combo = [{ key: 'AA', delay: 4 }]
  expect(run().combo.total).toBe(210 + 100)
})

it('repeats only Nashor after 0.2 s with Dusk and Dawn', () => {
  const { combo } = fixture({ items: ids(2510, 3115) }).run('Q', 'AA')
  // 140 AP. Spellblade 75 + 14, two Nashor hits of 15 + 21.
  expect(combo.total).toBeCloseTo(100 + 100 + 89 + 2 * 36)
  expect(combo.events.filter(e => e.source === '3115').map(e => e.time)).toEqual([0, 0.2])
})

it('applies Bloodsong to its own attack and drops the mark after four seconds', () => {
  const { scenario, run } = fixture({ items: ids(3877), conditions: { melee: true } })
  scenario.combo = [{ key: 'Q' }, { key: 'AA' }, { key: 'AA', delay: 4 }]
  expect(run().combo.total).toBeCloseTo(100 + (100 + 100) * 1.08 + 100)
})

it('applies Sundered Sky once per cooldown on otherwise ordinary attacks', () => {
  const { scenario, run } = fixture({ items: ids(6610) })
  scenario.combo = [{ key: 'AA' }, { key: 'AA', delay: 9 }, { key: 'AA', delay: 1 }]
  expect(run().combo.total).toBeCloseTo(140 * (1.6 + 1 + 1.6))
})
