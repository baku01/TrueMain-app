import type { Blow } from './blow'
import type { Prepared } from './prepare'
import type { CombatStats, ImpactChange } from './types'
import { before } from './clock'
import { numeric, refuse } from './errors'
import { mitigation } from './stats'

export function portion(value: number) {
  if (numeric(value, 'effect') < 0 || value > 1) refuse('effect')
  return value
}

/** Combine the reductions active at impact with the penetration carried by the hit. */
export function mitigated(
  { enemy, defense, scenario }: Prepared, counters: Readonly<Record<string, number>>,
  { event, reduction }: Blow, attacker: CombatStats, changes: readonly (ImpactChange | undefined)[],
) {
  const { items } = scenario.attacker
  const { type } = event
  if (type === 'true') return 1
  const physical = type === 'physical'
  let champion = reduction
  // A cast can apply a resistance debuff between launch and impact.
  if (!physical && before(event.time, counters.mrUntil ?? 0)) champion = numeric(counters.mrReduction)
  const built = changes[1]?.[physical ? 'armorReductionPercent' : 'magicReductionPercent']
  // Without its own field, this item's reduction still hides in the factor of the cast.
  if (champion && built == null && items.some(item => item.id === (physical ? 3071 : 8010))) refuse('effect')
  let flat = 0
  let left = 1 - portion(champion)
  for (const change of changes) {
    flat += numeric(change?.[physical ? 'armor' : 'magicResist'] ?? 0, 'effect')
    left *= 1 - portion(change?.[physical ? 'armorReductionPercent' : 'magicReductionPercent'] ?? 0)
  }
  if (flat < 0 && (physical ? attacker.bonusArmorPenPercent : attacker.bonusMagicPenPercent)) refuse('effect')
  const field = physical ? 'armor' : 'magicResist'
  const resisting = flat ? { ...enemy.stats, [field]: enemy.stats[field] + flat } : enemy.stats
  return mitigation(type, attacker, resisting, defense, left === 1 - champion ? champion : 1 - left)
}
