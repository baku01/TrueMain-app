import type { AbilityKey, BuildEffects, CritMode, DamageEvent, DamageHit, DamageType, EffectContext, Ranks } from '../types'
import type { FormulaInput } from '../formula'
import { compareTime } from '../clock'
import { refuse } from '../errors'
import { critMultiplier } from '../stats'

export interface Cast extends EffectContext, FormulaInput {
  rank: number
  ranks: Ranks
  crit: CritMode
  isolated: boolean
  equipped: boolean
  speed: Pick<BuildEffects, 'itemAttackSpeed' | 'moveSpeedFlat' | 'moveSpeedPercent'>
  note: (code: string) => void
  spell: (script: string, calculation: string, rank?: number, stacks?: number) => number
  value: (script: string, name: string, rank?: number) => number
}

export type Rule = (cast: Cast) => DamageHit[]
export type Kit = Partial<Record<AbilityKey | 'P' | 'AA', Rule>> & {
  /** Also sees item, rune and delayed impacts, in chronological order. */
  checkImpact?: (event: Readonly<DamageEvent>, counters: Readonly<Record<string, number>>, cursed: boolean) => void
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

/** The bonus relies on a slow or stun outlasting 'start'. The target hook in
 * build/index.ts refuses the cast when tenacity could have shortened it. */
export function needsControl(c: Cast, start?: number) {
  if (start != null && compareTime(c.time, start) !== 0) c.counters.runeNeedsControl = 1
}

/** Show an explicitly labelled direct impact in isolation. Never total an incomplete sequence. */
export function direct(rule: Rule): Rule {
  return (c) => {
    if (!c.isolated) refuse('passive')
    c.note('direct')
    return rule(c)
  }
}
