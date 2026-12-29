import type { Prepared } from './prepare'
import type { CombatStats, ComboStep, Conditions, Moment, SlotHaste } from './types'
import { championStat } from './champion-stats'
import { roles } from './champions/activation'
import { swordCrit } from './champions/batch03-fighters-swords'
import { jhinPassive } from './champions/batch04-marksmen-jhin'
import { convertsHealth } from './champions/starting'
import { before } from './clock'
import { numeric, positive, refuse } from './errors'
import { valueAt } from './formula'
import { swords } from './stats'

export interface ActionStats {
  stats: CombatStats
  /** The attack speed cap does not hold now. */
  uncapped: boolean
  slotHaste: SlotHaste
}

/** Items and runes come after the champion. Measuring a pause must not change any state. */
function momentary(input: Prepared, stats: CombatStats, moment: Omit<Moment, 'attacker'>): ActionStats {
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
  if (attackSpeedRatio) {
    stats.attackSpeed += positive(championStat(input.numbers, 'attackspeedratio'), 'stats') * numeric(attackSpeedRatio, 'stats')
  }
  return { stats, uncapped, slotHaste }
}

/** What a champion does to the whole of a stat, gains of the fight included, so it comes last. */
function built(input: Prepared, stats: CombatStats, moment: Omit<Moment, 'attacker'>): ActionStats {
  const result = momentary(input, stats, moment)
  const { attacker } = input.scenario
  const { time, counters } = moment
  const sword = swords[attacker.championId]
  if (sword) swordCrit(stats, input.numbers, sword)
  stats.critChance = Math.min(1, stats.critChance)
  if (attacker.championId === 202) jhinPassive(stats, attacker, input.numbers, input.base)
  if (before(time, counters.kitAttackUntil ?? 0)) stats.attackDamage *= 1 + numeric(counters.kitAttackRatio)
  return result
}

/** 222. The rocket launcher takes a tenth of all bonus attack speed. A value at the cap hides how much there was. */
function launcher(input: Prepared, stats: CombatStats) {
  const rank = input.scenario.attacker.ranks.Q
  if (!rank || stats.attackSpeed >= 3) return
  const bonus = stats.attackSpeed - championStat(input.numbers, 'attackspeed')
  stats.attackSpeed -= bonus * valueAt(input.numbers, 'JinxQ', 'RocketASPDPenalty', rank)
}

/** Snapshot only at cast time. A delayed hit retains its original scaling. */
export function actionStats(
  input: Prepared, counters: Record<string, number>, time: number, action: ComboStep,
  step: number, conditions: Conditions, phase: Moment['phase'] = 'action',
) {
  const { own, scenario, numbers, initial } = input
  const { championId, items, runes, ranks } = scenario.attacker
  const stats = { ...own.stats }
  const active = (name: string) => before(time, counters[name] ?? 0)
  if (active('vayneRUntil')) stats.attackDamage += numeric(counters.vayneRAD)
  if (active('eyeUntil')) stats.attackDamage += numeric(counters.eyeAD)
  if (active('kitADUntil')) stats.attackDamage += numeric(counters.kitAD)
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
  if (active('kitHealthUntil')) {
    if (convertsHealth({ items, runes })) refuse('effect')
    stats.health += numeric(counters.kitHealth)
  }
  const attack = roles[championId + action.key] === 'attack'
  const rocket = championId === 222 && attack
  // Only the first rocket after the minigun keeps the speed of its stacks (Template:Data_Jinx/Switcheroo!).
  let speed = active('kitSpeedUntil') && !(rocket && counters.rocketed) ? numeric(counters.kitSpeed) : 0
  // 5: a share of the bonus attack speed that is not temporary, which is what `own` holds.
  if (speed && counters.kitSpeedShare) {
    const bonus = own.stats.attackSpeed - championStat(numbers, 'attackspeed')
    speed += numeric(counters.kitSpeedShare) * bonus / positive(championStat(numbers, 'attackspeedratio'), 'stats')
  }
  if (active('focusUntil')) speed += valueAt(numbers, 'AsheQ', 'BonusAS', ranks.Q) / 100
  if (active('forceUntil')) speed += numeric(counters.force) * valueAt(numbers, 'EzrealPassive', 'AttackSpeedPerStack', 1)
  if (active('strutUntil')) speed += valueAt(numbers, 'MissFortuneViciousStrikes', 'ActiveAS', ranks.W)
  if (active('rapidUntil')) speed += valueAt(numbers, 'TristanaQ', 'AttackSpeedMod', ranks.Q)
  if (speed) stats.attackSpeed += positive(championStat(numbers, 'attackspeedratio'), 'stats') * speed
  const result = built(input, stats, { phase, key: attack ? 'AA' : action.key, time, step, counters, conditions })
  if (rocket) launcher(input, stats)
  if (active('kitUncappedUntil')) result.uncapped = true
  if (phase === 'interval' && championId === 126 && active('chargedUntil') && !result.uncapped)
    stats.attackSpeed = Math.min(3, stats.attackSpeed)
  return result
}
