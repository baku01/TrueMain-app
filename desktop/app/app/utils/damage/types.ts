import type { ControlRequest, CooldownRefund, Impact, ImpactChange, ImpactEffect, ImpactOutcome, Moment, SlotHaste, StatChange } from './impact-types'
import type { PatchReview } from './patch-types'
import type { BuildCooldowns, ManaRegen, RotationPlan, RotationResult } from './rotation-types'

export type * from './impact-types'
export type * from './patch-types'
export type * from './rotation-types'

/** Public contract for the offline calculator. Times are seconds, ratios are fractions (0.3 = 30%). */
export type AbilityKey = 'Q' | 'W' | 'E' | 'R'
export type ActionKey = AbilityKey | 'AA' | 'P' | 'D' | 'F' | 'item'
export type DamageType = 'physical' | 'magic' | 'true'
/** `both`: basic damage that also sets off ability effects, as Siphoning Strike does. */
export type DamageTag = 'ability' | 'basic' | 'both' | 'proc'
export type DamageSplit = Record<DamageType, number>
export type Ranks = Record<AbilityKey, number>
export type CritMode = 'never' | 'always' | 'average'
export type Conditions = Record<string, number | boolean | string>

export interface DamageItem {
  id: number
  stacks?: number
  active?: boolean
}
export interface DamageRune {
  id: number
  stacks?: number
  active?: boolean
}
export interface DamageBuild {
  items: DamageItem[]
  runes: DamageRune[]
  /** Summoner spell IDs, D then F. */
  spells: number[]
  conditions?: Conditions
}
/** One preset at t=0. Omit absent effects. Seconds left are required for timed marks.
 * initialOptions(championId) lists the allowed owner, key, limits and localized labels.
 * Persist these fields in saves, shares and files. Never repeat them in ComboStep.
 */
export interface InitialEffect {
  key: string
  stacks: number
  remaining?: number
}

export interface DamageAttacker extends DamageBuild {
  championId: number
  level: number
  ranks: Ranks
  /** Additional conditions: graniteShield (bool, also per action), selfShield (bool),
   * bonusMoveSpeed (effective units/s), itemAttackSpeed (fraction, permanent items only). */
  initial?: InitialEffect[]
  /** Mana available at t=0 for rotation. Omit to start full. Zero is empty. */
  mana?: number
}
export type TargetKind = 'dummy' | 'squishy' | 'bruiser' | 'tank' | 'champion'
export interface DamageTarget extends Partial<DamageBuild> {
  kind: TargetKind
  /** Marks placed by this attacker on this particular enemy. */
  marks?: InitialEffect[]
  name?: string
  championId?: number
  level?: number
  /** Required for dummies and profiles. Champion targets derive these from the patch. */
  health?: number
  armor?: number
  magicResist?: number
  currentHealth?: number
  shield?: number
}
export interface ComboStep {
  key: ActionKey
  itemId?: number
  /** Delay from the previous cast. Omit for an untimed sequence. */
  delay?: number
  conditions?: Conditions
}
export interface DamageScenario {
  /** Data Dragon version, e.g. 16.24.1. */
  patch: string
  attacker: DamageAttacker
  targets: DamageTarget[]
  combo: ComboStep[]
  crit: CritMode
  /** Window for sustained damage, default 6. */
  duration?: number
  /** Omit for the suggested order. */
  rotation?: RotationPlan
}

export interface CombatStats {
  health: number
  armor: number
  magicResist: number
  attackDamage: number
  abilityPower: number
  attackSpeed: number
  abilityHaste: number
  critChance: number
  /** Total critical strike multiplier, e.g. 2 for 200%. */
  critDamage: number
  armorPen: number
  armorPenPercent: number
  magicPen: number
  magicPenPercent: number
  bonusArmorPenPercent: number
  bonusMagicPenPercent: number
}
export interface DamageHit {
  type: DamageType
  amount: number
  source?: string
  delay?: number
  /** Per-impact armor reduction applied before penetration (e.g. Judgment). */
  armorReductionPercent?: number
  /** This non-attack hit may vary with critical strike chance. */
  canCrit?: boolean
  /** The attack can crit for utility only, with deterministic damage (Ashe). */
  fixedAttack?: boolean
  onHit?: boolean
  attack?: boolean
  /** Share of the items' on-hit damage this hit also deals. It is no contact: it counts, spends and stacks nothing. */
  onHitShare?: number
  /** How the game tags the damage, when source and key would mislead items and runes: an ability spent by an
   * attack, the half of an attack without its contact, or a passive that sets off nothing. */
  tag?: DamageTag
  /** Tick of a burn applied `delay` seconds after the cast. A later application of the group drops the ticks still to come. */
  renew?: { group: string, delay?: number }
  /** Name by which later casts can still change this hit, until it lands (`Cast.amend`). */
  charge?: string
  /** Damage over time, which does not wake a sleeping target. Implied by `renew`. */
  periodic?: true
}
export type ControlKind = 'slow' | 'root' | 'stun' | 'charm' | 'fear' | 'taunt' | 'sleep' | 'polymorph' | 'silence' | 'disarm'
  | 'ground' | 'airborne' | 'suppress' | 'drowsy' | 'nearsight' | 'stasis' | 'blind' | 'cripple' | 'berserk'
export interface ControlEffect {
  kind: ControlKind
  start: number
  end: number
}
export interface DamageEvent {
  /** Applied after damage, half-open window. Omitted when unconfirmed. */
  control?: ControlEffect
  /** A share of an earlier hit, held back by the target and landing now. */
  stored?: true
  /** Took the remaining health without dealing damage. */
  execute?: true
  time: number
  step: number
  key: ActionKey
  source: string
  type: DamageType
  raw: number
  damage: number
  /** Unknown from the first probabilistic critical strike onwards. */
  absorbed: number | null
  healthLost: number | null
  healthAfter: number | null
}

export type DamageState = 'estimated' | 'unsupported' | 'unlearned' | 'noDamage'
/** Stable codes. The UI can use damageReason for built-in codes. */
export type DamageReason = string
export interface DamageLine {
  key: ActionKey | 'combo' | 'fight'
  state: DamageState
  /** A qualified isolated impact cannot stand in for a full cast. */
  coverage?: 'impact' | 'full'
  reason: DamageReason | null
  total: number | null
  byType: DamageSplit | null
  healthLost: number | null
  healthLostPercent: number | null
  events: DamageEvent[]
  assumptions: string[]
}
export interface FightResult extends DamageLine {
  dps: number | null
  timeToKill: number | null
  duration: number
}
export interface ManaState {
  base: number
  bonus: number
  maximum: number
  available: number
}
export interface TargetResult {
  /** Omitted for non-mana users or when the pool cannot be established. */
  mana?: ManaState
  target: DamageTarget
  lines: DamageLine[]
  combo: DamageLine
  fight: FightResult
  /** Abilities and attacks. `fight` stays attacks alone. */
  rotation?: RotationResult
}
export interface DamageResult {
  patch: string
  targets: TargetResult[]
  assumptions: string[]
}
export interface DamageComparison {
  a: DamageResult
  b: DamageResult
  /** A minus B for the same targets, null if not comparable. */
  differences: Record<'combo' | 'dps' | 'timeToKill' | 'rotationDps' | 'rotationTimeToKill', number | null>[]
}

/** Item/rune integration. Additions are flat except percentage fields. */
export interface BuildContext {
  side: 'attacker' | 'target'
  patch: string
  championId: number | null
  level: number
  build: DamageBuild
  base: Readonly<CombatStats>
}
export interface EffectContext {
  /** State immediately before the triggering hit. Slows alone do not qualify. */
  immobilized?: boolean
  key: ActionKey
  itemId?: number
  time: number
  step: number
  attacker: Readonly<CombatStats>
  target: Readonly<CombatStats>
  currentHealth: number
  /** Private to one simulation, shared across its casts. */
  counters: Record<string, number>
  conditions: Conditions
}
export interface EffectResult {
  reason?: DamageReason
  hits?: DamageHit[]
  /** Factors of their own on post-resistance damage. */
  multipliers?: Partial<DamageSplit>
  /** SUM of the bonuses to damage dealt, for every hit of the cast. */
  amplify?: Partial<DamageSplit>
  controls?: ControlRequest[]
  refund?: CooldownRefund
}
export interface BuildEffects {
  /** Permanent attack speed fraction from items alone, before runes. */
  itemAttackSpeed?: number
  /** Extra units per second and additive fraction before champion effects and caps.
   * Omit either if unknown. Zero must be explicit for a known empty contribution. */
  moveSpeedFlat?: number
  moveSpeedPercent?: number
  /** The same two without what comes and goes in a fight, for a build that has to omit them. */
  standingSpeed?: { flat: number, percent: number }
  /** Flat mana before champion-specific modifiers. Missing is not zero on equipped builds. */
  bonusMana?: number
  bonus?: Partial<CombatStats>
  reason?: DamageReason
  assumptions?: string[]
  /** Once per cast, including D/F and item activations. */
  onCast?: (context: EffectContext, hits: readonly DamageHit[]) => EffectResult
  /** Attacker only. Before every action, and read-only to time the next attack. */
  statsAt?: (moment: Moment) => StatChange | undefined
  /** Every impact, before resistances. */
  onImpact?: (impact: Impact) => ImpactChange | undefined
  /** The same impact, after shield and health. */
  afterImpact?: (outcome: ImpactOutcome) => ImpactEffect | undefined
  /** Permanent. Only the ability rotation spends cooldowns. */
  slotHaste?: SlotHaste
  cooldowns?: BuildCooldowns
  manaRegen?: ManaRegen
  /** Items and runes whose slows and disables are declared in `controls`. */
  timedControls?: readonly number[]
}
export type ResolveBuild = (context: BuildContext) => BuildEffects

export interface ChampionNumbers {
  /** Unmodified files. Data Dragon stats only cross-check the CommunityDragon champion bin. */
  stats: Record<string, number>
  bin?: Record<string, unknown>
  /** Calculations equal to the reviewed ones, as `script/calculation`. Set by loadDamageData. */
  reviewed?: ReadonlySet<string>
  /** Calculations that differ from the reviewed ones. The engine refuses the lines that read them. */
  changes?: readonly string[]
  /** Buttons and marks whose duration, copied into our code, no longer matches the file. */
  stale?: ReadonlySet<string>
}
export interface DamageData {
  patch: string
  champions: Record<number, ChampionNumbers>
  resolveBuild?: ResolveBuild
  review?: PatchReview
}
/** Implemented and exported from ~/utils/damage/index. Loading is separate from pure evaluation. */
export type LoadDamageData = (patch: string, championIds: number[], resolveBuild?: ResolveBuild) => Promise<DamageData>
export type CalculateDamage = (scenario: DamageScenario, data: DamageData) => DamageResult
export type CompareDamage = (a: DamageScenario, b: DamageScenario, data: DamageData) => DamageComparison
export type DescribeDamageReason = (reason: string, locale: string) => string
