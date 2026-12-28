import type { DamageHit } from '../types'
import type { Cast, Kit } from './rule'
import { after, before } from '../clock'
import { refuse } from '../errors'
import { critMultiplier } from '../stats'
import { premise } from './impacts'
import { attack, count, hit, utility } from './rule'

// Values: 16.24 <name>.bin.json, by mScriptName and value name. Behaviour the files do not carry:
// the named ability page on wiki.leagueoflegends.com.

// 360. The pages give these: six stacks of Style, shots of R 0.2 s apart, R locking for 2.25 s.
const style = { max: 6, lasts: 6, attack: 1, Q: 2, W: 3, E: 4 }
const inferno = { shots: 10, every: 0.2, locks: 2.25 }

/** Style held now: a preset mark, in `style` and `styleUntil`, or what the moves of this line built. */
function held(c: Cast) {
  const { counters, time } = c
  if (counters.styleUntil != null && before(counters.styleUntil, time)) {
    counters.style = 0
    counters.styleLast = 0
  }
  return Math.min(style.max, counters.style ?? 0)
}

/** Daredevil_Impulse: a stack for a move unlike the one before; the blade's bonus for this cast. */
function move(c: Cast, code: number) {
  const { counters, time } = c
  const now = held(c)
  if (now && counters.styleLast == null) premise(c, 'The declared Style is not from the same move as this one',
    'O Estilo informado não veio do mesmo golpe que este')
  if (counters.styleLast !== code) counters.style = Math.min(style.max, now + 1)
  counters.styleLast = code
  counters.styleUntil = after(time, style.lasts)
  counters.blade = c.spell('SamiraPassive', 'BonusMeleeDamage', 1)
}

/** Basic attacks and Flair are locked while W or R goes on. */
function free(c: Cast) {
  const { counters, time } = c
  if (before(time, counters.whirlUntil ?? 0) || before(time, counters.infernoUntil ?? 0)) refuse('timing')
}

/** Within 200 units the attack and Q use the blade. */
function reach(c: Cast) {
  const close = c.conditions.inMelee === true
  if (c.conditions.inMelee == null) premise(c, 'Gun range: no blade damage on attacks and Q',
    'Distância de tiro: sem dano de lâmina nos ataques e no Q')
  c.counters.melee = close ? 1 : 0
}

export const samira: Kit = {
  AA: (c) => {
    free(c)
    // An immobilized target gets a volley of six bolts instead, which is not modelled.
    if (before(c.time, c.counters.lockEnd ?? 0)) refuse('effect')
    reach(c)
    move(c, style.attack)
    return attack(c)
  },
  Q: (c) => {
    free(c)
    reach(c)
    move(c, style.Q)
    // Flair crits for part of the critical damage bonus.
    const share = c.value('SamiraQ', 'CritDamageMod')
    const amount = c.spell('SamiraQ', 'DamageCalc') * (1 + share * (critMultiplier(c.stats, c.crit) - 1))
    return [{ ...hit('physical', amount), canCrit: true }]
  },
  // Blade_Whirl: one slash now, one at the end.
  W: (c) => {
    free(c)
    move(c, style.W)
    const length = c.value('SamiraW', 'SlashDuration')
    const slash = c.spell('SamiraW', 'DamageCalc')
    c.counters.whirlUntil = after(c.time, length)
    return [hit('physical', slash), { ...hit('physical', slash), delay: length, charge: 'samiraWhirl' }]
  },
  E: (c) => {
    move(c, style.E)
    c.counters.kitSpeed = c.value('SamiraE', 'BonusAttackSpeed')
    c.counters.kitSpeedUntil = after(c.time, c.value('SamiraE', 'AttackSpeedDuration'))
    return [hit('magic', c.spell('SamiraE', 'DashDamage'))]
  },
  R: (c) => {
    const { counters, time } = c
    if (before(time, counters.infernoUntil ?? 0)) refuse('timing')
    if (held(c) < style.max) {
      if (!c.isolated || counters.style != null) refuse('stacks')
      premise(c, 'R is cast at Style S', 'O R é usado com Estilo S')
    }
    if (before(time, counters.whirlUntil ?? 0)) {
      premise(c, 'R ends Blade Whirl before its second slash', 'O R encerra o Giro de Lâmina antes do segundo corte')
      c.amend({ charge: 'samiraWhirl', factor: 0 })
      counters.whirlUntil = time
    }
    counters.style = 0
    counters.styleLast = 0
    counters.infernoUntil = after(time, inferno.locks)
    const shots = count(c.conditions.rShots ?? inferno.shots, 1, inferno.shots)
    premise(c, `R shots on the target: ${shots}, evenly over its two seconds`,
      `Tiros do R no alvo: ${shots}, igualmente espaçados em dois segundos`)
    const amount = c.spell('SamiraR', 'DamageCalc') * critMultiplier(c.stats, c.crit)
    return Array.from({ length: shots }, (_, i): DamageHit =>
      ({ ...hit('physical', amount), delay: i * inferno.every, canCrit: true }))
  },
  // The blade's magic damage lands after the hit that carries it and grows with the health then missing.
  afterImpact: (outcome) => {
    const { counters, source, origin, target, raw } = outcome
    const blade = source === 'W' || source === 'E' || ((source === 'AA' || source === 'Q') && counters.melee === 1)
    if (!blade || origin === 'impact' || !(raw > 0)) return
    const missing = Math.min(1, Math.max(0, 1 - outcome.healthAfter / target.health))
    return { hits: [{ ...hit('magic', counters.blade! * (1 + missing), 'P'), tag: 'proc' }] }
  },
}

/** Rend lodged in the target now. The page gives the four seconds. */
function spears(c: Cast) {
  const { counters, time } = c
  // A preset mark arrives in these two counters.
  if (counters.spearsUntil != null && before(counters.spearsUntil, time)) counters.spears = 0
  return Math.min(c.value('KalistaExpungeWrapper', 'MaxSpears', 1), counters.spears ?? 0)
}

/** An attack or Q lodges one spear and, with an Oathsworn's mark on the target, sets it off once. */
function lodge(c: Cast): DamageHit[] {
  const { counters, time } = c
  counters.spears = spears(c) + 1
  counters.spearsUntil = after(time, 4)
  if (c.conditions.soulMark !== true || counters.soulSpent) return []
  if (!c.ranks.W) refuse('rank')
  counters.soulSpent = 1
  premise(c, 'The Oathsworn had marked the target: Sentinel passive lands once',
    'O Juramentado já tinha marcado o alvo: a passiva da Sentinela acerta uma vez')
  const share = c.value('KalistaW', 'MaxHealthDamage', c.ranks.W)
  return [{ ...hit('magic', share * c.target.health, 'W'), tag: 'proc' }]
}

export const kalista: Kit = {
  AA: c => [...attack(c), ...lodge(c)],
  Q: c => [hit('physical', c.spell('KalistaMysticShot', 'TotalDamage')), ...lodge(c)],
  // Sentinel only scouts. Fate's Call moves the Oathsworn, who deals no damage of hers.
  W: utility,
  E: (c) => {
    const lodged = spears(c)
    if (!lodged) refuse('stacks')
    premise(c, `Rend on ${lodged} spears`, `Dilacerar com ${lodged} lanças`)
    c.counters.spears = 0
    const amount = c.spell('KalistaExpungeWrapper', 'NormalDamage')
      + (lodged - 1) * c.spell('KalistaExpungeWrapper', 'AdditionalDamage')
    return [hit('physical', amount)]
  },
  R: utility,
}
