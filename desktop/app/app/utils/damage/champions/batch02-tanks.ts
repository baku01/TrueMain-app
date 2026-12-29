import type { Kit, Rule } from './rule'
import { after, before, compareTime } from '../clock'
import { refuse } from '../errors'
import { premise } from './impacts'
import { attack, hit, magic, needsControl, timed, utility } from './rule'

// Tags of 201 and 113: `spelleffects` of https://wiki.leagueoflegends.com/en-us/Template:Data_{champion}/{ability}
// 201. Basic attacks and Winter's Bite apply one stack each.
function concuss(rule: Rule): Rule {
  return (c) => {
    const hits = rule(c)
    const script = 'BraumPassive'
    if (before(c.time, c.counters.braumReady ?? 0)) {
      if (c.key === 'AA') hits.push({ ...hit('magic', c.spell(script, 'OnHitDamage', 1), 'P'), tag: 'proc' })
      return hits
    }
    const prior = before(c.time, c.counters.braumUntil ?? 0) ? c.counters.braum ?? 0 : 0
    c.counters.braumUntil = after(c.time, c.value(script, 'StackDuration', 1))
    c.counters.braum = prior + 1
    if (prior + 1 === c.value(script, 'StackCap', 1)) {
      hits.push({ ...hit('magic', c.spell(script, 'TotalDamage', 1), 'P'), tag: 'proc' })
      c.counters.braum = 0
      c.counters.braumReady = after(c.time, c.spell(script, 'StunCD', 1))
    }
    return hits
  }
}

export const braum: Kit = {
  AA: concuss(attack),
  Q: concuss(magic('BraumQ')),
  W: utility,
  E: utility,
  R: magic('BraumRWrapper'),
}

// 12. Aggregate full Trample only. Never infer a stack during the channel.
export const alistar: Kit = {
  AA: (c) => {
    const hits = attack(c)
    if (before(c.time, c.counters.trampleEnd ?? 0)) refuse('timing')
    if (c.counters.trample) {
      if (compareTime(c.time, c.counters.trampleEnd!) !== 0 && before(c.time, c.counters.trampleExpiry ?? 0)) refuse('timing')
      if (compareTime(c.time, c.counters.trampleEnd!) === 0) hits.push(hit('magic', c.spell('AlistarE', 'AttackBonusDamage', c.ranks.E), 'E'))
      c.counters.trample = 0
    }
    return hits
  },
  Q: magic('Pulverize'),
  W: magic('Headbutt'),
  E: (c) => {
    if (before(c.time, c.counters.trampleExpiry ?? 0)) refuse('timing')
    const duration = c.value('AlistarE', 'Duration')
    c.counters.trample = 1
    c.counters.trampleEnd = after(c.time, duration)
    c.counters.trampleExpiry = after(c.counters.trampleEnd, c.value('AlistarE', 'FullChargeDuration'))
    c.note('zone')
    premise(c, 'Full E, total at end, attack charged on completion', 'E inteiro, total no fim, ataque carregado ao concluir')
    return [{ ...hit('magic', c.spell('AlistarE', 'TotalDamage')), delay: duration }]
  },
  R: utility,
}

// 57. Bramble Smash has a separate % maximum HP part outside its calculation.
export const maokai: Kit = {
  AA: (c) => {
    c.note('noProc')
    return attack(c)
  },
  Q: c => [hit('magic', c.spell('MaokaiQ', 'TotalDamage') + c.spell('MaokaiQ', 'TotalPercentHealth') * c.target.health)],
  W: magic('MaokaiW'),
  E: (c) => {
    if (c.conditions.brush) {
      if (!c.isolated) refuse('timing')
      premise(c, 'Full brush sapling total after 2s', 'Dano total da muda no arbusto após 2s')
      return [{ ...hit('magic', c.spell('MaokaiE', 'TotalEmpoweredDamage')), delay: c.value('MaokaiE', 'EmpoweredDoTDuration') }]
    }
    premise(c, 'Sapling outside brush', 'Muda fora do arbusto')
    return [hit('magic', c.spell('MaokaiE', 'TotalDamage'))]
  },
  R: magic('MaokaiR'),
}

// 113. E and R can prime Icebreaker. Never total a follow-up without shatter timing.
function shatter(rule: Rule): Rule {
  return (c) => {
    const hits = rule(c)
    if (before(c.time, c.counters.iceUntil ?? 0)) {
      needsControl(c, 'ice')
      hits.push({ ...hit('magic', c.target.health * c.spell('SejuaniPassive', 'PercentHPDamage', 1), 'P'), tag: 'proc' })
      c.counters.iceUntil = 0
    }
    return hits
  }
}

const prison: Rule = (c) => {
  if (c.conditions.maxRange) {
    premise(c, 'Long R, full damage', 'R de longo alcance, dano total')
    return [hit('magic', c.spell('SejuaniR', 'TotalDamageTooltip'))]
  }
  premise(c, 'R before the range threshold', 'R antes do alcance de fortalecimento')
  return [hit('magic', c.spell('SejuaniR', 'MinorDamageTooltip'))]
}

export const sejuani: Kit = {
  AA: shatter(attack),
  Q: shatter(magic('SejuaniQ', 'TotalDamageTooltip')),
  W: (c) => {
    if (before(c.time, c.counters.iceUntil ?? 0)) refuse('timing')
    premise(c, 'Both W swings connect', 'Os dois golpes do W acertam')
    return ['FirstHitDamageTooltip', 'SecondHitDamageTooltip'].map(name => hit('physical', c.spell('SejuaniW', name)))
  },
  E: (c) => {
    if (!c.isolated || c.counters.freeze != null) {
      if (c.counters.freeze !== c.value('SejuaniE', 'MaxStacks') || !before(c.time, c.counters.freezeUntil ?? 0)) refuse('stacks')
      c.counters.freeze = 0
      if (!c.conditions.ccImmune) timed(c, 'ice', 'stun', c.value('SejuaniE', 'CCDuration'))
    }
    premise(c, 'E on an enemy with four Frost stacks', 'E contra alvo com quatro cargas de Congelamento')
    return [hit('magic', c.spell('SejuaniE', 'TotalDamage'))]
  },
  // Glacial Prison stuns, and Icebreaker marks whoever she stuns (wiki, Fury_of_the_North).
  R: (c) => {
    const long = !!c.conditions.maxRange
    const hits = shatter(prison)(c)
    if (!c.isolated && !c.conditions.ccImmune)
      timed(c, 'ice', 'stun', c.value('SejuaniR', long ? 'EmpoweredStunDuration' : 'BaseStunDuration'))
    return hits
  },
}
