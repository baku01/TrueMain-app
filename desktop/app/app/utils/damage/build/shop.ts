import type { StaticItemData } from '#shared/types/static-data'
import type { CombatStats, DamageItem } from '../types'
import type { KitItemGroup } from '~/utils/kit-items'
import { ITEM_GROUPS } from '~/utils/item-groups'
import { kitItemGroups } from '~/utils/kit-items'

export type BuildItems = Record<number, StaticItemData>
export type ItemStats = Partial<CombatStats> & {
  mana?: number
  speedRatio?: number
  moveSpeedFlat?: number
  moveSpeedPercent?: number
  itemHaste?: number
  summonerHaste?: number
}

export interface ShopItem {
  id: number
  cost: number
  group: KitItemGroup
  boots: boolean
  stats: ItemStats | null
  description?: string
  effect: boolean
}

export type DamageShop = ReadonlyMap<number, ShopItem>

// Data Dragon en_US/item.json, <stats> only. The numeric stats dictionary
// omits haste and penetration. Never add both sources for the same attribute.
const flat: Record<string, keyof ItemStats> = {
  'Move Speed': 'moveSpeedFlat',
  'Movement Speed': 'moveSpeedFlat',
  'Attack Damage': 'attackDamage',
  'AD': 'attackDamage',
  'AP': 'abilityPower',
  'MR': 'magicResist',
  'HP': 'health',
  'AH': 'abilityHaste',
  'Magic Pen': 'magicPen',
  'Armor Pen': 'armorPen',
  'Summoner Haste': 'summonerHaste',
  'Ability Power': 'abilityPower',
  'Health': 'health',
  'Armor': 'armor',
  'Magic Resist': 'magicResist',
  'Magic Resistance': 'magicResist',
  'Mana': 'mana',
  'Lethality': 'armorPen',
  'Armor Penetration': 'armorPen',
  'Magic Penetration': 'magicPen',
  'Ability Haste': 'abilityHaste',
  'Item Haste': 'itemHaste',
  'Summoner Spell Haste': 'summonerHaste',
}
const percent: Record<string, keyof ItemStats> = {
  'Move Speed': 'moveSpeedPercent',
  'Movement Speed': 'moveSpeedPercent',
  'Attack Speed': 'speedRatio',
  'Critical Strike Chance': 'critChance',
  'Crit Chance': 'critChance',
  'Crit Damage': 'critDamage',
  'Critical Strike': 'critChance',
  'Armor Pen': 'armorPenPercent',
  'Magic Pen': 'magicPenPercent',
  'Critical Strike Damage': 'critDamage',
  'Critical Damage': 'critDamage',
  'Armor Penetration': 'armorPenPercent',
  'Magic Penetration': 'magicPenPercent',
  'Bonus Armor Penetration': 'bonusArmorPenPercent',
  'Bonus Magic Penetration': 'bonusMagicPenPercent',
}

// Not part of the additive combat stats. Distinct attributes still matter for Jack.
const outsideCombat = new Set([
  'Base Health Regen', 'Base Mana Regen', 'Health Regen', 'Mana Regen',
  'Base Health Regeneration', 'Base Mana Regeneration', 'Health Regeneration', 'Mana Regeneration',
  'Physical Vamp', 'Magic Vamp', 'Life steal', 'Heal and Shield power',
  'Life Steal', 'Lifesteal', 'Omnivamp',
  'Heal and Shield Power', 'Heal & Shield Power', 'Tenacity', 'Slow Resist',
  'Gold Per 10 Seconds', 'Gold per 10 Seconds', 'Gold Per 10', 'Gold per 10',
])
const plain = (text: string) => text.replace(/<[^>]+>/g, '').replace(/&nbsp;/gi, ' ').replace(/\s+/g, ' ').trim()
const block = /<stats>([\s\S]*?)<\/stats>/i

export function readItemStats(description: string): ItemStats | null {
  const body = block.exec(description)?.[1]
  if (body == null) return null
  const stats: ItemStats = {}
  for (const line of body.split(/<br\s*\/?>/i).map(plain).filter(Boolean)) {
    const parsed = /^\+?(\d+(?:\.\d+)?)\s*(%?)\s+(.+)$/.exec(line)
    if (!parsed) return null
    const [, value, unit, label] = parsed
    if (!label || !Number.isFinite(Number(value))) return null
    if (outsideCombat.has(label)) continue
    const fields = unit ? percent : flat
    const key = Object.hasOwn(fields, label) ? fields[label] : undefined
    if (!key || stats[key] !== undefined) return null
    if (key.endsWith('PenPercent') && Number(value) > 100) return null
    stats[key] = Number(value) / (unit ? 100 : 1)
  }
  return stats
}

export function createDamageShop(items: BuildItems): DamageShop {
  const shop = new Map<number, ShopItem>()
  for (const [id, group] of kitItemGroups(items)) {
    const item = items[id]!
    if (!Number.isSafeInteger(item.totalGold)) continue
    const text = item.description ?? ''
    shop.set(id, {
      id, group, cost: item.totalGold, boots: item.tags?.includes('Boots') ?? false,
      description: text,
      stats: readItemStats(text),
      effect: Boolean(plain(text.replace(block, ''))) || /<(?:active|passive)>/i.test(text),
    })
  }
  return shop
}

// CommunityDragon groups already shipped in item-groups.ts. Include the
// Rift Dirk and Stasis limits (wiki.leagueoflegends.com/en-us/Item_group)
// and Haunting Guise's own (items.cdtb.bin.json 16.24.1, group {8fb77690}).
const limits = new Map<number, { items: number[], max: number }[]>()
const extra = [{ items: [3134], max: 1 }, { items: [2420, 2421, 3157], max: 1 }, { items: [3147], max: 1 }]
for (const group of [...Object.values(ITEM_GROUPS), ...extra]) {
  for (const id of group.items) limits.set(id, [...(limits.get(id) ?? []), group])
}

/** Price of the complete inventory (not recipe deltas). Null means an illegal purchase. */
export function buildCost(shop: DamageShop, items: readonly DamageItem[]): number | null {
  if (items.length > 6) return null
  let price = 0
  let boots = false
  const held: number[] = []
  for (const { id } of items) {
    const row = shop.get(id)
    if (!row || (row.boots && boots)) return null
    if (held.includes(id) && row.group !== 'component') return null
    for (const group of limits.get(id) ?? []) {
      if (held.filter(other => group.items.includes(other)).length >= group.max) return null
    }
    held.push(id)
    boots ||= row.boots
    price += row.cost
  }
  return price
}
