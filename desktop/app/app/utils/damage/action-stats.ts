import type { Prepared } from './prepare'
import type { CombatStats, ComboStep, Conditions, Moment, SlotHaste } from './types'
import { championStat } from './champion-stats'
import { before } from './clock'
import { numeric, positive, refuse } from './errors'
import { valueAt } from './formula'

export interface ActionStats {
  stats: CombatStats
  /** The attack speed cap does not hold now. */
  uncapped: boolean
  slotHaste: SlotHaste
}

/** Items and runes come after the champion. Measuring a pause must not change any state. */
function built(input: Prepared, stats: CombatStats, moment: Omit<Moment, 'attacker'>): ActionStats {
  const { statsAt } = input.own.effects
  if (!statsAt) return { stats, uncapped: false, slotHaste: {} }
  const counters = moment.phase === 'action' ? moment.counters
    : Object.freeze(Object.assign(Object.create(null), moment.counters)) as Record<string, number>
  const { reason, bonus = {}, attackSpeedRatio = 0, uncapped = false, slotHaste = {} }
    = statsAt({ ...moment, counters, attacker: { ...stats } }) ?? {}
  if (reason) refuse(reason)
  for (const key of Object.keys(bonus) as (keyof CombatStats)[]) {
    const value = numeric(bonus[key] ?? 0, 'stats')
    stats[key] = numeric(stats[key] + (key.endsWith('PenPercent') ? (1 - stats[key]) * value : value), 'stats')
  }
  stats.critChance = Math.min(1, stats.critChance)
  if (attackSpeedRatio) {
    stats.attackSpeed += positive(championStat(input.numbers, 'attackspeedratio'), 'stats') * numeric(attackSpeedRatio, 'stats')
  }
  return { stats, uncapped, slotHaste }
}

/** Snapshot only at cast time. A delayed hit retains its original scaling. */
export function actionStats(
  input: Prepared, counters: Record<string, number>, time: number, action: ComboStep,
  step: number, conditions: Conditions, phase: Moment['phase'] = 'action',
) {
  const { own, scenario, numbers, initial } = input
  const { championId, ranks } = scenario.attacker
  const stats = { ...own.stats }
  const active = (name: string) => before(time, counters[name] ?? 0)
  if (active('vayneRUntil')) stats.attackDamage += numeric(counters.vayneRAD)
  if (active('eyeUntil')) stats.attackDamage += numeric(counters.eyeAD)
  if (championId === 54 && ranks.W) {
    const shield = action.conditions?.graniteShield ?? initial.conditions.graniteShield
    if (typeof shield !== 'boolean') {
      if (action.key === 'W' || action.key === 'E' || active('clapUntil')) refuse('variant')
    }
    else {
      const read = (key: string) => valueAt(numbers, 'Obduracy', key, ranks.W)
      stats.armor *= 1 + read('BonusArmorPassive') * (shield ? read('BonusArmorPassiveMultiplier') : 1)
    }
  }
  let speed = 0
  if (active('focusUntil')) speed += valueAt(numbers, 'AsheQ', 'BonusAS', ranks.Q) / 100
  if (active('forceUntil')) speed += numeric(counters.force) * valueAt(numbers, 'EzrealPassive', 'AttackSpeedPerStack', 1)
  if (active('strutUntil')) speed += valueAt(numbers, 'MissFortuneViciousStrikes', 'ActiveAS', ranks.W)
  if (active('rapidUntil')) speed += valueAt(numbers, 'TristanaQ', 'AttackSpeedMod', ranks.Q)
  if (speed) stats.attackSpeed += positive(championStat(numbers, 'attackspeedratio'), 'stats') * speed
  return built(input, stats, { phase, key: action.key, time, step, counters, conditions })
}
