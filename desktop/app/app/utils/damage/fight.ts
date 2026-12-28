import type { ActionStats } from './action-stats'
import type { Prepared } from './prepare'
import type { ComboStep, DamageLine, FightResult } from './types'
import { actionStats } from './action-stats'
import { beat } from './beat'
import { after, before } from './clock'
import { refuse } from './errors'
import { attempt, combat, unavailable } from './timeline'

export function noFight(duration: number, reason: string): FightResult {
  return { ...unavailable('fight', reason), duration, dps: null, timeToKill: null }
}

const attack: ComboStep = { key: 'AA' }

export function attackSpeed({ stats, uncapped }: ActionStats) {
  if (stats.attackSpeed <= 0 || (stats.attackSpeed > 3 && !uncapped)) refuse('fight')
  return stats.attackSpeed
}

/** Attacks back to back. The pause is one over the attack speed read right after each attack. */
function attacks(input: Prepared, window: number): DamageLine {
  const line = combat(input, 'fight', window)
  const pace = beat()
  let time = 0
  for (let step = 0; before(time, window); step++) {
    if (step >= 512) refuse('combo')
    const now = time
    line.act(attack, step, now, wait => wait ? after(now, wait) : now)
    line.flush(now)
    const { next, changed } = pace(now, attackSpeed(actionStats(
      input, line.counters, now, attack, step, { ...input.initial.conditions }, 'interval',
    )))
    if (changed) line.note('attackInterval')
    time = next
  }
  return line.finish()
}

/** A fixed half-open window. Starting on impact removes server ticks and projectile travel. */
export function fight(input: Prepared): FightResult {
  const { duration = 6 } = input.scenario
  const { attackSpeed: initial } = input.own.stats
  if (!Number.isFinite(duration) || duration <= 0 || duration > 120) return noFight(duration, 'timing')
  // Sett's right punch follows the left almost at once, and no source times it.
  if (input.scenario.attacker.championId === 875) return noFight(duration, 'rightPunch')
  if (initial <= 0 || initial > 3) return noFight(duration, 'fight')
  const result = attempt('fight', () => attacks(input, duration))
  return measured(result, duration, 'aaFight')
}

/** Damage per second and time to kill of a finished window. */
export function measured(result: DamageLine, duration: number, rule: string): FightResult {
  if (result.total == null) return noFight(duration, result.reason ?? 'fight')
  // Averaged critical strikes leave no single killing hit.
  const random = result.healthLost == null
  // Later damage needs a living target, so the window has no total.
  const cut = result.assumptions.includes('untilKill')
  const timeToKill = random ? null : result.events.find(event => event.healthAfter === 0)?.time ?? null
  return {
    ...result, duration, timeToKill, dps: cut ? null : result.total / duration,
    assumptions: [...result.assumptions, rule],
    reason: random ? 'average' : cut ? 'untilKill' : timeToKill == null ? 'horizon' : null,
  }
}
