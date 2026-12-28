import type { Cast, Kit, Rule } from './rule'
import { championStat } from '../champion-stats'
import { after, before } from '../clock'
import { positive, refuse } from '../errors'
import { growth } from '../stats'
import { attack, count, direct, hit, magic, utility } from './rule'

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

// Noxian Might changes the AD in every direct hit, not just the execute.
function beforeMight(rule: Rule): Rule {
  return (c) => {
    if (count(c.conditions.bleedStacks ?? 0, 0, 5) === 5) refuse('passive')
    return rule(c)
  }
}

export const darius: Kit = {
  AA: beforeMight(direct(attack)),
  Q: beforeMight(direct((c) => {
    if (typeof c.conditions.blade !== 'boolean') refuse('variant')
    return [hit('physical', c.spell('DariusCleave', c.conditions.blade ? 'BladeDamage' : 'HandleDamage'))]
  })),
  W: beforeMight(direct((c) => {
    nonCritical(c)
    const amount = c.spell('DariusNoxianTacticsONH', 'EmpoweredAttackDamage')
    return [{ ...hit('physical', amount), attack: true, onHit: true, tag: 'both' }]
  })),
  E: utility,
  R: beforeMight((c) => {
    const stacks = count(c.conditions.bleedStacks, 0, 4)
    const bonus = c.value('DariusExecute', 'RDamagePercentPerHemoStack')
    return [hit('true', c.spell('DariusExecute', 'Damage') * (1 + bonus * stacks))]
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
  E: (c) => {
    // An isolated zone has no later physical attack to benefit from its armor reduction.
    if (!c.isolated) refuse('effect')
    const ticks = count(c.value('NasusE', 'Duration'), 1, 32)
    const tick = c.spell('NasusE', 'TotalDotDamage') / ticks
    c.note('zone')
    return [hit('magic', c.spell('NasusE', 'InitialDamage')),
      ...Array.from({ length: ticks }, (_, i) => ({ ...hit('magic', tick), delay: i + 1 }))]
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

export const nidalee: Kit = {
  AA: (c) => {
    if (c.conditions.form !== 'human') refuse('form')
    return attack(c)
  },
  W: (c) => {
    if (c.conditions.form !== 'human') refuse('form')
    if (!c.isolated) refuse('timing')
    const ticks = count(c.value('Bushwhack', 'DotDuration'), 1, 32)
    const amount = c.spell('Bushwhack', 'DamagePerSecond')
    c.note('dot')
    return Array.from({ length: ticks }, (_, i) => ({ ...hit('magic', amount), delay: i + 1 }))
  },
  E: (c) => {
    if (c.conditions.form !== 'human') refuse('form')
    return []
  },
  Q: (c) => {
    const { form, distance } = c.conditions
    if (form !== 'human' || (distance !== 'min' && distance !== 'max')) refuse('form')
    return [hit('magic', c.spell('JavelinToss', distance === 'min' ? 'HumanMinimumDamage' : 'HumanMaximumDamage'))]
  },
}

export const teemo: Kit = {
  AA: (c) => {
    if (!c.ranks.E) return attack(c)
    if (before(c.time, c.counters.poisonUntil ?? 0)) refuse('timing')
    return [...attack(c), ...poison(c)]
  },
  E: (c) => {
    if (!c.isolated) refuse('passive')
    c.note('poison')
    return poison(c)
  },
  Q: magic('TeemoQ', 'CalculatedDamage'),
  W: utility,
  R: (c) => {
    if (!c.isolated) refuse('timing')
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
