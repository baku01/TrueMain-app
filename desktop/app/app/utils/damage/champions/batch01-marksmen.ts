import type { Cast, Kit, Rule } from './rule'
import { after, before, elapsed } from '../clock'
import { refuse } from '../errors'
import { headshotWindow } from '../initial'
import { isolated, noCrit, physical, premise } from './impacts'
import { attack, hit, magic, utility } from './rule'

// Tags: `spelleffects` of https://wiki.leagueoflegends.com/en-us/Template:Data_{champion}/{ability}
// CDragon 16.24, champion 110. VarusQ's minimum is a hashed calculation.
function consumeBlight(c: Cast, factor: number) {
  const stacks = before(c.time, c.counters.blightUntil ?? 0) ? c.counters.blight ?? 0 : 0
  c.counters.blight = 0
  if (!stacks) return []
  const ratio = c.spell('VarusW', 'PercentHPPerStack', c.ranks.W)
  return [{ ...hit('magic', c.target.health * stacks * ratio * factor, 'W'), tag: 'proc' as const }]
}

export const varus: Kit = {
  AA: (c) => {
    const hits = attack(c)
    if (!c.ranks.W) return hits
    const rank = c.ranks.W
    const prior = before(c.time, c.counters.blightUntil ?? 0) ? c.counters.blight ?? 0 : 0
    c.counters.blight = Math.min(c.value('VarusW', 'MaxStacks', rank), prior + 1)
    c.counters.blightUntil = after(c.time, c.value('VarusW', 'DebuffDuration', rank))
    return [...hits, { ...hit('magic', c.spell('VarusW', 'OnHitDamage', rank), 'W'), tag: 'proc' }]
  },
  Q: (c) => {
    const full = c.conditions.charged === true
    if (full) premise(c, 'Fully charged Q, no W active', 'Q totalmente carregado, sem W ativo')
    else premise(c, 'Uncharged Q, no W active', 'Q sem carga, sem W ativo')
    const damage = c.spell('VarusQ', full ? 'TotalDamageMax' : '{b3ef3984}')
    const factor = full ? 1 + c.value('VarusQ', 'MaxChannelAmp') : 1
    return [hit('physical', damage), ...consumeBlight(c, factor)]
  },
  W: isolated((c) => {
    premise(c, 'Passive W on-hit only', 'Só o contato da passiva do W')
    return [{ ...hit('magic', c.spell('VarusW', 'OnHitDamage')), tag: 'proc' }]
  }, 'variant'),
  E: c => [hit('physical', c.spell('VarusE', 'TotalDamage')), ...consumeBlight(c, 1)],
  R: isolated(magic('VarusR')),
}

// CDragon 16.24, champion 18. The charge explodes with the stats of its own cast.
// Units per second, from the page of Buster Shot. The file only has the distance.
const knockbackSpeed = 1500

/** An attack or ability that hits adds a stack to a charge already on the target. */
function primed(rule: Rule): Rule {
  return (c) => {
    const hits = rule(c)
    const { counters, ranks, time } = c
    const until = counters.bombUntil ?? 0
    if (!before(time, until)) return hits
    const max = c.value('TristanaE', 'ActiveMaxStacks', ranks.E)
    if (counters.bomb! >= max) return hits
    const stacks = ++counters.bomb!
    const factor = 1 + stacks * c.value('TristanaE', 'ActivePerStackAmp', ranks.E)
    if (stacks < max) c.amend({ charge: 'bomb', factor })
    else {
      // Buster Shot holds the explosion back until its knockback ends, or the charge does.
      const pushed = c.key === 'R' && !c.conditions.ccImmune
      const wait = pushed ? c.value('TristanaR', 'KnockbackDistance') / knockbackSpeed : 0
      const delay = Math.min(wait, elapsed(until, time))
      if (delay) premise(c, 'E explodes when the knockback of R ends', 'E explode quando o empurrão do R termina')
      c.amend({ charge: 'bomb', factor, delay })
      counters.bombUntil = after(time, delay)
    }
    return hits
  }
}

export const tristana: Kit = {
  AA: primed(attack),
  Q: (c) => {
    if (c.refund) c.counters.rapidUntil = after(c.time, c.value('TristanaQ', 'BuffDuration'))
    return []
  },
  W: primed(magic('TristanaW', 'LandingDamage')),
  E: (c) => {
    if (before(c.time, c.counters.bombUntil ?? 0)) refuse('timing')
    if (c.isolated) premise(c, 'E expires without additional stacks', 'E expira sem cargas adicionais')
    else premise(c, 'Each attack or ability strengthens E, which explodes on its fourth stack or when it expires',
      'Cada ataque ou habilidade fortalece o E, que explode na quarta carga ou ao expirar')
    const duration = c.value('TristanaE', 'ActiveDuration')
    c.counters.bomb = 0
    c.counters.bombUntil = after(c.time, duration)
    return [{ ...hit('physical', c.spell('TristanaE', 'ActiveDamage')), delay: duration, charge: 'bomb' }]
  },
  R: primed(magic('TristanaR', 'DamageCalc')),
}

// CDragon 16.24, champion 222. Weapon-switching changes attack speed.
export const jinx: Kit = {
  AA: isolated((c) => {
    premise(c, 'One minigun attack', 'Um ataque de metralhadora')
    return attack(c)
  }, 'attack'),
  Q: isolated((c) => {
    noCrit(c)
    premise(c, 'One rocket attack', 'Um ataque com foguete')
    return [{ ...hit('physical', c.spell('JinxQ', 'RocketDamage')), attack: true, onHit: true }]
  }, 'attack'),
  W: physical('JinxW'),
  E: magic('JinxE'),
  R: (c) => {
    const full = c.conditions.maxRange === true
    if (full) premise(c, 'Maximum travel damage on primary target', 'Dano máximo de viagem no alvo primário')
    else premise(c, 'Minimum travel damage on primary target', 'Dano mínimo de viagem no alvo primário')
    const base = c.spell('JinxR', full ? 'DamageMax' : 'DamageFloor')
    return [hit('physical', base + (c.target.health - c.currentHealth) * c.value('JinxR', 'PercentDamage') / 100)]
  },
}

function aim(c: Cast, key: 'trapUntil' | 'netUntil') {
  const remaining = c.conditions.markSeconds ?? headshotWindow
  if (typeof remaining !== 'number' || remaining <= 0 || remaining > headshotWindow) refuse('timing')
  c.counters[key] = after(c.time, remaining)
}

// CDragon 16.24, champion 51. Headshot requires brush and separate trap/net marks.
export const caitlyn: Kit = {
  AA: (c) => {
    const hits = attack(c)
    const script = 'CaitlynPassive'
    const pending = c.counters.headshot ?? 0
    const trap = before(c.time, c.counters.trapUntil ?? 0)
    const net = before(c.time, c.counters.netUntil ?? 0)
    if (c.counters.unknownMark || (trap && net)) refuse('passive')
    if (!trap && !net && !pending && c.isolated) return hits
    const threshold = c.value(script, 'AttacksPerHeadshot')
    const bonus = c.conditions.brush ? c.value(script, 'BrushStackBonus') : 0
    const ready = pending + bonus >= threshold
    if (trap || net || ready) {
      if ((trap || net) && ready) refuse('passive')
      hits.push({ ...hit('physical', c.spell(script, 'HeadShotBonusDamage'), 'P'), tag: 'basic' })
      if (trap) hits.push({ ...hit('physical', c.spell('CaitlynW', 'HeadShotBonusDamage', c.ranks.W), 'W'), tag: 'basic' })
      if (trap) c.counters.trapUntil = 0
      else if (net) c.counters.netUntil = 0
      else c.counters.headshot = 0
    }
    if (!ready) c.counters.headshot = Math.min(threshold, pending + 1 + bonus)
    return hits
  },
  Q: (c) => {
    c.note('first')
    return [hit('physical', c.spell('CaitlynQ', 'InitialDamage'))]
  },
  W: (c) => {
    if (c.conditions.trapped === true) {
      const previous = c.counters.trapEnds
      aim(c, 'trapUntil')
      // wiki.leagueoflegends.com/en-us/Template:Data_Caitlyn/Yordle_Snap_Trap: no second catch
      // within 3 s. Each catch opens an equal window, so their ends are as far apart as the catches.
      if (previous != null && before(c.counters.trapUntil!, after(previous, 3))) refuse('trapImmune')
      c.counters.trapEnds = c.counters.trapUntil!
    }
    else if (c.conditions.trapped !== false) c.counters.unknownMark = 1
    return []
  },
  E: (c) => {
    aim(c, 'netUntil')
    return [hit('magic', c.spell('CaitlynE', 'NetDamage'))]
  },
  R: physical('CaitlynR', 'RTotalDamage'),
}

// CDragon 16.24, champion 15. A single enemy has no Ricochet bounce partner.
export const sivir: Kit = {
  AA: attack,
  Q: (c) => {
    const damage = c.spell('SivirQ', 'TotalDamage')
    c.note('return')
    return [hit('physical', damage), hit('physical', damage)]
  },
  W: utility,
  E: utility,
  R: utility,
}
