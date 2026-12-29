import type { BuildContext, DamageItem, Impact, ImpactChange } from '../types'
import { after, before } from '../clock'
import { numeric, refuse } from '../errors'
import { swords } from '../stats'
import { amplifiable, spellItems } from './amplification'
import { enabled, stacks } from './runes'
import { wholeSeconds } from './seconds'

/** Stacks of Black Cleaver or Bloodletter's Curse live at this impact. Stacks
 * given at the start last their full duration from t=0. */
function shredStacks(item: DamageItem, impact: Impact, key: 'carve' | 'decay', max: number) {
  const until = impact.counters[key + 'Until']
  if (until != null) return before(impact.time, until) ? impact.counters[key]! : 0
  const initial = stacks(item.stacks ?? 0, max)
  return before(impact.time, 6) ? initial : 0 // DebuffDuration
}

/** Black Cleaver and Bloodletter's Curse: one stack per cast instance within
 * InternalCD, lasting DebuffDuration. */
export function shred(item: DamageItem, hit: Impact, key: 'carve' | 'decay', max: number, internal: number) {
  const { counters, time, step } = hit
  const last = counters[key + 'Step'] === step + 1 ? counters[key + 'At']! : undefined
  if (last != null && before(time, after(last, internal))) return
  counters[key] = Math.min(max, shredStacks(item, hit, key, max) + 1)
  counters[key + 'Until'] = after(time, 6)
  counters[key + 'Step'] = step + 1
  counters[key + 'At'] = time
}

// Voltaic Cyclosword, Items/6699. The energized charge is shared: `energize`
// spends it on an attack and marks the cast, an ability spends it here.
const energized = [2015, 3087, 3094, 3095]

export const lethality = (conditions: Impact['conditions']) => {
  if (typeof conditions.melee !== 'boolean') refuse('form')
  return conditions.melee ? 15 : 12 // LethalityBonusModMelee and Ranged
}

function voltaic(owner: BuildContext, item: DamageItem, impact: Impact, result: ImpactChange) {
  const { counters, time, step, source } = impact
  if (source !== '6699' && impact.origin !== 'stored' && impact.raw > 0) {
    const attack = impact.attack && counters.firmament === step + 1
    let spell = false
    if (abilitySource(impact)) {
      const given = item.stacks ?? (item.active === true ? 100 : item.active === false ? 0 : undefined)
      spell = stacks(counters.energize ?? given, 100) === 100
      // Whether an ability also sets off the other energized effects is not known.
      if (spell && owner.build.items.some(other => energized.includes(other.id))) refuse('timing')
    }
    if (attack || spell) {
      counters.firmament = 0
      if (spell) counters.energize = 0
      counters.lethalUntil = after(time, 4) // LethalityBonusDuration
      lethality(impact.conditions) // refuses an unknown range before it picks a share
      const share = impact.conditions.melee ? 0.08 : 0.06 // PercentCurrentHPMelee and Ranged
      result.before = [{ source: '6699', type: 'physical', amount: share * impact.healthBefore }]
    }
  }
  // A cast made under the bonus already has it in its stats.
  if (before(time, counters.lethalUntil ?? 0) && !counters['lethal' + step])
    result.penetration = { armorPen: lethality(impact.conditions) }
}

/** Damage of the champion's own ability or passive. Item, rune and summoner
 * damage carry their id or slot as the source. */
export function abilitySource(impact: Impact) {
  const { attack, key, origin, source, tag } = impact
  if (tag) return origin !== 'stored' && (tag === 'ability' || tag === 'both')
  return origin !== 'stored' && !attack && ['Q', 'W', 'E', 'R', 'P'].includes(key)
    && !/^\d+$/.test(source) && source !== 'D' && source !== 'F'
}

/** What sets off burns: champion ability damage, or item spell and area damage. */
export function spellDamage(impact: Impact) {
  return abilitySource(impact) || (impact.origin !== 'stored' && spellItems.includes(impact.source))
}

export function inAbyssalRange(item: DamageItem, impact: Impact) {
  const { distance } = impact.conditions
  return typeof distance === 'number' ? distance <= 700 : enabled(item.active) // Items/8020 Radius
}

export function hypershot(item: DamageItem, impact: Impact) {
  if (!abilitySource(impact) || impact.key === 'P' || impact.raw <= 0) return false
  const { distance } = impact.conditions
  return typeof distance === 'number' ? distance >= 600 : enabled(item.active) // Items/4628 SnipeRange
}

/** Haunting Guise, Liandry's Torment and Riftmaker: 2% per full second of combat.
 * The clock is written after each impact (item-after.ts). */
export function combatRamp(item: DamageItem, impact: Impact) {
  const { counters, time } = impact
  const max = item.id === 4633 ? 4 : 3 // EternityDamageIncreaseMax over its step, or 6%
  const end = counters['combatEnd' + item.id]
  // Stacks given at the start last their full duration from t=0.
  if (!before(time, end ?? (item.id === 4633 ? 4 : 3))) return 0
  if (end == null) return 0.02 * stacks(item.stacks ?? 0, max)
  return 0.02 * Math.min(max, wholeSeconds(time, counters['combatStart' + item.id]!))
}

// Damage the wearer deals. Sources: items.cdtb.bin.json 16.24.1, by id.
function attacking(owner: BuildContext, impact: Impact, result: ImpactChange & { amplify: number, multiplier: number }) {
  const { counters, time, conditions, type, target, targetBase } = impact
  for (const item of owner.build.items) {
    switch (item.id) {
      case 3147: case 6653: case 4633:
        result.amplify += combatRamp(item, impact)
        break
      case 3036: // Lord Dominik's Regards, up to 15% at 1500 bonus health
        result.amplify += 0.15 * Math.min(1, Math.max(0, target.health - targetBase.health) / 1500)
        break
      case 2523: { // Hexoptics C44, basic attacks by edge to edge distance
        if (!impact.attack) break
        const distance = numeric(conditions.distance, 'form')
        if (distance < 0) refuse('form')
        result.amplify += 0.1 * Math.min(1, distance / 500)
        break
      }
      case 4628: // Horizon Focus, DamageAmp while the target is revealed
        if (before(time, counters.hypershotUntil ?? 0) || hypershot(item, impact)) result.amplify += 0.1
        break
      case 3071: // Black Cleaver, ShredPerStack. Basic damage counts its own stack:
        // attacks and on-hit abilities (Ezreal and Miss Fortune Q), Black_Cleaver#Notes.
        // Pantheon's armed attack is three strikes at one instant, and each of them is a
        // cast instance of its own (wiki, Shield_Vault).
        if (impact.onHit && type === 'physical' && impact.raw > 0)
          shred(item, impact, 'carve', 5, owner.championId === 80 && impact.attack ? 0 : 0.01)
        result.armorReductionPercent = 0.06 * shredStacks(item, impact, 'carve', 5)
        break
      case 8010: // Bloodletter's Curse, ShredPerStack. The field is sent even at zero.
        result.magicReductionPercent = 0.075 * shredStacks(item, impact, 'decay', 4)
        break
      case 3118: // Malignance, the ground lowers magic resist by 10 (MagicResistanceShred)
        // The tick that closes the 3 s still comes from the ground.
        if (type === 'magic' && counters.hatefogUntil != null && !before(counters.hatefogUntil, time)) result.magicResist = -10
        break
      case 6695: { // Serpent's Fang, ShieldShred: once per poisoning, before the hit is absorbed
        if (impact.raw <= 0 || before(time, counters.venomUntil ?? 0)) break
        if (typeof conditions.melee !== 'boolean') refuse('form')
        result.shieldKept = conditions.melee ? 0.5 : 0.65
        break
      }
      case 6699:
        voltaic(owner, item, impact, result)
        break
      case 8020: // Abyssal Mask, DamageAmp on magic damage received
        if (type === 'magic' && inAbyssalRange(item, impact)) result.multiplier *= 1.12
        break
      case 4645: // Shadowflame: magic and true damage strike critically below 40%
        if (type === 'physical' || !amplifiable(impact)) break
        if (impact.healthBefore < target.health * 0.4) {
          // Yasuo and Yone carry their own critical damage factor, and no source says how it enters here.
          if (swords[owner.championId ?? 0]) refuse('effect')
          result.multiplier *= 1 + 0.2 * (1 + (impact.attacker.critDamage - owner.base.critDamage))
        }
        break
    }
  }
  // Bloodsong raises the damage the marked champion receives, set by the cast.
  if (amplifiable(impact) && before(time, counters.exposeUntil ?? 0)) result.multiplier *= 1 + counters.exposeBonus!
  if (!amplifiable(impact)) result.amplify = 0
  // Whether First Strike's true damage is amplified or struck critically is not known.
  if (impact.source === '8369' && (result.amplify || result.multiplier !== 1)) refuse('effect')
}

// Damage the wearer receives.
function defending(owner: BuildContext, impact: Impact, result: ImpactChange & { multiplier: number }) {
  const { counters, time, type } = impact
  const items = owner.build.items
  const has = (id: number) => items.find(item => item.id === id)
  // Plated Steelcaps reduce basic damage, not what rides on an attack.
  // A stated tag decides alone: the card of Twisted Fate is an attack and no basic damage.
  const basic = impact.tag ? impact.tag === 'basic' || impact.tag === 'both' : impact.attack
  if (has(3047) && basic && type !== 'true') result.multiplier *= 0.9
  const force = has(4401)
  let resist = 0
  if (force) { // Force of Nature, BonusMagicResist at MaxStacks
    const live = counters.forceEnd == null ? stacks(force.stacks ?? 0, 8) : before(time, counters.forceEnd) ? counters.force! : 0
    if (live === 8 && before(time, counters.forceEnd ?? 7)) resist = 70
    result.magicResist = resist
  }
  const jak = has(6665)
  if (jak) { // Jak'Sho, BonusResistPercentage after 5 s of combat
    const fighting = before(time, counters.jakEnd ?? 5)
    const initial = fighting ? stacks(jak.stacks ?? 0, 5) : 0
    const start = counters.jakStart ?? (initial ? -initial : time)
    if (fighting && !before(time, start + 5)) {
      result.armor = 0.3 * (impact.target.armor - owner.base.armor)
      result.magicResist = resist + 0.3 * (impact.target.magicResist - owner.base.magicResist + resist)
    }
  }
  if (has(6333) && type !== 'true') { // Death's Dance, three ticks over BleedDurationWorst
    const melee = owner.build.conditions?.melee
    if (typeof melee !== 'boolean') refuse('form')
    result.store = { source: '6333', fraction: melee ? 0.3 : 0.1, ticks: 3, every: 1 }
  }
}

export function itemOnImpact(owner: BuildContext, impact: Impact): ImpactChange {
  const result = { amplify: 0, multiplier: 1 }
  if (owner.side === 'target') {
    defending(owner, impact, result)
    const { amplify: _, ...change } = result
    return change
  }
  attacking(owner, impact, result)
  return result
}
