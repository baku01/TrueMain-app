import type { Blow, Launch, Place } from './blow'
import type { Prepared } from './prepare'
import type {
  CombatStats, Conditions, ControlRequest, DamageEvent, DamageHit, DamageSplit, Impact, ImpactChange, ImpactEffect, ImpactOutcome,
} from './types'
import { penetrations, pierced, wakes } from './blow'
import { after, before, compareTime } from './clock'
import { controlled, requested, startControl, wake } from './control'
import { numeric, refuse } from './errors'
import { pool } from './pool'
import { mitigation } from './stats'

interface Pending { at: number, run: () => void }
interface Application { at: number, cast: number }

function portion(value: number) {
  if (numeric(value, 'effect') < 0 || value > 1) refuse('effect')
  return value
}

/** Every impact of one line on one clock. Contract: the order inside `land` is what items and runes rely on. */
export function impactQueue(input: Prepared, counters: Record<string, number>, cutoff: number, note: (code: string) => void) {
  const { own, enemy, defense, kit, scenario } = input
  const { items, runes } = scenario.attacker
  const { target } = input
  const equipped = items.length + runes.length > 0
  const guarded = (target.items?.length ?? 0) + (target.runes?.length ?? 0) > 0
  const watched = [own, enemy].some(({ effects }) => effects.onImpact || effects.afterImpact)
  const health = pool(input.health, input.shield)
  const events: DamageEvent[] = []
  const byType: DamageSplit = { physical: 0, magic: 0, true: 0 }
  const pending: Pending[] = []
  const burns = new Map<string, Application[]>()
  let launched = 0
  let casts = 0
  // From the first average critical strike the balance is a mean, not a state.
  let blurred = false
  // Penetration of the last action, and who landed or looked at the balance in this instant.
  let latest: CombatStats | undefined
  const now = { time: Number.NaN, sources: new Set<string>(), read: false }

  /** Readable, but neither copied nor listed. A dead or averaged target refuses the reader, not the line. */
  function sealed(facts: object, values: Record<string, number | null>, reason?: string) {
    const view = { ...facts }
    for (const [name, value] of Object.entries(values)) Object.defineProperty(view, name, {
      get() {
        now.read = true
        return reason ? refuse(reason) : value
      },
    })
    return view
  }

  /** Soonest last. Equal instants keep the order of creation. */
  function schedule(at: number, run: () => void) {
    let i = pending.length
    while (i && compareTime(pending[i - 1]!.at, at) <= 0) i--
    pending.splice(i, 0, { at, run })
  }

  function flush(until: number) {
    while (pending.length && compareTime(pending[pending.length - 1]!.at, until) <= 0) pending.pop()!.run()
  }

  function control(list: readonly ControlRequest[] | undefined, conditions: Conditions, place: Place) {
    if (!list || conditions.ccImmune) return
    for (const request of list) {
      const wait = numeric(request.delay ?? 0, 'timing')
      if (wait < 0) refuse('timing')
      const effect = requested(input, request, place(wait))
      // Behind the hits already queued for this instant: control starts after them.
      schedule(effect.start, () => startControl(counters, effect))
    }
  }

  function applied(group: string, at: number, cast: number) {
    const list = burns.get(group) ?? []
    if (!list.some(one => one.cast === cast && one.at === at)) list.push({ at, cast })
    burns.set(group, list)
    return { group, at }
  }

  function replaced({ renew, cast, event }: Blow) {
    return renew && burns.get(renew.group)!.some((one) => {
      const order = compareTime(one.at, renew.at)
      return (order > 0 || (order === 0 && one.cast > cast)) && before(one.at, event.time)
    })
  }

  function launch(hits: readonly DamageHit[], from: Launch) {
    const cast = ++casts
    if (!from.origin) latest = from.attacker
    for (const hit of hits) {
      if (++launched > 4096) refuse('effect')
      const { type } = hit
      if (!Object.hasOwn(byType, type)) refuse('effect')
      const raw = numeric(hit.amount)
      const wait = numeric(hit.delay ?? 0, 'timing')
      if (raw < 0 || wait < 0) refuse('effect')
      const at = from.place(wait)
      const renew = hit.renew && applied(hit.renew.group, from.place(numeric(hit.renew.delay ?? 0, 'timing')), cast)
      // Also a hit whose whole cast lands late. No action is ever released at the cutoff.
      if (!before(at, cutoff)) continue
      const { armorReduction = 0 } = from
      if (armorReduction && type === 'physical' && wait && !before(at, counters.shredUntil!)) refuse('timing')
      const event: DamageEvent = {
        time: at, key: from.key, step: from.step, source: hit.source ?? from.key,
        type, raw, damage: 0, absorbed: null, healthLost: null, healthAfter: null,
      }
      if (hit === hits[0]) from.first?.(event)
      const blow: Blow = {
        event, cast, renew, origin: from.origin ?? 'cast', castTime: from.time,
        attacker: from.attacker, conditions: from.conditions,
        amplify: from.amplify?.(type) ?? 0, scale: from.scale?.(type) ?? 1,
        reduction: type === 'physical' ? hit.armorReductionPercent ?? armorReduction : 0,
        random: from.random && raw > 0
          && (from.origin === 'impact' || Boolean((hit.attack && !hit.fixedAttack) || hit.canCrit)),
        attack: hit.attack === true, onHit: hit.onHit === true || hit.attack === true,
        tag: hit.tag, wakes: wakes(hit),
      }
      if (from.now) land(blow)
      else schedule(at, () => land(blow))
    }
  }

  function mitigated({ event, reduction }: Blow, attacker: CombatStats, changes: readonly (ImpactChange | undefined)[]) {
    const { type } = event
    if (type === 'true') return 1
    const physical = type === 'physical'
    let champion = reduction
    // A cast can apply a resistance debuff between launch and impact.
    if (!physical && before(event.time, counters.mrUntil ?? 0)) champion = numeric(counters.mrReduction)
    const own = changes[0]?.[physical ? 'armorReductionPercent' : 'magicReductionPercent']
    // Without its own field, this item's reduction still hides in the factor of the cast.
    if (champion && own == null && items.some(item => item.id === (physical ? 3071 : 8010))) refuse('effect')
    let flat = 0
    let left = 1 - portion(champion)
    for (const change of changes) {
      flat += numeric(change?.[physical ? 'armor' : 'magicResist'] ?? 0, 'effect')
      left *= 1 - portion(change?.[physical ? 'armorReductionPercent' : 'magicReductionPercent'] ?? 0)
    }
    if (flat < 0 && (physical ? attacker.bonusArmorPenPercent : attacker.bonusMagicPenPercent)) refuse('effect')
    const field = physical ? 'armor' : 'magicResist'
    const resisting = flat ? { ...enemy.stats, [field]: enemy.stats[field] + flat } : enemy.stats
    return mitigation(type, attacker, resisting, defense, left === 1 - champion ? champion : 1 - left)
  }

  function land(blow: Blow) {
    if (replaced(blow)) return
    const { event, origin, attacker, conditions, castTime, random } = blow
    const { time, key, step, source, type, raw } = event
    const place: Place = wait => wait ? after(time, wait) : time
    if (now.time !== time) Object.assign(now, { time, sources: new Set(), read: false })
    now.sources.add(source)
    const facts = {
      origin, time, castTime, step, key, source, type, raw, attack: blow.attack, onHit: blow.onHit, tag: blow.tag, random,
      attacker, target: enemy.stats, targetBase: defense, counters, conditions,
      ...(watched && controlled(input, counters, conditions, time, time === castTime)),
    }
    const state = () => ({ healthBefore: health.balance, shieldBefore: health.shield })
    const obstacle = () => blurred ? 'randomHealth' : health.balance === 0 ? 'dead' : undefined
    const impact = sealed(facts, state(), obstacle()) as unknown as Impact

    const changes = origin === 'stored' ? [] : [own.effects.onImpact?.(impact), enemy.effects.onImpact?.(impact)]
    for (const change of changes) if (change?.reason) refuse(change.reason)
    const [mine, theirs] = changes
    // No cast-wide factor reaches a hit born later. Silence would be a wrong number.
    if (origin === 'impact' && ((equipped && mine?.multiplier == null) || (guarded && theirs?.multiplier == null))) refuse('effect')
    if (mine?.flat || mine?.store || theirs?.amplify || theirs?.penetration || theirs?.before?.length) refuse('effect')
    if (mine?.before?.length) {
      if (mine.before.some(hit => hit.delay || hit.renew)) refuse('timing')
      launch(mine.before, { key, step, time, attacker, conditions, place, origin: 'impact', now: true, random: false })
    }
    if (time !== castTime && latest && penetrations.some(name => latest![name] !== attacker[name])) note('castPenetration')
    const bonus = 1 + blow.amplify + numeric(mine?.amplify ?? 0)
    const factor = numeric(mine?.multiplier ?? 1) * numeric(theirs?.multiplier ?? 1)
    const hurt = numeric(raw * mitigated(blow, pierced(attacker, mine?.penetration), changes) * blow.scale * bonus * factor)
    const flat = numeric(theirs?.flat ?? 0, 'effect')
    if (hurt < 0 || flat < 0) refuse('effect')
    const damage = Math.max(0, hurt - flat)
    event.damage = damage
    kit.checkImpact?.(event, counters, conditions.cursed === true)
    if (theirs?.store && damage) {
      const { source: holder, fraction, ticks, every } = theirs.store
      if (!Number.isInteger(ticks) || ticks < 1 || ticks > 20 || !(every > 0)) refuse('effect')
      const share = damage * portion(fraction)
      event.damage = damage - share
      for (let i = 1; share && i <= ticks; i++) {
        const at = place(every * i)
        if (!before(at, cutoff)) break
        const later: DamageEvent = {
          ...event, time: at, source: holder, type: 'true', raw: share / ticks, damage: 0, stored: true,
        }
        delete later.control
        const tick: Blow = {
          ...blow, event: later, origin: 'stored', scale: 1, amplify: 0, reduction: 0,
          renew: undefined, attack: false, onHit: false, tag: undefined, wakes: false,
        }
        schedule(at, () => land(tick))
      }
    }

    const held = state()
    const barred = obstacle()
    blurred ||= random
    // Clamping the mean at a shield or HP boundary is not the mean of clamped outcomes.
    if (!blurred) {
      health.keep(numeric(mine?.shieldKept ?? 1) * numeric(theirs?.shieldKept ?? 1))
      health.consume(event)
    }
    byType[type] += event.damage
    events.push(event)
    if (now.read && now.sources.size > 1) note('sameInstant')
    wake(counters, time, event.damage, blow.wakes)
    if (event.control) startControl(counters, event.control)
    if (!own.effects.afterImpact && !enemy.effects.afterImpact) return

    const { absorbed, healthLost, healthAfter } = event
    const result = { ...held, absorbed, healthLost, healthAfter, shieldAfter: health.shield }
    const outcome = sealed(
      { ...facts, damage, dealt: event.damage }, result, blurred ? 'randomHealth' : barred,
    ) as unknown as ImpactOutcome
    const gain = own.effects.afterImpact?.(outcome)
    const reply = enemy.effects.afterImpact?.(outcome)
    const effects = [gain, reply]
    for (const effect of effects) if (effect?.reason) refuse(effect.reason)
    if (reply?.hits?.length) refuse('effect')
    if (gain?.hits?.length) launch(gain.hits, { key, step, time, attacker, conditions, place, origin: 'impact', random })
    for (const effect of effects) control(effect?.controls, conditions, place)
    settle(effects, event, origin)
    if (now.read && now.sources.size > 1) note('sameInstant')
  }

  function settle(effects: readonly (ImpactEffect | undefined)[], { time, key, step }: DamageEvent, origin: Impact['origin']) {
    for (const effect of effects) {
      if (!blurred) health.keep(effect?.shieldKept ?? 1)
      if (!effect?.execute) continue
      const limit = portion(effect.execute.below) * enemy.stats.health
      if (blurred) note('executeSkipped')
      else if (health.balance && health.balance < limit) {
        if (origin === 'stored') note('storedExecute')
        events.push({
          time, key, step, source: effect.execute.source, type: 'true', raw: 0, damage: 0, execute: true,
          absorbed: 0, healthLost: health.balance, healthAfter: 0,
        })
        health.kill()
      }
    }
  }

  return {
    events, byType, flush, launch, control,
    get balance() { return health.balance },
    get blurred() { return blurred },
  }
}
