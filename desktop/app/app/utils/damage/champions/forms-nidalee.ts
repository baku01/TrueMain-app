import type { Cast, Kit } from './rule'
import { after, before, elapsed } from '../clock'
import { refuse } from '../errors'
import { critMultiplier } from '../stats'
import { nidalee } from './fighters'
import { frenzy, premise } from './impacts'
import { attack, count, hit, utility } from './rule'

// 76. Values: 16.24 nidalee.bin.json, by mScriptName and value name. Behaviour the file does not carry:
// Prowl, Pounce, Takedown and Primal_Surge on wiki.leagueoflegends.com.

/** Prowl: seconds a spear or a trap keeps the target Hunted. */
export const huntSeconds = 4
/** Pounce: seconds it gives back to the mark, never past its first length. */
const pounceSeconds = 1.5
const cat = 'AspectOfTheCougar'
// Sheen, Trinity Force, Iceborn Gauntlet, Essence Reaver, Bloodsong, Dusk and Dawn.
const physicalBlades = [3057, 3078, 6662, 3508, 3877, 2510]

const hunted = (c: Cast) => before(c.time, c.counters.huntedUntil ?? 0)

function hunt(c: Cast) {
  c.counters.huntedUntil = after(c.time, huntSeconds)
  c.counters.huntSpent = 0
}

export const nidaleeHuman: Kit = {
  AA: attack,
  Q: (c) => {
    const hits = nidalee.Q!(c)
    hunt(c)
    return hits
  },
  // Bushwhack: as on the isolated line, time zero is contact with an armed trap.
  W: (c) => {
    if (before(c.time, c.counters.trapDamageUntil ?? 0)) refuse('timing')
    const ticks = count(c.value('Bushwhack', 'DotDuration'), 1, 32)
    const amount = c.spell('Bushwhack', 'DamagePerSecond')
    c.counters.trapDamageUntil = after(c.time, ticks)
    hunt(c)
    c.note('dot')
    premise(c, 'W starts when the target steps on an armed trap', 'O W começa quando o alvo pisa na armadilha já armada')
    return Array.from({ length: ticks }, (_, i) => ({ ...hit('magic', amount), delay: i + 1, periodic: true }))
  },
  // Kept when she turns into a cougar.
  E: (c) => {
    frenzy(c, c.value('PrimalSurge', 'BonusAS'), c.value('PrimalSurge', 'ASDuration'))
    premise(c, 'E is cast on Nidalee herself', 'O E é usado na própria Nidalee')
    return []
  },
  R: utility,
}

/** Every number grows with the rank of R, whatever the rank of the button. */
export const nidaleeCougar: Kit = {
  AA: attack,
  // Takedown: the step holds the button and its attack. Only the bonus part of a critical strike
  // counts, as magic damage, and the factors of the ability leave it alone.
  Q: (c) => {
    // It also turns Spellblade into magic damage, which the items cannot tell yet.
    if (c.build.items.some(({ id }) => physicalBlades.includes(id))) refuse('effect')
    const rank = c.ranks.R
    const missing = Math.max(0, 1 - c.currentHealth / c.target.health)
    let factor = 1 + c.value(cat, 'TakedownDamageAmp', rank) * missing
    // Prowl: the first Takedown on each mark.
    if (hunted(c) && !c.counters.huntSpent) {
      factor *= 1 + c.value('Takedown', 'Effect5Amount', rank)
      c.counters.huntSpent = 1
      premise(c, 'Q on a Hunted target', 'Q em alvo Caçado')
    }
    const critical = c.stats.attackDamage * (critMultiplier(c.stats, c.crit) - 1)
    c.note('empowered')
    return [{
      ...hit('magic', c.spell(cat, 'TotalTakedownDamage', rank) * factor + critical), attack: true, onHit: true, tag: 'both',
    }]
  },
  W: (c) => {
    if (hunted(c)) {
      const left = elapsed(c.counters.huntedUntil!, c.time)
      c.counters.huntedUntil = after(c.time, Math.min(huntSeconds, left + pounceSeconds))
    }
    return [hit('magic', c.spell(cat, 'TotalPounceDamage', c.ranks.R))]
  },
  E: c => [hit('magic', c.spell(cat, 'TotalSwipeDamage', c.ranks.R))],
  R: utility,
}
