import type { DamageHit } from '../types'
import type { Cast, Kit, Rule } from './rule'
import { after, before, compareTime } from '../clock'
import { refuse } from '../errors'
import { isolated, premise } from './impacts'
import { attack, count, hit, magic, utility } from './rule'

// 30. A wall only shreds MR on crossing. Requiem channels for three seconds (champion-30).
export const karthus: Kit = {
  AA: attack,
  Q: magic('KarthusLayWasteA1', 'QSingleTargetDamage'),
  W: (c) => {
    if (c.conditions.crossed === true) {
      c.counters.mrReduction = c.value('KarthusWallOfPain', 'MagicResistShred') / 100
      c.counters.mrUntil = after(c.time, c.value('KarthusWallOfPain', 'DebuffDuration'))
    }
    else if (!c.isolated && c.conditions.crossed !== false) refuse('effect')
    return []
  },
  E: (c) => {
    const seconds = c.conditions.seconds ?? (c.isolated ? 1 : undefined)
    if (typeof seconds !== 'number' || before(c.time, c.counters.defileEnd ?? 0)) refuse('timing')
    const ticks = count(seconds * 4, 1, 480)
    c.counters.defileEnd = after(c.time, seconds)
    premise(c, `Defile: ${ticks} pulses`, `Perverter: ${ticks} pulsos`)
    const tick = c.spell('KarthusDefile', '{57456bbc}')
    return Array.from({ length: ticks }, (_, i) => ({ ...hit('magic', tick), delay: i / 4 }))
  },
  R: (c) => {
    c.counters.channelUntil = after(c.time, 3)
    return [{ ...hit('magic', c.spell('KarthusFallenOne', 'TotalDamage')), delay: 3 }]
  },
}

// Tags here and in 711: `spelleffects` of https://wiki.leagueoflegends.com/en-us/Template:Data_{champion}/{ability}
// 161. A second fissure mark needs an explicit impact time for sequencing.
function researchHit(c: Cast, hits: DamageHit[], delay: number) {
  const at = after(c.time, delay)
  const stacks = before(at, c.counters.researchUntil ?? 0) ? c.counters.research ?? 0 : 0
  const cap = c.value('VelkozPassive', 'MaxStacks', 1)
  const lasts = c.value('VelkozPassive', 'Duration', 1)
  if (stacks + 1 === cap) {
    hits.push({ ...hit('true', c.spell('VelkozPassive', 'TotalDamage', 1), 'P'), delay, tag: 'proc' })
    if (!before(at, c.counters.researchedUntil ?? 0)) c.counters.researchedFrom = at
  }
  if (stacks + 1 === cap || before(at, c.counters.researchedUntil ?? 0)) c.counters.researchedUntil = after(at, lasts)
  c.counters.research = (stacks + 1) % cap
  c.counters.researchUntil = after(at, lasts)
}

function research(rule: Rule): Rule {
  return (c) => {
    if (before(c.time, c.counters.fissure ?? 0)) refuse('timing')
    const hits = rule(c)
    researchHit(c, hits, 0)
    return hits
  }
}

export const velkoz: Kit = {
  AA: (c) => {
    if (before(c.time, c.counters.fissure ?? 0)) refuse('timing')
    const until = after(c.time, c.value('VelkozPassive', 'Duration'))
    if (before(c.time, c.counters.researchUntil ?? 0)) c.counters.researchUntil = until
    if (before(c.time, c.counters.researchedUntil ?? 0)) c.counters.researchedUntil = until
    return attack(c)
  },
  Q: research(magic('VelkozQ')),
  W: (c) => {
    c.note('zone')
    const first = c.spell('VelkozW', 'InitialDamage')
    const second = c.spell('VelkozW', 'SecondaryDamage')
    const delay = c.conditions.secondHit
    if (c.isolated && delay == null) {
      premise(c, 'Combined W, pulse times unknown', 'Total do W, instantes dos pulsos desconhecidos')
      const marks = before(c.time, c.counters.researchUntil ?? 0) ? c.counters.research ?? 0 : 0
      if (marks === 1 || (marks && c.equipped)) refuse('timing')
      const hits = [hit('magic', first + second)]
      if (marks === 2) researchHit(c, hits, 0)
      return hits
    }
    if (typeof delay !== 'number' || delay <= 0 || delay > 120 || before(c.time, c.counters.fissure ?? 0)) refuse('timing')
    c.counters.fissure = after(c.time, delay)
    const hits = [hit('magic', first)]
    researchHit(c, hits, 0)
    hits.push({ ...hit('magic', second), delay })
    researchHit(c, hits, delay)
    return hits
  },
  E: research(magic('VelkozE')),
  R: deconstruction,
}

// Life_Form_Disintegration_Ray on the wiki: the first tick at the start of the 2.6 s beam, the others from
// 0.35 s every 0.25 s, ten in all, and one passive stack every 0.7 s.
function deconstruction(c: Cast): DamageHit[] {
  if (before(c.time, c.counters.fissure ?? 0)) refuse('timing')
  const each = c.spell('VelkozR', 'TotalDamage') / 10
  c.counters.channelUntil = after(c.time, 2.6)
  const hits: DamageHit[] = []
  for (const delay of [0.7, 1.4, 2.1]) researchHit(c, hits, delay)
  for (let i = 0; i < 10; i++) {
    const delay = i && 0.35 + (i - 1) * 0.25
    const at = after(c.time, delay)
    const known = !before(at, c.counters.researchedFrom ?? Infinity) && before(at, c.counters.researchedUntil ?? 0)
    hits.push({ ...hit(known ? 'true' : 'magic', each), delay, periodic: true })
  }
  premise(c, 'R held to the end on the same champion, ten ticks; the passive builds and goes off during the beam',
    'R até o fim no mesmo campeão, dez pulsos; a passiva acumula e explode durante o raio')
  return hits
}

// 711. E applies Gloom. An attack, Q or W consumes it.
function gloom(rule: Rule): Rule {
  return (c) => {
    const hits = rule(c)
    if (before(c.time, c.counters.gloom ?? 0)) {
      hits.push({ ...hit('magic', c.spell('VexP', 'GloomProcCalc', 1), 'P'), tag: 'proc' })
      c.counters.gloom = 0
    }
    return hits
  }
}

export const vex: Kit = {
  AA: gloom(attack),
  Q: gloom(magic('VexQ', 'QDamageCalc')),
  W: gloom(magic('VexW', 'WDamageCalc')),
  E: (c) => {
    c.counters.gloom = after(c.time, c.value('VexP', 'GloomDuration', 1))
    return [hit('magic', c.spell('VexE', 'EDamageCalc'))]
  },
  R: (c) => {
    const recast = before(c.time, c.counters.shadow ?? 0)
    c.counters.shadow = recast ? 0 : after(c.time, c.value('VexR', 'R2Duration'))
    premise(c, 'R marks, next R within the window dashes', 'R marca, segundo R dentro do prazo avança')
    return [hit('magic', c.spell('VexR', recast ? 'RecastDamageCalc' : 'RDamageCalc'))]
  },
}

// 134. Level-ups alone guarantee a minimum number of splinters.
function withSplinters(rule: Rule): Rule {
  return (c) => {
    const passive = (name: string) => c.value('SyndraPassive', name, 1)
    const floor = (c.level - 1) * passive('PassiveStacksPerLevel')
    const max = passive('MaxStackAmount')
    const initial = count(c.conditions.splinters ?? floor, floor, max)
    const stacks = c.counters.splinters ?? initial
    const possible = c.counters.possibleSplinters ?? stacks
    if (possible >= max || (c.key === 'W' && stacks < passive('WUpgradeThreshold') && possible >= passive('WUpgradeThreshold'))
      || (c.key === 'R' && possible >= passive('RUpgradeThreshold'))) refuse('effect')
    const hits = rule(c)
    if (c.key === 'W') {
      if (c.conditions.upgraded && c.conditions.splinters == null && stacks < passive('WUpgradeThreshold')) refuse('stacks')
      if (stacks >= passive('WUpgradeThreshold')) hits.push(hit('true', c.spell('SyndraW', 'PassiveBonusDamage')))
    }
    if (c.key === 'R' && (stacks >= passive('RUpgradeThreshold') || c.conditions.upgraded)) refuse('effect')
    // Evaluate the current cast first. The second eligible spell awards
    // shards to subsequent casts, never retroactively to its own damage.
    const eligible = c.conditions.splinterEligible
    if (!c.isolated && eligible !== false && !before(c.time, c.counters.splinterReady ?? 0)) {
      if (before(c.time, c.counters.splinterMark ?? 0)) {
        const gain = c.spell('SyndraPassive', 'StacksPerProc', 1)
        if (eligible === true && c.counters.splinterConfirmed) c.counters.splinters = stacks + gain
        c.counters.possibleSplinters = possible + gain
        c.counters.splinterReady = after(c.time, passive('PassiveMarkCooldown'))
        c.counters.splinterMark = 0
      }
      else {
        c.counters.splinterConfirmed = Number(eligible === true)
        c.counters.splinterMark = after(c.time, passive('MarkDuration'))
      }
    }
    premise(c, `Splinters: ${stacks}`, `Fragmentos: ${stacks}`)
    return hits
  }
}

export const syndra: Kit = {
  AA: attack,
  Q: withSplinters(magic('SyndraQ')),
  W: withSplinters(magic('SyndraW', 'ThrowDamage')),
  E: withSplinters(magic('SyndraE')),
  R: withSplinters((c) => {
    const max = c.value('SyndraR', 'MaxSpheresToUse')
    const min = c.value('SyndraR', 'MinSpheresToUse')
    const spheres = count(c.conditions.spheres ?? (c.isolated ? min : undefined), min, max)
    premise(c, `R spheres: ${spheres}`, `Esferas do R: ${spheres}`)
    return Array.from({ length: spheres }, () => hit('magic', c.spell('SyndraR', 'DamageCalc')))
  }),
}

// 142. Sleep and Spell Thief require spell context outside a direct hit.
export const zoe: Kit = {
  AA: (c) => {
    const hits = attack(c)
    if (c.counters.zoeSpell != null) {
      if (compareTime(c.time, c.counters.zoeSpell) !== 0) refuse('timing')
      hits.push(hit('magic', c.spell('ZoePassive', 'PassiveDamage'), 'P'))
      delete c.counters.zoeSpell
    }
    return hits
  },
  Q: (c) => {
    c.counters.zoeSpell = c.time
    const max = c.conditions.maxRange === true
    if (max) premise(c, 'Maximum Q distance', 'Distância máxima do Q')
    else premise(c, 'Minimum Q distance', 'Distância mínima do Q')
    return [hit('magic', c.spell('ZoeQ', max ? 'MaxDamageTooltip' : 'TotalDamageTooltip'))]
  },
  W: isolated((c) => {
    c.note('direct')
    premise(c, 'Three missiles only, copied spell excluded', 'Só três disparos, sem o feitiço copiado')
    return Array.from({ length: 3 }, () => hit('magic', c.spell('ZoeW', 'MissileDamageTooltip')))
  }, 'summoner'),
  E: bubble,
  R: (c) => {
    c.counters.zoeSpell = c.time
    return []
  },
  onImpact: ({ counters, time, type }) => {
    const asleep = counters.sleepFrom && !before(time, counters.sleepFrom) && before(time, counters.asleepUntil!)
    return asleep && type === 'magic' ? { magicReductionPercent: counters.sleepShred! } : undefined
  },
  afterImpact: ({ counters, time, damage, source }) => {
    if (!counters.sleepFrom || before(time, counters.sleepFrom) || !before(time, counters.sleepUntil!) || !(damage > 0)) return
    if (overTime.has(source)) return
    // Whether the hit of an item or rune takes the bonus of the wake is not known.
    if (!zoeHits.has(source)) return { reason: 'effect' }
    counters.sleepFrom = 0
    return { hits: [{ ...hit('true', Math.min(damage, counters.sleepCap!), 'E'), tag: 'proc' }] }
  },
}

const zoeHits = new Set(['Q', 'W', 'E', 'R', 'AA', 'P'])
// Damage over time wakes nobody: the burns of 2503, 2508, 3118, 6653 and rune 8992, and Ignite.
const overTime = new Set(['2503', '2508', '3118', '6653', '8992', 'D', 'F'])

// Sleepy_Trouble_Bubble on the wiki: drowsy, then asleep with less magic resistance. The next damage within
// 3.25 s of the sleep wakes the target and deals the same again as true damage, up to the E's own.
function bubble(c: Cast): DamageHit[] {
  const from = after(c.time, c.value('ZoeE', 'DrowsyDuration'))
  c.counters.sleepFrom = from
  c.counters.asleepUntil = after(from, c.value('ZoeE', 'SleepDuration'))
  c.counters.sleepUntil = after(c.counters.asleepUntil, c.value('ZoeE', 'BrittleLinger'))
  c.counters.sleepCap = c.spell('ZoeE', 'BreakDamageTooltip')
  c.counters.sleepShred = c.value('ZoeE', 'PercentPen')
  c.counters.zoeSpell = c.time
  premise(c, 'The target of E falls asleep 1.4 s later; only damage after that wakes it for the bonus',
    'O alvo do E adormece 1,4 s depois; só o dano depois disso o acorda e ganha o bônus')
  return [hit('magic', c.spell('ZoeE', 'TotalDamageTooltip'))]
}

// 13. OverloadDamageBonus has a real rank-zero entry before Realm Warp is learned.
export const ryze: Kit = {
  AA: attack,
  Q: (c) => {
    const flux = before(c.time, c.counters.fluxUntil ?? 0)
    c.counters.fluxUntil = 0
    const amp = flux ? c.value('RyzeR', 'OverloadDamageBonus', c.ranks.R) / 100 : 0
    return [hit('magic', c.spell('RyzeQWrapper', 'QDamageCalc') * (1 + amp))]
  },
  W: (c) => {
    c.counters.fluxUntil = 0
    return [hit('magic', c.spell('RyzeW', 'WDamageCalc'))]
  },
  E: (c) => {
    c.counters.fluxUntil = after(c.time, c.value('RyzeE', 'DebuffDuration'))
    return [hit('magic', c.spell('RyzeE', 'EDamageCalc'))]
  },
  R: utility,
}
