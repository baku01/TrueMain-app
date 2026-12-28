import type { Kit, Rule } from './rule'
import { after, before } from '../clock'
import { refuse } from '../errors'
import { premise } from './impacts'
import { attack, count, hit, magic, utility } from './rule'

// 117. Pix starts on Lulu and no other unit intercepts its projectiles.
export const lulu: Kit = {
  AA: (c) => {
    if (before(c.time, c.counters.pixAway ?? 0)) refuse('variant')
    premise(c, 'Every Pix bolt connects', 'Todos os disparos de Pix acertam')
    const bolt = c.spell('LuluPassive', 'TotalDamage')
    const bolts = count(c.value('LuluPassive', 'NumberOfBolts'), 1, 10)
    return [...attack(c), ...Array.from({ length: bolts }, () => hit('magic', bolt, 'P'))]
  },
  Q: (c) => {
    premise(c, 'Both Q bolts connect', 'Os dois disparos do Q acertam')
    return ['TotalDamage', 'BonusMissileDamage'].map(name => hit('magic', c.spell('LuluQ', name)))
  },
  W: utility,
  E: (c) => {
    c.counters.pixAway = after(c.time, c.value('LuluE', 'PixOnEnemyDuration'))
    return [hit('magic', c.spell('LuluE', 'TotalDamage'))]
  },
  R: utility,
}

// 43. Mantra has a free rank at level 1.
function mantra(rule: Rule): Rule {
  return (c) => {
    const hits = rule(c)
    if (before(c.time, c.counters.mantraUntil ?? 0) && c.key === 'Q') {
      hits.push(hit('magic', c.spell('KarmaMantra', 'RQImpactDamage', c.ranks.R), 'R'))
      c.note('zone')
      hits.push({ ...hit('magic', c.spell('KarmaMantra', 'RQFieldDamage', c.ranks.R), 'R'),
        delay: c.value('KarmaMantra', 'RQSlowDuration', c.ranks.R) })
    }
    c.counters.mantraUntil = 0
    return hits
  }
}

export const karma: Kit = {
  AA: attack,
  Q: mantra(magic('KarmaQ')),
  W: mantra((c) => {
    const first = hit('magic', c.spell('KarmaSpiritBind', 'InitialDamage'))
    if (c.conditions.tether === false) return [first]
    premise(c, 'W tether holds', 'Vínculo do W mantido')
    return [first, { ...first, delay: c.value('KarmaSpiritBind', 'TetherDuration') }]
  }),
  E: mantra(utility),
  R: (c) => {
    c.counters.mantraUntil = after(c.time, 8)
    return []
  },
}

// 902. Without an ally or a buff, Ultra Mega Fire Kick is the only damage spell.
export const milio: Kit = {
  checkImpact(event, counters) {
    if (counters.fire && event.raw > 0) refuse('passive')
  },
  AA: (c) => {
    c.note('noProc')
    return attack(c)
  },
  Q: magic('MilioQ', 'Damage'),
  W: warm,
  E: warm,
  R: warm,
}

function warm(c: Parameters<Rule>[0]) {
  c.counters.fire = 1
  return []
}

// 888. Enemy-forced attacks are not direct damage from Renata.
export const renata: Kit = {
  AA: (c) => {
    if (before(c.time, c.counters.renataUntil ?? 0)) refuse('passive')
    c.counters.renataUntil = after(c.time, c.value('RenataPassive', 'PassiveDuration'))
    c.note('mark')
    return [...attack(c), hit('magic', c.target.health * c.spell('RenataPassive', 'PercentAmpCalcSelf'), 'P')]
  },
  Q: magic('RenataQ'),
  W: utility,
  E: magic('RenataE'),
  R: utility,
}

// 497. Grand Entrance and the first contact of The Quickness hit the selected champion once.
export const rakan: Kit = {
  AA: attack,
  Q: magic('RakanQ'),
  W: magic('RakanW'),
  E: utility,
  R: magic('RakanR', 'TotalDamageTooltip'),
}

// 412. Soul AP affects every scaling. The uncharged AA and charged endpoint differ.
export const thresh: Kit = {
  AA: (c) => {
    const hits = attack(c)
    if (!c.ranks.E) return hits
    const souls = count(c.conditions.souls ?? 0, 0, Number.MAX_SAFE_INTEGER)
    if (before(c.time, c.counters.flayReady ?? 0) || c.conditions.charged === false) refuse('timing')
    c.counters.flayReady = after(c.time, c.value('ThreshE', 'FullChargeDuration', c.ranks.E))
    premise(c, 'Fully charged Flay attack', 'Ataque com E totalmente carregado')
    hits.push(hit('magic', c.spell('ThreshE', 'PAttackDamageMax', c.ranks.E, souls), 'E'))
    return hits
  },
  Q: magic('ThreshQ'),
  W: utility,
  E: magic('ThreshE'),
  R: magic('ThreshRPenta'),
}
