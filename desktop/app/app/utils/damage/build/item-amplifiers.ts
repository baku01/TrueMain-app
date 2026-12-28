import type { BuildContext, DamageHit, DamageItem, DamageSplit, EffectContext } from '../types'
import { after, before } from '../clock'
import { numeric, refuse } from '../errors'
import { amplifiable, amplify } from './amplification'
import { stacks } from './runes'
import { wholeSeconds } from './seconds'

// Rift values from items.cdtb.bin.json, Items/3036, 2523, 3147, 6653, 2508.
// https://wiki.leagueoflegends.com/en-us/Lord_Dominik%27s_Regards
// The target hook has its original HP, even on a dummy. Both hooks share
// counters for exactly one line. Defer the additive sum until this hook.
export function giantSlayer(owner: BuildContext, cast: EffectContext, hits: readonly DamageHit[], scale: DamageSplit) {
  const { counters, target } = cast
  if (counters.giantBonus == null) return
  const health = Math.max(0, target.health - owner.base.health)
  const bonus = counters.giantBonus + 0.15 * Math.min(1, health / 1500)
  amplify(scale, hits, bonus, counters.giantCritical, counters.giantRange)
}

// https://wiki.leagueoflegends.com/en-us/Hexoptics_C44 (edge to edge).
function magnification(cast: EffectContext, hits: readonly DamageHit[]) {
  if (!hits.some(h => h.attack)) return 0
  const distance = numeric(cast.conditions.distance, 'form')
  if (distance < 0) refuse('form')
  if (hits.some(h => h.attack && h.delay)) refuse('timing')
  return 0.1 * Math.min(1, distance / 500)
}

// One burn on one target. A second application refreshes the original
// duration, which the cast hook cannot do to already queued impacts.
export function burn(id: number, cast: EffectContext, original: readonly DamageHit[], added: DamageHit[]) {
  const { time, counters, target } = cast
  const expiry = 'burn' + id
  if (original.filter(h => !h.attack && h.amount > 0).length !== 1
    || original.some(h => h.delay) || before(time, counters[expiry] ?? 0)) refuse('timing')
  counters[expiry] = after(time, 3)
  const amount = id === 6653 ? 0.01 * target.health : 2.5
  for (let tick = 1; tick <= 6; tick++)
    added.push({ source: String(id), type: 'magic', amount, delay: tick * 0.5 })
}

// Haunting Guise and Liandry's Torment. Each full second adds 2%.
// https://wiki.leagueoflegends.com/en-us/Liandry%27s_Torment
function suffering(item: DamageItem, cast: EffectContext, hits: DamageHit[], other: number, giant: boolean) {
  const { time, counters } = cast
  if (!hits.some(h => h.amount > 0)) return 0
  const initial = stacks(item.stacks ?? 0, 3)
  let start = counters.sufferingStart ?? (initial ? -initial : time)
  if (!before(time, counters.sufferingEnd ?? 3)) start = time
  counters.sufferingStart = start
  const bonusAt = (at: number) => 0.02 * Math.min(3, wholeSeconds(at, start))
  const now = bonusAt(time)
  let last = time
  for (const hit of hits) {
    if (!hit.delay) continue
    const at = after(time, hit.delay)
    if (amplifiable(hit)) {
      if (hit.source !== '6653' && hit.source !== '2508') refuse('timing')
      // Only adjust the newly created burn. The engine will subsequently
      // multiply every magic hit by the same cast-wide outgoing factor.
      const later = bonusAt(at)
      if (later !== now) {
        if (giant) refuse('effect')
        hit.amount *= (1 + other + later) / (1 + other + now)
      }
    }
    last = Math.max(last, at)
  }
  counters.sufferingEnd = Math.max(counters.sufferingEnd ?? 0, after(last, 3))
  return now
}

export function outgoingItems(items: DamageItem[], cast: EffectContext, hits: DamageHit[], scale: DamageSplit,
  bonus: number, critical: number) {
  const giant = items.some(i => i.id === 3036)
  const range = items.some(i => i.id === 2523) ? magnification(cast, hits) : 0
  const ramp = items.filter(i => i.id === 6653 || i.id === 3147)
  if (ramp.length > 1) refuse('effect')
  const increase = bonus + (ramp[0] ? suffering(ramp[0], cast, hits, bonus, giant) : 0)
  if (!giant) return amplify(scale, hits, increase, critical, range)
  cast.counters.giantBonus = increase
  cast.counters.giantCritical = critical
  cast.counters.giantRange = range
}
