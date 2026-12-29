import type { DamageHit } from '../types'
import type { Cast, Kit } from './rule'
import { after, before, elapsed } from '../clock'
import { refuse } from '../errors'
import { premise } from './impacts'
import { attack, count, hit, utility } from './rule'

// Values: 16.24 <name>.bin.json, by mScriptName and value name. Behaviour the files do not carry:
// the named ability page on wiki.leagueoflegends.com.

// 79. Happy_Hour only heals him. The 0.75 s of the drink are the channel of the file.
const drink = 0.75

export const gragas: Kit = {
  // Drunken_Rage: the next attack after the drink carries a blast on a share of maximum health.
  AA: (c) => {
    const { counters, time } = c
    if (!before(time, counters.brewUntil ?? 0)) return attack(c)
    counters.brewUntil = 0
    const rank = c.ranks.W
    const share = c.value('GragasW', 'MaxHPPercentDamage', rank) / 100
    const blast = c.spell('GragasW', 'TotalDamage', rank) + share * c.target.health
    const hits: DamageHit[] = [...attack(c), { ...hit('magic', blast, 'W'), tag: 'ability' }]
    const wait = elapsed(counters.brewReady!, time)
    if (!(wait > 0)) return hits
    premise(c, 'The empowered attack lands when the drink ends', 'O ataque fortalecido sai quando o gole termina')
    return hits.map(each => ({ ...each, delay: wait }))
  },
  // Barrel_Roll: the cask grows to its full damage over two seconds on the ground.
  Q: (c) => {
    const amount = c.spell('GragasQ', 'MinDamage')
    if (c.conditions.charged !== true) {
      premise(c, 'The cask of Q is burst as it lands', 'O barril do Q estoura assim que chega')
      return [hit('magic', amount)]
    }
    premise(c, 'The cask of Q ferments to the end before it bursts', 'O barril do Q fermenta até o fim antes de estourar')
    const grown = amount * c.value('GragasQ', 'BarrelCookMaxAmp') / 100
    return [{ ...hit('magic', grown), delay: c.value('GragasQ', 'BarrelCookMaxTime') }]
  },
  W: (c) => {
    c.counters.brewReady = after(c.time, drink)
    c.counters.brewUntil = after(c.counters.brewReady, c.value('GragasW', 'AttackDuration'))
    return []
  },
  E: c => [hit('magic', c.spell('GragasE', 'TotalDamage'))],
  // Explosive_Cask: the page gives the half second of flight.
  R: c => [{ ...hit('magic', c.spell('GragasR', 'DamageDone')), delay: 0.5 }],
}

// 163. The page gives when each of the five stones of Q leaves, and when the ledge of W rises.
const volley = [0, 0.5, 1, 1.25, 1.5]
const shove = 0.792

/** Unraveled_Earth: the stones the target is knocked over go off, each one weaker than the one before. */
function detonate(c: Cast, at: number): DamageHit[] {
  const { counters, time } = c
  counters.stonesUntil = 0
  const stones = count(c.conditions.stones, 0, 4)
  premise(c, `Stones of E that go off under the knock: ${stones}`, `Pedras do E que o empurrão detona: ${stones}`)
  if (!stones) return []
  const falloff = c.value('TaliyahE', 'MineDamageFalloff', c.ranks.E)
  const each = c.spell('TaliyahE', 'DetonationDamage', c.ranks.E)
  return Array.from({ length: stones }, (_, i): DamageHit =>
    ({ ...hit('magic', each * (1 - falloff * i), 'E'), delay: elapsed(at, time) }))
}

export const taliyah: Kit = {
  AA: attack,
  // Threaded_Volley: five stones, or one boulder when she casts from Worked Ground.
  Q: (c) => {
    const { counters } = c
    // Her own cast leaves Worked Ground where she stood; whether she is still on it is a matter of position.
    const said = c.stated?.workedGround ?? (counters.ground ? undefined : c.conditions.workedGround ?? false)
    if (said == null) refuse('variant')
    counters.ground = 1
    if (said === true) {
      premise(c, 'Q cast from Worked Ground: one boulder', 'Q usado em Terreno Trabalhado: uma rocha')
      return [hit('magic', c.spell('TaliyahQ', 'BigRockDamage'))]
    }
    const stones = count(c.conditions.rocks ?? volley.length, 1, volley.length)
    premise(c, `Q off Worked Ground, with ${stones} stones on the target`,
      `Q fora de Terreno Trabalhado, com ${stones} pedras no alvo`)
    const first = c.spell('TaliyahQ', 'RockDamage')
    const rest = first * (1 - c.value('TaliyahQ', 'ExtraMissileReducedDamagePercent') / 100)
    return volley.slice(0, stones).map((delay, i) => ({ ...hit('magic', i ? rest : first), delay }))
  },
  // Seismic_Shove deals nothing; its knock sets off the stones on the ground.
  W: (c) => {
    const at = after(c.time, shove)
    c.counters.shoveAt = at
    return before(at, c.counters.stonesUntil ?? 0) ? detonate(c, at) : []
  },
  E: (c) => {
    const scatter = hit('magic', c.spell('TaliyahE', 'ScatterDamage'))
    c.counters.stonesUntil = after(c.time, c.value('TaliyahE', 'MineLifetime'))
    // A shove already on its way reaches the field that has just been laid.
    const at = c.counters.shoveAt
    if (at != null && before(c.time, at)) return [scatter, ...detonate(c, at)]
    return [scatter]
  },
  // Weaver's_Wall deals nothing.
  R: utility,
}
