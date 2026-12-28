import type { BuildContext, DamageHit, ImpactOutcome } from '../types'
import { after, before, elapsed } from '../clock'
import { refuse } from '../errors'
import { abilitySource, spellDamage } from './item-impact'

// Damage over time set off by ability damage. Values from items.cdtb.bin.json
// 16.24.1: Items/6653 and 2508, 2503 BurnDamagePerSecondCalc, 3118 Hatefog.

/** Ticks up to `lasts` seconds after this hit, on the cadence of the running burn.
 * `renew` drops the ticks of the earlier application that have not landed. */
function ticks(
  hit: ImpactOutcome, group: string, lasts: number, every: number, source: string, amount: number, periodic?: true,
) {
  const { counters, time } = hit
  const until = counters[group + 'Until']
  if (until == null || before(until, time)) counters[group + 'Phase'] = time
  const phase = counters[group + 'Phase']!
  const end = after(time, lasts)
  counters[group + 'Until'] = end
  const hits: DamageHit[] = []
  for (let k = 1; ; k++) {
    const at = after(phase, k * every)
    if (before(end, at)) return hits
    if (before(time, at))
      hits.push({ source, type: 'magic', amount, delay: elapsed(at, time), renew: { group, delay: 0 }, ...(periodic && { periodic }) })
  }
}

/** Liandry's Torment, Fated Ashes and Blackfire Torch. */
export function burnHits(owner: BuildContext, id: number, hit: ImpactOutcome): DamageHit[] {
  if (!spellDamage(hit)) return []
  if (id === 6653) return ticks(hit, 'burn6653', 3, 0.5, '6653', 0.01 * hit.target.health)
  if (id === 2508) return ticks(hit, 'burn2508', 3, 0.5, '2508', 2.5)
  // Thresh's soul power is not in the snapshot the 4% multiplies.
  if (owner.championId === 412 && hit.conditions.souls) refuse('effect')
  // The 4% of the burning champion is part of the power the burn reads. It adds
  // to Rabadon's percentage. The cast that found nobody burning lacks it.
  const opus = owner.build.items.some(item => item.id === 3089) ? 0.3 : 0
  const has = hit.counters['burning' + hit.step]
  const power = hit.attacker.abilityPower * (has ? 1 : 1 + 0.04 / (1 + opus))
  return ticks(hit, 'burn2503', 3, 0.5, '2503', 10 + 0.01 * power)
}

/** Malignance: ground under the champion hit by the ultimate, 3 s, a tick each
 * 0.25 s. Ultimate damage inside it restarts the 3 s (Malignance page). */
export function hatefog(hit: ImpactOutcome): DamageHit[] {
  if (hit.key !== 'R' || !abilitySource(hit)) return []
  const amount = (60 + 0.05 * hit.attacker.abilityPower) * 0.25
  return ticks(hit, 'hatefog', 3, 0.25, '3118', amount, true)
}
