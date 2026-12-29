import type { BuildContext, ControlRequest, DamageHit, DamageItem, EffectContext } from '../types'
import { after, before } from '../clock'
import { refuse } from '../errors'
import { spellItems } from './amplification'
import { attackItems, attackProc, phantomHit, secondContact } from './item-attacks'
import { activeSeconds, itemBlindRunes, onDamageRunes } from './item-rotation'
import { cooldown } from './spells'

// Sources for each rule below: the corresponding named Rift item on
// https://wiki.leagueoflegends.com/en-us/ (16.24). Each simulation is
// single-target, so secondary splash, monster and minion damage do not apply.
const spellblades = [2510, 3057, 3078, 3100, 6662, 3508, 3877]
// Voltaic Cyclosword (6699) shares the charge: its own effect is on the impact.
const energized = [2015, 3094, 3087, 3095, 6699]
const crescents = [3077, 3074, 6698, 6631]

// The remaining text describes recovery, movement, currency, vision,
// utility, damage to units other than the selected champion, a takedown or
// help to an ally, and the model has no healing, takedown or ally.
const neutral = new Set([
  1001, 1054, 1055, 1056, 1083, 1086, 1120, 2019, 2065, 2420, 3008, 3009, 3010,
  3033, 3044, 3046, 3065, 3075, 3076, 3085, 3105, 3109, 3111, 3112, 3116, 3123,
  3137, 3139, 3140, 3142, 3157, 3165, 3190, 3222, 3504, 3803, 3802, 3870, 3876,
  3916, 4501, 4629, 4642, 6609, 6616, 6617, 6620, 6694, 6696,
])
const staticRules = [1082, 2501, 2517, 2526, 3003, 3004, 3031, 3041, 3053, 3070, 3083, 3089, 3119, 3158, 6657, 6697]
// Items whose rule does not depend on the basic attacks of the cast.
const casters = [2520, 3107, 3146]
// Procs counted once per cast: several or delayed contacts would be miscounted.
const offense = new Set([
  3144, ...attackItems, ...spellblades, ...crescents, ...energized,
  1043, 3091, 3115, 3124, 3153, 3748, 3145, 3152, 6655,
])
// Read by each impact, or between actions (item-impact, item-after, item-stats).
const hooked = new Set([
  2503, 2508, 2523, 3032, 3036, 3071, 3073, 3118, 3147, 4401, 4628, 4633, 4645, 4646,
  6653, 6665, 6675, 6676, 6695, 8010, 8020,
])
// Effects that can change incoming damage, but not the wearer's outgoing
// damage in a one-sided fight (spell shields, Lifeline, resurrection).
const defense = new Set([3047, 3102, 3814, 4632, 3155, 3156, 6673, 3026, 2525, 3053, 6333])

export function reviewedEffect(id: number, side: BuildContext['side'], hasText: boolean) {
  // Imperial Mandate requires the timing of an immobilization, not just damage.
  if (id === 4005) return side === 'target'
  if (side === 'target' && defense.has(id)) return id === 3047 || id === 6333
  return !hasText || neutral.has(id) || staticRules.includes(id) || offense.has(id) || hooked.has(id) || casters.includes(id)
    || (side === 'attacker' && defense.has(id))
}

export function ability(cast: EffectContext) {
  return ['Q', 'W', 'E', 'R'].includes(cast.key)
}

/** The origin of the damage decides, whatever the key of the step, and a stated
 * tag wins over it. Katarina's dagger is the one step P that applies on-hit
 * effects: ability damage, though picking it up is no cast. Other P lines are passives. */
export function abilityDamage(cast: EffectContext, hits: readonly DamageHit[]) {
  return hits.some((hit) => {
    if (hit.amount <= 0) return false
    if (hit.tag) return hit.tag === 'ability' || hit.tag === 'both'
    return !hit.attack && (ability(cast) || (cast.key === 'P' && hit.onHit) || spellItems.includes(hit.source ?? ''))
  })
}

type Struck = Pick<EffectContext, 'attacker' | 'conditions'>

function melee(cast: Pick<EffectContext, 'conditions'>) {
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

function active(owner: BuildContext, cast: EffectContext, haste: number): DamageHit[] {
  const { counters, itemId, attacker, time } = cast
  if (cast.key !== 'item') return []
  if (itemId === 3146) { // Hextech Gunblade, Items/3146 ActiveDamage and Cooldown
    if (before(time, counters.gunbladeReady ?? 0)) refuse('timing')
    counters.gunbladeReady = after(time, cooldown(activeSeconds[3146]!, haste))
    const amount = 175 + 78 * (owner.level - 1) / 17 + 0.3 * attacker.abilityPower
    return [{ source: '3146', type: 'magic', amount }]
  }
  if (itemId === 3107) { // Redemption, DamageToChampions; 2.5 s is from the item text
    if (before(time, counters.redemptionReady ?? 0) || owner.build.runes.some(r => onDamageRunes.includes(r.id)))
      refuse('timing')
    counters.redemptionReady = after(time, cooldown(activeSeconds[3107]!, haste))
    return [{ source: '3107', type: 'true', amount: 0.1 * cast.target.health, delay: 2.5 }]
  }
  if (itemId === 3152) { // Hextech Rocketbelt
    if (before(time, counters.rocketReady ?? 0)) refuse('timing')
    counters.rocketReady = after(time, cooldown(activeSeconds[3152]!, haste))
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
  counters.crescentReady = after(time, cooldown(activeSeconds[itemId]!, haste))
  return [{ source: String(itemId), type: 'physical', amount: attacker.attackDamage * (itemId === 3077 ? 0.75 : 0.8) }]
}

// Items whose slow is declared, here or in item-after.ts, so the engine times it.
export const timedItems = [3116, 3146]

export function itemControls(cast: EffectContext): ControlRequest[] {
  if (cast.key !== 'item' || cast.itemId !== 3146) return []
  return [{ kind: 'slow', seconds: 1.5, source: '3146' }] // SlowDuration
}

/** On-hit damage that only reads the attacker and the health of the target. */
export function plainOnHit(id: number, struck: Struck, health: () => number): DamageHit | undefined {
  const source = String(id)
  switch (id) {
    case 1043: return { source, type: 'physical', amount: 15 } // Recurve Bow
    case 3124: return { source, type: 'magic', amount: 30 } // Guinsoo's Rageblade, Wrath
    case 3091: return { source, type: 'magic', amount: 45 } // Wit's End
    case 3115: return { source, type: 'magic', amount: 15 + 0.15 * struck.attacker.abilityPower } // Nashor's Tooth
    case 3153: // Blade of the Ruined King
      return { source, type: 'physical', amount: health() * (melee(struck) ? 0.09 : 0.06) }
  }
}

function contact(id: number, cast: EffectContext, haste: number): DamageHit | undefined {
  const { counters, time, attacker } = cast
  const source = String(id)
  const plain = plainOnHit(id, cast, () => cast.currentHealth)
  if (plain) return plain
  switch (id) {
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
    for (const { id } of sources) {
      if (id === 6699) counters.firmament = cast.step + 1
      else added.push({ source: String(id), type: 'magic', amount: id === 2015 ? 50 : id === 3094 ? 40 : id === 3095 ? 100 : 60 })
    }
    counters.energize = 0
  }
  else {
    const next = count + (sources.some(item => item.id === 3087) ? 15 : 6)
    if (next >= 100) refuse('timing')
    counters.energize = next
  }
}

// Luden's Echo, once every item damage is listed, whatever the inventory order.
function echo(owner: BuildContext, cast: EffectContext, hits: readonly DamageHit[], added: DamageHit[], haste: number) {
  const { counters, time, attacker } = cast
  const spells = added.filter(hit => spellItems.includes(hit.source ?? ''))
  const champion = abilityDamage(cast, hits)
  if (!champion && !spells.length) return
  // Some runes do not read item damage yet, and no source says whether an
  // item's magic damage applies Vile Decay.
  if (!champion && (owner.build.runes.some(rune => itemBlindRunes.includes(rune.id))
    || (spells.some(hit => hit.type === 'magic') && owner.build.items.some(item => item.id === 8010))))
    refuse('activeEffects')
  const luden = owner.build.items.find(item => item.id === 6655)
  if (!luden || before(time, counters.echoReady ?? 0)) return
  // A delayed item damage would start the echo on its impact, which is not timed here.
  if (luden.active === false || (!champion && spells[0]!.delay)) refuse('timing')
  // Items/6655 in items.cdtb.bin.json. Luden's_Echo#Notes gives
  // the repeat interval on a single target. One cast, one cooldown.
  const amount = 75 + 0.05 * attacker.abilityPower
  added.push({ source: '6655', type: 'magic', amount })
  for (let i = 1; i < 6; i++)
    added.push({ source: '6655', type: 'magic', amount: amount * 0.2, delay: i * 0.25 })
  counters.echoReady = after(time, cooldown(12, haste))
}

export function itemHits(owner: BuildContext, cast: EffectContext, hits: readonly DamageHit[], haste: number) {
  const { counters, time, attacker } = cast
  const added = active(owner, cast, haste)
  if (cast.key === 'item' && owner.build.items.find(item => item.id === cast.itemId)?.active === false)
    refuse('passive')
  const first = hits.find(h => h.amount > 0)
  const damaging = first != null || added.some(hit => !hit.delay)
  const contacts = hits.filter(h => h.onHit || h.attack)
  if (contacts.length) energize(owner.build.items, cast, added)
  for (const item of owner.build.items) {
    const { id, active: ready } = item
    const source = String(id)
    if (offense.has(id) && (contacts.length > 1 || contacts.some(h => h.delay))) refuse('timing')
    if (spellblades.includes(id)) {
      const amount = spellblade(owner, cast, id, contacts.length > 0, haste)
      // Takedown converts Spellblade only. Other on-hit effects keep their own damage type.
      const takedown = owner.championId === 76 && cast.key === 'Q' && cast.conditions.form === 'cougar'
      if (amount != null) added.push({ source, amount, type: takedown || id === 3100 || id === 2510 ? 'magic' : 'physical' })
    }
    if (contacts.length) {
      const hit = contact(id, cast, haste) ?? attackProc(owner, item, cast)
      if (hit) added.push(hit)
    }
    // These timers start on impact. A delayed first hit may even land
    // after a different cast has already consumed the effect.
    const onAnyDamage = id === 3144 || id === 3145
    if (first?.delay && (onAnyDamage || ([2520, 6655].includes(id) && abilityDamage(cast, hits))))
      refuse('timing')
    // A delayed active starts these on impact too.
    if (onAnyDamage && added.some(hit => hit.source === '3107')) refuse('timing')
    if (id === 3145 && damaging && !before(time, counters.alternatorReady ?? 0)) { // Hextech Alternator
      if (ready === false) refuse('timing')
      added.push({ source, type: 'magic', amount: 65 })
      counters.alternatorReady = after(time, cooldown(40, haste))
    }
    if (id === 3144) { // Scout's Slingshot, DamageAmount and Cooldown
      const readyAt = counters.slingReady ?? 0
      if (damaging && !before(time, readyAt)) {
        if (ready === false) refuse('timing')
        added.push({ source, type: 'magic', amount: 40 })
        counters.slingReady = after(time, cooldown(40, haste))
      }
      // From the item text: each attack takes 1 s off a running cooldown.
      else if (hits.some(hit => hit.attack)) counters.slingReady = after(readyAt, -1)
    }
    if (id === 2520 && abilityDamage(cast, hits) && !before(time, counters.chargeReady ?? 0)) {
      // Bastionbreaker, AbilityDamageCalc: AbilityDamageRangeMod halves it at range.
      if (ready === false) refuse('timing')
      const amount = (40 + 1.5 * attacker.armorPen) * (melee(cast) ? 1 : 0.5)
      added.push({ source, type: 'true', amount })
      counters.chargeReady = after(time, cooldown(20, haste))
    }
  }
  echo(owner, cast, hits, added, haste)
  phantomHit(owner, cast, hits, added)
  secondContact(owner, hits, added)
  return added
}
