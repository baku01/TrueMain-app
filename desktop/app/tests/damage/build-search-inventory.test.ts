import { expect, it } from 'vitest'
import { calculateDamage } from '~/utils/damage'
import { createDamageShop, createResolveBuild, searchBuilds } from '~/utils/damage/build'
import type { BuildContext, DamageBuild } from '~/utils/damage/types'
import { baseStats } from '~/utils/damage/stats'
import { item, RUNE_TREE } from '../kit-fixtures'
import { setup } from './motor-fixtures'

// Data Dragon 16.24.1, en_US. Jack counts distinct stats, including regen.
const items = {
  1036: item(1036, { totalGold: 350, description: '<stats>10 Attack Damage</stats>' }),
  1028: item(1028, { totalGold: 400, description: '<stats>150 Health</stats>' }),
  1029: item(1029, { totalGold: 300, description: '<stats>15 Armor</stats>' }),
  1033: item(1033, { totalGold: 400, description: '<stats>20 Magic Resist</stats>' }),
  1001: item(1001, { totalGold: 300, tags: ['Boots'], description: '<stats>25 Move Speed</stats>' }),
  1004: item(1004, { totalGold: 200, description: '<stats>50% Base Mana Regen</stats>' }),
  1006: item(1006, { totalGold: 300, description: '<stats>100% Base Health Regen</stats>' }),
  3114: item(3114, { totalGold: 600, description: '<stats>50% Base Mana Regen<br>8% Heal and Shield Power</stats>' }),
  3009: item(3009, { totalGold: 1000, tags: ['Boots'], description: '<stats>55 Move Speed</stats>' }),
  3006: item(3006, { totalGold: 1100, tags: ['Boots'], description: '<stats>30% Attack Speed<br>45 Move Speed</stats>' }),
  3086: item(3086, { totalGold: 1200, description: '<stats>15% Attack Speed<br>15% Critical Strike Chance<br>4% Move Speed</stats>' }),
  3047: item(3047, { totalGold: 1200, tags: ['Boots'], from: [1001, 1029], description: '<stats>25 Armor<br>45 Move Speed</stats>' }),
  3071: item(3071, { description: '<stats>45 Attack Damage<br>400 Health<br>20 Ability Haste</stats><passive>Fervor</passive>' }),
}
const tree = {
  ...RUNE_TREE,
  styles: [...RUNE_TREE.styles, { styleId: 8300, name: '', iconUrl: '', keystones: [], subRows: [[], [], [8316]] }],
}
const shop = createDamageShop(items)
const ids = (...list: number[]) => list.map(id => ({ id }))

it('recalculates permanent attack and movement bonuses independently for every inventory', () => {
  const { data } = setup(86)
  const resolve = createResolveBuild(data.patch, items, tree, data.champions, 'en')
  function snapshot(build: DamageBuild) {
    const context: BuildContext = {
      side: 'attacker', patch: data.patch, championId: 86, base: baseStats(data.champions[86]!, 1), level: 1, build,
    }
    return resolve(context)
  }
  const initial = { runes: ids(5005, 5010), spells: [], conditions: { itemAttackSpeed: 2, bonusMoveSpeed: 999 } }
  const first = snapshot({ ...initial, items: ids(3006, 3086) })
  expect(first.itemAttackSpeed).toBeCloseTo(0.3 + 0.15)
  expect(first.bonus?.attackSpeed).toBeCloseTo(0.45 + 0.1) // ratio 1, shard only here
  expect(first.moveSpeedFlat).toBe(45)
  expect(first.moveSpeedPercent).toBeCloseTo(0.04 + 0.025)
  expect(snapshot({ ...initial, items: ids(1001) })).toMatchObject({
    itemAttackSpeed: 0, moveSpeedFlat: 25, moveSpeedPercent: 0.025,
  })
  const dynamic = snapshot({ ...initial, items: ids(3071) })
  expect(dynamic.reason).toBeUndefined()
  expect(dynamic.moveSpeedFlat).toBeUndefined()
  expect(dynamic.moveSpeedPercent).toBeUndefined()
  // The move speed shard stands whatever comes and goes.
  expect(dynamic.standingSpeed).toEqual({ flat: 0, percent: 0.025 })
  const transient = snapshot({ items: ids(3006, 3086), runes: ids(8275, 5010), spells: [] })
  expect(transient.moveSpeedFlat).toBeUndefined()
  expect(transient.moveSpeedPercent).toBeUndefined()
  expect(transient.standingSpeed?.flat).toBe(45)
  expect(transient.standingSpeed?.percent).toBeCloseTo(0.04 + 0.025)
  expect(snapshot({ items: [], runes: [], spells: [] })).toMatchObject({
    itemAttackSpeed: 0, moveSpeedFlat: 0, moveSpeedPercent: 0,
  })
})

it('scores the same inventory as a direct calculation after changing the fifth attribute', async () => {
  const { scenario, data, stats } = setup(86)
  stats.attackdamage = 69
  const fixed = ids(1036, 1028, 1029, 1033)
  const conditions = { bonusMoveSpeed: 300, itemAttackSpeed: 1 }
  scenario.attacker = { ...scenario.attacker, level: 1, ranks: { Q: 1, W: 0, E: 0, R: 0 },
    items: fixed, runes: [{ id: 8316, stacks: 4 }], conditions }
  scenario.combo = [{ key: 'AA', conditions }]
  data.resolveBuild = createResolveBuild(data.patch, items, tree, data.champions, 'en')
  const pool = [1001, 1004, 1006, 3009, 3114, 1029]
  const result = await searchBuilds({ slots: 1, pool, budget: 3000, objective: 'combo', limit: 6 },
    shop, scenario, data, (trial, source) => {
      expect(trial.attacker.runes[0]?.stacks).toBeUndefined()
      for (const entry of [trial.attacker, ...trial.combo]) {
        expect(entry.conditions?.itemAttackSpeed).toBeUndefined()
        expect(entry.conditions?.bonusMoveSpeed).toBeUndefined()
      }
      return calculateDamage(trial, source)
    })
  expect(result?.evaluated).toBe(pool.length)
  for (const id of pool) {
    const count = id === 1029 ? 4 : id === 3114 ? 6 : 5
    const attacker = { ...scenario.attacker, items: [...fixed, { id }], runes: [{ id: 8316, stacks: count }] }
    const direct = calculateDamage({ ...scenario, attacker }, data).targets[0]!.combo
    expect(direct.total).toBeCloseTo(69 + 10 + (count >= 5 ? 8 * 0.6 : 0))
    expect(result?.best.find(row => row.ids[0] === id)?.score).toBe(direct.total)
  }
  expect(scenario.attacker.runes[0]?.stacks).toBe(4)
  expect(conditions).toEqual({ bonusMoveSpeed: 300, itemAttackSpeed: 1 })
})
