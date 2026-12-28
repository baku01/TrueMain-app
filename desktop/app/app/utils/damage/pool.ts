import type { DamageEvent } from './types'
import { numeric, refuse } from './errors'

function share(value: number) {
  if (numeric(value, 'effect') < 0 || value > 1) refuse('effect')
  return value
}

/** One compensated sum, two cumulative boundaries. Never transfer a rounded
 * remainder from an exhausted shield to a second accumulator. */
export function pool(initialHealth: number, initialShield: number) {
  let health = 0
  let shield = 0
  let lethal = 0
  let total = 0
  let compensation = 0
  let balance = 0
  let absorbed = 0
  function restart(hp: number, guard: number) {
    health = balance = hp
    shield = guard
    lethal = numeric(guard + hp)
    total = compensation = absorbed = 0
  }
  restart(initialHealth, initialShield)
  return {
    get balance() { return balance },
    get shield() { return shield - absorbed },
    /** Keep a share of the shield. */
    keep(fraction: number) {
      if (share(fraction) !== 1 && shield !== absorbed) restart(balance, (shield - absorbed) * fraction)
    },
    kill() {
      restart(0, shield - absorbed)
    },
    consume(event: DamageEvent) {
      const adjusted = event.damage - compensation
      const next = numeric(total + adjusted)
      compensation = (next - total) - adjusted
      total = next
      const reached = (limit: number) => limit - total <= 2 * Number.EPSILON * total
      const blocked = reached(shield) ? shield : Math.min(total, shield)
      const remaining = total <= shield || total - shield <= 2 * Number.EPSILON * total
        ? health
        : reached(lethal) ? 0 : Math.min(balance, lethal - total)
      event.absorbed = blocked - absorbed
      event.healthLost = balance - remaining
      event.healthAfter = remaining
      absorbed = blocked
      balance = remaining
    },
  }
}
