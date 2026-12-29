import type { DamageRune, ImpactOutcome } from '../types'
import { after, before } from '../clock'
import { conqueror } from './rune-keystones'
import { missingRune, procSource as proc, ranged, stacks } from './rune-state'

export function conquerorStacks(counters: Record<string, number>, rune: DamageRune, time: number) {
  if (!before(time, counters.conqUntil ?? conqueror.duration)) return 0
  return counters.conq ?? stacks(rune.stacks ?? 0, conqueror.maxStacks)
}

/** What a landed hit gives to Conqueror. */
export function grantConqueror(championId: number | undefined, rune: DamageRune, outcome: ImpactOutcome) {
  const { counters, time, step, source, key, attack } = outcome
  if (source === 'D' || source === 'F') counters.conqIgnite = after(time, conqueror.duration)
  if (proc(source)) return
  const spell = String(championId) + key
  if (spell === '11Q') missingRune(
    'Conqueror stacks of Alpha Strike are not known.',
    'Os acúmulos do Conquistador no Ataque Alfa não são conhecidos.',
  )
  // Infinite_Duress: each of the six hits of Warwick's R is a cast instance. Eternal Hunger riding on them is a proc.
  if (spell === '19R' && source !== 'R') return
  const basic = attack && key === 'AA'
  // One grant per cast, again after 4 s; Judgment and Cyclone grant on every tick, three spells grant one.
  // Shield_Vault: each strike of Pantheon's armed attack is a cast instance as well.
  const each = spell === '86E' || spell === '62R' || spell === '19R' || (spell === '80AA' && attack)
  const last = counters['conq:' + step]
  let count = conquerorStacks(counters, rune, time)
  if (each || last == null || !before(time, after(last, conqueror.sameCastInterval))) {
    const gain = ['67Q', '75Q', '112Q', '901Q'].includes(spell) ? 1 : conqueror.stacksFor(basic, basic && ranged(outcome.conditions))
    count = Math.min(conqueror.maxStacks, count + gain)
    counters['conq:' + step] = time
  }
  counters.conq = count
  counters.conqUntil = after(time, conqueror.duration)
}
