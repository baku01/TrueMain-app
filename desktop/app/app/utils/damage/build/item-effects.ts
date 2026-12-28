import type { BuildContext, DamageHit, DamageItem, EffectContext, EffectResult } from '../types'
import { after, before } from '../clock'
import { refuse } from '../errors'
import { amplifiable } from './amplification'
import { burn } from './item-amplifiers'
import { attackItems, attackProc, secondContact } from './item-attacks'
import { cooldown } from './spells'

// Sources for each rule below: the corresponding named Rift item on
// https://wiki.leagueoflegends.com/en-us/ (16.24). Each simulation is
// single-target, so secondary splash, monster and minion damage do not apply.
const spellblades = [2510, 3057, 3078, 3100, 6662, 3508, 3877]
const energized = [2015, 3094, 3087, 3095]
const crescents = [3077, 3074, 6698, 6631]

// The remaining text describes recovery, movement, currency, vision,
// utility or damage to units other than the selected champion.
const neutral = new Set([
  1001, 1054, 1055, 1056, 1083, 1086, 1120, 2019, 2420, 3009, 3010,
  3033, 3046, 3065, 3075, 3076, 3085, 3105, 3111, 3116, 3123,
  3137, 3139, 3140, 3142, 3157, 3165, 3190, 3803, 3802,
  3916, 4501, 4642, 6694,
])
const staticRules = [1082, 3003, 3004, 3031, 3041, 3053, 3070, 3089, 3119, 3158, 6657, 6697]
const offense = new Set([
  3036, 2523, 6653, 3147, 2508,
  ...attackItems, ...spellblades, ...crescents, ...energized, 4633, 6665, 4401, 3071, 8010, 8020, 4628, 1043, 3091, 3115, 3153, 3748, 3145, 3152, 6655, 4645,
])
// Effects that can change incoming damage, but not the wearer's outgoing
// damage in a one-sided fight (spell shields, Lifeline, resurrection).
const defense = new Set([3047, 3102, 3814, 4632, 3155, 3156, 6673, 3026, 2525, 3053])

// Damage of these actives is area damage, so it triggers spell effects
// (Hextech_Rocketbelt, Tiamat, Profane_Hydra and Stridebreaker notes). Items and
// runes below only fire from Q, W, E and R here.
function missesSpellEffect(owner: BuildContext, cast: EffectContext) {
  const has = (id: number) => owner.build.items.some(item => item.id === id)
  const rune = (id: number) => owner.build.runes.some(r => r.id === id)
  return [2508, 6653, 6655].some(has) || [8229, 8237, 8992].some(rune)
    // Rylai's and Serylda's only slow, which only Cheap Shot reads.
    || (rune(8126) && (has(3116) || has(6694)))
    // No source says whether the belt's damage applies Vile Decay.
    || (cast.itemId === 3152 && has(8010))
}

export function reviewedEffect(id: number, side: BuildContext['side'], hasText: boolean) {
  // Imperial Mandate requires the timing of an immobilization, not just damage.
  if (id === 4005) return side === 'target'
  if (side === 'target' && defense.has(id)) return id === 3047
  return !hasText || neutral.has(id) || staticRules.includes(id) || offense.has(id)
    || (side === 'attacker' && defense.has(id))
}

export function ability(cast: EffectContext) {
  return ['Q', 'W', 'E', 'R'].includes(cast.key)
}

export function abilityDamage(cast: EffectContext, hits: readonly DamageHit[]) {
  return ability(cast) && hits.some(hit => !hit.attack && hit.amount > 0)
}

function melee(cast: EffectContext) {
  if (typeof cast.conditions.melee !== 'boolean') refuse('form')
  return cast.conditions.melee
}

function spellblade(owner: BuildContext, cast: EffectContext, id: number, onHit: boolean, haste: number) {
  const { counters, time, attacker } = cast
  // An explicitly active Spellblade starts with a fresh stored charge.
  if (counters.bladeUntil == null && owner.build.items.find(item => item.id === id)?.active)
    counters.bladeUntil = 10
  if (before(time, counters.bladeReady ?? 0)) return
  if (ability(cast)) counters.bladeUntil = after(time, 10)
  if (!onHit || !before(time, counters.bladeUntil ?? 0)) return
  counters.bladeUntil = 0
  counters.bladeReady = after(time, cooldown(1.5, haste))
  const ad = owner.base.attackDamage
  // Sheen, Trinity Force, Lich Bane, Iceborn Gauntlet, Essence Reaver
  switch (id) {
    case 2510: return 0.75 * ad + 0.1 * attacker.abilityPower
    case 3877: case 3057: return ad
    case 3078: return 2 * ad
    case 3100: return 0.75 * ad + 0.45 * attacker.abilityPower
    case 6662: return 1.5 * ad
    case 3508: return 1.25 * ad + 50 * Math.min(1, attacker.critChance)
  }
}

function active(cast: EffectContext, haste: number): DamageHit[] {
  const { counters, itemId, attacker, time } = cast
  if (cast.key !== 'item') return []
  if (itemId === 3152) { // Hextech Rocketbelt
    if (before(time, counters.rocketReady ?? 0)) refuse('timing')
    counters.rocketReady = after(time, cooldown(50, haste))
    return [{ source: '3152', type: 'magic', amount: 135 + 0.15 * attacker.abilityPower }]
  }
  if (itemId === 3748) { // Titanic Hydra
    if (before(time, counters.titanicReady ?? 0) || before(time, counters.titanicUntil ?? 0)) refuse('timing')
    counters.titanicUntil = after(time, 10)
    return []
  }
  // Tiamat, Ravenous Hydra, Profane Hydra, Stridebreaker
  if (!itemId || !crescents.includes(itemId)) refuse('effect')
  if (before(time, counters.crescentReady ?? 0)) refuse('timing')
  counters.crescentReady = after(time, cooldown(itemId === 6631 ? 15 : 10, haste))
  return [{ source: String(itemId), type: 'physical', amount: attacker.attackDamage * (itemId === 3077 ? 0.75 : 0.8) }]
}

function contact(id: number, cast: EffectContext, haste: number): DamageHit | undefined {
  const { counters, time, attacker } = cast
  const source = String(id)
  switch (id) {
    case 1043: return { source, type: 'physical', amount: 15 } // Recurve Bow
    case 3091: return { source, type: 'magic', amount: 45 } // Wit's End
    case 3115: return { source, type: 'magic', amount: 15 + 0.15 * attacker.abilityPower } // Nashor's Tooth
    case 3153: // Blade of the Ruined King
      return { source, type: 'physical', amount: cast.currentHealth * (melee(cast) ? 0.09 : 0.06) }
    case 3748: { // Titanic Hydra
      const charged = before(time, counters.titanicUntil ?? 0)
      if (charged) {
        counters.titanicUntil = 0
        counters.titanicReady = after(time, cooldown(10, haste))
      }
      return { source, type: 'physical', amount: attacker.health * (charged ? 0.04 : 0.01) * (melee(cast) ? 1 : 0.5) }
    }
  }
}

// Kircheis Shard, Rapid Firecannon and Statikk Shiv share one charge.
// No movement between impacts. Crossing 100 from the attack itself needs
// the exact on-attack/on-hit order, so don't choose a proc frame there.
function energize(items: DamageItem[], cast: EffectContext, added: DamageHit[]) {
  const sources = items.filter(item => energized.includes(item.id))
  if (!sources.length) return
  const { counters } = cast
  const initial = sources.map(item => item.stacks ?? (item.active === true ? 100 : item.active === false ? 0 : undefined))
    .filter(n => n != null)
  const count = counters.energize ?? initial[0]
  if (count == null || !Number.isInteger(count) || count < 0 || count > 100 || initial.some(n => n !== initial[0]))
    refuse('stacks')
  if (count === 100) {
    for (const { id } of sources)
      added.push({ source: String(id), type: 'magic', amount: id === 2015 ? 50 : id === 3094 ? 40 : id === 3095 ? 100 : 60 })
    counters.energize = 0
  }
  else {
    const next = count + (sources.some(item => item.id === 3087) ? 15 : 6)
    if (next >= 100) refuse('timing')
    counters.energize = next
  }
}

export function itemHits(owner: BuildContext, cast: EffectContext, hits: readonly DamageHit[], haste: number) {
  const { counters, time, attacker } = cast
  const added = active(cast, haste)
  if (added.length && missesSpellEffect(owner, cast)) refuse('activeEffects')
  if (cast.key === 'item' && owner.build.items.find(item => item.id === cast.itemId)?.active === false)
    refuse('passive')
  const first = hits.find(h => h.amount > 0)
  const damaging = first != null || added.length > 0
  const contacts = hits.filter(h => h.onHit || h.attack)
  if (contacts.length) energize(owner.build.items, cast, added)
  for (const item of owner.build.items) {
    const { id, active: ready } = item
    const source = String(id)
    if (offense.has(id) && (contacts.length > 1 || contacts.some(h => h.delay))) refuse('timing')
    if (spellblades.includes(id)) {
      const amount = spellblade(owner, cast, id, contacts.length > 0, haste)
      if (amount != null) added.push({ source, amount, type: id === 3100 || id === 2510 ? 'magic' : 'physical' })
    }
    if (contacts.length) {
      const hit = contact(id, cast, haste) ?? attackProc(owner, item, cast)
      if (hit) added.push(hit)
    }
    // These timers start on impact. A delayed first hit may even land
    // after a different cast has already consumed the effect.
    if (first?.delay && (id === 3145 || ((id === 6655 || id === 4628) && abilityDamage(cast, hits))))
      refuse('timing')
    if (id === 3145 && damaging && !before(time, counters.alternatorReady ?? 0)) { // Hextech Alternator
      if (ready === false) refuse('timing')
      added.push({ source, type: 'magic', amount: 65 })
      counters.alternatorReady = after(time, cooldown(40, haste))
    }
    if ((id === 2508 || id === 6653) && abilityDamage(cast, hits)) burn(id, cast, hits, added)
    if (id === 6655 && abilityDamage(cast, hits) && !before(time, counters.echoReady ?? 0)) {
      if (ready === false) refuse('timing')
      // Items/6655 in items.cdtb.bin.json. Luden's_Echo#Notes gives
      // the repeat interval on a single target. One cast, one cooldown.
      const amount = 75 + 0.05 * attacker.abilityPower
      added.push({ source, type: 'magic', amount })
      for (let i = 1; i < 6; i++)
        added.push({ source, type: 'magic', amount: amount * 0.2, delay: i * 0.25 })
      counters.echoReady = after(time, cooldown(12, haste))
    }
  }
  secondContact(owner, hits, added)
  return added
}

// A cast-wide multiplier cannot distinguish two hits of the same type.
// Fail closed instead of applying Plating to on-hit damage or guessing
// which side of Cinderbloom's threshold a later impact will land on.
export function platingEffect(items: DamageItem[], hits: readonly DamageHit[]): EffectResult {
  if (items.some(item => item.id === 3047)) { // Plated Steelcaps
    const multipliers: EffectResult['multipliers'] = {}
    for (const hit of hits) {
      if (!hit.attack || hit.type === 'true') continue
      if (hits.some(other => !other.attack && other.type === hit.type)) refuse('effect')
      multipliers[hit.type] = 0.9
    }
    return { multipliers }
  }
  return {}
}

export function cinderbloom(items: DamageItem[], cast: EffectContext, hits: readonly DamageHit[], bonusCrit = 0) {
  if (!items.some(item => item.id === 4645)) return 1
  const eligible = (hit: DamageHit) => hit.type !== 'physical' && amplifiable(hit)
  if (!hits.some(eligible)) return 1
  // Shadowflame#Notes: only Cinderbloom's bonus scales with bonus crit damage.
  if (cast.currentHealth < cast.target.health * 0.4) return 1 + 0.2 * (1 + bonusCrit)
  if (hits.some((h, i) => eligible(h) && (h.delay || i))) refuse('timing')
  return 1
}
