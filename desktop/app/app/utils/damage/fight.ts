import type { Prepared } from './prepare'
import type { ComboStep, FightResult } from './types'
import { simulate, unavailable } from './timeline'

export function noFight(duration: number, reason: string): FightResult {
  return { ...unavailable('fight', reason), duration, dps: null, timeToKill: null }
}

/** A fixed half-open window. Starting on impact removes server ticks and projectile travel. */
export function fight(input: Prepared): FightResult {
  const { duration = 6, crit } = input.scenario
  const { attackSpeed, critChance } = input.own.stats
  if (!Number.isFinite(duration) || duration <= 0 || duration > 120) return noFight(duration, 'timing')
  if (attackSpeed <= 0 || attackSpeed > 3) return noFight(duration, 'fight')
  const steps: ComboStep[] = Array.from({ length: Math.ceil(duration * attackSpeed) }, () => ({ key: 'AA' }))
  const result = simulate(input, 'fight', steps, duration)
  if (result.total == null) return noFight(duration, result.reason ?? 'fight')
  const random = crit === 'average' && critChance > 0 && critChance < 1 && result.healthLost == null
  const timeToKill = random ? null : result.events.find(event => event.healthAfter === 0)?.time ?? null
  return {
    ...result, duration, timeToKill, dps: result.total / duration,
    assumptions: [...result.assumptions, 'aaFight'],
    reason: random ? 'average' : timeToKill == null ? 'horizon' : null,
  }
}
