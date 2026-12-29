import type {
  AbilityKey, ActionKey, CombatStats, Conditions, ControlKind, DamageHit, DamageReason, DamageTag, DamageType,
} from './types'

/** Before an action, and read-only when the pause after an attack is measured. */
export interface Moment {
  phase: 'action' | 'interval'
  key: ActionKey
  time: number
  step: number
  /** Permanent stats and champion effects, before this change. */
  attacker: Readonly<CombatStats>
  counters: Record<string, number>
  conditions: Conditions
}
/** Haste of the basic abilities or of the ultimate alone, on top of abilityHaste. */
export interface SlotHaste {
  basic?: number
  ultimate?: number
}
export interface StatChange {
  reason?: DamageReason
  /** Sums. Critical chance stops at 1. *PenPercent fields compose: a + (1 - a) x b. */
  bonus?: Partial<CombatStats>
  /** Fraction. The engine multiplies it by the champion's attack speed ratio. */
  attackSpeedRatio?: number
  /** Ignore the attack speed cap while this lasts. */
  uncapped?: boolean
  slotHaste?: SlotHaste
}

/** One hit about to land. */
export interface Impact {
  /** Of a cast, born from another impact, or a stored share of an earlier one. */
  origin: 'cast' | 'impact' | 'stored'
  time: number
  castTime: number
  step: number
  key: ActionKey
  source: string
  type: DamageType
  raw: number
  attack: boolean
  onHit: boolean
  onHitShare?: number
  /** Stated by the kit. It wins over whatever source and key suggest. */
  tag?: DamageTag
  /** A mean over critical strikes. No threshold may be decided with it. */
  random: boolean
  /** Snapshot of the cast. */
  attacker: Readonly<CombatStats>
  target: Readonly<CombatStats>
  /** Without items and runes. */
  targetBase: Readonly<CombatStats>
  /** Reading these on a dead target or after a random hit refuses the line. They are not enumerable. */
  readonly healthBefore: number
  readonly shieldBefore: number
  /** Undefined is unknown, never false. */
  slowed?: boolean
  immobilized?: boolean
  impaired?: boolean
  /** Kinds active now. Unless known, an absent kind proves nothing. */
  controls: readonly ControlKind[]
  controlsKnown: boolean
  counters: Record<string, number>
  conditions: Conditions
}
export type Penetration = Partial<Pick<CombatStats, 'armorPen' | 'armorPenPercent' | 'magicPen' | 'magicPenPercent'
  | 'bonusArmorPenPercent' | 'bonusMagicPenPercent'>>
export interface ImpactChange {
  reason?: DamageReason
  /** Target resistance added (or removed) for this impact alone, before reductions and penetration. */
  armor?: number
  magicResist?: number
  /** Percent reductions from either side. They compose by multiplying, after every flat change and before penetration. */
  armorReductionPercent?: number
  magicReductionPercent?: number
  /** Attacker only. SUM of the bonuses to damage dealt, added to `amplify` of the cast in one factor. */
  amplify?: number
  /** Attacker only, on top of the cast's. */
  penetration?: Penetration
  /** Attacker only. Hits without delay that land right before this one. */
  before?: DamageHit[]
  /** A factor of its own, such as damage received. Required for origin 'impact' from an equipped side. */
  multiplier?: number
  /** Target only. Flat reduction after every factor, never below zero. */
  flat?: number
  /** Target only. This share lands later as true damage instead, in equal ticks. */
  store?: { source: string, fraction: number, ticks: number, every: number }
  /** Share of the current shield left BEFORE it absorbs this impact. */
  shieldKept?: number
}
export interface ImpactOutcome extends Impact {
  /** After resistances, factors and flat reduction. Includes what was absorbed and what was stored. */
  damage: number
  /** What lands now: damage minus the stored share. */
  dealt: number
  /** Never refused once the shield is known to be gone. */
  readonly absorbed: number
  readonly healthLost: number
  readonly healthAfter: number
  readonly shieldAfter: number
}
export interface ImpactEffect {
  reason?: DamageReason
  /** Attacker only. Delays count from this impact. */
  hits?: DamageHit[]
  /** Kills a target left below this fraction of its maximum health. Not damage: it adds to no total. */
  execute?: { source: string, below: number }
  /** Share of the remaining shield left AFTER this impact. */
  shieldKept?: number
  controls?: ControlRequest[]
}
/** Base duration. control.ts alone applies tenacity and immunity. */
export interface ControlRequest {
  kind: ControlKind
  seconds: number
  source: string
  delay?: number
}
export interface CooldownRefund {
  keys: AbilityKey[]
  /** Share of the remaining cooldown that is left, e.g. 0.85. */
  remaining?: number
  seconds?: number
}
