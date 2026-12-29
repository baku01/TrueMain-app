import type { ActionKey, CombatStats, Conditions, DamageEvent, DamageHit, DamageTag, DamageType, Impact, Penetration } from './types'
import { numeric, refuse } from './errors'

export type Place = (wait: number) => number
/** One hit in flight, with everything its cast fixed. */
export interface Blow {
  event: DamageEvent
  origin: Impact['origin']
  castTime: number
  attacker: CombatStats
  conditions: Conditions
  /** SUM of the bonuses to damage dealt, and the factors of their own. */
  amplify: number
  scale: number
  /** Percent reduction the champion's own rule applies to this hit. */
  reduction: number
  random: boolean
  attack: boolean
  onHit: boolean
  onHitShare?: number
  tag?: DamageTag
  wakes?: boolean
  cast: number
  /** The button items and runes see, when it is not the one pressed. */
  seen: ActionKey
  renew?: { group: string, at: number }
}
/** A change to a hit in flight. */
export interface Amendment {
  charge: string
  /** Its new factor over the amount of its own cast. */
  factor?: number
  /** Raw amount on top, which no factor scales. */
  add?: number
  /** Wait from now until it lands instead. */
  delay?: number
}
export interface Launch {
  key: ActionKey
  seen?: ActionKey
  step: number
  time: number
  attacker: CombatStats
  conditions: Conditions
  place: Place
  origin?: 'impact'
  /** Average critical strikes: this cast may roll one. */
  random: boolean
  amplify?: (type: DamageType) => number
  scale?: (type: DamageType) => number
  armorReduction?: number
  /** Land in front of the impact being resolved. */
  now?: true
  /** Sees the event of the first hit before it is queued. */
  first?: (event: DamageEvent) => void
}

export const penetrations = [
  'armorPen', 'magicPen', 'armorPenPercent', 'magicPenPercent', 'bonusArmorPenPercent', 'bonusMagicPenPercent',
] as const

export function pierced(stats: CombatStats, more?: Penetration) {
  if (!more) return stats
  const result = { ...stats }
  for (const key of penetrations) {
    const value = numeric(more[key] ?? 0, 'stats')
    if (value < 0) refuse('stats')
    result[key] += key.endsWith('Percent') ? (1 - result[key]) * value : value
  }
  return result
}

/** Whether a sleeping target would wake. Undefined when a delayed hit may be a missile or an unflagged tick. */
export function wakes(hit: DamageHit) {
  if (hit.renew || hit.periodic) return false
  return hit.delay ? undefined : true
}
