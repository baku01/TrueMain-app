import type { ChampionNumbers, CombatStats, DamageHit } from '../types'
import type { Kit, Rule } from './rule'
import { championStat, growth } from '../champion-stats'
import { after, before } from '../clock'
import { positive, refuse } from '../errors'
import { calculateSpell, valueAt } from '../formula'
import { frenzy, premise } from './impacts'
import { attack, hit } from './rule'

// 150. Values: 16.24 gnar.bin.json, by mScriptName and value name. Behaviour the file does not carry:
// the Gnar ability pages on wiki.leagueoflegends.com.

const passive = 'GnarPassive'

/**
 * What each form does to the base stats. Mini turns levels into attack speed. Mega gives that up for health,
 * attack damage and resistances. The file's own health calculation has a part formula.ts does not know, so
 * its two ends are joined by the curve of the other three.
 */
export function gnarBase(base: Readonly<CombatStats>, numbers: ChampionNumbers, level: number, mega: boolean): CombatStats {
  const stats = { ...base }
  const input = { numbers, level, stats: { ...base }, base: { ...base } }
  const total = (name: string) => calculateSpell(input, passive, name, 1)
  // The passive holds the growth of levels as well, so it replaces the one of the record.
  stats.attackSpeed = championStat(numbers, 'attackspeed')
  if (!mega) {
    stats.attackSpeed += positive(championStat(numbers, 'attackspeedratio'), 'stats') * total('TotalAS')
    return stats
  }
  const start = valueAt(numbers, passive, 'MegaHealthStartingValue', 1)
  const end = valueAt(numbers, passive, 'MegaHealthEndingValue', 1)
  stats.health += start + (end - start) * growth(level) / 17
  stats.attackDamage += total('TotalMegaGnarAD')
  stats.armor += total('TotalMegaGnarArmor')
  stats.magicResist += total('TotalMegaGnarMR')
  return stats
}

/** Hyper: what its third stack needs when the hit of this cast lands. */
const hyper = (rule: Rule): Rule => (c) => {
  const rank = c.ranks.W
  if (rank) {
    c.counters.hyperBase = c.spell('GnarW', 'MiniTotalDamage', rank)
    c.counters.hyperShare = c.value('GnarW', 'MiniPercentHPDamage', rank)
    c.counters.hyperSeconds = c.value('GnarW', 'MiniMarkDuration', rank)
    c.counters.hyperMost = c.value('GnarW', 'MiniMaxStacks', rank)
  }
  return rule(c)
}

const third = (counters: Readonly<Record<string, number>>, health: number): DamageHit =>
  ({ ...hit('magic', counters.hyperBase! + counters.hyperShare! * health, 'W'), tag: 'proc' })

export const gnarMini: Kit = {
  AA: hyper((c) => {
    premise(c, 'Gnar does not reach maximum Rage by himself', 'Gnar não chega à Fúria máxima sozinho')
    return attack(c)
  }),
  Q: hyper((c) => {
    premise(c, 'The boomerang hits the target once', 'O bumerangue acerta o alvo uma vez')
    return [hit('physical', c.spell('GnarQ', 'MiniTotalDamage'))]
  }),
  W: hyper((c) => {
    if (!c.isolated) return []
    premise(c, 'W: the third stack on the target', 'W: a terceira carga no alvo')
    return [third(c.counters, c.target.health)]
  }),
  // Hop: it only hurts whoever he bounces on.
  E: hyper((c) => {
    frenzy(c, c.value('GnarE', 'MinibAS'), c.value('GnarE', 'MiniASDuration'))
    if (!(c.conditions.bounce ?? c.isolated)) {
      premise(c, 'E does not land on the target', 'O E não cai sobre o alvo')
      return []
    }
    premise(c, 'E lands on the target', 'O E cai sobre o alvo')
    return [hit('physical', c.spell('GnarE', 'MiniTotalDamage'))]
  }),
  R: () => refuse('form'),
  // A preset mark arrives in `hyper` and `hyperUntil`. One hit of each cast stacks.
  afterImpact: ({ counters, source, key, origin, time, target, step }) => {
    if (origin !== 'cast' || source !== key || !['AA', 'Q', 'E'].includes(source) || counters.hyperBase == null) return
    if (counters.hyperStep === step + 1) return
    counters.hyperStep = step + 1
    const held = before(time, counters.hyperUntil ?? 0) ? counters.hyper ?? 0 : 0
    if (held < counters.hyperMost!) {
      counters.hyper = held + 1
      counters.hyperUntil = after(time, counters.hyperSeconds!)
      return
    }
    counters.hyper = 0
    return { hits: [third(counters, target.health)] }
  },
}

export const gnarMega: Kit = {
  AA: attack,
  Q: c => [hit('physical', c.spell('GnarBigQ', 'MegaTotalDamage'))],
  W: c => [hit('physical', c.spell('GnarW', 'MegaTotalDamage'))],
  E: (c) => {
    premise(c, 'E lands on the target', 'O E cai sobre o alvo')
    return [hit('physical', c.spell('GnarE', 'MegaTotalDamage'))]
  },
  // GNAR!: against terrain the hit is half as strong again.
  R: (c) => {
    const wall = c.conditions.wall === true
    if (wall) premise(c, 'R throws the target against terrain', 'O R joga o alvo contra o terreno')
    else premise(c, 'R does not throw the target against terrain', 'O R não joga o alvo contra o terreno')
    return [hit('physical', c.spell('GnarR', wall ? 'WallDamage' : 'Damage'))]
  },
}
