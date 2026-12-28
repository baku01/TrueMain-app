import type { DamageHit, DamageSplit } from '../types'
import { refuse } from '../errors'

// https://wiki.leagueoflegends.com/en-us/True_damage (V25.S1.3).
// D/F are the sources emitted by castSpell for Ignite and upgraded Smite.
// A proc on the same action has its own source and may still be eligible.
export function amplifiable(hit: DamageHit) {
  if (hit.type !== 'true') return true
  return hit.source !== 'D' && hit.source !== 'F'
    && hit.source !== '1101' && hit.source !== '1102' && hit.source !== '1103'
}

// V26.09 Damage Modifiers: outgoing bonuses add. Resistance, damage
// received and Cinderbloom's special critical strike are separate factors.
export function amplify(scale: DamageSplit, hits: readonly DamageHit[], bonus: number, critical = 1, range = 0) {
  for (const type of ['physical', 'magic'] as const) {
    const attack = range && hits.some(hit => hit.attack && hit.type === type)
    if (attack && hits.some(hit => !hit.attack && hit.type === type)) refuse('effect')
    scale[type] *= (1 + bonus + (attack ? range : 0)) * (type === 'magic' ? critical : 1)
  }
  if (range && hits.some(hit => hit.attack && hit.type === 'true')) refuse('effect')
  if (!bonus && critical === 1) return
  const pure = hits.filter(hit => hit.type === 'true' && hit.amount > 0)
  if (!pure.some(amplifiable)) return
  // The hook can only return one multiplier per type.
  if (!pure.every(amplifiable)) refuse('effect')
  scale.true *= (1 + bonus) * critical
}
