import type { Prepared } from './prepare'
import { resourceType } from './champion-stats'
import { refuse } from './errors'
import { baseRegen, manaState } from './mana'

/**
 * Mana along one rotation. Undefined for a champion that has none to spend.
 * A build of unknown regeneration is played without any: the result stands
 * while no button lacks mana, and the first one that does refuses.
 */
export function manaPurse(input: Prepared, note: (code: string) => void) {
  const { scenario: { attacker }, own: { effects }, numbers } = input
  if (resourceType(numbers) !== 0) return undefined
  const { available: start, maximum } = manaState(input)
  const extra = effects.manaRegen ?? (attacker.items.length || attacker.runes.length ? undefined : { flat: 0, percent: 0 })
  const rate = extra && baseRegen(numbers, attacker.level) * (1 + extra.percent) + extra.flat
  let held = start
  let spent = 0
  // The amount given is the one at 0 s, so the first cast time adds nothing.
  let last = 0
  function flow(now: number) {
    if (now <= last) return
    if (rate && held < maximum) {
      held = Math.min(maximum, held + rate * (now - last))
      note('steadyMana')
    }
    last = now
  }
  return {
    /** When this cost can be paid. */
    ready(cost: number, now: number) {
      flow(now)
      // The balance is a sum of products, so a wait may end a rounding error short.
      if (cost - held <= 1e-9 * maximum) return now
      if (rate == null) refuse('manaRegen')
      if (cost > maximum || rate <= 0) return Infinity
      note('outOfMana')
      return now + (cost - held) / rate
    },
    spend(cost: number, now: number) {
      flow(now)
      if (rate == null) note('regenUnknown')
      held = Math.max(0, held - cost)
      spent += cost
    },
    close(now: number) {
      flow(now)
      return { start, spent, end: held }
    },
  }
}
