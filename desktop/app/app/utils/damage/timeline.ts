import type { Amendment, Place } from './blow'
import type { Cast } from './champions/rule'
import type { Prepared } from './prepare'
import type { AbilityKey, ComboStep, DamageHit, DamageLine, EffectContext } from './types'
import { actionStats } from './action-stats'
import { attackPace } from './beat'
import { activation, roles } from './champions/activation'
import { changeForm, repeatSlot, stanceOf } from './champions/forms'
import { premise } from './champions/impacts'
import { readsOwnHealth } from './champions/passives'
import { after, before, elapsed, instant } from './clock'
import { beforeCast, controlEnd, controlOnHit } from './control'
import { failure, numeric, refuse } from './errors'
import { calculateSpell, valueAt } from './formula'
import { impactQueue } from './impacts'
import { bonusMana, manaState } from './mana'

export function unavailable(key: DamageLine['key'], reason: string): DamageLine {
  return {
    key, state: reason === 'unlearned' && key !== 'combo' ? 'unlearned' : 'unsupported',
    reason, total: null, byType: null, healthLost: null, healthLostPercent: null, events: [], assumptions: [],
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

type Asks = Pick<Cast, 'note' | 'amend' | 'refund' | 'stated'>

function resolveCast(input: Prepared, context: EffectContext, isolated: boolean, asks: Asks, guard?: string) {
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
  const cougar = attacker.championId === 76 && context.conditions.form === 'cougar'
  const rank = key === 'P' || key === 'AA' ? 1 : cougar ? attacker.ranks.R : attacker.ranks[key]
  if (rank === 0) refuse('unlearned')
  const rule = kit[key]
  if (!rule) refuse(key === 'P' ? 'passive' : key === 'AA' ? 'attack' : 'ability')
  const formula = {
    numbers, base, stats: context.attacker, level: attacker.level,
    bonusMana: () => bonusMana(input),
    maxMana: () => manaState(input).maximum,
  }
  const cast: Cast = {
    ...context, ...formula, ...asks, isolated, crit, rank, ranks: attacker.ranks,
    equipped: Boolean(attacker.items.length || attacker.runes.length),
    build: attacker,
    shield: input.shield, targetBase: input.defense,
    speed: own.effects,
    controlEnd: (kind, seconds) => controlEnd(kind, context.time, seconds, input.tenacity),
    spell: (script, name, at = rank, stacks) => calculateSpell(formula, script, name, at, stacks),
    value: (script, name, at = rank) => valueAt(numbers, script, name, at),
  }
  if (attacker.championId === 115 && key !== 'AA' && key !== 'P' && context.counters.fuseReady != null) {
    const reduction = cast.spell('ZiggsPassiveBuff', 'SpellCdr', 1)
    context.counters.fuseReady = Math.max(context.time, after(context.counters.fuseReady, -reduction))
  }
  return rule(checkedHealth(cast, guard))
}

/** One line being played. Casts and delayed impacts share its clock. Ties resolve by order of creation. */
export function combat(input: Prepared, key: DamageLine['key'], window?: number, refund?: Cast['refund']) {
  const { scenario, enemy } = input
  const { championId, items, ranks } = scenario.attacker
  const isolated = key !== 'combo' && key !== 'fight'
  const notes = new Set(input.assumptions)
  const note = (code: string) => { notes.add(code) }
  const counters: Record<string, number> = Object.assign(Object.create(null), input.initial.counters)
  if (input.snapshots && key === 'fight') {
    premise({ note }, 'The fight stays in the starting form', 'A luta inteira usa a forma inicial')
  }
  const queue = impactQueue(input, counters, window ?? Infinity, note)
  const { events, byType } = queue

  /** The command is visible but must not cast again, refresh marks or proc items. */
  function idle(action: ComboStep, step: number, time: number) {
    if (isolated) return
    events.push({
      key: action.key, step, time, type: 'magic', raw: 0, damage: 0, source: action.key,
      absorbed: 0, healthLost: 0, healthAfter: queue.blurred ? null : queue.balance,
    })
  }

  /** `place` turns a delay from this action into an instant of the line. */
  function act(action: ComboStep, step: number, time: number, place: Place) {
    queue.flush(time)
    if (before(time, counters.channelUntil ?? 0)) refuse('timing')
    const stance = stanceOf(championId, action.key, action.conditions, counters)
    if (stance && step === 0 && input.initial.counters.form == null && input.initial.conditions.melee != null
      && input.initial.conditions.melee !== stance.melee) refuse('form')
    if (stance && key === 'fight' && stance.place !== input.initial.counters.form) refuse('form')
    const mini = championId === 150 && stance?.place === 0
    if (mini) premise({ note }, 'Gnar does not reach maximum Rage by himself', 'Gnar não chega à Fúria máxima sozinho')
    if (mini && action.key === 'R') {
      premise({ note }, 'R is only available in Mega form', 'O R só existe na forma Mega')
      return idle(action, step, time)
    }
    const role = roles[championId + action.key]
    if ((role === 'passive' || (mini && action.key === 'W')) && !isolated) {
      if (!ranks[action.key as AbilityKey]) refuse('unlearned')
      note('passiveStep')
      return idle(action, step, time)
    }
    const seen = role === 'attack' ? 'AA' : action.key
    const conditions = { ...input.initial.conditions, ...action.conditions }
    const snapshot = stance && input.snapshots?.get(stance.name)
    const current = snapshot ? { ...input, ...snapshot } : input
    const { own } = current
    if (stance) {
      conditions.form = stance.name
      conditions.melee = stance.melee
      for (const text of own.effects.assumptions ?? []) note(text)
    }
    const attacker = stance?.toggles ? { ...own.stats } : actionStats(current, counters, time, action, step, conditions).stats
    const armorReduction = before(time, counters.shredUntil ?? 0) ? numeric(counters.shredAmount) : 0
    if (action.conditions && ['souls', 'feastStacks', 'nasusStacks', 'silverStacks', 'shortFuse', 'splinters', 'deckStacks', 'soulHealth']
      .some(key => action.conditions?.[key] != null)) refuse('stacks')
    if (championId === 22 && action.key === 'AA' && before(time, counters.focusUntil ?? 0)
      && items.some(item => item.id === 3071)) refuse('timing')
    // Read once with the build, so a step cannot move it.
    if (readsOwnHealth.has(championId)
      && (conditions.attackerHealthFraction ?? 1) !== (input.initial.conditions.attackerHealthFraction ?? 1)) refuse('variant')
    const context: EffectContext = {
      key: action.key, itemId: action.itemId, time, step,
      attacker, target: enemy.stats, currentHealth: queue.balance, counters,
      conditions,
    }
    // The repeat window in our code came from a duration that has moved.
    if (input.numbers.stale?.has(action.key) && counters[repeatSlot(action.key, stance)] != null) refuse('changed')
    if (activation(championId, context, ranks.R, stance) === 'zero') return idle(action, step, time)
    const guard = queue.balance === 0 ? 'dead' : queue.blurred ? 'randomHealth' : undefined
    const amendments: Amendment[] = []
    const asks: Asks = { note, refund, stated: action.conditions, amend: change => amendments.push(change) }
    const hits: DamageHit[] = resolveCast(current, context, isolated, asks, guard)
    if (stance?.toggles) {
      changeForm(stance, counters)
      premise({ note }, 'R only changes form', 'O R só troca de forma')
      return idle(action, step, time)
    }
    context.key = seen
    beforeCast(current, context, hits[0]?.type)
    const contact = !stance || hits.length > 0
    const checked = checkedHealth(context, guard)
    const extra = own.effects.onCast?.(checked, hits)
    if (extra?.reason) refuse(extra.reason)
    if (extra?.hits) hits.push(...extra.hits)
    const response = enemy.effects.onCast?.(checked, hits)
    // Cocoon stuns without a damage event to carry it.
    if (championId === 60 && stance?.name === 'human' && action.key === 'E') controlOnHit(current, context)
    if (response?.reason) refuse(response.reason)
    if (response?.hits?.length || response?.amplify || response?.controls?.length || response?.refund) refuse('effect')
    // A kit whose own resource adds critical chance says when its strike is random.
    const random = counters.kitRandom === step + 1
    if (random) note('expected')
    queue.launch(hits, {
      key: action.key, seen, step, time, attacker, conditions, place, armorReduction,
      random: random || (scenario.crit === 'average' && attacker.critChance > 0 && attacker.critChance < 1),
      amplify: type => numeric(extra?.amplify?.[type] ?? 0),
      scale: type => numeric(extra?.multipliers?.[type] ?? 1) * numeric(response?.multipliers?.[type] ?? 1),
      first: contact ? event => controlOnHit(current, context, event) : undefined,
    })
    for (const change of amendments) queue.amend(change, place)
    queue.control(extra?.controls, conditions, place)
    if (extra?.refund) refund?.(extra.refund)
  }

  /** What happened up to the kill, for a line that cannot go past it. */
  function fallen(): DamageLine | undefined {
    const kill = events.findIndex(event => event.healthAfter === 0)
    if (kill < 0) return
    events.length = kill + 1
    for (const type of Object.keys(byType) as (keyof typeof byType)[])
      byType[type] = events.reduce((sum, event) => sum + (event.type === type ? event.damage : 0), 0)
    note('untilKill')
    return summary()
  }

  function finish() {
    queue.flush(Infinity)
    return summary()
  }

  function summary(): DamageLine {
    const total = numeric(byType.physical + byType.magic + byType.true)
    const healthLost = queue.blurred ? null : input.health - queue.balance
    if (queue.blurred) note('randomHealth')
    return {
      key, state: events.length ? 'estimated' : 'noDamage', reason: null,
      coverage: notes.has('direct') || notes.has('burst') ? 'impact' : 'full',
      total, byType, healthLost, healthLostPercent: healthLost == null ? null : healthLost / input.health,
      events, assumptions: [...notes],
    }
  }

  return {
    act, finish, fallen, note, counters, flush: queue.flush,
    get balance() { return queue.balance },
    get blurred() { return queue.blurred },
  }
}

/** When the last channel or cast that holds the champion ends. Alpha Strike and the casts of Gwen and Viego let some buttons through. */
function busyUntil({ channelUntil = 0, castUntil = 0, alphaUntil = 0 }: Readonly<Record<string, number>>) {
  return Math.max(channelUntil, castUntil, alphaUntil)
}

/**
 * A step without a delay waits for the previous channel or cast to end. A stated delay is kept.
 * Once the target is dead, a step that reads its health ends the line at the kill.
 */
export function sequence(input: Prepared, key: DamageLine['key'], steps: ComboStep[]): DamageLine {
  if (!steps.length || steps.length > 32) refuse('combo')
  const line = combat(input, key)
  const offsets: number[] = []
  try {
    for (const [step, action] of steps.entries()) {
      const delay = numeric(action.delay ?? 0, 'timing')
      if (delay < 0 || delay > 120) refuse('timing')
      if (delay) offsets.push(delay)
      const busy = busyUntil(line.counters)
      if (action.delay == null && before(instant(offsets), busy)) {
        offsets.push(elapsed(busy, instant(offsets)))
        line.note('channelWait')
      }
      const time = instant(offsets)
      line.act(action, step, time, wait => wait ? instant([...offsets, wait]) : time)
      // Hyper Charge alone includes its attacks. A combo supplies its own AA steps.
      if (key === 'W' && input.scenario.attacker.championId === 126 && input.initial.conditions.form === 'cannon') {
        const swing = attackPace(input, line)
        const shots = numeric(line.counters.charged)
        let at = time
        for (let shot = 1; shot <= shots; shot++) {
          if (!before(at, line.counters.chargedUntil!)) refuse('timing')
          at = swing(step + shot, at).next
        }
      }
    }
    return line.finish()
  }
  catch (error) {
    const cut = failure(error) === 'dead' ? line.fallen() : undefined
    if (!cut) throw error
    return { ...cut, assumptions: [...cut.assumptions, `killStep:${cut.events.at(-1)!.step + 1}`] }
  }
}

export function attempt(key: DamageLine['key'], play: () => DamageLine) {
  try {
    return play()
  }
  catch (error) {
    return unavailable(key, failure(error))
  }
}

export function simulate(input: Prepared, key: DamageLine['key'], steps: ComboStep[]) {
  return attempt(key, () => sequence(input, key, steps))
}
