import type { ChampionNumbers, CombatStats, DamageItem } from '../types'
import type { Cast, Kit } from './rule'
import { after, before } from '../clock'
import { refuse } from '../errors'
import { valueAt } from '../formula'
import { isolated, premise } from './impacts'
import { attack, count, hit, magic, needsControl, utility } from './rule'

// Tick counts and intervals the files do not carry come from the 16.24 wiki,
// https://wiki.leagueoflegends.com/en-us/Template:Data_{champion}/{ability}

// 34. Flash Frost and the fully formed storm leave the mark Frostbite doubles on.
// The mark lives as long as their chill, which tenacity may shorten.
function ice(c: Cast, seconds: number, last = 0) {
  const until = after(c.time, last + seconds)
  if (until <= (c.counters.icedUntil ?? 0)) return
  c.counters.icedUntil = until
  c.counters.icedSafe = after(c.controlEnd('slow', seconds), last)
}

export const anivia: Kit = {
  AA: attack,
  Q: (c) => {
    const seconds = c.value('FlashFrost', 'SlowDuration')
    ice(c, seconds)
    c.counters.icedLate = Math.max(c.counters.icedLate ?? 0, after(c.time, seconds))
    premise(c, 'Q passes through and detonates on the target', 'O Q atravessa o alvo e explode nele')
    return ['TotalPassthroughDamage', 'TotalExplosionDamage'].map(name => hit('magic', c.spell('FlashFrost', name)))
  },
  W: utility,
  E: (c) => {
    const marked = before(c.time, c.counters.icedUntil ?? 0)
    if (marked) needsControl(c, 'iced')
    // The file chills for 1 s after the storm, the wiki marks for 3 s.
    else if (before(c.time, c.counters.icedLate ?? 0)) refuse('timing')
    return [hit('magic', c.spell('Frostbite', marked ? 'EmpoweredDamage' : 'TotalDamage'))]
  },
  // The growing storm deals a share the file and the client text do not agree on,
  // so only a storm that is already at full size is counted.
  R: (c) => {
    if (c.conditions.fullyFormed !== true) refuse('variant')
    const ticks = count(c.conditions.ticks, 1, 240)
    const every = c.value('GlacialStorm', 'TickRate')
    const amount = c.spell('GlacialStorm', 'EmpoweredDamagePerSecondTooltipOnly') * every
    const last = (ticks - 1) * every
    ice(c, c.value('GlacialStorm', 'ChillDuration'), last)
    c.counters.icedLate = Math.max(c.counters.icedLate ?? 0, after(c.time, last + c.value('FlashFrost', 'SlowDuration', 1)))
    premise(c, `Full-size storm: ${ticks} ticks, first one at once`, `Tempestade já no tamanho máximo: ${ticks} parcelas, a primeira de imediato`)
    return Array.from({ length: ticks }, (_, i) => ({ ...hit('magic', amount), delay: i * every, periodic: true as const }))
  },
}

// 69. Noxious Blast lands after its wiki delay, and the fangs wait for it.
const blast = 0.4
function poison(c: Cast, from: number, until: number) {
  // A poison that ends before this one lands leaves a gap. One stated at the start has no beginning.
  const joined = !before(c.counters.poisonUntil ?? 0, from)
  c.counters.poisonFrom = joined ? Math.min(c.counters.poisonFrom ?? 0, from) : from
  c.counters.poisonUntil = Math.max(c.counters.poisonUntil ?? 0, until)
}

export const cassiopeia: Kit = {
  AA: attack,
  Q: (c) => {
    const duration = c.value('CassiopeiaQ', 'PoisonDuration')
    const ticks = count(c.value('CassiopeiaQ', 'NumDamageTicks'), 1, 32)
    const amount = c.spell('CassiopeiaQ', 'TooltipTotalDamage') / ticks
    poison(c, after(c.time, blast), after(c.time, blast + duration))
    return Array.from({ length: ticks }, (_, i) => ({
      ...hit('magic', amount), delay: blast + duration * (i + 1) / ticks, renew: { group: '69Q', delay: blast },
    }))
  },
  // 19 ticks in 5 s, each a quarter of the damage per second.
  W: (c) => {
    const ticks = count(c.conditions.ticks, 1, 19)
    const amount = c.spell('CassiopeiaW', 'DamagePerSecond') / 4
    const every = c.value('CassiopeiaW', 'CloudDuration') / 19
    poison(c, c.time, after(c.time, ticks * every + c.value('CassiopeiaW', 'PoisonDuration')))
    premise(c, `Miasma: ${ticks} ticks`, `Miasma: ${ticks} parcelas`)
    return Array.from({ length: ticks }, (_, i) => ({
      ...hit('magic', amount), delay: every * (i + 1), renew: { group: '69W' },
    }))
  },
  E: (c) => {
    const until = c.counters.poisonUntil ?? 0
    const marked = before(c.time, until)
    // The wiki measures a poison of 3.2 to 3.3 s where the file says 3.
    if (!marked && until && before(c.time, after(until, 0.3))) refuse('timing')
    if (!marked) premise(c, 'Twin Fang on a target without poison', 'Presa Dupla em alvo sem veneno')
    const bonus = marked ? c.spell('CassiopeiaE', 'BonusPoisonedDamage') : 0
    const delay = marked ? Math.max(0, (c.counters.poisonFrom ?? 0) - c.time) : 0
    return [{ ...hit('magic', c.spell('CassiopeiaE', 'BasicDamage') + bonus), delay }]
  },
  R: magic('CassiopeiaR', 'RDamage'),
}

// 90. Call of the Void and Nether Grasp refresh the visions when they hurt the target.
function visions(c: Cast, from: number) {
  const rank = c.ranks.E
  const duration = c.value('MalzaharE', 'Duration', rank)
  const every = c.value('MalzaharE', 'SecondsPerTick', rank)
  const ticks = count(duration / every, 1, 64)
  const amount = c.spell('MalzaharE', 'TotalDamage', rank) / ticks
  c.counters.visionsUntil = after(c.time, from + duration)
  return Array.from({ length: ticks }, (_, i) => ({
    ...hit('magic', amount, 'E'), delay: from + every * (i + 1), renew: { group: '90E', delay: from },
  }))
}

export const malzahar: Kit = {
  AA: attack,
  Q: (c) => {
    const lands = c.value('MalzaharQ', 'DelayPostCast')
    const hits = [{ ...hit('magic', c.spell('MalzaharQ', 'TotalDamageTooltip')), delay: lands }]
    if (before(after(c.time, lands), c.counters.visionsUntil ?? 0)) hits.push(...visions(c, lands))
    return hits
  },
  // Each Voidling attack. How many land is the player's to state.
  W: isolated((c) => {
    if (c.equipped) refuse('effect')
    const attacks = count(c.conditions.voidlingHits, 1, 100)
    const amount = c.spell('MalzaharW', 'VoidlingBonusDamageTooltip')
    premise(c, `Voidling attacks: ${attacks}`, `Ataques dos Vazios: ${attacks}`)
    c.note('direct')
    return Array.from({ length: attacks }, () => hit('magic', amount))
  }),
  E: (c) => {
    // Whether the Null Zone refreshes the visions is not stated anywhere.
    if (before(c.time, c.counters.zoneUntil ?? 0)) refuse('timing')
    return visions(c, 0)
  },
  // 10 beam ticks over the suppression, and the zone every 0.5 s.
  R: (c) => {
    if (before(c.time, c.counters.visionsUntil ?? 0)) refuse('timing')
    const beams = count(c.value('MalzaharR', 'BeamDamageTicks'), 1, 32)
    const channel = c.value('MalzaharR', 'SuppressDuration')
    const pool = c.value('MalzaharR', 'PoolDuration')
    const pools = count(pool * 2, 1, 32)
    const beam = c.spell('MalzaharR', 'TotalDamageTooltip') / beams
    const zone = c.spell('MalzaharR', 'ZoneDamageTooltip') * c.target.health / pools
    c.counters.channelUntil = after(c.time, channel)
    c.counters.zoneUntil = after(c.time, pool)
    premise(c, 'Full channel, target stays in the Null Zone', 'Canalização inteira, alvo parado na Zona Nula')
    return [
      ...Array.from({ length: beams }, (_, i) => ({ ...hit('magic', beam), delay: channel * (i + 1) / beams, periodic: true as const })),
      ...Array.from({ length: pools }, (_, i) => ({ ...hit('magic', zone), delay: (i + 1) / 2, periodic: true as const })),
    ]
  },
}

/**
 * 8, Crimson Pact: ability power from bonus health and bonus health from ability
 * power, neither feeding the other. For applyPassives, after items.
 * https://wiki.leagueoflegends.com/en-us/Template:Data_Vladimir/Crimson_Pact
 */
export function crimsonPact(stats: CombatStats, base: Readonly<CombatStats>, numbers: ChampionNumbers, items: readonly DamageItem[]) {
  const per = valueAt(numbers, 'VladimirBloodGorged', 'HPforAP', 1)
  const ratio = valueAt(numbers, 'VladimirBloodGorged', 'APRatioBonusHP', 1)
  const bonusHealth = stats.health - base.health
  // Riftmaker loops with the pact, and the torch's share of ability power moves mid fight.
  if (items.some(item => item.id === 4633 || item.id === 2503) && (bonusHealth || stats.abilityPower)) refuse('effect')
  // Magical Opus also raises the pact's ability power, and that raise feeds the pact's health.
  const opus = items.some(item => item.id === 3089) ? 0.3 : 0
  const power = bonusHealth / per
  stats.health += ratio * (stats.abilityPower + power * opus)
  stats.abilityPower += power * (1 + opus)
}

// 8. Hemoplague raises the damage taken from every source but true damage, its
// own burst included, as a factor of its own.
export const vladimir: Kit = {
  AA: attack,
  Q: (c) => {
    const { counters } = c
    // One Q spends the rush, so what the scenario states holds for the first. A later one is stated on its step.
    const stated = c.stated?.crimsonRush ?? (counters.rushSpent ? undefined : c.conditions.crimsonRush)
    const surge = stated === true
    if (surge) {
      counters.rushSpent = 1
      counters.transfusions = 0
      premise(c, 'Q during Crimson Rush', 'Q durante a Investida Carmesim')
    }
    else {
      if (stated == null && (counters.transfusions ?? 0) >= 2) {
        premise(c, 'After two casts the next Q can be empowered, and it is not counted here',
          'Depois de dois usos, o próximo Q pode sair fortalecido, e isso não está contado')
      }
      counters.transfusions = (counters.transfusions ?? 0) + 1
    }
    return [hit('magic', c.spell('VladimirQ', surge ? 'EmpoweredDamageTooltip' : 'BaseDamageTooltip'))]
  },
  // 2 s in the pool, one tick every 0.5 s from the start. He cannot act meanwhile.
  W: (c) => {
    const amount = c.spell('VladimirSanguinePool', 'TotalDamage') / 4
    c.counters.channelUntil = after(c.time, 2)
    return Array.from({ length: 4 }, (_, i) => ({ ...hit('magic', amount), delay: i / 2, periodic: true as const }))
  },
  E: (c) => {
    const charged = c.conditions.charged
    if (typeof charged !== 'boolean') refuse('variant')
    if (c.equipped) {
      premise(c, 'Ability power gained during the fight adds no health', 'Poder de habilidade ganho durante a luta não soma vida')
    }
    if (!charged) return [hit('magic', c.spell('VladimirE', 'MinDamageTooltip'))]
    const wait = c.value('VladimirE', 'TimetoRampMaxDamage')
    c.counters.channelUntil = after(c.time, wait)
    return [{ ...hit('magic', c.spell('VladimirE', 'MaxDamageTooltip')), delay: wait }]
  },
  R: (c) => {
    const seconds = c.value('VladimirHemoplague', 'Duration')
    c.counters.plagueAmp = c.value('VladimirHemoplague', 'DamageAmp') / 100
    c.counters.plagueUntil = after(c.time, seconds)
    return [{ ...hit('magic', c.spell('VladimirHemoplague', 'Damage')), delay: seconds }]
  },
  // The burst lands as the plague ends, and is raised all the same.
  onImpact: ({ type, source, time, counters }) => {
    if (type === 'true' || (source !== 'R' && !before(time, counters.plagueUntil ?? 0))) return undefined
    return { multiplier: 1 + counters.plagueAmp! }
  },
}
