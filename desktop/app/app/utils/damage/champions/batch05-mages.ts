import type { DamageHit } from '../types'
import type { Cast, Kit } from './rule'
import { after, before } from '../clock'
import { refuse } from '../errors'
import { premise } from './impacts'
import { attack, hit, magic } from './rule'

// Values: 16.24 <name>.bin.json, by mScriptName and value name. Behaviour the files do not carry:
// the named ability page on wiki.leagueoflegends.com.

// 127. Iceborn_Subjugation only acts when a champion dies, which a one-sided fight does not have.
export const lissandra: Kit = {
  AA: attack,
  Q: magic('LissandraQ'),
  W: magic('LissandraW'),
  // Glacial_Path: the claw deals the damage; the second press only moves her.
  E: magic('LissandraE'),
  // Frozen_Tomb: the ice field starts on whoever is frozen.
  R: (c) => {
    premise(c, 'R is cast on the target, not on Lissandra', 'O R é usado no alvo, não na própria Lissandra')
    return [hit('magic', c.spell('LissandraR', 'CalculatedDamage'))]
  },
}

// 7.
const basics: Readonly<Record<string, number>> = { Q: 1, W: 2, E: 3 }
const spells = ['Q', 'W', 'E', 'R']

/** Ethereal_Chains: the tether breaks into damage and a root if the target does not get out of it. */
function chains(c: Cast, first: number, fracture: () => number): DamageHit[] {
  const hits = [hit('magic', first)]
  if (c.conditions.tether === false) return hits
  premise(c, 'The tether of the chains holds to the end', 'A corrente se mantém até o fim')
  return [...hits, { ...hit('magic', fracture()), delay: c.value('LeblancE', 'TetherDuration', 1) }]
}

export const leblanc: Kit = {
  AA: attack,
  Q: (c) => {
    c.counters.lastBasic = basics.Q!
    c.counters.sigilQ = c.spell('LeblancQ', 'MarkDamage')
    c.counters.sigilSeconds = c.value('LeblancQ', 'MarkDuration')
    return [hit('magic', c.spell('LeblancQ', 'Damage'))]
  },
  W: (c) => {
    c.counters.lastBasic = basics.W!
    return [hit('magic', c.spell('LeblancW', 'TotalDamage'))]
  },
  E: (c) => {
    c.counters.lastBasic = basics.E!
    return chains(c, c.spell('LeblancE', 'InitialDamage'), () => c.spell('LeblancE', 'DelayedDamage'))
  },
  // Mimic: the last basic ability again, with the values of R.
  R: (c) => {
    const { counters, time } = c
    // After a mimicked Distortion the next press is the return to its pad.
    if (before(time, counters.padUntil ?? 0)) {
      counters.padUntil = 0
      premise(c, 'This press of R returns to the mimicked pad', 'Este uso do R volta à plataforma mimetizada')
      return []
    }
    // What the attacker declares stands only until a basic ability is used in the line.
    const named = c.stated?.mimic ?? (counters.lastBasic == null ? c.conditions.mimic : undefined)
    const copied = named == null ? counters.lastBasic : basics[String(named)]
    if (!copied) refuse('variant')
    const letter = spells[copied - 1]!
    premise(c, `R mimics ${letter}`, `O R mimetiza o ${letter}`)
    if (copied === basics.Q) {
      counters.orbStep = c.step + 1
      counters.sigilR = c.spell('LeblancR', 'RQ2Damage')
      counters.orbSeconds = c.value('LeblancR', 'RQMarkDuration')
      return [hit('magic', c.spell('LeblancR', 'RQ1Damage'))]
    }
    if (copied === basics.W) {
      counters.padUntil = after(time, c.value('LeblancW', 'SnapbackTimeAllowed', 1))
      return [hit('magic', c.spell('LeblancR', 'RWDamage'))]
    }
    return chains(c, c.spell('LeblancR', 'RE1Damage'), () => c.spell('LeblancR', 'RE2Damage'))
  },
  // Any damaging ability of hers sets off the sigil on the target; an orb then leaves its own.
  afterImpact: ({ counters, source, origin, step, time }) => {
    if (origin !== 'cast' || !spells.includes(source)) return
    const hits: DamageHit[] = []
    if (counters.sigil && before(time, counters.sigilUntil!)) {
      hits.push({ ...hit('magic', counters.sigil, counters.sigilFrom === 4 ? 'R' : 'Q'), tag: 'ability' })
    }
    counters.sigil = 0
    const orb = source === 'Q'
    if (orb || (source === 'R' && counters.orbStep === step + 1)) {
      counters.sigil = orb ? counters.sigilQ! : counters.sigilR!
      counters.sigilFrom = orb ? 1 : 4
      counters.sigilUntil = after(time, orb ? counters.sigilSeconds! : counters.orbSeconds!)
    }
    return hits.length ? { hits } : undefined
  },
}
