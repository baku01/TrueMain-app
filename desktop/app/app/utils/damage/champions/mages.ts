import type { DamageHit } from '../types'
import type { Cast, Kit } from './rule'
import { after, before } from '../clock'
import { refuse } from '../errors'
import { spellField } from '../formula'
import { attack, count, direct, hit, magic, utility } from './rule'

export const annie: Kit = {
  AA: attack,
  Q: magic('AnnieQ'),
  W: magic('AnnieW'),
  E: (c) => {
    if (c.conditions.reflect === true) return [hit('magic', c.spell('AnnieE', 'DamageReturn'))]
    if (c.conditions.reflect !== false) refuse('variant')
    return []
  },
  R: (c) => {
    if (!c.isolated) refuse('effect')
    c.note('burst')
    return [hit('magic', c.spell('AnnieR', 'InitialBurstDamage'))]
  },
}

export const ahri: Kit = {
  AA: attack,
  Q: (c) => {
    const damage = c.spell('AhriQ', 'TotalDamage')
    const pass = c.conditions.pass ?? 'both'
    if (pass === 'out') return [hit('magic', damage)]
    if (pass === 'back') return [hit('true', damage)]
    if (pass !== 'both') refuse('variant')
    c.note('return')
    return [hit('magic', damage), hit('true', damage)]
  },
  W: (c) => {
    const flames = count(c.conditions.flames ?? 3, 1, 3)
    if (flames === 3) c.note('fox')
    return Array.from({ length: flames }, (_, i) =>
      hit('magic', c.spell('AhriW', i === 0 ? 'SingleFireDamage' : 'MultiFireDamage')))
  },
  E: magic('AhriE'),
  R: (c) => {
    const dashes = (c.counters.ahriR ?? 0) + 1
    if (dashes > c.value('AhriR', 'RMaxCasts')) refuse('timing')
    c.counters.ahriR = dashes
    c.note('dash')
    return [hit('magic', c.spell('AhriR', 'RCalculatedDamage'))]
  },
}

function marked(c: Cast) {
  return before(c.time, c.counters.luxUntil ?? -1)
}

/** https://wiki.leagueoflegends.com/en-us/Template:Data_Lux/Illumination: proc damage. */
function illumination(c: Cast): DamageHit {
  return { ...hit('magic', c.spell('LuxIlluminationPassive', 'TotalDamage', 1), 'P'), tag: 'proc' }
}

function luxSpell(script: string, name: string) {
  return (c: Cast) => {
    const events = [hit('magic', c.spell(script, name))]
    if (script === 'LuxR' && marked(c)) events.push(illumination(c))
    c.counters.luxUntil = after(c.time, c.value('LuxIlluminationPassive', 'DebuffDuration', 1))
    c.note('mark')
    return events
  }
}

export const lux: Kit = {
  P: (c) => {
    if (!c.isolated) refuse('passive')
    c.note('detonation')
    return [illumination(c)]
  },
  AA: (c) => {
    const events = attack(c)
    if (marked(c)) {
      events.push(illumination(c))
      c.counters.luxUntil = -1
    }
    return events
  },
  Q: luxSpell('LuxLightBinding', 'TotalDamageTT'),
  W: utility,
  E: luxSpell('LuxLightStrikeKugel', 'TotalDamageTT'),
  R: luxSpell('LuxR', 'TotalDamage'),
}

export const morgana: Kit = {
  AA: attack,
  Q: magic('MorganaQ'),
  E: utility,
  R: (c) => {
    const first = hit('magic', c.spell('MorganaR', 'TotalDamage'))
    if (c.conditions.tether === false) return [first]
    if (c.conditions.tether !== true) refuse('variant')
    return [first, { ...first, delay: c.value('MorganaR', 'ChainDuration') }]
  },
}

export const brand: Kit = {
  AA: attack,
  Q: direct(magic('BrandQ')),
  W: direct(c => [hit('magic', c.spell('BrandW', c.conditions.ablaze ? 'EmpoweredDamage' : 'TotalDamage'))]),
  E: direct(magic('BrandE', 'EDamageCalc')),
  R: direct((c) => {
    c.note('first')
    return [hit('magic', c.spell('BrandR', 'TotalDamage'))]
  }),
}

/** https://wiki.leagueoflegends.com/en-us/Template:Data_Ziggs/Short_Fuse: proc damage. */
function fuse(c: Cast): DamageHit {
  return { ...hit('magic', c.spell('ZiggsPassiveBuff', 'TotalDamage'), 'P'), tag: 'proc' }
}

export const ziggs: Kit = {
  P: (c) => {
    if (!c.isolated) refuse('passive')
    c.note('detonation')
    return [fuse(c)]
  },
  AA: (c) => {
    if (typeof c.conditions.shortFuse !== 'boolean' && c.counters.fuseReady == null) refuse('passive')
    if (c.counters.fuseReady == null && !c.conditions.shortFuse) {
      if (!c.isolated) refuse('timing')
      c.note('noProc')
      return attack(c)
    }
    if (before(c.time, c.counters.fuseReady ?? 0)) {
      c.note('noProc')
      return attack(c)
    }
    if (!c.isolated) c.counters.fuseReady = after(c.time, spellField(c.numbers, 'ZiggsPassiveBuff', 'cooldownTime', 1))
    return [...attack(c), fuse(c)]
  },
  Q: magic('ZiggsQ'),
  W: magic('ZiggsW'),
  E: (c) => {
    const mines = count(c.conditions.mines, 1, 11)
    if (mines > 1) c.note('mines')
    return Array.from({ length: mines }, (_, i) => hit('magic', c.spell('ZiggsE', i ? 'ReducedDamage' : 'TotalDamage')))
  },
  R: (c) => {
    if (typeof c.conditions.center !== 'boolean') refuse('variant')
    return [hit('magic', c.spell('ZiggsR', c.conditions.center ? 'EmpoweredDamage' : 'BlastDamage'))]
  },
}
