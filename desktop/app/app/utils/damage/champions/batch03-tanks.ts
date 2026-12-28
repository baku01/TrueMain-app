import type { ChampionNumbers, CombatStats, DamageHit, Ranks } from '../types'
import type { Cast, Kit, Rule } from './rule'
import { after, before } from '../clock'
import { refuse } from '../errors'
import { valueAt } from '../formula'
import { frenzy, premise, staleSpeed } from './impacts'
import { attack, count, hit, utility } from './rule'

// Delays, tick intervals and stack counts the files do not carry come from the 16.24 wiki,
// https://wiki.leagueoflegends.com/en-us/Template:Data_{champion}/{ability}

/** Passive stacks held at `when`, after one more. `conditions.stacks` are the ones held at the start. */
function gain(c: Cast, when: number, max: number, seconds: number) {
  const held = before(when, c.counters.stacksUntil ?? seconds)
    ? c.counters.stacks ?? count(c.conditions.stacks ?? 0, 0, max)
    : 0
  c.counters.stacks = Math.min(held + 1, max)
  c.counters.stacksUntil = Math.max(c.counters.stacksUntil ?? 0, after(when, seconds))
  return c.counters.stacks
}

// 82. The third hit wakes Darkness Rise, which burns every 0.125 s until the
// stacks run out. Each later hit starts the burn over from its own instant.
// It is persistent area damage whatever woke it, while the bonus on attacks is a proc.
function darkness(c: Cast, lands = 0): DamageHit[] {
  const script = 'MordekaiserPassive'
  const max = c.value(script, 'MaximumStacks', 1)
  const seconds = c.value(script, 'CombatTrackingDuration', 1)
  const when = after(c.time, lands)
  // E's stack is not there before its claw lands: refuse where that decides the third.
  if (before(when, c.counters.graspAt ?? 0) && c.counters.stacks === max - 1) refuse('timing')
  return gain(c, when, max, seconds) === max ? burn(c, lands, seconds) : []
}

function burn(c: Cast, from: number, seconds: number): DamageHit[] {
  const script = 'MordekaiserPassive'
  const every = 0.125
  const perSecond = c.spell(script, 'AuraDamagePerStack', 1)
    + c.spell(script, 'PercentHealthForAura', 1) / 100 * c.target.health
  premise(c, 'Target stays inside Darkness Rise until it ends', 'O alvo fica dentro da Ascensão das Trevas até ela acabar')
  return Array.from({ length: count(seconds / every, 1, 64) }, (_, i) => ({
    ...hit('magic', perSecond * every, 'P'), delay: from + every * (i + 1), periodic: true, tag: 'ability',
    renew: { group: '82P', delay: from },
  }))
}

/** Nothing pressed after R is computed: it would meet the stats Realm of Death moved. */
function mortal(rule: Rule): Rule {
  return (c) => {
    if (c.counters.realm) refuse('effect')
    return rule(c)
  }
}

export const mordekaiser: Kit = {
  AA: mortal(c => [
    ...attack(c), { ...hit('magic', c.spell('MordekaiserPassive', 'BonusAPAuto', 1), 'P'), tag: 'proc' }, ...darkness(c),
  ]),
  Q: mortal((c) => {
    const crowd = c.conditions.multipleTargets === true
    if (!crowd) premise(c, 'Q hits the target alone', 'O Q acerta somente o alvo')
    const damage = c.spell('MordekaiserQ', crowd ? 'QDamage' : 'EmpoweredDamageTooltip')
    return [hit('magic', damage), ...darkness(c)]
  }),
  W: utility,
  E: mortal((c) => {
    const lands = c.value('MordekaiserE', 'DelayBeforeMovement')
    const stacked = darkness(c, lands)
    c.counters.graspAt = after(c.time, lands)
    return [{ ...hit('magic', c.spell('MordekaiserE', 'TotalDamage')), delay: lands }, ...stacked]
  }),
  // Realm of Death deals no damage and moves the stats of both champions.
  R: mortal((c) => {
    if (c.refund) refuse('effect')
    c.counters.realm = 1
    premise(c, 'R deals no damage: the stats it steals are not counted, also for what is still landing',
      'O R não causa dano: os atributos que ele rouba não são contados, nem no que ainda vai acertar')
    return []
  }),
}

/** 82, Death's Grasp passive: magic penetration. For applyPassives. */
export function deathsGrasp(stats: CombatStats, ranks: Ranks, numbers: ChampionNumbers) {
  if (!ranks.E) return
  const pen = valueAt(numbers, 'MordekaiserE', 'MagicPen', ranks.E)
  stats.magicPenPercent = 1 - (1 - stats.magicPenPercent) * (1 - pen)
}

// 14. A charged ability is either released at once or held to the end; the
// shield is detonated as soon as the recast allows.
function held(c: Cast, value: unknown, seconds: number, script: string): DamageHit[] {
  if (typeof value !== 'boolean') refuse('variant')
  const amount = c.spell(script, value ? 'MaxDamageTotal' : 'MinDamageTotal')
  if (!value) return [hit('physical', amount)]
  c.counters.channelUntil = after(c.time, seconds)
  return [{ ...hit('physical', amount), delay: seconds }]
}

export const sion: Kit = {
  AA: attack,
  Q: c => held(c, c.conditions.charged, 2, 'SionQ'),
  W: (c) => {
    const wait = c.value('SionW', 'DetonateRecastCooldown')
    const share = c.value('SionW', 'MaxHPDamageRatio') / 100
    premise(c, `W shield holds and is detonated ${wait} s later`, `O escudo do W dura e é detonado ${wait} s depois`)
    return [{ ...hit('magic', c.spell('SionW', 'TotalDamage') + share * c.target.health), delay: wait }]
  },
  E: (c) => {
    c.counters.shredUntil = after(c.time, c.value('SionE', 'ArmorShredDuration'))
    c.counters.shredAmount = c.value('SionE', 'ArmorShred') / 100
    return [hit('magic', c.spell('SionE', 'TotalDamage'))]
  },
  // Full damage comes after three seconds of charge.
  R: c => held(c, c.conditions.fullCharge, 3, 'SionR'),
}

// 516. From level 13 the first legendary item becomes a masterwork, whose stats are not counted.
function forged(c: Cast) {
  if (c.level >= 13 && c.equipped) refuse('masterwork')
}

const snap = (c: Cast): DamageHit =>
  ({ ...hit('magic', c.spell('OrnnW', 'BrittlePercentMaxHPCalc', 1) * c.target.health, 'W'), tag: 'proc' })

/** The Brittle an attack or a knock up spends, if it is on the target. The elemental may have left one. */
function brittle(c: Cast): DamageHit[] {
  if (!before(c.time, c.counters.brittleUntil ?? 0)) {
    if (before(c.time, c.counters.brittleDoubt ?? 0)) refuse('timing')
    return []
  }
  c.counters.brittleUntil = 0
  return [snap(c)]
}

export const ornn: Kit = {
  AA: (c) => {
    forged(c)
    return [...attack(c), ...brittle(c)]
  },
  Q: (c) => {
    forged(c)
    if (before(c.time, c.counters.brittleUntil ?? 0)) {
      premise(c, 'The magma pillar does not reach the target', 'O pilar de magma não alcança o alvo')
    }
    return [hit('physical', c.spell('OrnnQ', 'TotalDamage'))]
  },
  // The last gout leaves the target Brittle.
  W: (c) => {
    const ticks = count(c.value('OrnnW', 'NumberOfTicks'), 1, 32)
    const breath = c.value('OrnnW', 'BreathDuration')
    const amount = Math.max(c.value('OrnnW', 'MinimumDamagePerTick'), c.value('OrnnW', 'PercentHPPerTick') * c.target.health)
    c.counters.channelUntil = after(c.time, breath)
    c.counters.brittleUntil = after(c.counters.channelUntil, c.value('OrnnW', 'BrittleDuration'))
    premise(c, `All ${ticks} gouts of W hit`, `Todas as ${ticks} chamas do W acertam`)
    return Array.from({ length: ticks }, (_, i) => ({ ...hit('magic', amount), delay: breath * (i + 1) / ticks, periodic: true }))
  },
  // Computed here: the formula reader has no bonus magic resistance.
  E: (c) => {
    forged(c)
    const value = (name: string) => c.value('OrnnE', name)
    const amount = value('BaseDamage')
      + value('ArmorRatio') * (c.stats.armor - c.base.armor)
      + value('MRRatio') * (c.stats.magicResist - c.base.magicResist)
    const hits = [hit('physical', amount)]
    if (c.conditions.wall !== true) return hits
    premise(c, 'E rams terrain and knocks the target up', 'O E bate no terreno e arremessa o alvo')
    return [...hits, ...brittle(c)]
  },
  // The elemental's travel time depends on the distance. Its Brittle has no
  // instant, so a later attack is refused for the longest it could still be up:
  // the cast range at the starting speed of 450, plus the Brittle itself.
  R: (c) => {
    if (c.stats.abilityPower) forged(c)
    const redirected = c.conditions.redirected
    if (typeof redirected !== 'boolean') refuse('variant')
    const longest = c.value('OrnnR', 'RCastRange') / 450 + c.value('OrnnW', 'BrittleDuration', 1)
    c.counters.brittleDoubt = after(c.time, longest)
    const pass = () => hit('magic', c.spell('OrnnR', 'RDamageCalc'))
    if (!redirected) {
      premise(c, 'R without the headbutt: one pass', 'R sem a cabeçada: uma passagem')
      return [pass()]
    }
    c.counters.brittleUntil = 0
    premise(c, 'R: both passes hit, the second one while the target is Brittle', 'R: as duas passagens acertam, a segunda com o alvo Quebradiço')
    return [pass(), pass(), snap(c)]
  },
}

/** 516, Living Forge: more of the bonus armor, magic resist and health. For applyPassives, after items. */
export function livingForge(stats: CombatStats, base: Readonly<CombatStats>, numbers: ChampionNumbers) {
  const more = valueAt(numbers, 'OrnnP', 'BaseStatAmp', 1)
  for (const stat of ['armor', 'magicResist', 'health'] as const) stats[stat] += more * (stats[stat] - base[stat])
}

// 106. The hit that reaches five stacks of The Relentless Storm already carries
// Lightning Claws. E and R add their stack when they land, not when pressed.
function storm(c: Cast) {
  const seconds = c.value('VolibearP', 'BuffDuration', 1)
  const each = c.spell('VolibearP', 'AttackSpeedCalc', 1)
  const shown = before(c.time, c.counters.kitSpeedUntil ?? 0) ? Math.round(c.counters.kitSpeed! / each) : 0
  for (const mark of ['boltAt', 'leapAt']) {
    const landed = c.counters[mark]
    if (!landed || before(c.time, landed)) continue
    const stacks = gain(c, landed, 5, seconds)
    c.counters[mark] = 0
    if (stacks !== shown) staleSpeed(c)
  }
  const stacks = gain(c, c.time, 5, seconds)
  frenzy(c, stacks * each, seconds)
  return stacks
}

function claws(c: Cast): DamageHit[] {
  return storm(c) === 5 ? [{ ...hit('magic', c.spell('VolibearP', 'ChainLightningDamage', 1), 'P'), tag: 'proc' }] : []
}

export const volibear: Kit = {
  AA: c => [...attack(c), ...claws(c)],
  // The press is the empowered attack. Only the attack itself may crit. Q and W
  // deal basic damage that is also tagged as spell damage.
  Q: (c) => {
    const bonus = c.value('VolibearQ', 'BaseDamage')
      + c.value('VolibearQ', 'BonusADRatio') * (c.stats.attackDamage - c.base.attackDamage)
    const strike: DamageHit[] = [...attack(c), hit('physical', bonus)]
    return [...strike.map(part => ({ ...part, tag: 'both' as const })), ...claws(c)]
  },
  W: (c) => {
    const value = (name: string) => c.value('VolibearW', name)
    // Bonus health already holds what Stormbringer grants.
    let amount = c.spell('VolibearW', 'TotalDamage')
    const wounded = before(c.time, c.counters.woundUntil ?? 0)
      || (c.counters.woundUntil == null && c.conditions.wounded === true && before(c.time, value('MarkDuration')))
    if (wounded) {
      amount *= value('W2DamageMultiplier') + value('W2BonusADDamageMultiplier') * (c.stats.attackDamage - c.base.attackDamage)
    }
    c.counters.woundUntil = after(c.time, value('MarkDuration'))
    return [{ ...hit('physical', amount), onHit: true, tag: 'both' }, ...claws(c)]
  },
  E: (c) => {
    const amount = c.spell('VolibearE', 'TotalDamageTooltip') + c.value('VolibearE', 'PercentDamage') * c.target.health
    c.counters.boltAt = after(c.time, 2)
    return [{ ...hit('magic', amount), delay: 2 }]
  },
  R: (c) => {
    c.counters.kitHealth = c.value('VolibearR', 'HealthAmount')
    c.counters.kitHealthUntil = after(c.time, c.value('VolibearR', 'TransformDuration'))
    c.counters.channelUntil = after(c.time, 1)
    c.counters.leapAt = c.counters.channelUntil
    premise(c, 'Target is right under the R landing', 'O alvo está bem embaixo da queda do R')
    return [{ ...hit('physical', c.spell('VolibearR', 'SweetSpotDamageTooltip')), delay: 1 }]
  },
}
