import type { DamageHit } from '../types'
import type { Cast, Kit } from './rule'
import { after, before, compareTime, elapsed } from '../clock'
import { refuse } from '../errors'
import { physical, premise } from './impacts'
import { attack, count, hit, utility } from './rule'

// Values: 16.24 <name>.bin.json, by mScriptName and value name. Behaviour the
// files do not carry: the named ability page on wiki.leagueoflegends.com.

/**
 * When a second wave lands, stated as `returnAfter` in seconds. Without it only an isolated line
 * with no build may use `fallback`: there the instant changes no figure.
 */
export function landing(c: Cast, fallback: number, least: number, most: number) {
  const stated = c.conditions.returnAfter
  if (stated == null) {
    if (!c.isolated || c.equipped) refuse('timing')
    return fallback
  }
  if (typeof stated !== 'number' || stated <= 0 || stated < least || stated > most) refuse('timing')
  return stated
}

// 238. Contempt: an attack on a target at or under half health, once per target cooldown.
const zedShadows = (c: Cast) => ['wShadow', 'rShadow'].filter(name => before(c.time, c.counters[name] ?? 0)).length

export const zed: Kit = {
  AA: (c) => {
    const hits = attack(c)
    if (before(c.time, c.counters.contemptReady ?? 0)) return hits
    if (c.currentHealth > c.value('ZedPassive', 'CurrentHealthThreshold', 1) * c.target.health) return hits
    c.counters.contemptReady = after(c.time, c.value('ZedPassive', 'PerUnitCD', 1))
    // {6a1a62e9} is the share of maximum health by level.
    return [...hits, hit('magic', c.spell('ZedPassive', '{6a1a62e9}', 1) * c.target.health, 'P')]
  },
  // champion-238 Q: Zed and each shadow throw a shuriken, "each dealing" the damage.
  Q: (c) => {
    const shadows = zedShadows(c)
    const stated = c.conditions.shurikens
    if (stated == null && shadows) refuse('variant')
    const n = count(stated ?? 1, 1, 3)
    if (!c.isolated && n > 1 + shadows) refuse('variant')
    premise(c, `Q shurikens on the target: ${n}`, `Shurikens do Q no alvo: ${n}`)
    return Array.from({ length: n }, () => hit('physical', c.spell('ZedQ', 'TotalDamage')))
  },
  W: (c) => {
    // A second press swaps places with the shadow and does not place another.
    if (!before(c.time, c.counters.wShadow ?? 0)) c.counters.wShadow = after(c.time, c.value('ZedW', 'ShadowDuration'))
    return []
  },
  // champion-238 E: one slash counts, however many shadows reach the target.
  E: physical('ZedE'),
  // Data Zed/Death Mark: away for 0.6 s and dashing for 0.35 s before the mark holds.
  R: (c) => {
    // A second press swaps places with the shadow.
    if (before(c.time, c.counters.rShadow ?? 0)) return []
    const from = after(c.time, 0.95)
    const end = after(from, c.value('ZedR', 'RDeathMarkDuration'))
    Object.assign(c.counters, {
      rShadow: after(c.time, c.value('ZedR', 'RShadowDurationDisplayed')),
      deathCast: c.time, deathFrom: from, deathEnd: end, deathShare: c.value('ZedR', 'RDamageAmp'),
    })
    premise(c, 'Death Mark pops 3 s after the 0.95 s dash', 'A Marca Fatal explode 3 s após o avanço de 0,95 s')
    const amount = c.spell('ZedR', 'RCalculatedDamage')
    return [{ ...hit('physical', amount), delay: elapsed(end, c.time), charge: 'deathmark' }]
  },
  // The mark stores a share of pre-mitigation physical and magic damage from every origin, never true damage.
  afterImpact: ({ counters, type, time, castTime, raw }) => {
    if (type === 'true' || !before(time, counters.deathEnd ?? 0)) return
    // In flight from before Death Mark and landing while he is still away: ahead of the mark.
    if (before(time, counters.deathFrom!) && before(castTime, counters.deathCast!)) return
    return { amend: [{ charge: 'deathmark', add: raw * counters.deathShare! }] }
  },
}

// 91. Abilities wound, attacks refresh, both passes of Rake and Shadow Assault count.
function wound(c: Cast, at: number) {
  // Wounds declared at the start come with their clock already set.
  if (c.counters.woundUntil == null)
    premise(c, 'Talon starts without wounds on the target', 'Talon começa sem feridas no alvo')
  // No stack is gained while the bleed runs.
  if (before(at, c.counters.bleedUntil ?? 0)) return
  const held = before(at, c.counters.woundUntil ?? 0) ? c.counters.wounds ?? 0 : 0
  c.counters.wounds = Math.min(3, held + 1)
  c.counters.woundUntil = after(at, c.value('TalonPassive', 'StackDuration', 1))
}

/** Blades still out wound when they land. Those landing now land after this action. */
function bladesLanded(c: Cast) {
  const due = ['rakeBack', 'bladesBack']
    .filter(name => c.counters[name] != null && before(c.counters[name]!, c.time))
    .sort((a, b) => compareTime(c.counters[a]!, c.counters[b]!))
  for (const name of due) {
    wound(c, c.counters[name]!)
    Reflect.deleteProperty(c.counters, name)
  }
}

/** An attack or Q before the blades return would call them onto that hit instead. */
function beforeReturn(c: Cast) {
  if (c.counters.bladesBack != null && before(c.time, c.counters.bladesBack)) refuse('timing')
  bladesLanded(c)
}

export const talon: Kit = {
  AA: (c) => {
    beforeReturn(c)
    const hits = attack(c)
    if (!before(c.time, c.counters.woundUntil ?? 0)) return hits
    const wounds = c.counters.wounds ?? 0
    // Whether a Rake landing on this very instant counts first is not known.
    const rake = c.counters.rakeBack
    if (wounds === 2 && rake != null && compareTime(rake, c.time) === 0) refuse('timing')
    if (wounds < 3) {
      c.counters.woundUntil = after(c.time, c.value('TalonPassive', 'StackDuration', 1))
      return hits
    }
    c.counters.wounds = 0
    const duration = c.value('TalonPassive', 'BleedDuration', 1)
    c.counters.bleedUntil = after(c.time, duration)
    // Blade's_End: a tick every 0.125 s.
    const ticks = count(duration / 0.125, 1, 32)
    const tick = c.spell('TalonPassive', 'BleedDamage', 1) / ticks
    return [...hits, ...Array.from({ length: ticks }, (_, i): DamageHit => ({
      ...hit('physical', tick, 'P'), delay: (i + 1) * 0.125, periodic: true, tag: 'proc',
    }))]
  },
  Q: (c) => {
    beforeReturn(c)
    const close = c.conditions.closeRange
    if (typeof close !== 'boolean') refuse('variant')
    const amount = c.spell('TalonQ', close ? 'CriticalDamage' : 'LeapDamage')
    premise(c, close ? 'Q in close range' : 'Q with the leap', close ? 'Q de perto' : 'Q com o salto')
    wound(c, c.time)
    return [hit('physical', amount)]
  },
  W: (c) => {
    bladesLanded(c)
    const delay = c.value('TalonW', 'ReturnDelay')
    const alone = c.isolated && c.conditions.returnAfter == null
    if (alone) premise(c, `W blades return after ${delay} s`, `As lâminas do W voltam após ${delay} s`)
    const back = alone ? delay : landing(c, delay, delay, 120)
    premise(c, 'Both passes of W hit', 'As duas passagens do W acertam')
    wound(c, c.time)
    c.counters.rakeBack = after(c.time, back)
    return [
      hit('physical', c.spell('TalonW', 'TotalInitialDamage')),
      { ...hit('physical', c.spell('TalonW', 'TotalReturnDamage')), delay: back },
    ]
  },
  // Assassin's Path crosses terrain and deals nothing.
  E: utility,
  R: (c) => {
    bladesLanded(c)
    const duration = c.value('TalonR', 'Duration')
    // Shadow_Assault: the blades live at least 0.8 s and return on their own at the end.
    const stated = c.conditions.returnAfter ?? duration
    if (typeof stated !== 'number' || stated < 0.8 || stated > duration) refuse('timing')
    premise(c, 'Both passes of R hit', 'As duas passagens do R acertam')
    wound(c, c.time)
    c.counters.bladesBack = after(c.time, stated)
    const amount = c.spell('TalonR', 'Damage')
    return [hit('physical', amount), { ...hit('physical', amount), delay: stated }]
  },
}

// 121. Isolation and Unseen Threat are states of the map, so the player declares them.
export const khazix: Kit = {
  AA: (c) => {
    const unseen = c.conditions.unseen
    // Void Assault grants the threat even if he is never lost from sight.
    if (unseen == null && c.counters.threat) refuse('passive')
    const hits = attack(c)
    // Spent in this line, the threat only comes back with Void Assault.
    if (unseen !== true || (c.counters.threatSpent && !c.counters.threat)) {
      premise(c, 'Attack without Unseen Threat', 'Ataque sem a Ameaça Oculta')
      return hits
    }
    c.counters.threat = 0
    c.counters.threatSpent = 1
    return [...hits, { ...hit('magic', c.spell('KhazixPassive', 'TotalDamage', 1), 'P'), tag: 'ability' }]
  },
  Q: (c) => {
    const alone = c.conditions.isolation
    if (typeof alone !== 'boolean') refuse('variant')
    premise(c, alone ? 'Isolated target' : 'Target with allies', alone ? 'Alvo isolado' : 'Alvo com aliados')
    return [hit('physical', c.spell('KhazixQ', alone ? 'IsoDamage' : 'BaseDamage'))]
  },
  // Evolved_Spike_Racks: further explosions add no damage on the same target.
  W: physical('KhazixW', 'BaseDamage'),
  E: physical('KhazixE'),
  R: (c) => {
    c.counters.threat = 1
    return []
  },
}
