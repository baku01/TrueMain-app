import { after } from './clock'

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
