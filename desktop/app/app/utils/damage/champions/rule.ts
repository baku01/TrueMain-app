import type {
  AbilityKey, BuildEffects, CombatStats, Conditions, CooldownRefund, ControlKind, CritMode, DamageAttacker, DamageEvent, DamageHit, DamageType,
  EffectContext, Impact, ImpactChange, ImpactEffect, ImpactOutcome, Ranks,
} from '../types'
import type { Amendment } from '../blow'
import type { FormulaInput } from '../formula'
import { after, before } from '../clock'
import { refuse } from '../errors'
import { critMultiplier } from '../stats'

/** `hasted`: the seconds shrink with haste as cooldowns do. */
export type Refund = CooldownRefund & { hasted?: true }

export interface Cast extends EffectContext, FormulaInput {
  rank: number
  ranks: Ranks
  crit: CritMode
  isolated: boolean
  equipped: boolean
  /** The attacker's items and runes, for a kit that must refuse some of them. Read only. */
  build: Readonly<Pick<DamageAttacker, 'items' | 'runes'>>
  /** What this step alone declares, for a state that one cast spends. `conditions` also holds the scenario's. */
  stated?: Readonly<Conditions>
  /** Shield of the target at the start. */
  shield: number
  /** Target stats without items and runes. */
  targetBase: Readonly<CombatStats>
  speed: Pick<BuildEffects, 'itemAttackSpeed' | 'moveSpeedFlat' | 'moveSpeedPercent'>
  note: (code: string) => void
  /** Only in a rotation, where cooldowns and attack speed decide what comes next. */
  refund?: (refund: Refund) => void
  /** Change a hit still in flight, once the hits of this cast are on their way. */
  amend: (change: Amendment) => void
  /** End of a slow or disable cast now, after the target's tenacity. */
  controlEnd: (kind: ControlKind, seconds: number) => number
  spell: (script: string, calculation: string, rank?: number, stacks?: number) => number
  value: (script: string, name: string, rank?: number) => number
}

export type Rule = (cast: Cast) => DamageHit[]
/** Only a kit changes its own hits in flight. The amounts it adds keep their uncertainty. */
export type KitEffect = ImpactEffect & { amend?: Amendment[] }
export type Kit = Partial<Record<AbilityKey | 'P' | 'AA', Rule>> & {
  /** Also sees item, rune and delayed impacts, in chronological order. */
  checkImpact?: (event: Readonly<DamageEvent>, counters: Readonly<Record<string, number>>, cursed: boolean) => void
  /** Same contract as items, ahead of them. Never called for a stored share. */
  onImpact?: (impact: Impact) => ImpactChange | undefined
  afterImpact?: (outcome: ImpactOutcome) => KitEffect | undefined
}

export const hit = (type: DamageType, amount: number, source?: string): DamageHit => ({ type, amount, source })
export const magic = (script: string, name = 'TotalDamage'): Rule => c => [hit('magic', c.spell(script, name))]
export const utility: Rule = () => []
export const attack: Rule = c => [{
  type: 'physical', amount: c.stats.attackDamage * critMultiplier(c.stats, c.crit), attack: true, onHit: true,
}]

export function count(value: unknown, min: number, max: number) {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) refuse('stacks')
  return value
}

/** Record a mark that lives as long as a slow or disable. The files do not say
 * whether the mark itself is shortened with it, so both ends are kept. */
export function timed(c: Cast, mark: string, kind: ControlKind, seconds: number) {
  c.counters[mark + 'Until'] = after(c.time, seconds)
  c.counters[mark + 'Safe'] = c.controlEnd(kind, seconds)
}

/** Refuse between the end the target's tenacity gives and the full duration. A preset states its real time left. */
export function needsControl(c: Cast, mark: string) {
  const safe = c.counters[mark + 'Safe']
  if (safe != null && !before(c.time, safe)) refuse('tenacity')
}

/** Show an explicitly labelled direct impact in isolation. Never total an incomplete sequence. */
export function direct(rule: Rule): Rule {
  return (c) => {
    if (!c.isolated) refuse('passive')
    c.note('direct')
    return rule(c)
  }
}
