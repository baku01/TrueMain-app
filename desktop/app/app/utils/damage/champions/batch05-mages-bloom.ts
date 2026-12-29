import type { DamageHit } from '../types'
import type { Cast, Kit, Rule } from './rule'
import { after, before, elapsed } from '../clock'
import { premise } from './impacts'
import { attack, count, hit, utility } from './rule'

// Values: 16.24 <name>.bin.json, by mScriptName and value name. Behaviour the files do not carry:
// the named ability page on wiki.leagueoflegends.com, and the pet entries of the Zyra page.

// 143. Plants attack 0.8 times a second, and one that was not the first to attack the target deals half.
const swing = 1.25
const later = 0.5

/** Attacks of the plants that sprout with this cast, as told: the first plant's, then every other plant's. */
function plants(c: Cast): DamageHit[] {
  const { counters } = c
  const told = (name: 'plantHits' | 'otherPlantHits') =>
    count(c.stated?.[name] ?? (counters.sprouted ? 0 : c.conditions[name] ?? 0), 0, 16)
  const first = told('plantHits')
  const others = told('otherPlantHits')
  if (!first && !others) {
    premise(c, 'Plant attacks are not counted unless told', 'Os ataques das plantas só entram se informados')
    return []
  }
  counters.sprouted = 1
  const enraged = c.conditions.enragedPlants === true
  premise(c, `Plant attacks from this cast, one each ${swing} s: ${first} by the first plant and ${others} by others`,
    `Ataques de planta deste uso, um a cada ${swing} s: ${first} da primeira e ${others} das demais`)
  if (enraged) premise(c, 'The plants are enraged by R', 'As plantas estão enfurecidas pelo R')
  const rage = enraged ? 1 + c.value('ZyraR', 'PlantDamageBonus', c.ranks.R) / 100 : 1
  const each = c.spell('ZyraP', 'PlantDamage', 1) * rage
  const from = (times: number, amount: number) => Array.from({ length: times }, (_, i): DamageHit =>
    ({ ...hit('magic', amount, 'P'), delay: (i + 1) * swing, tag: 'ability' }))
  return [...from(first, each), ...from(others, each * later)]
}

export const zyra: Kit = {
  AA: attack,
  // Deadly_Spines: the page gives the delay before the spines appear.
  Q: c => [{ ...hit('magic', c.spell('ZyraQ', 'InitialDamage')), delay: 0.625 }, ...plants(c)],
  // Rampant_Growth only plants a seed.
  W: utility,
  E: c => [hit('magic', c.spell('ZyraE', 'TotalDamage')), ...plants(c)],
  R: c => [hit('magic', c.spell('ZyraR', 'TotalDamage'))],
}

// 893. Spirit_Abjuration: the third damaging attack or ability on the target takes a share of maximum health.
/** What the passive needs when the hit of this cast lands. */
const exorcist = (rule: Rule): Rule => (c) => {
  c.counters.abjurationShare = c.spell('AuroraPassive', 'ProcDamage', 1)
  c.counters.abjurationSeconds = c.value('AuroraPassive', 'DebuffDuration', 1)
  return rule(c)
}

export const aurora: Kit = {
  AA: exorcist(attack),
  // Twofold_Hex: the curse comes back on the next press, or by itself when it ends.
  Q: exorcist((c) => {
    const { counters, time } = c
    if (before(time, counters.hexUntil ?? 0)) {
      counters.hexUntil = 0
      const wait = elapsed(after(counters.hexStart!, 0.1), time)
      c.amend({ charge: 'auroraHex', delay: Math.max(0, wait) })
      return []
    }
    const lasts = c.value('AuroraQ', 'MarkDuration')
    counters.hexStart = time
    counters.hexUntil = after(time, lasts)
    counters.hexMod = c.value('AuroraQ', 'MissingHealthPercentMod')
    premise(c, 'The bolts of Q and of its return both reach the target', 'O tiro do Q e o da volta acertam o alvo')
    // `onImpact` grows the return with the health missing when it lands.
    return [
      hit('magic', c.spell('AuroraQ', 'Damage')),
      { ...hit('magic', c.spell('AuroraQ', '{f7c018c7}')), delay: lasts, charge: 'auroraHex' },
    ]
  }),
  // Across_the_Veil moves and hides her.
  W: utility,
  E: exorcist(c => [hit('magic', c.spell('AuroraE', 'DamageCalc'))]),
  // Between_Worlds: the shockwave leaves after the 0.4 s leap. A press while the rift holds only closes it.
  R: exorcist((c) => {
    const { counters, time } = c
    if (before(time, counters.riftUntil ?? 0)) {
      counters.riftUntil = 0
      premise(c, 'This press of R closes the rift', 'Este uso do R fecha a fenda')
      return []
    }
    counters.riftUntil = after(time, c.value('AuroraR', 'AreaDuration'))
    return [{ ...hit('magic', c.spell('AuroraR', 'DamageCalc')), delay: 0.4 }]
  }),
  // The health left is read only for the return: reading it on a line with an averaged health refuses the line.
  onImpact: (impact) => {
    const { counters, source, origin, time, castTime, target } = impact
    if (source !== 'Q' || origin !== 'cast' || !before(castTime, time)) return
    return { multiplier: 1 + counters.hexMod! * Math.max(0, 1 - impact.healthBefore / target.health) }
  },
  // A preset mark of the passive arrives in `abjuration` and `abjurationUntil`.
  afterImpact: ({ counters, source, origin, time, target }) => {
    if (origin !== 'cast' || !['AA', 'Q', 'E', 'R'].includes(source) || counters.abjurationShare == null) return
    const held = before(time, counters.abjurationUntil ?? 0) ? counters.abjuration ?? 0 : 0
    if (held < 2) {
      counters.abjuration = held + 1
      counters.abjurationUntil = after(time, counters.abjurationSeconds!)
      return
    }
    counters.abjuration = 0
    return { hits: [{ ...hit('magic', counters.abjurationShare * target.health, 'P'), tag: 'proc' }] }
  },
}
