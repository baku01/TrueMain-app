import type { DamageHit } from '../types'
import type { Cast, Kit } from './rule'
import { after, before } from '../clock'
import { refuse } from '../errors'
import { critMultiplier } from '../stats'
import { frenzy, premise } from './impacts'
import { attack, count, hit } from './rule'

/** Sources as in batch04-fighters.ts. */

const running = (c: Cast, mark: string) => before(c.time, c.counters[mark] ?? 0)

// Items of the engine that act when a hit applies on-hit. Alpha Strike applies them at 75% and less.
// What Alpha Strike would set off beyond the plain on-hit damage, which its hits carry as a share.
// It applies no on-attack effect, so Guinsoo gains no stack and no Phantom Hit from it.
const contactItems = [2015, 2510, 3057, 3078, 3087, 3094, 3095, 3100, 3179, 3181,
  3508, 3742, 3748, 3877, 6610, 6662, 6672, 6699]

// 11. Wuju Style adds true damage on-hit while it lasts.
function wuju(c: Cast, share = 1, delay = 0): DamageHit[] {
  if (!running(c, 'wujuUntil')) return []
  const amount = c.spell('WujuStyle', 'TotalDamage', c.ranks.E) * share
  return [{ ...hit('true', amount, 'E'), tag: 'proc', ...(delay ? { delay } : {}) }]
}

/** Yi cannot act while Alpha Strike runs, except for E and R (ability page). */
function free(c: Cast) {
  if (running(c, 'alphaUntil')) refuse('timing')
}

function thrust(c: Cast): DamageHit[] {
  c.refund?.({ keys: ['Q'], seconds: c.value('AlphaStrike', 'BasicAttackCDR', 1) })
  if (c.counters.doubleStrikeUntil == null) {
    premise(c, 'No Double Strike stack at the start', 'Sem carga do Golpe Duplo no início')
  }
  const full = c.value('MasterYiPassive', 'AttackCount', 1) - 1
  const held = running(c, 'doubleStrikeUntil') ? c.counters.doubleStrike ?? 0 : 0
  // The second strike spends a full counter and adds the first stack of the next one.
  c.counters.doubleStrike = held < full ? held + 1 : 1
  c.counters.doubleStrikeUntil = after(c.time, c.value('MasterYiPassive', 'StackDuration', 1))
  const first = [...attack(c), ...wuju(c)]
  if (held < full) return first
  const amount = c.spell('MasterYiPassive', 'TotalDamage', 1) * critMultiplier(c.stats, c.crit)
  return [...first, { ...hit('physical', amount, 'P'), attack: true, onHit: true, tag: 'basic' }, ...wuju(c)]
}

export const masteryi: Kit = {
  AA: (c) => {
    free(c)
    return thrust(c)
  },
  // The first mark is the primary target and lands last, as Yi reappears. Times from the ability page.
  Q: (c) => {
    free(c)
    if (c.build.items.some(item => contactItems.includes(item.id))) refuse('effect')
    premise(c, 'Q: all four strikes on the target', 'Q: os quatro golpes no alvo')
    const script = 'AlphaStrike'
    const value = (name: string) => c.value(script, name)
    const marks = count(value('AlphaStrikeBounces'), 1, 8)
    const critical = 1 + value('BonusCritDamageRatio') * (critMultiplier(c.stats, c.crit) - 1)
    const onHit = value('BaseOnHitMultiplier')
    const landing = 1.087
    const primary = c.spell(script, 'TotalDamage') * critical
    const lesser = c.spell(script, 'SubesquentDamage') * critical
    const repeated = onHit * value('SubsequentHitMultiplier')
    const later = Array.from({ length: marks - 1 }, (_, i) => (i + 2) / 5)
    const hits: DamageHit[] = [
      { ...hit('physical', primary), delay: landing, canCrit: true, onHitShare: onHit },
      ...later.map((delay): DamageHit => ({ ...hit('physical', lesser), delay, canCrit: true, onHitShare: repeated })),
      ...wuju(c, onHit, landing),
      ...later.flatMap(delay => wuju(c, repeated, delay)),
    ]
    c.counters.alphaUntil = after(c.time, landing)
    // Each strike refreshes Wuju Style and Highlander.
    if (running(c, 'wujuUntil')) c.counters.wujuUntil = after(c.time, landing + c.value('WujuStyle', 'Duration', 1))
    if (running(c, 'kitSpeedUntil')) c.counters.kitSpeedUntil = after(c.time, landing + c.value('Highlander', 'RDuration', 1))
    return hits
  },
  // Kept on, Meditate would pause Wuju Style and Highlander and build Double Strike stacks.
  W: (c) => {
    free(c)
    premise(c, 'Meditate is cancelled at once: no stack and no pause',
      'A Meditação é cancelada na hora: sem carga e sem pausa')
    return []
  },
  E: (c) => {
    if (running(c, 'wujuUntil')) refuse('timing')
    c.counters.wujuUntil = after(c.time, c.value('WujuStyle', 'Duration'))
    if (!c.isolated) return []
    premise(c, 'E: one attack with its bonus', 'E: um ataque com o bônus')
    return [...attack(c), ...wuju(c)]
  },
  R: (c) => {
    frenzy(c, c.value('Highlander', 'RASBonus') / 100, c.value('Highlander', 'RDuration'))
    return []
  },
}

// 23. Fury is followed in steps of 5 up to 100, each held with its probability.
const levels = Array.from({ length: 21 }, (_, i) => i * 5)

function spread(c: Cast, move: (fury: number) => [fury: number, share: number][]) {
  const next: Record<number, number> = {}
  for (const fury of levels) {
    const weight = c.counters['fury' + fury] ?? 0
    if (!weight) continue
    for (const [to, share] of move(fury)) {
      const capped = Math.min(100, to)
      next[capped] = (next[capped] ?? 0) + weight * share
    }
  }
  for (const fury of levels) c.counters['fury' + fury] = next[fury] ?? 0
}

/** Read the Fury held at the start once. It fades after 8 s without damage (ability page). */
function fury(c: Cast) {
  if (c.counters.furyAt == null) {
    const start = count(c.conditions.fury ?? 0, 0, 100)
    if (start % 5) refuse('stacks')
    premise(c, `Fury at the start: ${start}`, `Fúria no início: ${start}`)
    c.counters['fury' + start] = 1
    c.counters.furyAt = 0
  }
  if (!before(c.time, after(c.counters.furyAt, 8))) refuse('timing')
  c.counters.furyAt = c.time
}

function gain(c: Cast, amount: number) {
  fury(c)
  spread(c, held => [[held + amount, 1]])
}

export const tryndamere: Kit = {
  // Each attack gives 5 Fury, a critical one 10 (ability page). Fury adds critical chance.
  AA: (c) => {
    fury(c)
    const perPoint = c.spell('TryndamerePassive', 'PassiveCritConversionTooltip', 1) / 100
    let multiplier = 0
    let critical = 0
    spread(c, (held) => {
      const chance = Math.min(1, c.stats.critChance + held * perPoint)
      const share = c.crit === 'always' ? 1 : c.crit === 'never' ? 0 : chance
      const weight = c.counters['fury' + held]!
      multiplier += weight * critMultiplier({ ...c.stats, critChance: chance }, c.crit)
      critical += weight * share
      return [[held + 10, share], [held + 5, 1 - share]]
    })
    // Fury's chance can make a strike random although the items give none.
    if (critical > 0 && critical < 1) c.counters.kitRandom = c.step + 1
    if (c.crit === 'always') c.refund?.({ keys: ['E'], seconds: c.value('TryndamereE', 'ChampCDRefund', 1) })
    return [{ ...hit('physical', c.stats.attackDamage * multiplier), attack: true, onHit: true }]
  },
  // Bloodlust spends all Fury to heal. Its passive attack damage is applied with the build.
  Q: (c) => {
    fury(c)
    spread(c, () => [[0, 1]])
    return []
  },
  W: () => [],
  E: (c) => {
    gain(c, c.value('TryndamereE', 'ChampFuryGain'))
    return [hit('physical', c.spell('TryndamereE', 'TotalDamage'))]
  },
  R: (c) => {
    gain(c, c.value('UndyingRage', 'TryndRFuryGain'))
    return []
  },
}
