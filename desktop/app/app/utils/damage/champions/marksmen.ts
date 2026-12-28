import type { Cast, Kit, Rule } from './rule'
import { after, before } from '../clock'
import { refuse } from '../errors'
import { hasSpell } from '../formula'
import { attack, count, hit, magic, needsControl, utility } from './rule'

function detonate(rule: Rule): Rule {
  return (c) => {
    const events = rule(c)
    if (before(c.time, c.counters.ezrealUntil ?? -1)) {
      events.push(hit('magic', c.spell('EzrealW', 'Damage', c.ranks.W), 'W'))
      c.counters.ezrealUntil = -1
    }
    return events
  }
}

export const ezreal: Kit = {
  AA: detonate(attack),
  Q: detonate(c => [{ ...hit('physical', c.spell('EzrealQ', 'Damage')), onHit: true }]),
  W: (c) => {
    c.counters.ezrealUntil = after(c.time, c.value('EzrealW', 'DetonationTimeout'))
    c.note('mark')
    return []
  },
  E: detonate(magic('EzrealE', 'Damage')),
  R: detonate(magic('EzrealR', 'Damage')),
}

// A preset declares the time really left. Only slows cast here can be shortened.
function frost(c: Cast, seconds: number) {
  c.counters.frostUntil = after(c.time, seconds)
  c.counters.frostCast = c.time
}

function focus(c: Cast) {
  let stacks = c.counters.focus ?? 0
  const expires = c.counters.focusExpires ?? 0
  if (!stacks || before(c.time, expires)) return stacks
  const interval = c.value('AsheQ', 'StackFalloffDuration', c.ranks.Q)
  for (let i = 0; stacks && !before(c.time, after(expires, i * interval)); i++) stacks--
  return stacks
}

export const ashe: Kit = {
  AA: (c) => {
    if (!hasSpell(c.numbers, 'AshePassive')) refuse('attack')
    const slowed = before(c.time, c.counters.frostUntil ?? 0)
    const active = before(c.time, c.counters.focusUntil ?? 0)
    const base = active ? c.spell('AsheQ', 'EmpoweredDamage', c.ranks.Q) : c.stats.attackDamage
    const shots = active ? count(c.value('AsheQ', 'ShotsPerStrike', c.ranks.Q), 1, 10) : 1
    const bonus = slowed || active ? c.spell('AshePassive', 'DamageBonus') : 1
    if (slowed) needsControl(c, c.counters.frostCast)
    frost(c, c.value('AshePassive', 'SlowDuration', 1))
    if (c.ranks.Q && !active) {
      const stacks = focus(c)
      c.counters.focus = Math.min(stacks + 1, c.value('AsheQ', 'MaxStacks', c.ranks.Q))
      c.counters.focusExpires = after(c.time, c.value('AsheQ', 'StackDuration', c.ranks.Q))
    }
    // Each arrow applies Frost. Only the first arrow carries on-hit effects.
    return Array.from({ length: shots }, (_, i) => ({
      ...hit('physical', base / shots * (slowed || i > 0 ? bonus : 1)), attack: i === 0, onHit: i === 0,
      fixedAttack: true,
    }))
  },
  Q: (c) => {
    if (focus(c) !== c.value('AsheQ', 'MaxStacks')) refuse('stacks')
    c.counters.focusUntil = after(c.time, c.value('AsheQ', 'BuffDuration'))
    c.counters.focus = 0
    return []
  },
  W: (c) => {
    frost(c, 2)
    return [hit('physical', c.spell('Volley', 'TotalDamage'))]
  },
  E: utility,
  R: (c) => {
    frost(c, 2)
    return [hit('magic', c.spell('EnchantedCrystalArrow', 'RMainDamage'))]
  },
}

function silverDamage(c: Cast) {
  const rank = c.ranks.W
  const ratio = c.spell('VayneSilveredBolts', 'TotalDamage', rank)
  const floor = c.value('VayneSilveredBolts', 'DamageFloor', rank)
  return hit('true', Math.max(floor, c.target.health * ratio), 'W')
}

function silver(rule: Rule): Rule {
  return (c) => {
    const hits = rule(c)
    if (!c.ranks.W) return hits
    const initial = count(c.conditions.silverStacks ?? 0, 0, 2)
    const duration = c.value('VayneSilveredBolts', 'DebuffDuration', c.ranks.W)
    // Preset stacks start fresh at the scenario origin, even if the first hit is delayed.
    const expires = c.counters.vayneUntil ?? after(0, duration)
    const prev = !before(c.time, expires) ? 0 : c.counters.vayne ?? initial
    if (prev === 2) hits.push(silverDamage(c))
    c.counters.vayne = (prev + 1) % 3
    c.counters.vayneUntil = after(c.time, duration)
    return hits
  }
}

export const vayne: Kit = {
  AA: silver(attack),
  Q: silver((c) => {
    c.note('empowered')
    if (c.crit !== 'never' && (c.stats.critChance || c.crit === 'always')) refuse('effect')
    return [...attack(c), hit('physical', c.spell('VayneTumble', 'ADRatioBonus'))]
  }),
  W: (c) => {
    if (!c.isolated) refuse('passive')
    c.note('third')
    return [silverDamage(c)]
  },
  E: silver((c) => {
    if (typeof c.conditions.wall !== 'boolean') refuse('variant')
    const hits = [hit('physical', c.spell('VayneCondemn', 'TotalDamage'))]
    if (c.conditions.wall) hits.push(hit('physical', c.spell('VayneCondemn', 'EmpoweredDamageTT')))
    return hits
  }),
  R: (c) => {
    if (before(c.time, c.counters.vayneRUntil ?? 0)) refuse('timing')
    c.counters.vayneRUntil = after(c.time, c.value('VayneInquisition', 'BaseDuration'))
    c.counters.vayneRAD = c.value('VayneInquisition', 'BonusAttackDamage')
    c.note('finalHour')
    return []
  },
}

function loveTap(rule: Rule): Rule {
  return (c) => {
    const hits = rule(c)
    if (!c.counters.loveTap && c.conditions.sameTarget !== true) {
      hits.push(hit('physical', c.spell('MissFortunePassive', 'TotalDamage', 1), 'P'))
      c.note('newTarget')
    }
    c.counters.loveTap = 1
    return hits
  }
}

export const missFortune: Kit = {
  AA: loveTap(attack),
  Q: loveTap((c) => {
    if (c.conditions.bounce) refuse('variant')
    c.note('first')
    return [{ ...hit('physical', c.spell('MissFortuneRicochetShot', 'TotalDamageTooltip')), onHit: true }]
  }),
  W: utility,
  E: (c) => {
    const script = 'MissFortuneScattershot'
    const rate = count(c.value(script, 'TicksPerSecond'), 1, 32)
    const ticks = count(c.value(script, 'BaseDuration') * rate, 1, 64)
    const damage = c.spell(script, 'TotalDamagePerSecond') / rate
    c.note('zone')
    return Array.from({ length: ticks }, (_, i) => ({ ...hit('magic', damage), delay: i / rate }))
  },
  R: (c) => {
    const script = 'MissFortuneBulletTime'
    const waves = count(c.value(script, 'BaseWaves'), 1, 64)
    const normal = c.spell(script, 'PhysicalDamagePerWave')
    const chance = c.crit === 'never' ? 0 : c.crit === 'always' ? 1 : c.stats.critChance
    const amount = chance ? normal + chance * (c.spell(script, 'CritDamagePerWave') - normal) : normal
    const duration = c.value(script, 'BaseChannelDuration')
    c.note('waves')
    c.counters.channelUntil = after(c.time, duration)
    return Array.from({ length: waves }, (_, i) => ({ ...hit('physical', amount), canCrit: true, delay: duration * i / waves }))
  },
}
