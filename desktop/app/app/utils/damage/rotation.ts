import type { Refund } from './champions/rule'
import type { Prepared } from './prepare'
import type { AbilityKey, RotationCast, RotationInfo, RotationPlan, RotationResult, RotationRow } from './types'
import { actionStats } from './action-stats'
import { beat } from './beat'
import { baseCooldown, buttons, castTime, hasted, hasteOf, isSkill, manaCost, rowId, single, skills, suggest, timingOf } from './buttons'
import { attackWindup } from './champion-stats'
import { checkFormWindow } from './champions/forms'
import { focused } from './champions/marksmen'
import { after, before, compareTime, instant } from './clock'
import { failure, numeric, refuse } from './errors'
import { attackSpeed, measured, noFight } from './fight'
import { valueAt } from './formula'
import { manaPurse } from './purse'
import { rotationPremises } from './review'
import { combat } from './timeline'

const limit = 512
const never = -Infinity

export function noRotation(
  duration: number, reason: string, plan: RotationPlan = { priority: [] }, rows: RotationInfo[] = [],
): RotationResult {
  return { ...noFight(duration, reason), plan, rows, casts: [], mana: null }
}

/** A button the user put in the plan is played or refuses the whole rotation. It is never skipped. */
function check({ opening = [], priority }: RotationPlan, rows: readonly RotationInfo[]) {
  if (!opening.length && !priority.length) refuse('combo')
  if (opening.length > 32 || new Set(priority.map(rowId)).size !== priority.length) refuse('combo')
  for (const row of [...opening, ...priority]) {
    const info = rows.find(other => rowId(other) === rowId(row))
    if (!info) refuse(row.key === 'item' ? 'rotation' : 'combo')
    if (info.reason) refuse(info.reason)
    if (row.uses != null && (!Number.isInteger(row.uses) || row.uses < 1)) refuse('combo')
    if (row.healthBelow != null && !(row.healthBelow > 0 && row.healthBelow <= 1)) refuse('combo')
  }
}

function play(input: Prepared, window: number, plan: RotationPlan, rows: readonly RotationInfo[]) {
  const { scenario: { attacker: { championId, ranks } }, numbers, own, enemy } = input
  const refunds: Refund[] = []
  const line = combat(input, 'fight', window, refund => refunds.push(refund))
  const { counters, note } = line
  const purse = manaPurse(input, note)
  const pace = beat()
  const opening = [...plan.opening ?? []]
  const attack = plan.priority.find(row => row.key === 'AA')
  const charged = skills.find(key => timingOf(input, key)?.starts === 'spent')
  const charges = championId === 126 ? 'charged' : 'spikes'
  /** When each button is ready again, and how often it was used. */
  const ready = new Map<string, number>()
  /** When each cooldown starts, which can still be ahead. */
  const starts = new Map<string, number>()
  const uses = new Map<string, number>()
  const casts: RotationCast[] = []
  let clock = 0
  // Earliest release of the next attack. The attack timer also runs during cast times.
  let swing = never
  let afterAbility = false

  const conditionsOf = (row: RotationRow) => ({ ...input.initial.conditions, ...row.conditions })
  const statsOf = (row: RotationRow, time: number) =>
    actionStats(input, counters, time, row, casts.length, conditionsOf(row), 'interval')
  const speedOf = (row: RotationRow) => attackSpeed(statsOf(row, clock))
  const windup = (row: RotationRow) => attackWindup(numbers, speedOf(row))
  const costOf = ({ key }: RotationRow) => isSkill(key) ? manaCost(input, key) : 0

  function available(row: RotationRow, limited: boolean): number {
    const id = rowId(row)
    const { key, healthBelow } = row
    if (limited && row.uses != null && (uses.get(id) ?? 0) >= row.uses) {
      // A limit the engine needs, not one the player chose.
      if (single(input, key) && before(ready.get(id) ?? never, clock)) note('rotationPartial')
      return Infinity
    }
    if (healthBelow != null) {
      if (line.blurred) refuse('randomHealth')
      if (line.balance >= healthBelow * enemy.stats.health) return Infinity
    }
    if (key === 'AA') return swing === never ? clock : Math.max(clock, swing - windup(row))
    const focus = { counters, ranks, time: clock, value: (script: string, name: string, rank = 1) => valueAt(numbers, script, name, rank) }
    if (timingOf(input, key)?.stacks && !focused(focus)) return Infinity
    const cost = costOf(row)
    const back = Math.max(clock, ready.get(id) ?? never)
    // Without the mana the turn passes to the next button.
    const earliest = championId === 126 && key === 'Q' ? Math.max(back, counters.blowUntil ?? 0) : back
    return cost && !before(clock, earliest) ? purse?.ready(cost, clock) ?? refuse('rotation') : earliest
  }

  /** The row to use now, or how long nothing is ready. */
  function choose(): RotationRow | number {
    const [first] = opening
    if (first) {
      const at = available(first, false)
      if (at === Infinity) refuse('combo')
      return before(clock, at) ? at : first
    }
    if (attack && afterAbility && !before(clock, available(attack, true))) return attack
    let soonest = Infinity
    for (const row of plan.priority) {
      const at = available(row, true)
      if (!before(clock, at)) return row
      soonest = Math.min(soonest, at)
    }
    return soonest
  }

  function giveBack(now: number) {
    for (const { keys, remaining = 1, seconds = 0, hasted: shrinks } of refunds.splice(0)) {
      for (const key of keys) {
        const at = ready.get(key)
        const order = compareTime(now, starts.get(key) ?? never)
        // A cooldown that has not started has nothing to give back.
        if (at == null || !before(now, at) || order < 0) continue
        // No source tells whether the very hit that starts it already counts.
        if (order === 0 && timingOf(input, key)?.starts !== 'cast') refuse('timing')
        const cut = shrinks ? hasted(seconds, haste(key, now)) : seconds
        ready.set(key, after(now, Math.max(0, (at - now) * remaining - cut)))
      }
    }
  }

  function haste(key: AbilityKey, now: number) {
    const { stats, slotHaste } = statsOf({ key: 'AA' }, now)
    return stats.abilityHaste + hasteOf(input, key, slotHaste)
  }

  function cool(id: string, from: number, seconds: number | undefined) {
    if (seconds == null) return
    starts.set(id, from)
    ready.set(id, after(from, seconds))
  }

  function record(row: RotationRow, start: number, time: number, paid: number, back: number | undefined, from: number) {
    const id = rowId(row)
    const { key, itemId } = row
    const cost = costOf(row)
    if (cost) purse?.spend(cost, paid)
    casts.push({ key, ...(itemId != null && { itemId }), step: casts.length, start, time, cost })
    uses.set(id, (uses.get(id) ?? 0) + 1)
    cool(id, from, back)
    giveBack(time)
  }

  const cooldown = (key: AbilityKey, now: number) => hasted(baseCooldown(input, key), haste(key, now))

  /** One attack, or an ability that is one. False: it would land after the window. */
  function strike(row: RotationRow) {
    const { key } = row
    const timing = timingOf(input, key)
    const wait = windup(row)
    if (!casts.length) clock = 0 - wait
    const start = clock
    let release = after(start, wait)
    // The start was found by going back from this very instant.
    if (key === 'AA' && compareTime(release, swing) === 0) release = swing
    if (!before(release, window)) return false
    line.act(row, casts.length, release, delay => delay ? after(release, delay) : release)
    line.flush(release)
    if (timing) note('empoweredWindup')
    const { next, changed } = pace(release, attackSpeed(statsOf(row, release)))
    if (changed) note('attackInterval')
    swing = timing?.free ? never : next
    if (charged && !counters[charges] && before(release, starts.get(charged) ?? never))
      cool(charged, release, cooldown(charged, release))
    record(row, start, release, start, isSkill(key) ? cooldown(key, release) : undefined, timing?.starts === 'hit' ? release : start)
    clock = release
    afterAbility = false
    return true
  }

  function use(row: RotationRow) {
    const { key, itemId } = row
    const timing = timingOf(input, key)
    const { channel = 0, lands = 0, locked = 0 } = timing ?? {}
    const wait = isSkill(key) && timing ? castTime(input, key, timing, () => speedOf(row)) : 0
    if (!casts.length) clock = 0 - wait
    const start = clock
    const release = after(start, wait)
    if (!before(release, window)) return false
    if (uses.get(rowId(row)) && single(input, key)) refuse('repeat')
    line.act(row, casts.length, release, delay => lands || delay ? instant([release, lands, delay]) : release)
    line.flush(release)
    // The cost, and most cooldowns, count from the end of the cast time, before any channel.
    const done = channel ? after(release, -channel) : release
    // The last empowered attack can bring the cooldown forward.
    const from = timing?.starts === 'channel' ? numeric(counters.channelUntil, 'rotation')
      : timing?.starts === 'spent' ? numeric(counters[charges + 'Until'], 'rotation') : done
    const back = isSkill(key) ? cooldown(key, Math.max(release, from))
      : key === 'item' ? own.effects.cooldowns?.items?.[itemId!] : own.effects.cooldowns?.[key as 'D' | 'F']
    record(row, start, release, done, back, from)
    if (timing?.completes) Reflect.deleteProperty(counters, 'cast:' + key)
    if (timing?.resets) swing = never
    clock = Math.max(after(release, locked), counters.channelUntil ?? never)
    afterAbility = isSkill(key)
    return true
  }

  function run() {
    while (before(clock, window)) {
      if (casts.length >= limit) refuse('combo')
      if (casts.length) line.flush(clock)
      const next = choose()
      if (typeof next === 'number') {
        clock = next
        continue
      }
      if (!(next.key === 'AA' || timingOf(input, next.key)?.attack ? strike(next) : use(next))) break
      if (opening.length) opening.shift()
    }
  }

  if (championId === 61) note('ball')
  rotationPremises(input.scenario).forEach(note)
  const left = ({ key, reason }: RotationInfo) =>
    (key === 'AA' || isSkill(key)) && reason && reason !== 'idle' && reason !== 'unlearned'
  if (rows.some(left)) note('rotationPartial')
  let result
  try {
    run()
    result = line.finish()
  }
  catch (error) {
    result = failure(error) === 'dead' ? line.fallen() : undefined
    if (!result) throw error
  }
  const played = result.assumptions.includes('untilKill')
    ? casts.slice(0, 1 + Math.max(...result.events.map(event => event.step))) : casts
  const count = (row: RotationInfo) => played.filter(cast => rowId(cast) === rowId(row)).length
  return {
    result, casts: played, mana: purse?.close(window) ?? null, rows: rows.map(row => ({ ...row, casts: count(row) })),
  }
}

/** Abilities and attacks over the same window as `fight`, whose rules for damage it shares. */
export function rotate(input: Prepared): RotationResult {
  const { duration = 6, rotation } = input.scenario
  if (!Number.isFinite(duration) || duration <= 0 || duration > 120) return noRotation(duration, 'timing', rotation)
  let rows: RotationInfo[] = []
  let plan = rotation
  try {
    checkFormWindow(input.scenario.attacker.championId, input.initial.counters.form, duration)
    rows = buttons(input)
    plan ??= suggest(input, rows)
    if (rows.some(row => row.reason === 'rotationKit')) refuse('rotationKit')
    check(plan, rows)
    const { result, ...details } = play(input, duration, plan, rows)
    return { ...measured(result, duration, 'rotationRule'), plan, ...details }
  }
  catch (error) {
    return noRotation(duration, failure(error), plan, rows)
  }
}
