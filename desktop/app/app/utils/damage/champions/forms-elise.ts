import type { DamageHit } from '../types'
import type { Cast, Kit, Rule } from './rule'
import { after, before } from '../clock'
import { frenzy, premise } from './impacts'
import { attack, hit, magic, utility } from './rule'

// 60. Values: 16.24 elise.bin.json, by mScriptName and value name. Behaviour the file does not carry:
// Neurotoxin, Volatile_Spiderling, Spider_Queen, Venomous_Bite, Skittering_Frenzy and Rappel on wiki.leagueoflegends.com.

export const eliseHuman: Kit = {
  AA: attack,
  // Neurotoxin: a share of the health the target has left.
  Q: (c) => {
    const script = 'EliseHumanQ'
    return [hit('magic', c.value(script, 'BaseDamage') + c.spell(script, 'HumanPercentHealth') * c.currentHealth)]
  },
  W: (c) => {
    premise(c, 'The crawl of W to the target is not counted', 'A corrida da aranha do W até o alvo não entra no tempo')
    return magic('EliseHumanW')(c)
  },
  // Cocoon stuns and deals nothing.
  E: utility,
  R: utility,
}

const brood = (rule: Rule): Rule => (c) => {
  premise(c, 'Damage of the spiderlings is not counted', 'O dano dos filhotes de aranha não entra na conta')
  return rule(c)
}

/** Spider_Queen: magic damage on each attack, which takes no critical strike. Rappel raises it. */
function fangs(c: Cast): DamageHit {
  const raised = before(c.time, c.counters.rappelUntil ?? 0) ? c.value('EliseSpiderEInitial', 'PBonusIncrease', c.ranks.E) : 0
  return { ...hit('magic', c.spell('EliseR', 'PassiveTotalDamage', c.ranks.R) * (1 + raised), 'P'), tag: 'proc' }
}

export const eliseSpider: Kit = {
  AA: brood(c => [...attack(c), fangs(c)]),
  // Venomous_Bite: a share of the health the target has lost. It applies on-hit effects.
  Q: brood((c) => {
    const script = 'EliseSpiderQCast'
    const lost = Math.max(0, c.target.health - c.currentHealth)
    premise(c, 'Q does not add the magic damage of her attacks', 'O Q não soma o dano mágico dos ataques dela')
    const amount = c.value(script, 'BaseDamage') + c.spell(script, 'MissingHPDamage') * lost
    return [{ ...hit('magic', amount), onHit: true, tag: 'both' }]
  }),
  // Skittering_Frenzy goes past the attack speed cap.
  W: brood((c) => {
    const seconds = c.value('EliseSpiderW', 'BuffDuration')
    frenzy(c, c.value('EliseSpiderW', 'ActiveAttackSpeed'), seconds)
    c.counters.kitUncappedUntil = after(c.time, seconds)
    return []
  }),
  E: brood((c) => {
    premise(c, 'E: the step is the landing on the target', 'E: a ação é a descida sobre o alvo')
    c.counters.rappelUntil = after(c.time, c.value('EliseSpiderEInitial', 'BuffDuration'))
    return []
  }),
  // Human again: Skittering_Frenzy ends, the bonus of Rappel stays.
  R: (c) => {
    c.counters.kitSpeedUntil = c.counters.kitUncappedUntil = 0
    return []
  },
}
