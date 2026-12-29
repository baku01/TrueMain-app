import type { BuildContext, DamageHit, DamageItem, EffectContext } from '../types'
import { after, before } from '../clock'
import { refuse } from '../errors'
import { swords } from '../stats'
import { seethe, swings, uncountedSwing } from './item-stats'
import { enabled, stacks } from './runes'
import { cooldown } from './spells'

// items.cdtb.bin.json 16.24.1, Items/6672, 3181, 3179, 3742, 6610,
// 2510 and 3877. The named wiki pages document trigger order and duration.
export const attackItems = [6672, 3181, 3179, 3742, 6610]
// Champions whose kit counts contacts, which a repeated on-hit advances too
// (Guinsoo's_Rageblade#Notes lists Twisted Fate, Diana and Ekko among them).
const contactStackers = [4, 5, 11, 17, 19, 23, 24, 31, 67, 80, 92, 106, 110, 131, 201, 234, 236, 245, 254, 266, 267,
  429, 518, 887, 893]
// Those whose extra stack from the Phantom Hit is counted here: one more spear for
// Rend (Guinsoo's_Rageblade#Notes). The others are refused.
const phantomStacks: Record<number, string> = { 429: 'spears' }

// Only Mini Gnar builds Hyper. The snapshot belongs to the form that struck.
function countsContacts(owner: BuildContext) {
  return owner.championId === 150 ? owner.build.conditions?.form === 'mini' : contactStackers.includes(owner.championId ?? 0)
}

function proc(item: DamageItem, cast: EffectContext, every: number, duration: number) {
  const { counters, time } = cast
  const count = 'contacts' + item.id
  const until = count + 'End'
  const initial = stacks(item.stacks ?? 0, every - 1)
  const previous = !before(time, counters[until] ?? duration) ? 0 : counters[count] ?? initial
  counters[until] = after(time, duration)
  counters[count] = (previous + 1) % every
  return previous + 1 === every
}

export function attackProc(owner: BuildContext, item: DamageItem, cast: EffectContext): DamageHit | undefined {
  const { counters, time } = cast
  const source = String(item.id)
  switch (item.id) {
    case 6672: { // Kraken Slayer, DamageAmount and MaximumDamage
      if (!proc(item, cast, 3, 4)) return
      const base = 150 + 5 * Math.max(0, owner.level - 8)
      const missing = 1 - cast.currentHealth / cast.target.health
      if (typeof cast.conditions.melee !== 'boolean') refuse('form')
      const ranged = cast.conditions.melee ? 1 : 0.8
      return { source, type: 'physical', amount: base * ranged * (1 + 0.75 * missing) }
    }
    case 3181: { // Hullbreaker, MaxStackDamage against champions
      if (!proc(item, cast, 5, 10)) return
      const amount = 1.2 * owner.base.attackDamage + 0.05 * cast.attacker.health
      if (typeof cast.conditions.melee !== 'boolean') refuse('form')
      return { source, type: 'physical', amount: amount * (cast.conditions.melee ? 1 : 0.7) }
    }
    case 3179: { // Umbral Glaive, first attack after returning to vision
      if (!before(time, 4) || counters.nightstalker || !enabled(item.active)) return
      counters.nightstalker = 1
      return { source, type: 'true', amount: 50 + 1.5 * cast.attacker.armorPen }
    }
    case 3742: { // Dead Man's Plate, no movement after t=0
      if (counters.momentumSpent) return
      const charge = stacks(item.stacks ?? (enabled(item.active) ? 100 : 0), 100)
      counters.momentumSpent = 1
      if (charge) return { source, type: 'physical', amount: charge * (0.4 + owner.base.attackDamage / 100) }
    }
  }
}

// https://wiki.leagueoflegends.com/en-us/Dusk_and_Dawn
// Replay flat on-hits once, never the actual attack or Spellblade itself.
// Other on-hit counters would have to advance at impact, not at cast time.
export function secondContact(owner: BuildContext, original: readonly DamageHit[], added: DamageHit[]) {
  if (!added.some(hit => hit.source === '2510')) return
  if (original.length !== 1 || owner.build.runes.some(r => [8005, 8008].includes(r.id))
    || owner.build.items.some(i => [3124, 3153, 3748, 3181, 6672, 6699].includes(i.id))
    || countsContacts(owner)) refuse('timing')
  for (const hit of added.filter(h => ['1043', '3091', '3115'].includes(h.source ?? '')))
    added.push({ ...hit, delay: 0.2 })
}

// Guinsoo's Rageblade: fully stacked, every third attack applies its on-hit
// effects twice, the second 0.15 s later (wiki, V26.14). Only flat item on-hit
// effects are known to repeat as they are.
export function phantomHit(owner: BuildContext, cast: EffectContext, original: readonly DamageHit[], added: DamageHit[]) {
  const rage = owner.build.items.find(item => item.id === 3124)
  if (!rage) return
  const { counters, time } = cast
  // Whether Twisted Fate's card counts is not known, and as the third attack that decides the repeat.
  if (uncountedSwing(owner, cast) && seethe(rage, counters, time) === 4 && counters.phantom === 2) refuse('effect')
  if (!swings(owner, cast)) return
  if (seethe(rage, counters, time) < 4) {
    // Whether the count survives the stacks falling off is not known.
    if (counters.phantom) refuse('stacks')
    return
  }
  counters.phantom = ((counters.phantom ?? 0) + 1) % 3
  if (counters.phantom) return
  const id = owner.championId ?? 0
  const stack = phantomStacks[id]
  if (original.length !== 1 || (!stack && countsContacts(owner))
    || owner.build.items.some(i => [2015, 2510, 3087, 3094, 3095, 3153, 3181, 3748, 6672, 6699].includes(i.id))
    || owner.build.runes.some(r => [8005, 8008, 8437, 9923].includes(r.id))) refuse('effect')
  for (const hit of added.filter(h => ['3124', '1043', '3091', '3115'].includes(h.source ?? '')))
    added.push({ ...hit, delay: 0.15 })
  if (stack) counters[stack] = (counters[stack] ?? 0) + 1
}

/** Bloodsong marks the target; Sundered Sky turns an attack into its critical. */
export function attackModifiers(owner: BuildContext, cast: EffectContext, hits: DamageHit[], haste: number) {
  const { counters, time, attacker } = cast
  if (hits.some(h => h.source === '3877')) {
    if (typeof cast.conditions.melee !== 'boolean') refuse('form')
    // Read by each impact from the triggering attack on (item-impact.ts).
    counters.exposeUntil = after(time, 4)
    counters.exposeBonus = cast.conditions.melee ? 0.08 : 0.05
  }
  const sky = owner.build.items.find(i => i.id === 6610)
  if (!sky || !hits.some(h => h.attack) || before(time, counters.skyReady ?? 0)) return
  // Only ordinary, unmodified basic attacks can be replaced without
  // knowing the champion's special critical formula and random roll.
  // Its critical replaces the champion's own factor on Yasuo and Yone, with no source for the result.
  if (sky.active === false || swords[owner.championId ?? 0] || cast.key !== 'AA' || attacker.critChance || hits.length !== 1
    || hits[0]?.type !== 'physical' || hits[0].amount !== attacker.attackDamage) refuse('effect')
  counters.skyReady = after(time, cooldown(10, haste))
  return { physical: 0.8 * attacker.critDamage }
}
