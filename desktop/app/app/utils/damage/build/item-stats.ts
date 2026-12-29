import type { ActionKey, BuildContext, DamageItem, EffectContext, Moment, SlotHaste, StatChange } from '../types'
import { after, before } from '../clock'
import { refuse } from '../errors'
import { lethality } from './item-impact'
import { stacks } from './runes'
import { cooldown } from './spells'

// Stats that move during a line. Read by `itemStatsAt`, written once per cast by
// `itemStacksOnCast`. Values from items.cdtb.bin.json 16.24.1, by id.

/** `abilityPowerPercent` adds to the other percentages of ability power, on the flat total. */
export type ItemStatChange = StatChange & { abilityPowerPercent?: number }

const owned = (owner: BuildContext, id: number) => owner.build.items.find(item => item.id === id)

function melee(conditions: EffectContext['conditions']) {
  if (typeof conditions.melee !== 'boolean') refuse('form')
  return conditions.melee
}

// Guinsoo's Rageblade, BuffDuration and MaxStacks.
export function seethe(item: DamageItem, counters: Record<string, number>, time: number) {
  const until = counters.seetheUntil
  if (until != null) return before(time, until) ? counters.seethe! : 0
  const initial = stacks(item.stacks ?? 0, 4)
  return before(time, 4) ? initial : 0
}

export function itemStatsAt(owner: BuildContext, moment: Moment): ItemStatChange | undefined {
  if (owner.side !== 'attacker') return
  const { counters, time, conditions } = moment
  const change: ItemStatChange = {}
  let speed = 0
  const rage = owned(owner, 3124)
  if (rage) speed += 0.08 * seethe(rage, counters, time) // AttackSpeedPerStack
  const yunTal = owned(owner, 3032)
  if (yunTal) {
    // Stacks are the crit chance points already earned, up to CritMax. They are
    // permanent, so an unstated count is unknown, never zero.
    const points = counters.yunCrit ?? stacks(yunTal.stacks, 25)
    if (points) change.bonus = { critChance: points / 100 }
    if (before(time, counters.flurryUntil ?? 0)) speed += 0.3 // ASMod
  }
  if (owned(owner, 3073) && before(time, counters.overdriveUntil ?? 0)) // Hexplate, BonusAS
    speed += melee(conditions) ? 0.5 : 0.25
  if (owned(owner, 6699) && before(time, counters.lethalUntil ?? 0)) // Voltaic Cyclosword
    change.bonus = { ...change.bonus, armorPen: lethality(conditions) }
  if (owned(owner, 2503) && before(time, counters.burn2503Until ?? 0))
    change.abilityPowerPercent = 0.04 // APPerStack, one champion
  if (speed) change.attackSpeedRatio = speed
  return Object.keys(change).length ? change : undefined
}

// Flurry: Cooldown 30 s, less AACDR 1 s per attack or CritCDR 2 s per critical.
// Whether an attack crits, and whether the attack that starts Flurry already
// shortens it, are unknown: refused between the two readings.
function flurry(cast: EffectContext) {
  const { counters, time, attacker } = cast
  if (counters.flurryAt != null) {
    const n = counters.flurryHits ?? 0
    const soonest = after(counters.flurryAt, 30 - (attacker.critChance > 0 ? 2 : 1) * (n + 1))
    counters.flurryHits = n + 1
    if (before(time, soonest)) return
    if (before(time, after(counters.flurryAt, 30 - n))) refuse('timing')
  }
  counters.flurryAt = time
  counters.flurryHits = 0
  counters.flurryUntil = after(time, 6) // ASDuration
}

// Buttons on-attack as a basic attack is: these Qs (wiki, Attack effects) and
// Frenzied Maul (wiki, its own page).
const onAttack: Partial<Record<ActionKey, number[]>> = { Q: [19, 21, 81, 157, 777], W: [106] }
// Buttons that are themselves an empowered attack, which Guinsoo's_Rageblade#Notes counts as attacks.
// No source says whether Yun Tal or Navori count them.
const empowered: Record<number, ActionKey> = {
  48: 'Q', 53: 'E', 54: 'W', 67: 'Q', 75: 'Q', 76: 'Q', 86: 'Q', 89: 'Q', 106: 'Q', 119: 'Q', 120: 'E',
  122: 'W', 164: 'Q', 222: 'Q', 254: 'E',
}
type Press = Pick<EffectContext, 'key' | 'counters' | 'step' | 'conditions'>

function empoweredSwing(id: number, { key, counters, step, conditions }: Press) {
  if (empowered[id] !== key) return false
  if (id === 76) return conditions.form === 'cougar'
  // Trundle Q and Hecarim E only arm the attack in a combo. The kit marks the isolated attack.
  return (id !== 48 && id !== 120) || counters.kitSwing === step + 1
}

// Attacks nobody says how to count: Twisted Fate's card, the strikes of Warwick's R and
// those of Renekton's W.
const uncounted: Record<number, ActionKey> = { 4: 'W', 19: 'R', 58: 'W' }

export function swings(owner: BuildContext, cast: Press) {
  const id = owner.championId ?? 0
  return cast.key === 'AA' || empoweredSwing(id, cast) || !!onAttack[cast.key]?.includes(id)
}

export function uncountedSwing(owner: BuildContext, cast: Pick<EffectContext, 'key'>) {
  return uncounted[owner.championId ?? 0] === cast.key
}

/** Once per cast, before its impacts land. Returns Navori's cooldown refund. */
export function itemStacksOnCast(owner: BuildContext, cast: EffectContext, haste: number) {
  if (owner.side !== 'attacker') return
  const { counters, time, step, key } = cast
  // What the cast's snapshot already counted, for the burn it may start.
  if (owned(owner, 2503)) counters['burning' + step] = before(time, counters.burn2503Until ?? 0) ? 1 : 0
  if (owned(owner, 6699)) counters['lethal' + step] = before(time, counters.lethalUntil ?? 0) ? 1 : 0
  if (key === 'R' && owned(owner, 3073) && !before(time, counters.overdriveReady ?? 0)) {
    counters.overdriveUntil = after(time, 8) // HasteDuration
    counters.overdriveReady = after(time, cooldown(30, haste))
  }
  // One hit does not depend on how it counts; whatever follows it would.
  if (counters.uncounted) refuse('effect')
  const unread = uncountedSwing(owner, cast)
  // Jinx's rocket is her basic attack, so Yun Tal and Navori count it.
  const unsure = unread || (owner.championId !== 222 && empoweredSwing(owner.championId ?? 0, cast))
  if (unsure && (owned(owner, 3032) || owned(owner, 6675) || (unread && owned(owner, 3124)))) {
    counters.uncounted = 1
    return
  }
  if (!swings(owner, cast)) return
  const rage = owned(owner, 3124)
  if (rage) {
    counters.seethe = Math.min(4, seethe(rage, counters, time) + 1)
    counters.seetheUntil = after(time, 4)
  }
  const yunTal = owned(owner, 3032)
  if (yunTal) {
    const points = counters.yunCrit ?? stacks(yunTal.stacks, 25)
    // CritPerStackMelee, times StackRangedMultiplier at range.
    counters.yunCrit = Math.min(25, points + (melee(cast.conditions) ? 0.4 : 0.2))
    flurry(cast)
  }
  // Navori Flickerblade, CDRAmount of what is left on the basic abilities.
  if (owned(owner, 6675)) return { keys: ['Q' as const, 'W' as const, 'E' as const], remaining: 0.85 }
}

/** Haste of the basic abilities or of the ultimate alone, for the rotation. */
export function itemSlotHaste(owner: BuildContext): SlotHaste | undefined {
  if (owner.side !== 'attacker') return
  const basic = owned(owner, 3161) ? 25 : 0 // Spear of Shojin, AHBase
  // UltimateHaste of Malignance, Hexplate, Fiendhunter Bolts and Zeke's Convergence.
  const ultimate = ([[3118, 20], [3073, 30], [2512, 30], [3050, 15]] as const)
    .reduce((sum, [id, value]) => sum + (owned(owner, id) ? value : 0), 0)
  if (!basic && !ultimate) return
  return { ...(basic && { basic }), ...(ultimate && { ultimate }) }
}
