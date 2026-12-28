import type { BuildContext, ManaRegen } from '../types'
import { cooldown } from './spells'

/** Cooldowns of the items' actives, in seconds without haste. */
export const activeSeconds: Record<number, number> = {
  3074: 10, 3077: 10, 3107: 90, 3146: 60, 3152: 50, 6631: 15, 6698: 10,
}
/** Runes still read on the cast, which a delayed active deals its damage after. */
export const onDamageRunes = [8128, 8214, 8229, 8992]
/** Scorch, Arcane Comet and Deathfire Touch, which do not read item damage yet. */
export const itemBlindRunes = [8229, 8237, 8992]
/** Actives of magic damage: no source says whether it applies Vile Decay. */
const magicActives = [3146, 3152]

/** True when onCast would refuse every use of this active. */
function unusable(owner: BuildContext, id: number) {
  const { items, runes } = owner.build
  const wears = (ids: number[]) => runes.some(rune => ids.includes(rune.id))
  const luden = items.find(item => item.id === 6655)
  // Redemption lands late: neither a rune read on the cast nor the echo can time it.
  if (id === 3107 && (luden || wears(onDamageRunes))) return true
  return luden?.active === false || wears(itemBlindRunes)
    || (magicActives.includes(id) && items.some(item => item.id === 8010))
}

/**
 * Actives a rotation may use again once the time is up. Titanic Hydra is left
 * out: its cooldown starts at the empowered attack, not at the use.
 */
export function itemCooldowns(owner: BuildContext, haste: number): Record<number, number> {
  const found: Record<number, number> = {}
  for (const { id, active } of owner.build.items) {
    const seconds = activeSeconds[id]
    if (seconds && active !== false && !unusable(owner, id)) found[id] = cooldown(seconds, haste)
  }
  return found
}

// 16.24.1 item.json, "Base Mana Regen" as a fraction of the champion's own.
const regen: Record<number, number> = {
  1004: 0.5, 2065: 1.25, 3107: 1, 3114: 0.5, 3222: 1, 3504: 1.25, 3869: 0.75, 3870: 0.75, 3871: 0.75,
  3876: 0.75, 3877: 0.75, 4005: 1.5, 4642: 1, 6616: 1.25, 6617: 1.25, 6620: 1.25, 6621: 1,
}
// Their passives, stacks or consumption give mana back at amounts or instants the
// rotation cannot time: Manaflow raises the pool, the others restore on a trigger.
const untimed = [1056, 2139, 2526, 3003, 3004, 3070, 3112, 3119, 3508, 3802, 3803, 6657]

/** Mana regeneration of the items alone. Undefined when part of it is unknown. */
export function itemManaRegen(owner: BuildContext): ManaRegen | undefined {
  const { items } = owner.build
  if (items.some(item => untimed.includes(item.id))) return
  return { flat: 0, percent: items.reduce((sum, item) => sum + (regen[item.id] ?? 0), 0) }
}
