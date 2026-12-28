import type { DamageHit } from '../types'
import type { Cast, Kit } from './rule'
import { after, before } from '../clock'
import { refuse } from '../errors'
import { critMultiplier } from '../stats'
import { frenzy, premise } from './impacts'
import { attack, hit, utility } from './rule'

/** Sources as in batch04-fighters.ts. */

const running = (c: Cast, mark: string) => before(c.time, c.counters[mark] ?? 0)

/** Nothing else starts during a cast that keeps the champion from attacking. */
function free(c: Cast) {
  if (running(c, 'castUntil')) refuse('timing')
}

// 887. A Thousand Cuts, on attacks, the centre of Snip Snip! and Needlework.
function cuts(c: Cast, delay = 0): DamageHit {
  const amount = c.spell('GwenP', 'PercentHealth1000Cuts', 1) * c.target.health
  return { ...hit('magic', amount, 'P'), tag: 'proc', ...(delay ? { delay } : {}) }
}

/** An attack of Gwen, with the bonus of Skip 'n Slash while it lasts. Each one gives a Snippy stack. */
function slash(c: Cast): DamageHit[] {
  const held = running(c, 'snippyUntil') ? c.counters.snippy ?? 0 : 0
  // Four stacks at most (client text).
  c.counters.snippy = Math.min(4, held + 1)
  c.counters.snippyUntil = after(c.time, c.value('GwenQ', 'BuffDuration', 1))
  const hits = [...attack(c), cuts(c)]
  if (!running(c, 'skipUntil')) return hits
  if (!c.counters.skipRefunded) {
    c.counters.skipRefunded = 1
    c.refund?.({ keys: ['E'], remaining: 1 - c.value('GwenE', 'CDRefund', c.ranks.E) })
  }
  return [...hits, { ...hit('magic', c.spell('GwenE', 'OnHitDamage', c.ranks.E), 'E'), tag: 'proc' }]
}

export const gwen: Kit = {
  AA: (c) => {
    free(c)
    return slash(c)
  },
  // One snip, one more per stack, then the last. The page times the first and the last,
  // the ones between are spread evenly.
  Q: (c) => {
    free(c)
    const script = 'GwenQ'
    const centre = c.conditions.center !== false
    if (centre) premise(c, 'Q: the target is in the centre of each snip', 'Q: o alvo fica no centro de cada tesourada')
    else premise(c, 'Q: the target is off centre', 'Q: o alvo fica fora do centro')
    const stacks = running(c, 'snippyUntil') ? c.counters.snippy ?? 0 : 0
    premise(c, `Q: Snippy stacks spent: ${stacks}`, `Q: cargas de Tesouradas gastas: ${stacks}`)
    c.counters.snippy = 0
    const end = 0.5
    c.counters.castUntil = after(c.time, end)
    const share = c.value(script, 'TrueDamageConversion')
    const snip = (amount: number, delay: number): DamageHit[] => centre
      ? [{ ...hit('true', amount * share), delay }, { ...hit('magic', amount * (1 - share)), delay }, cuts(c, delay)]
      : [{ ...hit('magic', amount), delay }]
    const small = c.spell(script, 'MiniSwipeDamage')
    const first = 0.132
    return [
      ...Array.from({ length: stacks + 1 }, (_, i) => snip(small, first + i * (end - first) / (stacks + 1))).flat(),
      ...snip(c.spell(script, 'FinalSwipeDamage'), end),
    ]
  },
  W: utility,
  E: (c) => {
    const duration = c.value('GwenE', 'BuffDuration')
    c.counters.skipUntil = after(c.time, duration)
    c.counters.skipRefunded = 0
    frenzy(c, c.spell('GwenE', 'BonusAttackSpeed'), duration)
    if (!c.isolated) return []
    premise(c, 'E: one attack with its bonus', 'E: um ataque com o bônus')
    return slash(c)
  },
  // Three casts: 1, 3 and 5 needles. The client gives 6 s to recast, the ability page 8 s.
  R: (c) => {
    free(c)
    const last = c.counters.needleAt
    let cast = 1
    if (last != null && c.counters.needleCasts! < 3 && before(c.time, after(last, 8))) {
      if (before(c.time, after(last, c.value('GwenR', 'LockoutTime')))) refuse('timing')
      if (!before(c.time, after(last, 6))) refuse('timing')
      cast = c.counters.needleCasts! + 1
    }
    c.counters.needleAt = c.time
    c.counters.needleCasts = cast
    if (c.isolated) premise(c, 'R: the first of its three casts', 'R: o primeiro dos três usos')
    // The needles leave at the end of the cast, 0.25 s for the first and 0.5 s for the others.
    const delay = cast === 1 ? 0.25 : 0.5
    c.counters.castUntil = after(c.time, delay)
    const amount = c.spell('GwenR', 'TotalDamage')
    return Array.from({ length: 2 * cast - 1 }, () => [{ ...hit('magic', amount), delay }, cuts(c, delay)]).flat()
  },
}

function bite(counters: Record<string, number>, health: number): DamageHit {
  const amount = Math.max(counters.ruinFloor!, counters.ruinShare! * health) * counters.ruinCrit!
  return { ...hit('physical', amount, 'Q'), canCrit: true, tag: 'proc' }
}

// 234. Blade of the Ruined King's passive: current health on every hit that applies on-hit.
function ruin(c: Cast, delay = 0): DamageHit[] {
  const rank = c.ranks.Q
  if (!rank) return []
  premise(c, 'The Q passive reads the health from before the strike that carries it',
    'A passiva do Q usa a vida de antes do golpe que a leva')
  const chance = c.crit === 'always' ? 1 : c.crit === 'never' ? 0 : Math.min(1, c.stats.critChance)
  c.counters.ruinCrit = 1 + chance * c.value('ViegoQ', 'HealthCritMod', rank) * (c.stats.critDamage - 1)
  c.counters.ruinShare = c.spell('ViegoQ', 'TotalPercentHealthOnHit', rank)
  c.counters.ruinFloor = c.value('ViegoQ', 'MinDamageOnHit', rank)
  return [{ ...bite(c.counters, c.currentHealth), ...(delay ? { delay } : {}) }]
}

/** Abilities that damage mark the target. The next hit on it strikes a second time. */
function mark(c: Cast) {
  if (c.ranks.Q) c.counters.ruinedUntil = after(c.time, c.value('ViegoQ', 'MarkDuration', c.ranks.Q))
}

function second(c: Cast, delay = 0): DamageHit[] {
  if (!running(c, 'ruinedUntil')) return []
  c.counters.ruinedUntil = 0
  const amount = c.spell('ViegoQ', 'SecondAttackDamage', c.ranks.Q) * critMultiplier(c.stats, c.crit)
  const strike: DamageHit = { ...hit('physical', amount, 'Q'), attack: true, onHit: true, tag: 'basic' }
  const struck = [{ ...strike, ...(delay ? { delay } : {}) }]
  const chance = c.stats.critChance
  // Its passive is added once the first strike lands (afterImpact).
  if (c.crit !== 'average' || chance <= 0 || chance >= 1) {
    c.counters.secondAt = c.step + 1
    return struck
  }
  premise(c, 'Average critical strikes: the second strike reads the health from before the attack',
    'Crítico médio: o segundo golpe usa a vida de antes do ataque')
  return [...struck, ...ruin(c, delay)]
}

// Possession borrows another champion's kit and is not modelled.
export const viego: Kit = {
  AA: (c) => {
    free(c)
    return [...attack(c), ...ruin(c), ...second(c)]
  },
  Q: (c) => {
    free(c)
    const amount = c.spell('ViegoQ', 'TotalDamage')
    mark(c)
    return [hit('physical', amount)]
  },
  W: (c) => {
    free(c)
    mark(c)
    return [hit('magic', c.spell('ViegoW', 'TotalDamage'))]
  },
  E: (c) => {
    premise(c, 'Viego stays inside the Mist', 'Viego fica dentro da Névoa')
    frenzy(c, c.value('ViegoE', 'AttackSpeed'), c.value('ViegoE', 'MistDuration'))
    return []
  },
  // Blinks over 0.5 s, then strikes as an attack would: on-hit effects and the mark.
  R: (c) => {
    free(c)
    const delay = 0.5
    c.counters.castUntil = after(c.time, delay)
    const missing = c.spell('ViegoR', 'TotalPercentHealth') / 100 * Math.max(0, c.target.health - c.currentHealth)
    const amount = c.spell('ViegoR', 'TotalDamage') + missing
    return [{ ...hit('physical', amount), onHit: true, tag: 'both', delay }, ...ruin(c, delay), ...second(c, delay)]
  },
  // The second strike reads what the first one left: the attack or R, then the passive on it.
  afterImpact: (outcome) => {
    const { counters, source, key, step } = outcome
    if (counters.secondAt !== step + 1) return undefined
    const first = source === key
    if (!first && (source !== 'Q' || outcome.attack)) return undefined
    const left = outcome.healthAfter
    if (first && left > 0) return undefined
    // A dead target is owed no more current health.
    counters.secondAt = 0
    return left > 0 ? { hits: [bite(counters, left)] } : undefined
  },
}
