import type { DamageHit, DamageItem, DamageSplit, EffectContext } from '../types'
import { after, before } from '../clock'
import { refuse } from '../errors'
import { effectiveResistance, multiplier } from '../stats'
import { amplifiable } from './amplification'
import { ability, abilityDamage } from './item-effects'
import { enabled, stacks } from './runes'

// EffectResult scales post-mitigation damage. Use the ratio of the two
// mitigations, not a flat damage amp. Never approximate bonus-only pen.
function shred(cast: EffectContext, physical: boolean, fraction: number) {
  const { attacker, target } = cast
  if (!fraction) return 1
  if (physical ? attacker.bonusArmorPenPercent : attacker.bonusMagicPenPercent) refuse('effect')
  const resistance = physical ? target.armor : target.magicResist
  const damage = (reductionPercent: number) => multiplier(effectiveResistance(resistance, 0, {
    penetration: physical ? attacker.armorPen : attacker.magicPen,
    penetrationPercent: physical ? attacker.armorPenPercent : attacker.magicPenPercent,
    reductionPercent,
  }))
  return damage(fraction) / damage(0)
}

export function resistanceEffects(items: DamageItem[], cast: EffectContext, original: readonly DamageHit[], hits: DamageHit[]) {
  const scale: DamageSplit = { physical: 1, magic: 1, true: 1 }
  let horizon = 0
  const { time, counters, conditions } = cast
  counters.armorShred = 0
  counters.magicShred = 0
  for (const item of items) {
    // https://wiki.leagueoflegends.com/en-us/Black_Cleaver and Bloodletter%27s_Curse
    // InternalCD (0.01 and 0.3 s) limits hits of one cast instance, which
    // already adds at most one stack here.
    if (item.id === 3071 || item.id === 8010) {
      const physical = item.id === 3071
      const type = physical ? 'physical' : 'magic'
      const tagged = hits.filter(h => h.type === type && h.amount > 0)
      if (!tagged.length) continue
      const max = physical ? 5 : 4
      const key = physical ? 'carve' : 'decay'
      const expiry = key + 'Until'
      const count = !before(time, counters[expiry] ?? 6) ? 0 : counters[key] ?? stacks(item.stacks ?? 0, max)
      const trigger = physical || (ability(cast) && original.some(h => h.type === type && h.amount > 0))
      if (tagged.some(h => h.delay) || (trigger && tagged.length > 1 && count < max)) refuse('timing')
      // Black_Cleaver#Notes: basic damage already benefits from the stack it
      // applies, other damage does not. Attacks and the on-hit abilities (Ezreal
      // and Miss Fortune Q, "deals basic damage") are both basic damage. Vile
      // Decay never counts its own hit.
      const ownStack = physical && count < max && tagged.some(h => h.attack || h.onHit) ? 1 : 0
      const fraction = (count + ownStack) * (physical ? 0.06 : 0.075)
      counters[physical ? 'armorShred' : 'magicShred'] = fraction
      scale[type] *= shred(cast, physical, fraction)
      if (trigger) {
        counters[key] = Math.min(max, count + 1)
        counters[expiry] = after(time, 6)
      }
    }
    // https://wiki.leagueoflegends.com/en-us/Abyssal_Mask
    if (item.id === 8020 && hits.some(h => h.type === 'magic')) {
      const inRange = typeof conditions.distance === 'number' ? conditions.distance <= 700 : enabled(item.active)
      if (inRange) scale.magic *= 1.12
    }
    // https://wiki.leagueoflegends.com/en-us/Horizon_Focus
    if (item.id === 4628) {
      if (abilityDamage(cast, original)) {
        const distance = conditions.distance
        const inRange = typeof distance === 'number' ? distance >= 600 : enabled(item.active)
        if (inRange) counters.hypershotUntil = after(time, 6)
      }
      if (before(time, counters.hypershotUntil ?? 0)) {
        if (hits.some(h => amplifiable(h) && h.delay && !before(after(time, h.delay), counters.hypershotUntil!))) refuse('timing')
        horizon = 0.1
      }
    }
  }
  return { scale, horizon }
}
