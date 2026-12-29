import type { Amendment, Blow, Launch, Place } from './blow'
import type { KitEffect } from './champions/rule'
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
interface Charge { entry: Pending, blow: Blow, raw: number, factor: number, added: number }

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
  const watched = [kit, own.effects, enemy.effects].some(side => side.onImpact || side.afterImpact)
  const health = pool(input.health, input.shield)
  const events: DamageEvent[] = []
  const byType: DamageSplit = { physical: 0, magic: 0, true: 0 }
  const pending: Pending[] = []
  const burns = new Map<string, Application[]>()
  const charges = new Map<string, Charge>()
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
    const entry = { at, run }
    pending.splice(i, 0, entry)
    return entry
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
      // A later cast can still bring a charge forward.
      if (!before(at, cutoff) && !hit.charge) continue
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
        tag: hit.tag, wakes: wakes(hit), seen: from.seen ?? from.key,
        onHitShare: hit.onHitShare && portion(hit.onHitShare),
      }
      if (from.now) land(blow)
      else if (hit.charge) hold(hit.charge, blow)
      else schedule(at, () => land(blow))
    }
  }

  /** One charge of each name at a time. It keeps the stats of its own cast. */
  function hold(charge: string, blow: Blow) {
    if (charges.has(charge)) refuse('timing')
    const { event } = blow
    const entry = schedule(event.time, () => {
      charges.delete(charge)
      if (before(event.time, cutoff)) land(blow)
    })
    charges.set(charge, { entry, blow, raw: event.raw, factor: 1, added: 0 })
  }

  /** Behind the hits of the cast that asks for it, when it now lands at this same instant. */
  function amend({ charge, factor, add = 0, delay }: Amendment, place: Place, random = false) {
    const held = charges.get(charge) ?? refuse('timing')
    const { entry, blow } = held
    const { event } = blow
    held.factor = factor ?? held.factor
    held.added += numeric(add, 'effect')
    event.raw = numeric(held.raw * held.factor + held.added, 'effect')
    if (event.raw < 0) refuse('effect')
    // A share of a mean is a mean.
    blow.random ||= random && add !== 0
    if (delay == null) return
    event.time = place(delay)
    pending.splice(pending.indexOf(entry), 1)
    held.entry = schedule(event.time, entry.run)
  }

  function mitigated({ event, reduction }: Blow, attacker: CombatStats, changes: readonly (ImpactChange | undefined)[]) {
    const { type } = event
    if (type === 'true') return 1
    const physical = type === 'physical'
    let champion = reduction
    // A cast can apply a resistance debuff between launch and impact.
    if (!physical && before(event.time, counters.mrUntil ?? 0)) champion = numeric(counters.mrReduction)
    const built = changes[1]?.[physical ? 'armorReductionPercent' : 'magicReductionPercent']
    // Without its own field, this item's reduction still hides in the factor of the cast.
    if (champion && built == null && items.some(item => item.id === (physical ? 3071 : 8010))) refuse('effect')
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
      origin, time, castTime, step, key: blow.seen, source, type, raw, tag: blow.tag, random,
      attack: blow.attack, onHit: blow.onHit, onHitShare: blow.onHitShare,
      attacker, target: enemy.stats, targetBase: defense, counters, conditions,
      ...(watched && controlled(input, counters, conditions, time, time === castTime)),
    }
    const state = () => ({ healthBefore: health.balance, shieldBefore: health.shield })
    const obstacle = () => blurred ? 'randomHealth' : health.balance === 0 ? 'dead' : undefined
    const impact = sealed(facts, state(), obstacle()) as unknown as Impact

    // The kit, then the build, then the target. None sees the answer of another.
    const changes = origin === 'stored' ? [] : [kit, own.effects, enemy.effects].map(side => side.onImpact?.(impact))
    for (const change of changes) if (change?.reason) refuse(change.reason)
    const [champion, mine, theirs] = changes
    // No cast-wide factor reaches a hit born later. Silence would be a wrong number.
    if (origin === 'impact' && ((equipped && mine?.multiplier == null) || (guarded && theirs?.multiplier == null))) refuse('effect')
    if (champion?.flat || champion?.store || champion?.before || champion?.penetration || champion?.shieldKept != null) refuse('effect')
    if (mine?.flat || mine?.store || theirs?.amplify || theirs?.penetration || theirs?.before?.length) refuse('effect')
    if (mine?.before?.length) {
      if (mine.before.some(hit => hit.delay || hit.renew)) refuse('timing')
      launch(mine.before, { key, seen: blow.seen, step, time, attacker, conditions, place, origin: 'impact', now: true, random: false })
    }
    if (time !== castTime && latest && penetrations.some(name => latest![name] !== attacker[name])) note('castPenetration')
    const bonus = 1 + blow.amplify + numeric(champion?.amplify ?? 0) + numeric(mine?.amplify ?? 0)
    const factor = changes.reduce((product, change) => product * numeric(change?.multiplier ?? 1), 1)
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
          renew: undefined, attack: false, onHit: false, onHitShare: undefined, tag: undefined, wakes: false,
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
    if (!kit.afterImpact && !own.effects.afterImpact && !enemy.effects.afterImpact) return

    const { absorbed, healthLost, healthAfter } = event
    const result = { ...held, healthLost, healthAfter, shieldAfter: health.shield }
    const known = { ...facts, damage, dealt: event.damage }
    // The balance of the shield stops at the first average hit, so an empty one was empty before it.
    const outcome = sealed(
      held.shieldBefore ? known : { ...known, absorbed: 0 },
      held.shieldBefore ? { ...result, absorbed } : result, blurred ? 'randomHealth' : barred,
    ) as unknown as ImpactOutcome
    const trait: KitEffect | undefined = origin === 'stored' ? undefined : kit.afterImpact?.(outcome)
    const gain = own.effects.afterImpact?.(outcome)
    const reply = enemy.effects.afterImpact?.(outcome)
    const effects = [trait, gain, reply]
    for (const effect of effects) if (effect?.reason) refuse(effect.reason)
    if (reply?.hits?.length) refuse('effect')
    for (const effect of [trait, gain])
      if (effect?.hits?.length) launch(effect.hits, { key, seen: blow.seen, step, time, attacker, conditions, place, origin: 'impact', random })
    for (const change of trait?.amend ?? []) amend(change, place, random)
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
    events, byType, flush, launch, amend, control,
    get balance() { return health.balance },
    get blurred() { return blurred },
  }
}
