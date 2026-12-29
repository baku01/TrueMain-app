import type { Timing } from './champions/casting'
import type { Prepared } from './prepare'
import type { AbilityKey, ActionKey, BuildCooldowns, DamageAttacker, DamageData, DamageItem, RotationInfo, RotationPlan, RotationRow, SlotHaste } from './types'
import { attackWindup, decimal, resourceType, spellScript } from './champion-stats'
import { policyFor } from './champions/activation'
import { alternate, castings } from './champions/casting'
import { failure, numeric, refuse } from './errors'
import { spellRecord } from './formula'
import { prepare } from './prepare'

export const skills: readonly AbilityKey[] = ['Q', 'W', 'E', 'R']
export const isSkill = (key: ActionKey): key is AbilityKey => skills.includes(key as AbilityKey)
export const rowId = ({ key, itemId }: { key: ActionKey, itemId?: number }) => key + (key === 'item' ? itemId : '')

function timings({ scenario, initial }: Prepared) {
  const id = scenario.attacker.championId
  return initial.counters.form === 1 ? alternate[id]?.buttons : castings[id]
}

export function timingOf(input: Prepared, key: ActionKey): Timing | undefined {
  const button = isSkill(key) ? timings(input)?.[key] : undefined
  return typeof button === 'object' ? button : undefined
}

function list(holder: unknown): unknown[] | undefined {
  const values = (holder as { values?: unknown } | undefined)?.values
  return Array.isArray(values) ? values : undefined
}
function read({ numbers, scenario, initial }: Prepared, key: AbilityKey) {
  const { championId, ranks } = scenario.attacker
  const script = initial.counters.form === 1 ? alternate[championId]?.scripts[key] : undefined
  const rank = championId === 76 && initial.counters.form === 1 ? ranks.R : ranks[key]
  return { spell: spellRecord(numbers, script ?? spellScript(numbers, skills.indexOf(key))), rank }
}

/**
 * Seconds without haste. The file also holds `cooldownTime` and `mana`, which
 * are older and wrong for seven abilities of 16.24. `Cooldown.values` counts
 * from rank 0 and `manaValues.values` from rank 1. Data Dragon agrees with both
 * everywhere, and prints 10 where the file holds no cooldown.
 */
export function baseCooldown(input: Prepared, key: AbilityKey) {
  const { spell, rank } = read(input, key)
  const values = list(spell.Cooldown)
  if (!values && spell.cooldownTime == null) return 10
  return decimal(numeric(values?.[rank], 'data'))
}

export function manaCost(input: Prepared, key: AbilityKey) {
  const { spell, rank } = read(input, key)
  const values = list(spell.manaValues)
  if (!values && spell.mana == null) return 0
  return decimal(numeric(values?.[rank - 1], 'data'))
}

/** `speed`: attacks per second when the cast begins. */
export function castTime(input: Prepared, key: AbilityKey, { cast, channel = 0 }: Timing, speed: () => number) {
  if (cast === 'windup') return attackWindup(input.numbers, speed()) + channel
  const { spell } = read(input, key)
  // Bit 4 marks a cast without a cast time, though some of these have one.
  const flagged = (numeric(spell.flags ?? 0, 'data') & 4) !== 0
  if (cast === 'instant') return flagged ? 0 : refuse('changed')
  if (cast !== 'file') return cast + channel
  if (flagged) refuse('changed')
  return decimal(numeric(spell.mCastTime ?? spell.spellCastTime, 'data')) + channel
}

/** Extra haste of the ultimate or of the basic abilities, permanent and of the moment. */
export function hasteOf(input: Prepared, key: AbilityKey, now: SlotHaste = {}) {
  const { effects } = input.own
  // These two runes are worth nothing without their stacks, so the build leaves the haste out.
  if (!effects.slotHaste && input.scenario.attacker.runes.some(({ id }) => id === 9105 || id === 8106)) refuse('stacks')
  const slot = key === 'R' ? 'ultimate' : 'basic'
  return numeric(effects.slotHaste?.[slot] ?? 0, 'stats') + numeric(now[slot] ?? 0, 'stats')
}

export function hasted(seconds: number, haste: number) {
  if (numeric(haste, 'stats') <= -100) refuse('stats')
  return seconds * 100 / (100 + haste)
}

function known(read: () => number) {
  try {
    return read()
  }
  catch {
    return null
  }
}

function skill(input: Prepared, key: AbilityKey): RotationInfo {
  const { championId, ranks } = input.scenario.attacker
  const info: RotationInfo = { key, casts: 0, cooldown: null, castTime: null, cost: null, reason: null }
  if (!ranks[key] && !(championId === 76 && input.initial.counters.form === 1)) return { ...info, reason: 'unlearned' }
  const timing = timingOf(input, key)
  const button = timings(input)
  if (input.snapshots && button?.[key] === 'idle') return { ...info, reason: 'idle' }
  Object.assign(info, {
    cooldown: known(() => hasted(baseCooldown(input, key), input.own.stats.abilityHaste + hasteOf(input, key))),
    castTime: timing ? known(() => castTime(input, key, timing, () => input.own.stats.attackSpeed)) : null,
    cost: known(() => manaCost(input, key)),
  })
  if (!button) return { ...info, reason: 'rotationKit' }
  if (!timing) return { ...info, reason: button[key] === 'idle' ? 'idle' : 'rotation' }
  try {
    if (!input.kit[key]) refuse('ability')
    hasteOf(input, key)
    baseCooldown(input, key)
    castTime(input, key, timing, () => input.own.stats.attackSpeed)
    if (manaCost(input, key) && resourceType(input.numbers) !== 0) refuse('rotation')
  }
  catch (error) {
    info.reason = failure(error)
  }
  return info
}

function attack(input: Prepared): RotationInfo {
  const info: RotationInfo = { key: 'AA', casts: 0, cooldown: null, castTime: null, cost: null, reason: null }
  if (!castings[input.scenario.attacker.championId]) return { ...info, reason: 'rotationKit' }
  try {
    if (!input.kit.AA) refuse('attack')
    info.castTime = attackWindup(input.numbers, input.own.stats.attackSpeed)
  }
  catch (error) {
    info.reason = failure(error)
  }
  return info
}

// Items the player can use on the Rift: an <active> in item.json 16.24.1. Trinkets are not in the build.
const damaging = new Set([3074, 3077, 3107, 3146, 3152, 3748, 6631, 6698])
/** Movement, stasis, shields, cleanses and wards. */
const harmless = new Set([2065, 2420, 3109, 3139, 3140, 3142, 3157, 3190, 3222, 3869, 3870, 3871, 3876, 3877])
/** Effects the engine does not read: potions, elixirs, Actualizer and Randuin's Omen. */
const unread = new Set([2003, 2010, 2031, 2033, 2055, 2138, 2139, 2140, 2522, 3143])

function itemReason({ id, active }: DamageItem) {
  if (harmless.has(id)) return 'idle'
  if (active === false) return 'activeOff'
  if (id === 3748) return 'activeStart'
  return damaging.has(id) ? 'activeMix' : 'effect'
}

/** Summoner spells and items with an active, each with its reason when it stays out. */
function extras({ spells, items }: DamageAttacker, { D, F, items: ready = {} }: BuildCooldowns = {}, refused?: string): RotationInfo[] {
  const row = (key: ActionKey, cooldown: number | undefined, outside: string, itemId?: number): RotationInfo => ({
    key, ...(itemId && { itemId }), casts: 0, cooldown: cooldown ?? null, castTime: 0, cost: 0,
    reason: refused ?? (cooldown == null ? outside : null),
  })
  const usable = items.filter(({ id }, i) => items.findIndex(item => item.id === id) === i
    && (ready[id] != null || damaging.has(id) || harmless.has(id) || unread.has(id)))
  return [
    ...(spells[0] ? [row('D', D, 'rotation')] : []),
    ...(spells[1] ? [row('F', F, 'rotation')] : []),
    ...usable.map(item => row('item', ready[item.id], itemReason(item), item.id)),
  ]
}

/** Every button of the attacker, in and out of rotations. */
export function buttons(input: Prepared): RotationInfo[] {
  if (input.snapshots && input.initial.counters.form == null) refuse('form')
  const { attacker } = input.scenario
  const refused = castings[attacker.championId] ? undefined : 'rotationKit'
  return [
    ...skills.map(key => skill(input, key)), attack(input),
    ...extras(attacker, input.own.effects.cooldowns, refused),
  ]
}

/** Whether the engine can only play this button once. */
export function single(input: Prepared, key: ActionKey) {
  return isSkill(key) && (timingOf(input, key)?.starts === 'unknown' || policyFor(input.scenario.attacker.championId, key) === 'X')
}

const finisherBelow = 0.4
/** The rule the player reads as `rotationOrder`. It claims an order, never the best one. */
export function suggest(input: Prepared, rows: readonly RotationInfo[]): RotationPlan {
  const place = { buff: 0, finisher: 2 }
  const order = rows.filter(({ key, reason }) => isSkill(key) && !reason).map((row) => {
    const { role } = timingOf(input, row.key)!
    return { row, role, group: role ? place[role] : 1 }
  }).sort((a, b) => a.group - b.group || b.row.cooldown! - a.row.cooldown!)
  const priority = order.map(({ row: { key }, role }): RotationRow => ({
    key, ...(single(input, key) && { uses: 1 }), ...(role === 'finisher' && { healthBelow: finisherBelow }),
  }))
  if (rows.some(({ key, reason }) => key === 'AA' && !reason)) priority.push({ key: 'AA' })
  return { priority }
}

/** The attacker alone, against a target that plays no part. */
function alone(attacker: DamageAttacker, data: DamageData) {
  const target = { kind: 'dummy' as const, health: 1000, armor: 0, magicResist: 0 }
  return prepare({ patch: data.patch, attacker, targets: [target], combo: [], crit: 'never' }, target, data)
}

export function rotationOptions(attacker: DamageAttacker, data: DamageData): RotationInfo[] {
  try {
    return buttons(alone(attacker, data))
  }
  catch (error) {
    const reason = failure(error)
    const row = (key: ActionKey): RotationInfo => ({ key, casts: 0, cooldown: null, castTime: null, cost: null, reason })
    return [...[...skills, 'AA' as const].map(row), ...extras(attacker, undefined, reason)]
  }
}

export function suggestedRotation(attacker: DamageAttacker, data: DamageData): RotationPlan {
  try {
    const input = alone(attacker, data)
    return suggest(input, buttons(input))
  }
  catch {
    return { priority: [] }
  }
}
