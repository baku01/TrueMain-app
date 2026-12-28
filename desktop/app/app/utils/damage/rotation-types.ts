import type { ActionKey, Conditions, DamageReason, FightResult } from './types'

export interface RotationRow {
  /** Q, W, E, R, AA, D, F or item. */
  key: ActionKey
  itemId?: number
  conditions?: Conditions
  /** Most uses within the window. Omit for no limit. */
  uses?: number
  /** Only while the target is below this fraction of its maximum health, above 0 and up to 1. */
  healthBelow?: number
}
export interface RotationPlan {
  /** Used once each, in this order, waiting for each button to be ready. */
  opening?: RotationRow[]
  /** The first ready button is used, with an attack between abilities whenever one is ready. One row per button. */
  priority: RotationRow[]
}
export interface RotationCast {
  key: ActionKey
  itemId?: number
  /** Index in `casts`, and the `step` of its damage events. */
  step: number
  /** Before 0 for the first cast, whose release is 0 s. */
  start: number
  time: number
  cost: number
}
export interface RotationInfo {
  key: ActionKey
  itemId?: number
  casts: number
  /** Seconds with the haste of the start. Null when it does not apply or is unknown. */
  cooldown: number | null
  castTime: number | null
  cost: number | null
  /** Why the button cannot be in a rotation. Null when it can. */
  reason: DamageReason | null
}
export interface RotationResult extends FightResult {
  /** What was played: the user's plan or the suggested one. */
  plan: RotationPlan
  casts: RotationCast[]
  rows: RotationInfo[]
  /** Null for champions without mana. */
  mana: { start: number, spent: number, end: number } | null
}
/** From items and runes. Leave out what is unknown: the rotation refuses instead of guessing. */
export interface BuildCooldowns {
  /** Seconds, with item or summoner spell haste. A button without one stays out. */
  D?: number
  F?: number
  items?: Record<number, number>
}
/** On top of the champion's own regeneration: mana per second and a fraction of the base. */
export interface ManaRegen {
  flat: number
  percent: number
}
