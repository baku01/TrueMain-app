import type { BuildContext, DamageRune } from '../types'
import type { DamageShop, ItemStats } from './shop'
import { refuse } from '../errors'
import { enabled, missingRune, stacks } from './rune-state'

// 16.24 en_US <stats> labels. Keep flat and percentage movement and
// penetration distinct, but never count the same stat twice across items.
const eligible = new Set([
  'Attack Damage', 'Health', 'Ability Power', 'Mana', 'Armor', 'Magic Resist', 'Ability Haste',
  'Lethality', 'Magic Penetration', 'Move Speed', 'Gold Per 10 Seconds', '% Move Speed',
  '% Base Health Regen', '% Base Mana Regen', '% Critical Strike Chance', '% Attack Speed',
  '% Life Steal', '% Omnivamp', '% Tenacity', '% Heal and Shield Power', '% Critical Strike Damage',
  '% Armor Penetration', '% Magic Penetration',
])

function jack(owner: BuildContext, shop: DamageShop) {
  const distinct = new Set<string>()
  for (const { id } of owner.build.items) {
    const text = shop.get(id)?.description
    const body = /<stats>([\s\S]*?)<\/stats>/i.exec(text ?? '')?.[1]
    if (typeof body !== 'string') missingRune(
      'Missing item attributes for Jack of All Trades.',
      'Faltam atributos de itens para a runa 8316.',
    )
    for (const line of body.split(/<br\s*\/?>/i)) {
      const plain = line.replace(/<[^>]+>/g, '').replace(/&nbsp;/gi, ' ').replace(/\s+/g, ' ').trim()
      if (!plain) continue
      const match = /^\+?(\d+(?:\.\d+)?)\s*(%?)\s+(.+)$/.exec(plain)
      if (!match) refuse('stats')
      const key = (match[2] ? '% ' : '') + match[3]
      if (!eligible.has(key)) refuse('stats')
      if (Number(match[1]) > 0) distinct.add(key)
    }
    if (id === 3053) distinct.add('Attack Damage') // Sterak's Gage, The Claws That Catch
  }
  return distinct.size
}

// 16.24 perks.json and the Elixir_of_Force and Jack_of_All_Trades wiki pages.
export function inspiration(owner: BuildContext, rune: DamageRune, bonus: ItemStats, shop: DamageShop) {
  if (rune.id === 8345) { // Biscuit Delivery, consumed or sold
    bonus.health = (bonus.health ?? 0) + 30 * stacks(rune.stacks, 3)
    return 0
  }
  if (owner.side === 'target') return 0
  if (rune.id === 8313) { // Triple Tonic, Elixir of Force at time zero
    if (rune.active && owner.level < 6) refuse('level')
    return owner.level >= 6 && enabled(rune.active) ? 25 : 0
  }
  const n = jack(owner, shop)
  bonus.abilityHaste = (bonus.abilityHaste ?? 0) + n
  return n >= 10 ? 20 : n >= 5 ? 8 : 0
}
