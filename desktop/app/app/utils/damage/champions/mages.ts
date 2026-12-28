import type { DamageHit } from '../types'
import type { Cast, Kit, Rule } from './rule'
import { after, before, elapsed } from '../clock'
import { refuse } from '../errors'
import { spellField } from '../formula'
import { premise } from './impacts'
import { attack, count, hit, magic, utility } from './rule'

export const annie: Kit = {
  AA: attack,
  Q: magic('AnnieQ'),
  W: magic('AnnieW'),
  E: (c) => {
    if (c.conditions.reflect === true) return [hit('magic', c.spell('AnnieE', 'DamageReturn'))]
    premise(c, 'Nobody attacks the shield of E, so it returns no damage', 'Ninguém ataca o escudo do E, então ele não devolve dano')
    return []
  },
  R: (c) => {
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

// 63. https://wiki.leagueoflegends.com/en-us/Template:Data_Brand/Blaze: each ability hit adds a stack that burns
// for 4 s in ticks of 0.25 s. The third sets off an explosion 2 s later that takes the stacks and leaves one,
// and none is added for 4 s after it. The 2% of each stack is the game file's: the page's totals disagree.
const blazeSeconds = 4
const blazeTick = 0.25
const blazeStacks = ['blazeA', 'blazeB', 'blazeC']

/** The ticks still to come of a stack applied at `from`, none after `until`. */
function burn(c: Cast, from: number, until = after(from, blazeSeconds)): DamageHit[] {
  const share = c.value('BrandPassive', 'PercentHealthDamage', 1) / 100
  const each = share * blazeTick / blazeSeconds * c.target.health
  return Array.from({ length: blazeSeconds / blazeTick }, (_, i) => after(from, (i + 1) * blazeTick))
    .filter(at => before(c.time, at) && !before(until, at))
    // One group: a later stack drops the ticks in flight and sends them again, cut at the explosion if there is one.
    .map(at => ({ ...hit('magic', each, 'P'), delay: elapsed(at, c.time), tag: 'proc' as const, renew: { group: 'blaze' } }))
}

/** What the stack of this hit adds. */
function stack(c: Cast): DamageHit[] {
  const { counters } = c
  // The countdown and the 4 s after the explosion take no other stack.
  if (before(c.time, counters.blazeLock ?? 0)) return []
  const held = before(c.time, counters.blazeUntil ?? 0) ? counters.blaze ?? 0 : 0
  counters[blazeStacks[held]!] = c.time
  const starts = blazeStacks.flatMap(name => counters[name] ?? [])
  if (held < 2) {
    counters.blaze = held + 1
    counters.blazeUntil = after(c.time, blazeSeconds)
    return starts.flatMap(from => burn(c, from))
  }
  const blast = after(c.time, 2)
  counters.blaze = 1
  counters.blazeLock = counters.blazeUntil = after(blast, blazeSeconds)
  const explosion = c.spell('BrandPassive', 'ExplosionDamage', 1) * c.target.health
  return [
    ...starts.flatMap(from => burn(c, from, blast)),
    { ...hit('magic', explosion, 'P'), delay: 2, tag: 'proc' },
    ...burn(c, blast),
  ]
}

function blaze(rule: Rule): Rule {
  return (c) => {
    // A target declared as burning holds one stack, whose own burn is not this combo's.
    if (c.counters.blaze == null && c.conditions.ablaze === true) {
      c.counters.blaze = 1
      c.counters.blazeUntil = after(c.time, blazeSeconds)
      premise(c, 'Burning target: one Blaze stack, its own burn not counted', 'Alvo em chamas: um acúmulo, sem a queimadura dele')
    }
    const hits = rule(c)
    premise(c, 'Blaze: 2% max health over 4 s per stack; three explode after 2 s and stop burning',
      'Chamas: 2% da vida máxima em 4 s por acúmulo; três explodem após 2 s e param de queimar')
    return [...hits, ...stack(c)]
  }
}

const burning = (c: Cast) => c.conditions.ablaze === true || before(c.time, c.counters.blazeUntil ?? 0)

export const brand: Kit = {
  AA: attack,
  Q: blaze(magic('BrandQ')),
  W: blaze(c => [hit('magic', c.spell('BrandW', burning(c) ? 'EmpoweredDamage' : 'TotalDamage'))]),
  E: blaze(magic('BrandE', 'EDamageCalc')),
  R: blaze((c) => {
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
