import type { DamageHit } from '../types'
import type { Cast, Kit, Rule } from './rule'
import { after, before } from '../clock'
import { refuse } from '../errors'
import { critMultiplier } from '../stats'
import { frenzy, premise } from './impacts'
import { attack, count, hit } from './rule'
import { convertsHealth } from './starting'

// Values: 16.24 <name>.bin.json, by mScriptName and value name. Behaviour the files do not carry:
// the named ability page on wiki.leagueoflegends.com.

/** `count` ticks of the same damage, the first one `every` seconds after the cast. */
function ticks(amount: number, times: number, every: number): DamageHit[] {
  return Array.from({ length: times }, (_, i) => ({ ...hit('magic', amount), delay: (i + 1) * every, periodic: true }))
}

// 50. Soul Fragments come from dead or grabbed champions, so the health they give is not counted.
/** Said when the build turns health into something else, which the missing health would change. */
const fragments = (rule: Rule): Rule => (c) => {
  if (convertsHealth(c.build)) premise(c, 'The health of Soul Fragments is not counted',
    'A vida dos Fragmentos de Alma não entra na conta')
  return rule(c)
}

export const swain: Kit = {
  AA: attack,
  // Death's_Hand: each bolt after the first on the same target deals a quarter.
  Q: fragments((c) => {
    const bolts = count(c.conditions.bolts ?? 5, 1, 5)
    premise(c, `Bolts of Q on the target: ${bolts}`, `Raios do Q no alvo: ${bolts}`)
    return [hit('magic', c.spell('SwainQ', 'InitialDamage') + (bolts - 1) * c.spell('SwainQ', 'ExtraBoltDamage'))]
  }),
  // Vision_of_Empire: the page gives the 1.5 seconds before the eye bursts.
  W: fragments(c => [{ ...hit('magic', c.spell('SwainW', 'TotalDamage')), delay: 1.5 }]),
  // Nevermove: the wave bursts on its way back. The second press only pulls.
  E: fragments((c) => {
    premise(c, 'The travel of E out and back is not counted', 'A ida e a volta do E não entram no tempo')
    return [hit('magic', c.spell('SwainE', 'SecondaryDamage'))]
  }),
  // Demonic_Ascension: the first press drains, each one after it is Demonflare.
  R: fragments((c) => {
    const { counters, time } = c
    if (counters.ascended == null) {
      counters.ascended = time
      const seconds = count(c.conditions.rSeconds ?? 5, 1, 60)
      premise(c, `R drains the target for ${seconds} s`, `O R drena o alvo por ${seconds} s`)
      const every = c.value('SwainR', 'TimeBetweenTicks')
      // The calculation is per second.
      return ticks(c.spell('SwainR', 'DamageCalc') * every, Math.round(seconds / every), every)
    }
    if (before(time, after(counters.ascended, c.value('SwainR', 'DemonflareCastDelay')))
      || before(time, counters.flareReady ?? 0)) refuse('timing')
    counters.flareReady = after(time, c.value('SwainR', 'DemonflareCooldownTooltip'))
    premise(c, 'Demonflare is cast while Swain is still transformed', 'A Chama Demoníaca sai com Swain ainda transformado')
    return [hit('magic', c.spell('SwainR', 'DemonflareDamageTotal'))]
  }),
}

// 3.
/**
 * Colossal_Smash: when it is next ready. Haste may or may not shorten it (the file says it does, the page calls
 * the time static), so both ends are kept. Each ability that hits takes three seconds off both.
 */
function smash(c: Cast) {
  const { counters } = c
  if (counters.smashLate != null) return
  const wait = c.conditions.passiveReady === true ? 0 : c.value('GalioPassive', 'PassiveCooldown', 1)
  counters.smashSoon = wait * 100 / (100 + c.stats.abilityHaste)
  counters.smashLate = wait
  counters.smashCut = c.value('GalioPassive', 'ChargeRatePerHit', 1)
}

/** The attack itself, or Colossal_Smash in its place: magic damage that reads all of his attack damage. */
function punch(c: Cast): DamageHit[] {
  const { counters, time } = c
  smash(c)
  if (before(time, counters.smashSoon!)) {
    premise(c, 'Attack while Colossal Smash recharges', 'Ataque com o Golpe Colossal recarregando')
    return attack(c)
  }
  if (before(time, counters.smashLate!)) refuse('timing')
  const cooldown = c.value('GalioPassive', 'PassiveCooldown', 1)
  counters.smashSoon = after(time, cooldown * 100 / (100 + c.stats.abilityHaste))
  counters.smashLate = after(time, cooldown)
  // The page gives the 40% of this one attack; it paces the wait that follows it.
  frenzy(c, 0.4, 0.01)
  premise(c, 'Colossal Smash, with its 40% attack speed on this attack',
    'Golpe Colossal, com os 40% de velocidade de ataque neste ataque')
  // Only the share that comes from attack damage crits.
  const crit = c.stats.attackDamage * (critMultiplier(c.stats, c.crit) - 1)
  const amount = c.spell('GalioPassive', 'TotalDamage', 1) + crit
  return [{ type: 'magic', amount, attack: true, onHit: true, tag: 'both' }]
}

export const galio: Kit = {
  AA: punch,
  // Winds_of_War: the two blasts, then the tornado they form, on a share of maximum health.
  Q: (c) => {
    smash(c)
    premise(c, 'Both blasts of Q count as one hit, and the target stays in the tornado',
      'As duas rajadas do Q contam como um golpe, e o alvo fica no tornado')
    const share = c.spell('GalioQ', '{85f4c0e9}') / 100
    const times = c.value('GalioQ', 'TornadoTicks')
    const every = c.value('GalioQ', 'SuperQDuration') / times
    return [hit('magic', c.spell('GalioQ', 'QMissileDamage')), ...ticks(share * c.target.health, times, every)]
  },
  // Shield_of_Durand: the charge is full after 1.25 seconds, as the file and the page say.
  W: (c) => {
    smash(c)
    if (c.conditions.charged !== true) {
      premise(c, 'W released without charging', 'W liberado sem carregar')
      return [hit('magic', c.spell('GalioW', 'MinTotalDamage'))]
    }
    premise(c, 'W released after a full charge', 'W liberado com carga completa')
    return [{ ...hit('magic', c.spell('GalioW', 'MaxTotalDamage')), delay: 1.25 }]
  },
  E: (c) => {
    smash(c)
    return [hit('magic', c.spell('GalioE', 'TotalDamage'))]
  },
  // Hero's_Entrance lands where an ally champion stands. The 2.75 s are the channel of the file.
  R: (c) => {
    smash(c)
    premise(c, 'R lands on the target beside an ally; its flight after the channel is not counted',
      'O R cai no alvo ao lado de um aliado; o voo depois da canalização não entra')
    return [{ ...hit('magic', c.spell('GalioR', 'TotalDamage')), delay: 2.75 }]
  },
  afterImpact: ({ counters, source, origin, step }) => {
    if (origin !== 'cast' || !['Q', 'W', 'E', 'R'].includes(source) || counters.smashLate == null) return
    if (counters[`struck${source}`] === step + 1) return
    counters[`struck${source}`] = step + 1
    counters.smashSoon = after(counters.smashSoon!, -counters.smashCut!)
    counters.smashLate = after(counters.smashLate, -counters.smashCut!)
    return undefined
  },
}
