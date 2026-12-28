import { expect, it } from 'vitest'
import { createResolveBuild } from '~/utils/damage/build'
import { wholeSeconds } from '~/utils/damage/build/seconds'
import type { DamageBuild } from '~/utils/damage/types'
import { item, RUNE_TREE } from '../kit-fixtures'
import { calc, num, setup, spell } from './motor-fixtures'

// Data Dragon 16.24.1 stats, fixed 100 AD and 100 magic damage Q.
const row = (id: number, stats: string) => item(id, { description: '<stats>' + stats + '</stats><passive>Effect</passive>' })
const items = {
  3036: row(3036, '35 Attack Damage<br>35% Armor Penetration<br>25% Critical Strike Chance'),
  2523: row(2523, '55 Attack Damage<br>25% Critical Strike Chance'),
  2508: row(2508, '30 Ability Power'),
  6653: row(6653, '60 Ability Power<br>300 Health'),
  3147: row(3147, '30 Ability Power<br>200 Health'),
  1011: item(1011, { description: '<stats>350 Health</stats>' }),
  3083: item(3083, { from: [1011] }), // marks the belt as a repeatable component
  1043: row(1043, '15% Attack Speed'),
}
const ids = (...list: number[]) => list.map(id => ({ id }))

function fixture(build: Partial<DamageBuild>) {
  const input = setup(25, [spell('MorganaQ', { TotalDamage: calc(num(100)) })])
  const { scenario, data } = input
  Object.assign(scenario.attacker, build)
  data.resolveBuild = createResolveBuild(data.patch, items, RUNE_TREE, data.champions, 'en')
  return input
}

it('uses only target bonus health for Giant Slayer, with additive bonuses and a cap', () => {
  const { scenario, run } = fixture({ items: ids(3036) })
  const target = scenario.targets[0]!
  // 3000 base health contributes nothing. LDR gives 35 AD and 35% pen.
  target.armor = 100
  expect(run('AA').combo.total).toBeCloseTo(135 * 100 / 165)
  target.items = ids(1011)
  expect(run('AA').combo.total).toBeCloseTo(135 * 1.035 * 100 / 165)
  scenario.attacker.runes = ids(8017)
  expect(run('Q').combo.total).toBeCloseTo(100 * (1 + 0.08 + 0.035))
  scenario.attacker.spells = [14]
  expect(run('D').combo.total).toBe(5 * 60) // level 11, no amplification
  target.items = ids(1011, 1011, 1011, 1011, 1011)
  expect(run('Q').combo.total).toBeCloseTo(123) // 1750 HP capped at 1500
})

it('uses edge-to-edge range for basic damage only', () => {
  const { scenario, run } = fixture({ items: ids(2523), conditions: { distance: 250 } })
  expect(run('AA', 'Q').combo.total).toBeCloseTo(155 * 1.05 + 100)
  scenario.attacker.conditions = { distance: 700 }
  expect(run('AA').combo.total).toBeCloseTo(155 * 1.1)
  scenario.attacker.items = ids(2523, 1043)
  expect(run('AA').combo.total).toBeCloseTo(155 * 1.1 + 15) // Recurve Bow is not basic damage
})

it('ticks six times on a single target with the combat bonus at each tick', () => {
  const { run, scenario } = fixture({ items: ids(6653) })
  const result = run('Q').combo
  // 3000 * 1% per half second. Full seconds elapsed: 0, 1, 1, 2, 2, 3.
  expect(result.events.map(h => h.time)).toEqual([0, 0.5, 1, 1.5, 2, 2.5, 3])
  expect(result.total).toBeCloseTo(100 + 30 * (1 + 2 * 1.02 + 2 * 1.04 + 1.06))
  scenario.combo = [{ key: 'Q' }, { key: 'AA', delay: 2 }]
  expect(run().combo.total).toBeCloseTo(285.4 + 104)
  // A second Q renews the burn on the running cadence: ticks up to 4 s, at most 6%.
  scenario.combo = [{ key: 'Q' }, { key: 'Q', delay: 1 }]
  expect(run().combo.total).toBeCloseTo(100 + 102 + 30 * (1 + 2 * 1.02 + 2 * 1.04 + 3 * 1.06))
  scenario.attacker.items = ids(2508)
  expect(run('Q').combo.total).toBeCloseTo(100 + 6 * 2.5)
})

it('caps Guise at 6% and drops expired stacks', () => {
  const { scenario, run } = fixture({ items: [{ id: 3147, stacks: 3 }] })
  scenario.combo = [{ key: 'AA' }, { key: 'AA', delay: 4 }]
  expect(run().combo.total).toBeCloseTo(106 + 100)
})

it('counts a second reached only up to the clock noise', () => {
  expect(wholeSeconds(1 - Number.EPSILON / 2, 0)).toBe(1)
  expect(wholeSeconds(0.999, 0)).toBe(0)
  expect(wholeSeconds(1, -2)).toBe(3) // two stacks held at time zero
})
