import type { Prepared } from './prepare'
import type { ControlEffect, DamageEvent, EffectContext } from './types'
import { after, before } from './clock'
import { optionalValue } from './formula'

/** 16.24 first-contact effects. Each starts AFTER its triggering hit. */
const effects: Record<string, [ControlEffect['kind'], string, string]> = {
  '99Q': ['root', 'LuxLightBinding', 'RootDuration'],
  '99E': ['slow', 'LuxLightStrikeKugel', 'SlowLingerDuration'],
  '25Q': ['root', 'MorganaQ', 'RootDuration'],
  '103E': ['charm', 'AhriE', 'CharmDuration'],
  '89Q': ['stun', 'LeonaShieldOfDaybreak', 'StunDuration'],
  '113E': ['stun', 'SejuaniE', 'CCDuration'],
  '51E': ['slow', 'CaitlynE', 'SlowDuration'],
  '54Q': ['slow', 'SeismicShard', 'SlowDuration'],
}

// The other buttons of the kits above that neither slow nor immobilize
// (16.24 client descriptions). Any button in neither list is unknown.
const harmless = new Set([
  '99W', '99R', '25W', '25E', '103Q', '103W', '103R', '89W', '51Q', '51R', '54W', '54E',
])
const reviewed = new Set([99, 25, 103, 89, 113, 51, 54])
// Basic attacks that control: Ashe Frost Shot, Nautilus and Braum passives.
const controllingAttacks = new Set(['22AA', '111AA', '201AA'])

// 16.24.1 item.json, items whose own effect slows the target.
const slowing = new Set([1101, 1107, 3050, 3116, 3143, 3146, 3153, 3869, 6631, 6662, 6694])

export function controlOnHit(input: Prepared, context: EffectContext, event: DamageEvent) {
  const { key, conditions, counters } = context
  if (conditions.ccImmune || (key !== 'Q' && key !== 'W' && key !== 'E' && key !== 'R')) return
  const { championId, ranks } = input.scenario.attacker
  const effect = effects[championId + key]
  if (!effect) return
  const [kind, script, name] = effect
  const duration = optionalValue(input.numbers, script, name, ranks[key])
  if (!duration || duration < 0) {
    counters.otherControl = 1
    counters.abilityControl = 1
    return
  }
  event.control = { kind, start: event.time, end: after(event.time, duration) }
}

/** Absence is only a fact for a reviewed kit with every earlier source timed.
 * Everything else stays undefined, and effects that read it must refuse.
 */
export function beforeCast(input: Prepared, context: EffectContext, first?: DamageEvent['type']) {
  const { counters, conditions, key, time } = context
  const { championId, items, runes } = input.scenario.attacker
  if (conditions.ccImmune === true) {
    conditions.impaired = false
    context.immobilized = false
    return
  }
  const button = championId + key
  const known = !!effects[button]
  // Damage does not see the control of its own cast, only an earlier one.
  counters.earlierControl = counters.abilityControl ?? 0
  const locked = before(time, counters.lockEnd ?? 0)
  if (locked) context.immobilized = true
  if (locked || before(time, counters.slowEnd ?? 0)) {
    conditions.impaired = true
  }
  else if (first && reviewed.has(championId) && !counters.otherControl && !input.initial.marked
    && (known || (key === 'AA' && (counters.slowEnd != null || counters.lockEnd != null)))
    && !runes.some(r => r.id === 8126 && r.active)) {
    conditions.impaired ??= false
    context.immobilized = false
  }
  const skill = key === 'Q' || key === 'W' || key === 'E' || key === 'R'
  const untimed = (skill && !known && !harmless.has(button)) || controllingAttacks.has(button)
  if (untimed) counters.abilityControl = 1
  if (untimed || items.some(item => slowing.has(item.id))) counters.otherControl = 1
}
