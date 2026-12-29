import type { Prepared } from './prepare'
import type { Conditions, ControlEffect, ControlKind, ControlRequest, DamageBuild, DamageEvent, EffectContext } from './types'
import { itemTenacity } from './build/item-tenacity'
import { runeTenacity } from './build/runes'
import { after, before } from './clock'
import { numeric, refuse } from './errors'
import { optionalValue } from './formula'

// https://wiki.leagueoflegends.com/en-us/Tenacity: none of these is shortened,
// and nothing is shortened below 0.3 s. The length is fixed on application.
const fixed = new Set<ControlKind>(['airborne', 'suppress', 'drowsy', 'nearsight', 'stasis'])
const floor = 0.3
const locks = new Set<ControlKind>(['root', 'stun', 'charm', 'fear', 'taunt', 'sleep', 'airborne', 'suppress', 'stasis'])

/** Items and the rune shard share a group, which stacks multiplicatively. The target uses no actives. */
export function tenacity({ items = [], runes = [] }: Partial<DamageBuild>) {
  return 1 - (1 - itemTenacity(items)) * (1 - runeTenacity(runes))
}

/** The only place that decides when a slow or disable ends. */
export function controlEnd(kind: ControlKind, start: number, seconds: number, resisted: number) {
  if (numeric(seconds, 'timing') <= 0) refuse('timing')
  return after(start, fixed.has(kind) || !resisted ? seconds : Math.min(seconds, Math.max(floor, seconds * (1 - resisted))))
}

const kinds: readonly ControlKind[] = [...fixed, ...locks].filter((kind, i, all) => all.indexOf(kind) === i)
  .concat('slow', 'polymorph', 'silence', 'disarm', 'ground', 'blind', 'cripple', 'berserk')
const slot = (kind: ControlKind) => 'cc:' + kind

/** Called once the impact that carries it has landed. */
export function startControl(counters: Record<string, number>, { kind, end }: ControlEffect) {
  const timer = kind === 'slow' || kind === 'drowsy' ? 'slowEnd' : locks.has(kind) ? 'lockEnd' : undefined
  for (const name of timer ? [slot(kind), timer] : [slot(kind)]) counters[name] = Math.max(counters[name] ?? 0, end)
}

/** https://wiki.leagueoflegends.com/en-us/Sleep: damage above 10 ends it unless it is
 * periodic or indirect. Undefined: this hit cannot be classified. */
export function wake(counters: Record<string, number>, time: number, damage: number, wakes?: boolean) {
  if (wakes === false || damage <= 10 || !before(time, counters[slot('sleep')] ?? 0)) return
  counters[slot('sleep')] = time
  counters.lockEnd = Math.max(time, ...[...locks].map(kind => counters[slot(kind)] ?? 0))
  if (!wakes) counters.otherControl = 1
}

export function requested(input: Prepared, { kind, seconds }: ControlRequest, start: number): ControlEffect {
  return { kind, start, end: controlEnd(kind, start, seconds, input.tenacity) }
}

/** 16.24 first-contact effects. Each starts AFTER its triggering hit. */
const effects: Record<string, [ControlEffect['kind'], string, string]> = {
  '60E:human': ['stun', 'EliseHumanE', 'BaseStunDuration'],
  '126Q:hammer': ['slow', 'JayceToTheSkies', 'SlowDuration'],
  '126E:hammer': ['airborne', 'JayceThunderingBlow', 'KnockbackDuration'],
  '150Q:mini': ['slow', 'GnarQ', 'SlowDuration'],
  '150Q:mega': ['slow', 'GnarBigQ', 'SlowDuration'],
  '150W:mega': ['stun', 'GnarW', 'MegaStunDuration'],
  '150E:mini': ['slow', 'GnarE', 'SlowDuration'],
  '150E:mega': ['slow', 'GnarE', 'SlowDuration'],
  '150R:mega': ['slow', 'GnarR', 'RCCDuration'],
  '99Q': ['root', 'LuxLightBinding', 'RootDuration'],
  '99E': ['slow', 'LuxLightStrikeKugel', 'SlowLingerDuration'],
  '25Q': ['root', 'MorganaQ', 'RootDuration'],
  '103E': ['charm', 'AhriE', 'CharmDuration'],
  '89Q': ['stun', 'LeonaShieldOfDaybreak', 'StunDuration'],
  '113E': ['stun', 'SejuaniE', 'CCDuration'],
  '51E': ['slow', 'CaitlynE', 'SlowDuration'],
  '54Q': ['slow', 'SeismicShard', 'SlowDuration'],
  '17Q': ['blind', 'TeemoQ', 'BlindDuration'],
  '86Q': ['silence', 'GarenQ', 'SilenceDuration'],
  '24E': ['stun', 'JaxE', 'StunDuration'],
  '34Q': ['stun', 'FlashFrost', 'StunDuration'],
  '39E': ['stun', 'IreliaE', 'StunDuration'],
  '90Q': ['silence', 'MalzaharQ', 'SilenceDuration'],
  '254Q': ['airborne', 'ViQ', 'KnockbackDuration'],
  '254R': ['airborne', 'ViR', 'RStunDuration'],
  '875E': ['slow', 'SettE', 'SlowDuration'],
  '14E': ['slow', 'SionE', 'SlowDuration'],
  '106E': ['slow', 'VolibearE', 'SlowDuration'],
  '106R': ['slow', 'VolibearR', 'SlowDuration'],
  '516Q': ['slow', 'OrnnQ', 'SlowDuration'],
  '5E': ['slow', 'XinZhaoE', 'SlowDuration'],
  '19R': ['suppress', 'WarwickR', 'RDuration'],
  '80W': ['stun', 'PantheonW', 'StunDuration'],
  '80R': ['slow', 'PantheonR', 'SpearSlowDuration'],
  '92W': ['stun', 'RivenMartyr', 'StunDuration'],
  '119E': ['airborne', 'DravenDoubleShot', 'KnockbackDuration'],
  '164E': ['stun', 'CamilleE', 'KnockupDuration'],
  '202R': ['slow', 'JhinR', 'SlowDuration'],
  '266W': ['slow', 'AatroxW', 'WSlowDuration'],
  '429E': ['slow', 'KalistaExpungeWrapper', 'SlowDuration'],
  '234R': ['slow', 'ViegoR', 'SlowDuration'],
  '887R': ['slow', 'GwenR', 'DebuffDuration'],
  '3E': ['airborne', 'GalioE', 'KnockupDuration'],
  '3R': ['airborne', 'GalioR', 'StunDurationOuter'],
  '50E': ['root', 'SwainE', 'RootDuration'],
  '79Q': ['slow', 'GragasQ', 'SlowDuration'],
  '79E': ['airborne', 'GragasE', 'StunDuration'],
  '127Q': ['slow', 'LissandraQ', 'Effect2Amount'],
  '127W': ['root', 'LissandraW', 'SnareDuration'],
  '127R': ['stun', 'LissandraR', 'EnemyCastDuration'],
  '143E': ['root', 'ZyraE', 'RootDuration'],
  '893E': ['slow', 'AuroraE', 'SlowDuration'],
}

// The other buttons of the kits above that neither slow nor immobilize
// (16.24 client descriptions). Any button in neither list is unknown.
const harmless = new Set([
  '60Q:human', '60W:human', '60Q:spider', '60W:spider', '60E:spider',
  '76Q:human', '76W:human', '76E:human', '76Q:cougar', '76W:cougar', '76E:cougar',
  '126W:hammer', '126Q:cannon', '126W:cannon', '126E:cannon',
  '99W', '99R', '25W', '25E', '103Q', '103W', '103R', '89W', '51Q', '51R', '54W', '54E',
  '86W', '86E', '86R',
  '8Q', '8R', '24Q', '24W', '24R', '34E', '39Q', '39W', '58Q', '58E', '58R', '64Q', '64W', '69E', '90W', '90E',
  '14W', '82Q', '82W', '106W', '157W', '157E', '254W', '254E', '777W', '777E', '875Q', '875W',
  '19Q', '19W', '29Q', '29E', '29R', '59E', '80Q', '80E', '92E', '92R', '96Q', '96W', '96R', '114Q', '114R',
  '119Q', '119W', '119R', '145Q', '145W', '145E', '145R', '164Q', '164R', '202Q', '266E', '266R',
  '360Q', '360W', '360E', '360R', '429Q', '429W', '498Q', '498W', '498R',
  '2W', '2E', '2R', '11Q', '11W', '11E', '11R', '23Q', '23E', '23R', '48W', '48R', '56Q', '56W', '120Q', '120W',
  '234Q', '234E', '887Q', '887W', '887E',
  '3Q', '7Q', '7W', '50Q', '50R', '79W', '127E', '143Q', '143W', '893Q', '893W',
])
const reviewed = new Set([99, 25, 103, 89, 113, 51, 54, 86, 24, 254, 60, 76, 126, 150])
/** Whether any control of a known length has started in this line. */
const dated = (counters: Readonly<Record<string, number>>) => Object.keys(counters).some(key => key.startsWith('cc:'))

// 16.24.1 item.json, items whose own effect slows the target.
const slowing = new Set([1101, 1107, 3050, 3116, 3143, 3146, 3153, 3869, 6631, 6662, 6694])

function controlButton(input: Prepared, { key, conditions }: EffectContext) {
  const button = input.scenario.attacker.championId + key
  return input.snapshots ? button + ':' + conditions.form : button
}

export function controlOnHit(input: Prepared, context: EffectContext, event?: DamageEvent) {
  const { key, conditions, counters } = context
  if (conditions.ccImmune || (key !== 'Q' && key !== 'W' && key !== 'E' && key !== 'R')) return
  const { ranks } = input.scenario.attacker
  const button = controlButton(input, context)
  const effect = effects[button]
  if (!effect) return
  const [usual, script, name] = effect
  const kind = button === '150R:mega' && conditions.wall === true ? 'stun' : usual
  const duration = optionalValue(input.numbers, script, name, ranks[key])
  if (!duration || duration < 0) {
    counters.otherControl = 1
    return
  }
  const start = event?.time ?? context.time
  const control = { kind, start, end: controlEnd(kind, start, duration, input.tenacity) }
  if (event) event.control = control
  else startControl(counters, control)
}

/** Absence is only a fact for a reviewed kit with every earlier source timed.
 * Everything else stays undefined, and effects that read it must refuse.
 */
export function beforeCast(input: Prepared, context: EffectContext, first?: DamageEvent['type']) {
  const { counters, conditions, key, time } = context
  const { championId, items, runes } = input.scenario.attacker
  const timed = input.own.effects.timedControls
  if (conditions.ccImmune === true) {
    conditions.impaired = false
    context.immobilized = false
    return
  }
  const button = controlButton(input, context)
  const known = !!effects[button]
  const locked = before(time, counters.lockEnd ?? 0)
  if (locked) context.immobilized = true
  if (locked || before(time, counters.slowEnd ?? 0)) {
    conditions.impaired = true
  }
  else if (first && reviewed.has(championId) && !counters.otherControl && !input.initial.marked
    && (known || (key === 'AA' && dated(counters)))
    && !runes.some(r => r.id === 8126 && r.active)) {
    conditions.impaired ??= false
    context.immobilized = false
  }
  const skill = key === 'Q' || key === 'W' || key === 'E' || key === 'R'
  if ((skill && !known && !harmless.has(button)) || items.some(item => slowing.has(item.id) && !timed?.includes(item.id)))
    counters.otherControl = 1
}

/** Slows and disables at an instant. Undefined when a source without a known duration may be active. */
export function controlled(input: Prepared, counters: Readonly<Record<string, number>>, conditions: Conditions, time: number, immediate: boolean) {
  const controls = kinds.filter(kind => before(time, counters[slot(kind)] ?? 0))
  if (conditions.ccImmune) return { slowed: false, immobilized: false, impaired: false, controls, controlsKnown: true }
  const { championId, runes } = input.scenario.attacker
  const free = reviewed.has(championId) && !counters.otherControl
    && (conditions.impaired === false || (dated(counters) && !input.initial.marked && !runes.some(r => r.id === 8126 && r.active)))
  const state = (timer: string) => before(time, counters[timer] ?? 0) || (free ? false : undefined)
  const slowed = state('slowEnd')
  const immobilized = state('lockEnd')
  const stated = immediate && typeof conditions.impaired === 'boolean' ? conditions.impaired : undefined
  return {
    slowed, immobilized, controls, controlsKnown: free,
    impaired: slowed || immobilized || (stated ?? (free ? false : undefined)),
  }
}
