import type { ActionStats } from './action-stats'
import type { Prepared } from './prepare'
import type { combat } from './timeline'
import type { ComboStep } from './types'
import { actionStats } from './action-stats'
import { after } from './clock'
import { refuse } from './errors'

export function attackSpeed({ stats, uncapped }: ActionStats) {
  if (stats.attackSpeed <= 0 || (stats.attackSpeed > 3 && !uncapped)) refuse('fight')
  return stats.attackSpeed
}

/** Counts attacks from the last change of speed, so an unchanged rhythm never drifts. */
export function beat() {
  let origin = 0
  let count = 0
  let speed = Number.NaN
  let expected = Number.NaN
  return (now: number, current: number) => {
    const changed = current !== speed
    const first = Number.isNaN(speed)
    if (changed || now !== expected) {
      origin = now
      count = 0
      speed = current
    }
    count++
    expected = origin ? after(origin, count / speed) : count / speed
    return { next: expected, changed: changed && !first }
  }
}

/** Each attack lands before its speed, health and stacks are read for the next attack. */
export function attackPace(input: Prepared, line: ReturnType<typeof combat>) {
  const pace = beat()
  const attack: ComboStep = { key: 'AA' }
  return (step: number, now: number) => {
    line.act(attack, step, now, wait => wait ? after(now, wait) : now)
    line.flush(now)
    const speed = attackSpeed(actionStats(
      input, line.counters, now, attack, step, { ...input.initial.conditions }, 'interval',
    ))
    const { next, changed } = pace(now, speed)
    if (changed) line.note('attackInterval')
    return { next, speed }
  }
}
