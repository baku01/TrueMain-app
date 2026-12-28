import type { BuildContext, DamageHit, DamageItem, DamageSplit, EffectContext } from '../types'
import { after, before } from '../clock'
import { refuse } from '../errors'
import { amplifiable, amplify } from './amplification'
import { enabled, stacks } from './runes'
import { cooldown } from './spells'

// items.cdtb.bin.json 16.24.1, Items/6672, 3181, 3179, 3742, 6610,
// 2510 and 3877. The named wiki pages document trigger order and duration.
export const attackItems = [6672, 3181, 3179, 3742, 6610]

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
    || owner.build.items.some(i => [3153, 3748, 3181, 6672, 6699].includes(i.id))
    || [17, 31, 67, 110, 201, 236, 267, 518].includes(owner.championId ?? 0)) refuse('timing')
  for (const hit of added.filter(h => ['1043', '3091', '3115'].includes(h.source ?? '')))
    added.push({ ...hit, delay: 0.2 })
}

export function attackModifiers(owner: BuildContext, cast: EffectContext, hits: DamageHit[], scale: DamageSplit, haste: number) {
  const { counters, time, attacker } = cast
  if (hits.some(h => h.source === '3877')) {
    if (typeof cast.conditions.melee !== 'boolean') refuse('form')
    if (before(time, counters.pendingBonusHit ?? 0)) refuse('timing')
    counters.exposeUntil = after(time, 4)
    counters.exposeBonus = cast.conditions.melee ? 0.08 : 0.05
  }
  if (before(time, counters.exposeUntil ?? 0)) {
    if (hits.some(h => amplifiable(h) && h.delay && !before(after(time, h.delay), counters.exposeUntil!))) refuse('timing')
    // Bloodsong increases damage received starting on the triggering attack.
    amplify(scale, hits, counters.exposeBonus!)
  }
  const sky = owner.build.items.find(i => i.id === 6610)
  if (!sky || !hits.some(h => h.attack) || before(time, counters.skyReady ?? 0)) return
  // Only ordinary, unmodified basic attacks can be replaced without
  // knowing the champion's special critical formula and random roll.
  if (sky.active === false || cast.key !== 'AA' || attacker.critChance || hits.length !== 1
    || hits[0]?.type !== 'physical' || hits[0].amount !== attacker.attackDamage) refuse('effect')
  scale.physical *= 0.8 * attacker.critDamage
  counters.skyReady = after(time, cooldown(10, haste))
}
