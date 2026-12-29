import type { DamageHit } from '../types'
import type { Cast, Kit } from './rule'
import { after, before } from '../clock'
import { refuse } from '../errors'
import { critMultiplier } from '../stats'
import { frenzy, premise } from './impacts'
import { attack, count, hit } from './rule'

/** Sources as in batch04-fighters.ts. */

const running = (c: Cast, mark: string) => before(c.time, c.counters[mark] ?? 0)

/**
 * 2. A hit on a champion during Ragnarok raises the time left up to 2.5 s
 * ("increased by and up to 2.5 seconds", ability page).
 */
function extend(c: Cast) {
  if (!running(c, 'ragnarokUntil')) return
  const until = Math.max(c.counters.ragnarokUntil!, after(c.time, c.value('OlafRagnarok', 'DurationExtension', 1)))
  c.counters.ragnarokUntil = c.counters.kitADUntil = c.counters.kitAttackUntil = until
}

export const olaf: Kit = {
  // Berserker Rage reads Olaf's own health and is applied with the build.
  AA: (c) => {
    c.refund?.({ keys: ['E'], seconds: c.value('OlafRecklessStrike', 'ChampionRefresh', 1) })
    extend(c)
    return attack(c)
  },
  Q: (c) => {
    const script = 'OlafAxeThrowCast'
    const amount = c.spell(script, 'TotalDamage')
    c.counters.shredUntil = after(c.time, c.value(script, 'DebuffDuration'))
    c.counters.shredAmount = c.value(script, 'ShredAmount')
    premise(c, 'Q armor reduction starts after its own hit', 'A redução de armadura do Q começa depois do próprio golpe')
    return [hit('physical', amount)]
  },
  W: (c) => {
    frenzy(c, c.value('OlafFrenziedStrikes', 'Attackspeed'), c.value('OlafFrenziedStrikes', 'Duration'))
    return []
  },
  E: (c) => {
    premise(c, 'E: its health cost does not add to Berserker Rage', 'E: o custo de vida não soma à Fúria Berserker')
    const amount = c.spell('OlafRecklessStrike', 'TotalDamage')
    extend(c)
    return [hit('true', amount)]
  },
  // The flat bonus, then a quarter of all attack damage, that bonus included (ability page notes).
  R: (c) => {
    const script = 'OlafRagnarok'
    const until = after(c.time, c.value(script, 'Duration'))
    c.counters.kitAD = c.value(script, 'FlatAD')
    c.counters.kitAttackRatio = c.value(script, 'PercentTotalADAmp')
    c.counters.ragnarokUntil = c.counters.kitADUntil = c.counters.kitAttackUntil = until
    return []
  },
}

/** Devastating Charge is the attack itself plus its own damage, which takes no critical strike. */
function devastate(c: Cast): DamageHit {
  // E already read the scenario default. Only an explicit choice on the attack overrides it.
  const charged = c.isolated ? c.conditions.charged : c.stated?.charged ?? (c.counters.chargeFull === 1)
  const full = charged === true
  if (full) premise(c, 'E: charged over the full distance', 'E: carregado na distância máxima')
  else premise(c, 'E: the shortest charge', 'E: a menor carga')
  premise(c, 'Warpath counts no move speed from E on this hit', 'O golpe do E não soma a velocidade do E à passiva')
  const amount = c.stats.attackDamage * critMultiplier(c.stats, c.crit)
    + c.spell('HecarimRamp', full ? 'MaxDamage' : 'MinDamage', c.ranks.E)
  return { ...hit('physical', amount, 'E'), attack: true, onHit: true, tag: 'both' }
}

/** Rampage stacks now held. After their time they leave one a second. */
function rampage(c: Cast) {
  const held = c.counters.rampage ?? 0
  const until = c.counters.rampageUntil
  if (until == null || before(c.time, until)) return held
  if (before(c.time, after(until, held))) refuse('timing')
  return 0
}

// 120. Warpath turns bonus move speed into attack damage and is applied with the build.
export const hecarim: Kit = {
  AA: (c) => {
    if (!running(c, 'chargeUntil')) return attack(c)
    c.counters.chargeUntil = 0
    return [devastate(c)]
  },
  Q: (c) => {
    // Warpath would read the move speed of E, which grows while it runs.
    if (running(c, 'chargeUntil')) refuse('timing')
    const script = 'HecarimRapidSlash'
    const value = (name: string) => c.value(script, name)
    const held = rampage(c)
    const amount = c.spell(script, 'Damage') * (1 + held * c.spell(script, 'RampageBonusDamagePerc') / 100)
    const next = Math.min(value('MaxStacks'), held + 1)
    c.counters.rampage = next
    c.counters.rampageUntil = after(c.time, value('BuffDuration'))
    c.refund?.({ keys: ['Q'], seconds: next * value('RampageCooldownReduction'), hasted: true })
    return [hit('physical', amount)]
  },
  // The file ticks every 0.5 s, the ability page every second: the total is the same.
  W: (c) => {
    premise(c, 'The target stays inside W', 'O alvo fica dentro do W')
    const script = 'HecarimW'
    const every = c.value(script, 'TickTime')
    const ticks = count(Math.round(c.value(script, 'BuffDuration') / every), 1, 16)
    const each = c.spell(script, 'TotalDamage') / ticks
    return Array.from({ length: ticks }, (_, i): DamageHit =>
      ({ ...hit('magic', each), delay: (i + 1) * every, periodic: true }))
  },
  E: (c) => {
    if (c.isolated) {
      c.counters.kitSwing = c.step + 1
      return [devastate(c)]
    }
    c.counters.chargeUntil = after(c.time, c.value('HecarimRamp', 'Duration'))
    c.counters.chargeFull = c.conditions.charged === true ? 1 : 0
    premise(c, 'E: its damage comes with the next attack', 'E: o dano sai no próximo ataque')
    return []
  },
  R: (c) => {
    premise(c, 'R: the riders pass through the target', 'R: os cavaleiros atravessam o alvo')
    return [hit('magic', c.spell('HecarimUlt', 'DamageDone'))]
  },
}
