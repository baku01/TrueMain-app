import type { DamageHit } from '../types'
import type { Cast, Kit, Rule } from './rule'
import { championStat } from '../champion-stats'
import { after, before, elapsed } from '../clock'
import { positive, refuse } from '../errors'
import { calculateSpell } from '../formula'
import { growth } from '../stats'
import { premise } from './impacts'
import { attack, count, hit, magic, utility } from './rule'

// Tags: `spelleffects` and the notes of https://wiki.leagueoflegends.com/en-us/Template:Data_{champion}/{ability}

function nonCritical(c: Cast) {
  if (c.crit === 'always' || (c.crit === 'average' && c.stats.critChance > 0)) refuse('effect')
  c.note('empowered')
}

export const garen: Kit = {
  AA: attack,
  Q: (c) => {
    nonCritical(c)
    return [{ ...hit('physical', c.spell('GarenQ', 'TotalDamage')), attack: true, onHit: true, tag: 'both' }]
  },
  W: utility,
  E: (c) => {
    const shredded = c.counters.shredUntil ?? 0
    // A saved aggregate must never survive a different inventory in search.
    const legacy = c.equipped ? undefined : c.conditions.itemAttackSpeed ?? (c.stats.attackSpeed === c.base.attackSpeed ? 0 : undefined)
    const items = c.speed.itemAttackSpeed ?? legacy
    if (typeof items !== 'number' || !Number.isFinite(items) || items < 0 || items > 3) refuse('effect')
    const value = (name: string) => c.value('GarenE', name)
    const speed = items + growth(c.level) * championStat(c.numbers, 'attackspeedperlevel') / 100
    const extra = Math.floor(speed / positive(value('ASPerTick'), 'formula'))
    const spins = count(value('NumTicks') + extra, 1, 64)
    const normal = c.spell('GarenE', 'TotalDamage')
    const chance = c.crit === 'never' ? 0 : c.crit === 'always' ? 1 : c.stats.critChance
    const perSpin = chance ? normal + chance * (c.spell('GarenE', 'CriticalDamage') - normal) : normal
    const amount = perSpin * (1 + value('NearestEnemyBonus'))
    const threshold = count(value('StacksToShred'), 1, spins)
    const reduction = value('ShredAmount')
    const duration = positive(value('Duration'), 'timing')
    c.note('judgment')
    if (before(c.time, shredded)) c.note('judgmentCount')
    c.counters.channelUntil = after(c.time, duration)
    const lastRefresh = spins === threshold ? threshold : 1 + threshold * Math.floor((spins - 1) / threshold)
    c.counters.shredUntil = after(c.time, duration * lastRefresh / spins + value('ShredDuration'))
    c.counters.shredAmount = reduction
    return Array.from({ length: spins }, (_, i) => {
      const delay = duration * (i + 1) / spins
      const reduced = i >= threshold || before(after(c.time, delay), shredded)
      return { ...hit('physical', amount), delay, canCrit: true, armorReductionPercent: reduced ? reduction : 0 }
    })
  },
  R: (c) => {
    const missing = c.target.health - c.currentHealth
    return [hit('true', c.value('GarenR', 'BaseDamage') + missing * c.value('GarenR', 'ExecuteDamage'))]
  },
}

const hemo = 'DariusHemoMarker'

// Hemorrhage grants Noxian Might after the fifth hit. Its bleed sees the bonus, the hit itself does not.
function bleedDamage(c: Cast, stacks: number, maximum: number) {
  if (stacks < maximum) return c.spell(hemo, 'BleedDamagePerStack', 1)
  // Overlord's Retribution reads all AD at build time, before this bonus.
  if (c.build.items.some(item => item.id === 2501) && (c.conditions.attackerHealthFraction ?? 1) !== 1) refuse('effect')
  const active = before(c.time, c.counters.kitADUntil ?? 0)
  const bonus = c.spell(hemo, 'NoxianMightBonusAD', 1)
  c.counters.kitAD = bonus
  c.counters.kitADUntil = c.counters.hemoUntil!
  premise(c, 'At full stacks Noxian Might boosts the bleed and subsequent hits',
    'Com as cargas completas, o Poder de Noxus aumenta o sangramento e os golpes seguintes')
  if (active) return c.spell(hemo, 'BleedDamagePerStack', 1)
  const stats = { ...c.stats, attackDamage: c.stats.attackDamage + bonus }
  return calculateSpell({ numbers: c.numbers, level: c.level, base: c.base, stats }, hemo, 'BleedDamagePerStack', 1)
}

// Decimate's handle neither adds nor refreshes a stack. Noxian Guillotine reads stacks before adding its own.
function bleeding(rule: (c: Cast, stacks: number) => DamageHit[]): Rule {
  return (c) => {
    const { counters, time } = c
    const duration = positive(c.value(hemo, 'BleedDuration', 1), 'timing')
    const maximum = count(c.value(hemo, 'MaxStacks', 1), 1, 5)
    if (counters.hemoUntil == null) {
      const stated = count(c.conditions.bleedStacks ?? 0, 0, maximum)
      // Starting at five does not tell us how much of Noxian Might is left.
      if (stated === maximum) refuse('passive')
      premise(c, `Initial Hemorrhage stacks: ${stated}. Bleed counted from the first application in this line`,
        `Cargas iniciais de Hemorragia: ${stated}. Sangramento contado a partir da primeira aplicação nesta sequência`)
      counters.hemo = stated
      counters.hemoUntil = duration
    }
    const held = before(time, counters.hemoUntil) ? counters.hemo! : 0
    const hits = rule(c, held)
    if (c.key === 'Q' && !c.conditions.blade) return hits
    counters.hemo = Math.min(held + 1, maximum)
    counters.hemoUntil = after(time, duration)
    // SecondsPerTick is 1.26 in the file. Hemorrhage specifies four equal ticks in 5 s (1.25 s).
    const period = positive(c.value(hemo, 'SecondsPerTick', 1), 'timing')
    const ticks = count(Math.round(duration / period), 1, 32)
    const every = duration / ticks
    const amount = bleedDamage(c, counters.hemo, maximum) * counters.hemo / ticks
    // A refresh keeps the running clock. The queue has already paid any tick tied with this hit.
    let next = held && counters.hemoNext != null ? counters.hemoNext : after(time, every)
    for (let i = 0; i < ticks && !before(time, next); i++) next = after(next, every)
    if (!before(time, next)) refuse('timing')
    counters.hemoNext = next
    for (let i = 0; i < ticks; i++) {
      const delay = elapsed(after(next, i * every), time)
      hits.push({ ...hit('physical', amount, 'P'), delay, tag: 'proc', renew: { group: 'hemorrhage' } })
    }
    return hits
  }
}

export const darius: Kit = {
  AA: bleeding(attack),
  Q: bleeding((c) => {
    if (typeof c.conditions.blade !== 'boolean') refuse('variant')
    return [hit('physical', c.spell('DariusCleave', c.conditions.blade ? 'BladeDamage' : 'HandleDamage'))]
  }),
  W: bleeding((c) => {
    nonCritical(c)
    const amount = c.spell('DariusNoxianTacticsONH', 'EmpoweredAttackDamage')
    return [{ ...hit('physical', amount), attack: true, onHit: true, tag: 'both' }]
  }),
  E: utility,
  R: bleeding((c, stacks) => {
    const bonus = c.value('DariusExecute', 'RDamagePercentPerHemoStack')
    const amount = c.spell('DariusExecute', 'Damage') * (1 + bonus * stacks)
    return [hit('true', amount)]
  }),
}

export const nasus: Kit = {
  AA: attack,
  Q: (c) => {
    c.note('empowered')
    const stacks = count(c.conditions.nasusStacks, 0, Number.MAX_SAFE_INTEGER)
    const chance = c.crit === 'never' ? 0 : c.crit === 'always' ? 1 : c.stats.critChance
    const normal = c.spell('NasusQ', 'TotalDamage', c.rank, stacks)
    const amount = chance ? normal + chance * (c.spell('NasusQ', 'CritDamage', c.rank, stacks) - normal) : normal
    return [{ ...hit('physical', amount), attack: true, onHit: true, tag: 'both' }]
  },
  W: utility,
  // Spirit Fire (wiki): the armor reduction holds while the target stays in the fire, and 1 s more.
  E: (c) => {
    if (!c.isolated) {
      premise(c, 'What follows E lands while the target stands in Spirit Fire',
        'O que vem depois do E acerta com o alvo dentro do Fogo Espiritual')
    }
    c.counters.shredUntil = after(c.time, c.value('NasusE', 'Duration') + 1)
    c.counters.shredAmount = -c.value('NasusE', 'ArmorShredPercent')
    const ticks = count(c.value('NasusE', 'Duration'), 1, 32)
    const tick = c.spell('NasusE', 'TotalDotDamage') / ticks
    c.note('zone')
    return [hit('magic', c.spell('NasusE', 'InitialDamage')),
      ...Array.from({ length: ticks }, (_, i) => ({ ...hit('magic', tick), delay: i + 1 }))]
  },
  // Fury of the Sands halves Q's cooldown in a rotation. Both DamageCalc and the cap are per second.
  R: (c) => {
    if (c.refund) refuse('ability')
    const duration = positive(c.value('NasusR', 'Duration'), 'timing')
    const seconds = count(c.conditions.rSeconds ?? duration, 1, duration)
    const every = positive(c.value('NasusR', 'TickRate'), 'timing')
    const ticks = count(seconds / every, 1, 64)
    const perSecond = Math.min(c.value('NasusR', 'MaxDamageCap'), c.spell('NasusR', 'DamageCalc') * c.target.health)
    premise(c, `The target stays in the aura of R for ${seconds} s`, `O alvo fica na aura do R por ${seconds} s`)
    c.counters.kitHealth = c.value('NasusR', 'BonusHealth')
    c.counters.kitHealthUntil = after(c.time, duration)
    return Array.from({ length: ticks }, (_, i): DamageHit => ({
      ...hit('magic', perSecond * every), delay: (i + 1) * every, periodic: true, tag: 'ability',
    }))
  },
}

function spikes(c: Cast) {
  const stacks = count(c.conditions.feastStacks, 0, 1000)
  const flat = c.spell('VorpalSpikes', 'FlatDamageCalc', c.ranks.E)
  const ratio = c.spell('VorpalSpikes', 'MaxHealthPercentCalc', c.ranks.E, stacks)
  return { ...hit('magic', flat + ratio * c.target.health, 'E'), tag: 'ability' as const }
}

export const chogath: Kit = {
  AA: (c) => {
    const hits = attack(c)
    const left = c.counters.spikes ?? 0
    if (left && before(c.time, c.counters.spikesUntil ?? 0)) {
      hits.push(spikes(c))
      c.counters.spikes = left - 1
    }
    return hits
  },
  Q: magic('Rupture', 'TotalDamageTooltip'),
  W: magic('FeralScream', 'TotalDamageTooltip'),
  E: (c) => {
    if (c.isolated) {
      c.note('spike')
      return [spikes(c)]
    }
    c.counters.spikes = count(c.value('VorpalSpikes', 'MaximumAttacks'), 1, 3)
    c.counters.spikesUntil = after(c.time, c.value('VorpalSpikes', 'BuffDuration'))
    return []
  },
  R: (c) => {
    if (c.conditions.feastStacks !== (c.counters.feastApplied ?? 0)) refuse('stacks')
    return [hit('true', c.spell('Feast', 'RDamage'))]
  },
}

/** Whether she is a cougar now: what the step states, then what R left, then the start of the line. */
function cougar(c: Cast) {
  const stated = c.stated?.form
  const form = stated ?? c.conditions.form
  if (form !== 'human' && form !== 'cougar') refuse('form')
  return stated == null && c.counters.cougar != null ? c.counters.cougar === 1 : form === 'cougar'
}

function human(c: Cast) {
  if (cougar(c)) refuse('form')
}

export const nidalee: Kit = {
  AA: (c) => {
    human(c)
    return attack(c)
  },
  W: (c) => {
    human(c)
    if (!c.isolated) refuse('timing')
    const ticks = count(c.value('Bushwhack', 'DotDuration'), 1, 32)
    const amount = c.spell('Bushwhack', 'DamagePerSecond')
    c.note('dot')
    return Array.from({ length: ticks }, (_, i) => ({ ...hit('magic', amount), delay: i + 1 }))
  },
  E: (c) => {
    human(c)
    return []
  },
  R: (c) => {
    c.counters.cougar = cougar(c) ? 0 : 1
    premise(c, 'R only changes form, and the cougar abilities are not calculated yet',
      'R só troca de forma, e as habilidades de puma ainda não são calculadas')
    return []
  },
  Q: (c) => {
    const { distance } = c.conditions
    if (cougar(c) || (distance !== 'min' && distance !== 'max')) refuse('form')
    return [hit('magic', c.spell('JavelinToss', distance === 'min' ? 'HumanMinimumDamage' : 'HumanMaximumDamage'))]
  },
}

export const teemo: Kit = {
  AA: (c) => {
    if (!c.ranks.E) return attack(c)
    if (before(c.time, c.counters.poisonUntil ?? 0)) refuse('timing')
    return [...attack(c), ...poison(c)]
  },
  // Toxic Shot is a passive: on its button line, the poison of one attack.
  E: (c) => {
    if (c.isolated) {
      c.note('poison')
      return poison(c)
    }
    if (c.refund) refuse('passive')
    premise(c, 'E is passive and adds nothing as a step: its poison comes with each attack',
      'O E é passivo e não soma nada como passo: o veneno vem com cada ataque')
    return []
  },
  Q: magic('TeemoQ', 'CalculatedDamage'),
  W: utility,
  R: (c) => {
    if (!c.isolated) {
      // A second mushroom would refresh the poison, which is not computed.
      if (c.refund || c.counters.mushroom) refuse('timing')
      c.counters.mushroom = 1
      premise(c, 'R: the target steps on the mushroom', 'R: o alvo pisa no cogumelo')
    }
    const ticks = count(c.value('TeemoR', 'DebuffDuration'), 1, 32)
    const amount = c.spell('TeemoR', 'TotalDamage') / ticks
    c.note('dot')
    return Array.from({ length: ticks }, (_, i) => ({ ...hit('magic', amount), delay: i + 1 }))
  },
}

function poison(c: Cast) {
  const rank = c.ranks.E
  const duration = c.value('TeemoE', 'PoisonDuration', rank)
  const period = c.value('TeemoE', 'TickFrequency', rank)
  const ticks = count(duration / period, 1, 32)
  const poisonous = (name: string) => ({ ...hit('magic', c.spell('TeemoE', name, rank), 'E'), tag: 'proc' as const })
  const impact = poisonous('ImpactCalculatedDamage')
  const tick = poisonous('TickCalculatedDamage')
  c.counters.poisonUntil = after(c.time, duration)
  return [impact, ...Array.from({ length: ticks }, (_, i) => ({ ...tick, delay: (i + 1) * period }))]
}
