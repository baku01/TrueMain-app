import type { Prepared } from './prepare'
import type { ComboStep } from './types'
import { championStat } from './champion-stats'
import { before } from './clock'
import { numeric, positive, refuse } from './errors'
import { valueAt } from './formula'

/** Snapshot only at cast time. A delayed hit retains its original scaling. */
export function actionStats(input: Prepared, counters: Record<string, number>, time: number, action: ComboStep) {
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
  if (active('focusUntil')) {
    const ratio = positive(championStat(numbers, 'attackspeedratio'), 'stats')
    stats.attackSpeed += ratio * valueAt(numbers, 'AsheQ', 'BonusAS', ranks.Q) / 100
  }
  return stats
}
