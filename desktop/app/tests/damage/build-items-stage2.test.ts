import { expect, it } from 'vitest'
import type { CombatStats, DamageBuild } from '~/utils/damage/types'
import { createResolveBuild } from '~/utils/damage/build'
import { item, RUNE_TREE } from '../kit-fixtures'
import { calc, num, setup, spell } from './motor-fixtures'

// Stats of the 16.24.1 items. Effect values are those of items.cdtb.bin.json.
const row = (id: number, stats: string) => item(id, { description: '<stats>' + stats + '</stats><passive>Effect</passive>' })
const items = {
  1011: item(1011, { description: '<stats>350 Health</stats>' }),
  2065: row(2065, '50 Ability Power<br>15 Ability Haste<br>4% Move Speed'),
  2501: row(2501, '40 Attack Damage<br>550 Health'),
  2517: row(2517, '65 Attack Damage<br>5% Omnivamp<br>20% Tenacity'),
  2520: row(2520, '55 Attack Damage<br>18 Lethality<br>15 Ability Haste'),
  2526: row(2526, '200 Health<br>8% Heal and Shield Power<br>75% Base Mana Regen<br>300 Mana'),
  3083: row(3083, '1000 Health<br>100% Base Health Regen'),
  3107: row(3107, '30 Ability Power<br>15 Ability Haste<br>100% Base Mana Regen<br>10% Heal and Shield Power'),
  3119: row(3119, '550 Health<br>500 Mana<br>15 Ability Haste'),
  3144: row(3144, '20% Attack Speed'),
  3146: row(3146, '80 Ability Power<br>40 Attack Damage<br>10% Omnivamp'),
  3008: row(3008, '45 Move Speed<br>4% Omnivamp'),
  3044: row(3044, '15 Attack Damage<br>200 Health'),
  3109: row(3109, '200 Health<br>40 Armor<br>10 Ability Haste'),
  3504: row(3504, '45 Ability Power<br>10% Heal and Shield Power<br>125% Base Mana Regen<br>4% Move Speed'),
  4629: row(4629, '70 Ability Power<br>350 Health<br>25 Ability Haste<br>4% Move Speed'),
  6609: row(6609, '45 Attack Damage<br>450 Health<br>15 Ability Haste'),
  6696: row(6696, '55 Attack Damage<br>18 Lethality<br>20 Ability Haste'),
}
const ids = (...list: number[]) => list.map(id => ({ id }))
const base: CombatStats = {
  health: 1000, armor: 30, magicResist: 40, attackDamage: 100, abilityPower: 0,
  attackSpeed: 1, abilityHaste: 0, critChance: 0, critDamage: 2,
  armorPen: 0, armorPenPercent: 0, magicPen: 0, magicPenPercent: 0,
  bonusArmorPenPercent: 0, bonusMagicPenPercent: 0,
}

function equip(build: Partial<DamageBuild>, side: 'attacker' | 'target' = 'attacker', championId = 25) {
  const resolve = createResolveBuild('16.24.1', items, RUNE_TREE, {
    [championId]: { stats: { attackspeedratio: 1 } },
  }, 'en')
  return resolve({
    patch: '16.24.1', level: 11, base, side, championId,
    build: { items: [], spells: [], runes: [], ...build },
  })
}

function fight(build: Partial<DamageBuild>) {
  const input = setup(25, [spell('MorganaQ', { TotalDamage: calc(num(100)) })])
  Object.assign(input.scenario.attacker, build)
  input.data.resolveBuild = createResolveBuild(input.data.patch, items, RUNE_TREE, input.data.champions, 'en')
  return input
}

it('fires Gunblade by level and ability power, once per cooldown', () => {
  const { scenario, run } = fight({ items: ids(3146) })
  scenario.combo = [{ key: 'item', itemId: 3146 }]
  // 175 to 253 over levels 1 to 18, plus 30% of the 80 AP.
  expect(run().combo.total).toBeCloseTo(175 + 78 * 10 / 17 + 24)
  scenario.combo.push({ key: 'item', itemId: 3146, delay: 59 })
  expect(run().combo.reason).toBe('timing')
})

it('lands Redemption as 10% of maximum health after its delay', () => {
  const { scenario, run } = fight({ items: ids(3107) })
  scenario.combo = [{ key: 'item', itemId: 3107 }]
  const result = run().combo
  expect(result.total).toBeCloseTo(300)
  expect(result.events.map(event => [event.time, event.type])).toEqual([[2.5, 'true']])
  scenario.attacker.items = ids(3107, 3144)
  expect(run().combo.reason).toBe('timing') // Slingshot would start on that impact
})

it('reloads the Slingshot one second faster per attack', () => {
  const { scenario, run } = fight({ items: ids(3144) })
  // Ready at 40 s. The attack at 38 s moves it to 39 s.
  scenario.combo = [{ key: 'AA' }, { key: 'AA', delay: 38 }, { key: 'AA', delay: 1 }]
  expect(run().combo.total).toBeCloseTo(140 + 100 + 140)
})

it('adds true damage to abilities from lethality, halved at range', () => {
  const { scenario, run } = fight({ items: ids(2520), conditions: { melee: true } })
  scenario.combo = [{ key: 'Q' }, { key: 'Q', delay: 1 }]
  // 40 + 1.5 * 18 lethality, then 20 s of cooldown.
  expect(run().combo.total).toBeCloseTo(100 + 67 + 100)
  scenario.attacker.conditions = { melee: false }
  expect(run('Q').combo.total).toBeCloseTo(100 + 33.5)
  expect(run('AA').combo.byType?.true).toBe(0)
})

it('converts health into Warmog health and Overlord damage', () => {
  // 12% of the 1000 + 350 health of the two items.
  expect(equip({ items: ids(3083, 1011) }).bonus?.health).toBeCloseTo(1350 * 1.12)
  expect(equip({ items: ids(3083, 3119) }).reason).toBe('effect')
  // 40 AD plus 2.5% of 550 bonus health.
  expect(equip({ items: ids(2501) }).bonus?.attackDamage).toBeCloseTo(53.75)
  const wounded = (attackerHealthFraction: number) => ({ items: ids(2501), conditions: { attackerHealthFraction } })
  expect(equip(wounded(0.3)).bonus?.attackDamage).toBeCloseTo(53.75 + 0.1 * 153.75)
  expect(equip(wounded(0.5)).reason).toBe('variant')
  expect(equip(wounded(0.3), 'attacker', 67).reason).toBe('effect')
  const { scenario, run } = fight({ items: ids(2501) })
  scenario.combo = [{ key: 'AA', conditions: { attackerHealthFraction: 0.2 } }]
  expect(run().combo.reason).toBe('variant')
})

it('counts Overlord\'s damage in the adaptive choice', () => {
  // 40 + 2.5% of 550 beats the 50 AP, so the shard gives 0.6 x 9 attack damage.
  const built = equip({ items: ids(2501, 2065), runes: ids(5008) })
  expect(built.bonus?.attackDamage).toBeCloseTo(59.15)
  expect(built.bonus?.abilityPower).toBe(50)
  expect(built.assumptions?.[0]).toContain('no allies')
})

it('gives Endless Hunger haste from bonus attack damage by range', () => {
  const hunger = (melee: boolean) => equip({ items: ids(2517), conditions: { melee } }).bonus?.abilityHaste
  expect(hunger(true)).toBeCloseTo(5 + 0.13 * 65)
  expect(hunger(false)).toBeCloseTo(5 + 0.1 * 65)
  expect(equip({ items: ids(2517) }).reason).toBe('variant')
  // Overlord damage is bonus attack damage too: 40 + 65 + 2.5% of 550.
  const both = equip({ items: ids(2517, 2501), conditions: { melee: true } })
  expect(both.bonus?.abilityHaste).toBeCloseTo(5 + 0.13 * 118.75)
})

it('counts the mana earned by Whispering Circlet below its transformation', () => {
  expect(equip({ items: [{ id: 2526, stacks: 100 }] }).bonusMana).toBe(400)
  expect(equip({ items: [{ id: 2526, stacks: 360 }] }).reason).toBe('stacks')
})

it('takes only the stats of passives that need healing, a takedown or an ally', () => {
  for (const id of [3008, 3044, 3109, 3504, 4629, 6609, 6696]) {
    expect(equip({ items: ids(id) }).reason).toBeUndefined()
    expect(equip({ items: ids(id) }, 'target').reason).toBeUndefined()
  }
})

it('gives the rotation only the cooldowns it can honour', () => {
  // Ignite 180 s and Flash 300 s in summoner.json, Gunblade 60 s in items.cdtb.
  expect(equip({ items: ids(3146), spells: [14, 4] }).cooldowns).toEqual({ D: 180, F: 300, items: { 3146: 60 } })
  // Smite works on charges, and a disabled active is refused on every use.
  expect(equip({ items: [{ id: 3146, active: false }], spells: [11, 4] }).cooldowns).toEqual({ F: 300, items: {} })
  expect(equip({}, 'target').cooldowns).toBeUndefined()
})

it('states item mana regeneration, or leaves it unknown', () => {
  expect(equip({}).manaRegen).toEqual({ flat: 0, percent: 0 })
  // Redemption 100% and Ardent Censer 125% of the base regeneration.
  expect(equip({ items: ids(3107, 3504) }).manaRegen).toEqual({ flat: 0, percent: 2.25 })
  // Whispering Circlet also raises the pool with Manaflow, at instants not timed here.
  expect(equip({ items: ids(3107, 2526) }).manaRegen).toBeUndefined()
  // A page without a mana rune keeps what the items give. Manaflow Band makes it unknown.
  expect(equip({ items: ids(3107), runes: ids(8139) }).manaRegen).toEqual({ flat: 0, percent: 1 })
  expect(equip({ items: ids(3107), runes: [{ id: 8226, stacks: 0 }] }).manaRegen).toBeUndefined()
})

it('lets Retribution read the Conqueror stacks of the fight', () => {
  const precision = { styleId: 8000, name: 'Precision', iconUrl: '', keystones: [8010], subRows: [[9111], [9104], [8014]] }
  const tree = { ...RUNE_TREE, styles: [...RUNE_TREE.styles.slice(0, 2), precision] }
  const build = { items: ids(2501), runes: [{ id: 8010, stacks: 12 }], conditions: { melee: true, attackerHealthFraction: 0.3 } }
  const { data, run } = fight(build)
  data.resolveBuild = createResolveBuild(data.patch, items, tree, data.champions, 'en')
  // 100 base, 40 + 2.5% of 550, then 10% of both and of the 12 stacks at level 11.
  const stacks = 12 * (1.8 + 2.2 * 10 / 17) * 0.6
  expect(run().combo.total).toBeCloseTo((100 + 53.75 + stacks) * 1.1)
})
