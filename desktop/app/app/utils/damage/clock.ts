import { refuse } from './errors'

/** Seconds are never quantized. Four relative epsilons cover arithmetic noise
 * at a boundary, not a fixed interval in which distinct actions are merged. */
export function compareTime(a: number, b: number) {
  if (a === b) return 0
  if (Number.isNaN(a) || Number.isNaN(b)) refuse('timing')
  if (Number.isFinite(a) && Number.isFinite(b)
    && Math.abs(a - b) <= 4 * Number.EPSILON * Math.max(Math.abs(a), Math.abs(b))) return 0
  return a < b ? -1 : 1
}

export function before(a: number, b: number) {
  return compareTime(a, b) < 0
}

// Unit conversion only. Never use this as a scheduler or comparison key.
export function ticks(seconds: number) {
  const value = seconds * 1_000_000
  if (!Number.isFinite(value)) refuse('timing')
  return value
}

/** Sum the input decimals from the origin. Convert to a JS number once,
 * even for a long prefix of external delays in different decimal scales. */
export function instant(offsets: readonly number[]) {
  let units = BigInt(0)
  let power = 0
  for (const value of offsets) {
    if (!Number.isFinite(value)) refuse('timing')
    if (!value) continue
    const [mantissa, exponent] = String(value).split('e')
    const [whole, fraction = ''] = mantissa!.split('.')
    const e = Number(exponent ?? 0) - fraction.length
    const common = Math.min(power, e)
    units = units * BigInt(10) ** BigInt(power - common) + BigInt(whole! + fraction) * BigInt(10) ** BigInt(e - common)
    power = common
  }
  const result = Number(`${units}e${power}`)
  if (!Number.isFinite(result)) refuse('timing')
  return result
}

export function after(time: number, delay: number): number {
  if (!Number.isFinite(time) || !Number.isFinite(delay)) refuse('timing')
  if (!time || !delay || (Number.isSafeInteger(time) && Number.isSafeInteger(delay))) return time + delay
  return instant([time, delay])
}

export function elapsed(time: number, start: number): number {
  return after(time, -start)
}
