import type { ChampionNumbers, CombatStats, DamageAttacker, DamageHit } from '../types'
import type { Cast, Kit, Rule } from './rule'
import { championStat } from '../champion-stats'
import { after, before, elapsed } from '../clock'
import { refuse } from '../errors'
import { calculateSpell } from '../formula'
import { premise } from './impacts'
import { attack, count, hit, magic, utility } from './rule'

// Values: 16.24 <name>.bin.json, by mScriptName and value name. Behaviour the
// files do not carry: the named ability page on wiki.leagueoflegends.com.

// 84. Ability damage draws the ring; the next attack after leaving it is empowered.
function ringed(rule: Rule): Rule {
  return (c) => {
    const hits = rule(c)
    c.counters.ring = 1
    return hits
  }
}

export const akali: Kit = {
  AA: (c) => {
    const left = c.conditions.ring
    // Whether she left the ring is a matter of position.
    if (left == null && c.counters.ring) refuse('passive')
    const hits = attack(c)
    // Spent in this line, the mark only comes back with another ability hit.
    if (left !== true || (c.counters.ringSpent && !c.counters.ring)) {
      premise(c, 'Attack without Assassin’s Mark', 'Ataque sem a Marca do Assassino')
      return hits
    }
    c.counters.ring = 0
    c.counters.ringSpent = 1
    return [...hits, { ...hit('magic', c.spell('AkaliP', 'Damage', 1), 'P'), tag: 'ability' }]
  },
  Q: ringed(magic('AkaliQ', 'Damage')),
  W: utility,
  // Shuriken_Flip: the shuriken marks for 3 s, and a second press dashes to the mark.
  E: ringed((c) => {
    if (before(c.time, c.counters.mark ?? 0)) {
      c.counters.mark = 0
      return [hit('magic', c.spell('AkaliE', 'E2DamageCalc'))]
    }
    if (c.counters.flipped) refuse('timing')
    c.counters.flipped = 1
    c.counters.mark = after(c.time, 3)
    premise(c, 'E shuriken hits; press E again for the dash', 'O shuriken do E acerta; use E de novo para o avanço')
    return [hit('magic', c.spell('AkaliE', 'E1Damage'))]
  }),
  // Perfect_Execution: the recast waits 2.5 s, lasts until 10 s and grows with missing health,
  // in a straight line up to the file's threshold.
  R: ringed((c) => {
    const first = c.counters.execution
    if (first == null) {
      c.counters.execution = c.time
      premise(c, 'R first cast; press R again after 2.5 s', 'Primeiro R; use R de novo após 2,5 s')
      return [hit('magic', c.spell('AkaliR', 'Cast1Damage'))]
    }
    if (c.counters.executed || before(c.time, after(first, c.value('AkaliR', 'CooldownBetweenCasts')))
      || !before(c.time, after(first, 10))) refuse('timing')
    c.counters.executed = 1
    const low = c.spell('AkaliR', 'Cast2DamageMin')
    const high = c.spell('AkaliR', 'Cast2DamageMax')
    const cap = 1 - c.value('AkaliR', 'MaxExecuteThreshold')
    const missing = Math.max(0, 1 - c.currentHealth / c.target.health)
    return [hit('magic', low + (high - low) * Math.min(1, missing / cap))]
  }),
}

// 105. Seastone Trident: every attack and Q rends, and an empowered attack starts the on-hit bonus.
function rend(c: Cast): DamageHit[] {
  const rank = c.ranks.W
  if (!rank) return []
  const duration = c.value('FizzW', 'BleedDuration', rank)
  const rate = c.value('FizzW', 'DoTTicksPerSecond', rank)
  const ticks = count(duration * rate, 1, 32)
  // A refresh keeps the pace of the running bleed, as Liandry does here. The page only says "refreshing".
  const running = before(c.time, c.counters.rendUntil ?? 0)
  if (running) premise(c, 'W bleed refreshed: its ticks keep their pace', 'Sangramento do W renovado: os pulsos mantêm a cadência')
  else c.counters.rendStart = c.time
  const since = c.counters.rendStart!
  const until = after(c.time, duration)
  c.counters.rendUntil = until
  const tick = c.spell('FizzW', 'DoTDamage', rank) / ticks
  const hits: DamageHit[] = []
  for (let k = Math.floor(elapsed(c.time, since) * rate + 1e-9) + 1; !before(until, after(since, k / rate)); k++) {
    const delay = elapsed(after(since, k / rate), c.time)
    hits.push({ ...hit('magic', tick, 'W'), delay, renew: { group: 'fizzRend' }, tag: 'ability' })
  }
  if (before(c.time, c.counters.tridentBuff ?? 0)) {
    hits.push({ ...hit('magic', c.spell('FizzW', 'OnHitBuffDamage', rank), 'W'), tag: 'proc' })
  }
  return hits
}

const sharks = { small: 'SmallSharkDamage', mid: '{262c3c02}', big: 'BigSharkDamage' } as const

export const fizz: Kit = {
  AA: (c) => {
    const hits = [...attack(c), ...rend(c)]
    if (!before(c.time, c.counters.trident ?? 0)) return hits
    c.counters.trident = 0
    c.counters.tridentBuff = after(c.time, c.value('FizzW', 'OnHitBuffDuration', c.ranks.W))
    return [...hits, { ...hit('magic', c.spell('FizzW', 'ActiveDamage', c.ranks.W), 'W'), tag: 'ability' }]
  },
  // Urchin_Strike applies on-hit effects.
  Q: (c) => {
    // No source says whether Q spends the empowered attack that W left waiting.
    if (before(c.time, c.counters.trident ?? 0)) refuse('passive')
    return [
      { ...hit('physical', c.spell('FizzQ', 'TotalDamage')), onHit: true },
      hit('magic', c.spell('FizzQ', 'QDamage')),
      ...rend(c),
    ]
  },
  W: (c) => {
    if (c.isolated) {
      c.note('empowered')
      premise(c, 'Bonus of the empowered attack only', 'Só o bônus do ataque fortalecido')
      return [hit('magic', c.spell('FizzW', 'ActiveDamage'))]
    }
    c.counters.trident = after(c.time, c.value('FizzW', 'ActiveDuration'))
    return []
  },
  // champion-105 E: untargetable for 0.75 seconds, "after which he deals" the damage.
  E: (c) => {
    c.counters.channelUntil = after(c.time, 0.75)
    premise(c, 'E without the second dash', 'E sem o segundo avanço')
    return [{ ...hit('magic', c.spell('FizzE', 'EDamage')), delay: 0.75 }]
  },
  R: (c) => {
    // The shark grows with the distance the fish flew.
    const fish = c.conditions.fish ?? (c.isolated ? 'small' : undefined)
    if (fish !== 'small' && fish !== 'mid' && fish !== 'big') refuse('variant')
    premise(c, `R shark: ${fish}, travel time not counted`, `Tubarão do R: ${{ small: 'pequeno', mid: 'médio', big: 'grande' }[fish]}, sem o tempo de voo`)
    return [{ ...hit('magic', c.spell('FizzR', sharks[fish])), delay: c.value('FizzR', 'DetonationTime') }]
  },
}

// 131. The permanent attack speed of Moonsilver Blade, for applyPassives.
// The triple bonus after an ability waits for the rotation.
export function dianaPassive(stats: CombatStats, attacker: DamageAttacker, numbers: ChampionNumbers) {
  const share = calculateSpell({ numbers, level: attacker.level, stats, base: stats }, 'DianaPassive', 'BonusAS', 1)
  stats.attackSpeed += championStat(numbers, 'attackspeedratio') * share
}

// Moonsilver_Blade: two attacks stack for 5 s and the third cleaves.
export const diana: Kit = {
  AA: (c) => {
    const held = before(c.time, c.counters.moonUntil ?? 0) ? c.counters.moon ?? 0 : 0
    const every = count(c.value('DianaPassive', 'AttackCount', 1), 2, 8)
    // Stacks declared at the start come with their clock already set.
    if (c.counters.moonUntil == null)
      premise(c, 'Diana starts without Moonsilver stacks', 'Diana começa sem cargas da Lâmina de Prata Lunar')
    c.counters.moon = (held + 1) % every
    c.counters.moonUntil = after(c.time, 5)
    const hits = attack(c)
    if (held === every - 1) hits.push({ ...hit('magic', c.spell('DianaPassive', 'CleaveDamage', 1), 'P'), tag: 'ability' })
    return hits
  },
  Q: magic('DianaQ'),
  W: (c) => {
    const stated = c.conditions.orbs ?? (c.isolated ? 1 : undefined)
    if (stated == null) refuse('variant')
    const orbs = count(stated, 1, 3)
    premise(c, `W orbs on the target: ${orbs}`, `Esferas do W no alvo: ${orbs}`)
    return Array.from({ length: orbs }, () => hit('magic', c.spell('DianaOrbs', 'TotalDamage')))
  },
  E: magic('DianaTeleport'),
  R: (c) => {
    const pulled = count(c.conditions.pulled ?? 1, 1, 5)
    premise(c, `R champions pulled: ${pulled}`, `Campeões puxados pelo R: ${pulled}`)
    const extra = pulled > 1 ? (pulled - 1) * c.spell('DianaR', 'RMultiHitAmplification') : 0
    return [{
      ...hit('magic', c.spell('DianaR', 'RExplosionDamage') + extra), delay: c.value('DianaR', 'Delay'),
    }]
  },
}
