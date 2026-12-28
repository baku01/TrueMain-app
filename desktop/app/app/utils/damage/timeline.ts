import type { Cast } from './champions/rule'
import type { Prepared } from './prepare'
import type { ComboStep, DamageEvent, DamageHit, DamageLine, DamageSplit, EffectContext } from './types'
import { actionStats } from './action-stats'
import { activation } from './champions/activation'
import { after, before, compareTime, instant } from './clock'
import { beforeCast, controlOnHit } from './control'
import { failure, numeric, refuse } from './errors'
import { calculateSpell, valueAt } from './formula'
import { bonusMana, manaState } from './mana'
import { mitigation } from './stats'

export function unavailable(key: DamageLine['key'], reason: string): DamageLine {
  return {
    key, state: reason === 'unlearned' && key !== 'combo' ? 'unlearned' : 'unsupported',
    reason, total: null, byType: null, healthLost: null, healthLostPercent: null, events: [], assumptions: [],
  }
}

interface Pending {
  at: number
  event: DamageEvent
  order: number
  cursed: boolean
  random: boolean
  scale: number
}

// One compensated sum, two cumulative boundaries. Never transfer a rounded
// remainder from an exhausted shield to a second accumulator.
function pool(health: number, shield: number) {
  const lethal = numeric(shield + health)
  let total = 0
  let compensation = 0
  let balance = health
  let absorbed = 0
  return {
    get balance() { return balance },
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

// Damage can continue past lethal for a potential total, but an effect that
// needs the next HP sample cannot extrapolate from a dead or averaged target.
function checkedHealth<T extends EffectContext>(context: T, reason?: string): T {
  if (!reason) return context
  const code = reason
  return {
    ...context,
    get currentHealth(): number { return refuse(code) },
  }
}

function resolveCast(input: Prepared, context: EffectContext, isolated: boolean, note: Cast['note'], guard?: string) {
  const { scenario, kit, numbers, base, own } = input
  const { attacker, crit } = scenario
  const { key } = context
  if (key === 'D' || key === 'F' || key === 'item') {
    if (key === 'item' ? !attacker.items.some(i => i.id === context.itemId) : !attacker.spells[key === 'D' ? 0 : 1]) {
      refuse(key === 'item' ? 'build' : 'summoner')
    }
    if (!own.effects.onCast) refuse('effect')
    return []
  }
  const rank = key === 'P' || key === 'AA' ? 1 : attacker.ranks[key]
  if (rank === 0) refuse('unlearned')
  const rule = kit[key]
  if (!rule) refuse(key === 'P' ? 'passive' : key === 'AA' ? 'attack' : 'ability')
  const formula = {
    numbers, base, stats: context.attacker, level: attacker.level,
    bonusMana: () => bonusMana(input),
    maxMana: () => manaState(input).maximum,
  }
  const cast: Cast = {
    ...context, ...formula, isolated, crit, rank, note, ranks: attacker.ranks,
    equipped: Boolean(attacker.items.length || attacker.runes.length),
    speed: own.effects,
    spell: (script, name, at = rank, stacks) => calculateSpell(formula, script, name, at, stacks),
    value: (script, name, at = rank) => valueAt(numbers, script, name, at),
  }
  if (attacker.championId === 115 && key !== 'AA' && key !== 'P' && context.counters.fuseReady != null) {
    const reduction = cast.spell('ZiggsPassiveBuff', 'SpellCdr', 1)
    context.counters.fuseReady = Math.max(context.time, after(context.counters.fuseReady, -reduction))
  }
  return rule(checkedHealth(cast, guard))
}

/** Delayed impacts and casts share one clock. Ties resolve by cast and hit order. */
function run(input: Prepared, key: DamageLine['key'], steps: ComboStep[], window?: number): DamageLine {
  const { scenario, own, enemy, defense } = input
  const random = scenario.crit === 'average' && own.stats.critChance > 0 && own.stats.critChance < 1
  let variableDamage = false
  const isolated = key !== 'combo' && key !== 'fight'
  const notes = new Set(input.assumptions)
  const note = (code: string) => { notes.add(code) }
  if (!steps.length || steps.length > (window ? 512 : 32)) refuse('combo')
  const health = pool(input.health, input.shield)
  const cutoff = window ?? Infinity
  const offsets: number[] = []
  let order = 0
  const counters: Record<string, number> = Object.assign(Object.create(null), input.initial.counters)
  const events: DamageEvent[] = []
  const pending: Pending[] = []
  const byType: DamageSplit = { physical: 0, magic: 0, true: 0 }
  function flush(until: number) {
    pending.sort((a, b) => compareTime(b.at, a.at) || b.order - a.order)
    while (pending.length && compareTime(pending[pending.length - 1]!.at, until) <= 0) {
      const next = pending.pop()!
      const { event } = next
      // A cast can apply a resistance debuff between launch and impact.
      if (event.type === 'magic' && before(next.at, counters.mrUntil ?? 0)) {
        if (scenario.attacker.items.some(item => item.id === 8010)) refuse('effect')
        const factor = mitigation('magic', own.stats, enemy.stats, defense, numeric(counters.mrReduction))
        event.damage = numeric(event.raw * factor * next.scale)
      }
      input.kit.checkImpact?.(event, counters, next.cursed)
      if (event.control) {
        const timer = event.control.kind === 'slow' ? 'slowEnd' : 'lockEnd'
        counters[timer] = Math.max(counters[timer] ?? 0, event.control.end)
      }
      variableDamage ||= next.random
      // Clamping the mean at a shield or HP boundary is not the mean of clamped outcomes.
      if (!variableDamage) health.consume(event)
      byType[event.type] += event.damage
      events.push(event)
    }
  }

  for (const [step, action] of steps.entries()) {
    const delay = numeric(action.delay ?? 0, 'timing')
    if (delay < 0 || delay > 120) refuse('timing')
    // Derive the nth attack from the origin to avoid drift at the window boundary.
    const cadence = window == null ? undefined : step / own.stats.attackSpeed
    if (cadence != null && !before(cadence, cutoff)) break
    if (cadence == null && delay) offsets.push(delay)
    const time = cadence ?? instant(offsets)
    flush(time)
    if (before(time, counters.channelUntil ?? 0)) refuse('timing')
    const attacker = actionStats(input, counters, time, action)
    const armorReduction = before(time, counters.shredUntil ?? 0) ? numeric(counters.shredAmount) : 0
    if (action.conditions && ['souls', 'feastStacks', 'nasusStacks', 'silverStacks', 'shortFuse', 'splinters', 'deckStacks']
      .some(key => action.conditions?.[key] != null)) refuse('stacks')
    if (scenario.attacker.championId === 22 && action.key === 'AA' && before(time, counters.focusUntil ?? 0)
      && scenario.attacker.items.some(item => item.id === 3071)) refuse('timing')
    const conditions = { ...input.initial.conditions, ...action.conditions }
    const context: EffectContext = {
      key: action.key, itemId: action.itemId, time, step,
      attacker, target: enemy.stats, currentHealth: health.balance, counters,
      conditions,
    }
    // The repeat window in our code came from a duration that has moved.
    if (input.numbers.stale?.has(action.key) && counters['cast:' + action.key] != null) refuse('changed')
    if (activation(scenario.attacker.championId, context, scenario.attacker.ranks.R) === 'zero') {
      // The command is visible but must not cast again, refresh marks or proc items.
      events.push({
        key: action.key, step, time, type: 'magic', raw: 0, damage: 0, source: action.key,
        absorbed: 0, healthLost: 0, healthAfter: variableDamage ? null : health.balance,
      })
      continue
    }
    const guard = health.balance === 0 ? 'dead' : variableDamage ? 'randomHealth' : undefined
    const hits: DamageHit[] = resolveCast(input, context, isolated, note, guard)
    beforeCast(input, context, hits[0]?.type)
    const checked = checkedHealth(context, guard)
    const extra = own.effects.onCast?.(checked, hits)
    if (extra?.reason) refuse(extra.reason)
    if (extra?.hits) hits.push(...extra.hits)
    const response = enemy.effects.onCast?.(checked, hits)
    if (response?.reason) refuse(response.reason)
    if (response?.hits?.length) refuse('effect')
    for (const hit of hits) {
      const { type } = hit
      if (!Object.hasOwn(byType, type)) refuse('effect')
      const raw = numeric(hit.amount)
      const wait = numeric(hit.delay ?? 0, 'timing')
      if (raw < 0 || wait < 0 || ++order > 4096) refuse('effect')
      const at = !wait ? time : cadence == null ? instant([...offsets, wait]) : after(cadence, wait)
      if (wait && !before(at, cutoff)) continue
      const scale = numeric(extra?.multipliers?.[type] ?? 1) * numeric(response?.multipliers?.[type] ?? 1)
      if (armorReduction && type === 'physical' && wait && !before(at, counters.shredUntil!)) refuse('timing')
      const reduction = type === 'physical' ? hit.armorReductionPercent ?? armorReduction : 0
      const damage = numeric(raw * mitigation(type, attacker, enemy.stats, defense, reduction) * scale)
      if (damage < 0) refuse('effect')
      const event: DamageEvent = {
        time: at, key: action.key, step, source: hit.source ?? action.key,
        type, raw, damage, absorbed: null, healthLost: null, healthAfter: null,
      }
      if (hit === hits[0]) controlOnHit(input, context, event)
      pending.push({
        order, scale, at, cursed: conditions.cursed === true,
        random: random && damage > 0 && Boolean((hit.attack && !hit.fixedAttack) || hit.canCrit),
        event,
      })
    }
  }
  flush(Infinity)
  const total = numeric(byType.physical + byType.magic + byType.true)
  const healthLost = variableDamage ? null : input.health - health.balance
  if (variableDamage) note('randomHealth')
  return {
    key, state: events.length ? 'estimated' : 'noDamage', reason: null,
    coverage: notes.has('direct') || notes.has('burst') ? 'impact' : 'full',
    total, byType, healthLost, healthLostPercent: healthLost == null ? null : healthLost / input.health,
    events, assumptions: [...notes],
  }
}

export function simulate(input: Prepared, key: DamageLine['key'], steps: ComboStep[], window?: number) {
  try {
    return run(input, key, steps, window)
  }
  catch (error) {
    return unavailable(key, failure(error))
  }
}
