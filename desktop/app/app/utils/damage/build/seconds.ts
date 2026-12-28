import { after, before, elapsed } from '../clock'

/** Completed seconds since start. A boundary reached only up to the clock's
 * arithmetic noise counts, which flooring the difference would lose. */
export function wholeSeconds(time: number, start: number) {
  const seconds = Math.floor(elapsed(time, start))
  return before(time, after(start, seconds + 1)) ? seconds : seconds + 1
}
