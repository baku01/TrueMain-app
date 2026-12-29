import type { DamageHit } from '../types'
import type { Cast, Kit } from './rule'
import { after, before } from '../clock'
import { refuse } from '../errors'
import { premise } from './impacts'
import { attack, hit } from './rule'

/** Sources as in batch04-fighters.ts. */

const running = (c: Cast, mark: string) => before(c.time, c.counters[mark] ?? 0)

/** Attack speed of the champion's own effect, read by the engine between attacks. */
function frenzy(c: Cast, fraction: number, until: number) {
  c.counters.kitSpeed = fraction
  c.counters.kitSpeedUntil = until
}

// Sheen and the items built from it.
const spellblades = [2510, 3057, 3078, 3100, 6662, 3508, 3877]

// 164. Inside The Hextech Ultimatum, attacks also take part of the current health.
function ultimatum(c: Cast): DamageHit[] {
  if (!running(c, 'zoneUntil')) return []
  const share = c.value('CamilleR', 'RPercentCurrentHPDamage', c.ranks.R) / 100
  premise(c, 'The R bonus reads the health before the attack', 'O bônus do R usa a vida de antes do ataque')
  return [{ ...hit('magic', share * c.currentHealth, 'R'), tag: 'proc' }]
}

/** Precision Protocol's attack cannot crit. Its damage also counts as ability damage. */
const protocol = (amount: number): DamageHit =>
  ({ ...hit('physical', amount), attack: true, onHit: true, fixedAttack: true, tag: 'both' })

export const camille: Kit = {
  AA: c => [...attack(c), ...ultimatum(c)],
  Q: (c) => {
    const script = 'CamilleQ'
    const total = (calculation: string) => c.stats.attackDamage + c.spell(script, calculation)
    if (!running(c, 'protocolUntil')) {
      c.counters.protocolAt = c.time
      c.counters.protocolUntil = after(c.time, c.value(script, 'QTotalRecastTime'))
      if (c.isolated) premise(c, 'Q: the first of its two attacks', 'Q: o primeiro dos dois ataques')
      return [protocol(total('BonusDamage')), ...ultimatum(c)]
    }
    // The recast opens after 0.25 s, and is empowered after the ramp, which may run 0.25 s late.
    if (before(c.time, after(c.counters.protocolAt!, 0.25))) refuse('timing')
    c.counters.protocolUntil = 0
    const ready = after(c.counters.protocolAt!, c.value(script, 'QRampUpTime'))
    if (before(c.time, ready)) return [protocol(total('BonusDamage')), ...ultimatum(c)]
    if (before(c.time, after(ready, 0.25))) refuse('timing')
    // A Spellblade hit is partly turned into true damage as well.
    if (c.build.items.some(item => spellblades.includes(item.id))) refuse('effect')
    const amount = total('EmpoweredBonusDamage')
    // The level steps can add up to a hair over the whole.
    const share = Math.min(1, c.spell(script, 'DamageConversionPercentage'))
    premise(c, 'Second Q after the wait: part of the attack is true damage',
      'Segundo Q depois da espera: parte do ataque é dano verdadeiro')
    return [
      { ...hit('true', amount * share), tag: 'both' },
      protocol(amount * (1 - share)),
      ...ultimatum(c),
    ]
  },
  // The file charges for 0.75 s and the ability page says 1.1 s: only the instant of the hit differs.
  W: (c) => {
    const outer = c.conditions.edge === true
    if (outer) premise(c, 'W hits with the outer half', 'O W acerta com a metade de fora')
    else premise(c, 'W hits with the inner half', 'O W acerta com a metade de dentro')
    const bonus = outer ? c.spell('CamilleW', 'OuterEdgeTooltip') * c.target.health : 0
    const amount = c.spell('CamilleW', 'BaseDamageTotal') + bonus
    return [{ ...hit('physical', amount), delay: c.value('CamilleW', 'ChargeDuration') }]
  },
  E: (c) => {
    premise(c, 'E: hook a wall and dive onto the target', 'E: gancho na parede e mergulho no alvo')
    frenzy(c, c.value('CamilleE', 'ASBuff'), after(c.time, c.value('CamilleE', 'ASDuration')))
    return [hit('physical', c.spell('CamilleE', 'TotalDamage'))]
  },
  R: (c) => {
    // The leap takes 0.5 s, and the zone only starts on landing (ability page).
    const landing = after(c.time, 0.5)
    c.counters.channelUntil = landing
    c.counters.zoneUntil = after(landing, c.value('CamilleR', 'RDuration'))
    premise(c, 'The target stays inside the R zone', 'O alvo fica dentro da área do R')
    return []
  },
}

// 114. A Vital takes 1.75 s to come back; Grand Challenge shows four after 0.5 s (ability pages).
function vital(c: Cast, at = c.time): DamageHit[] {
  if (c.conditions.vital !== true) return []
  if (before(at, c.counters.challengeUntil ?? 0)) {
    if (before(at, after(c.counters.challengeAt!, 0.5))) refuse('timing')
    const struck = (c.counters.challenged ?? 0) + 1
    if (struck > 4) refuse('stacks')
    c.counters.challenged = struck
  }
  else {
    if (before(at, c.counters.vitalUntil ?? 0)) refuse('timing')
    c.counters.vitalUntil = after(at, 1.75)
  }
  premise(c, 'Each marked hit strikes a Vital', 'Cada golpe marcado atinge um Ponto Vital')
  const amount = c.spell('FioraPassive', 'PassiveDamageTotal', 1) * c.target.health
  return [{ ...hit('true', amount, 'P'), tag: 'proc' }]
}

/** The first Bladework attack cannot crit, the second always does. */
function bladework(c: Cast, first: boolean): DamageHit {
  // Sundered Sky's critical strike replaces the higher of the two, which is not modelled.
  if (c.build.items.some(item => item.id === 6610)) refuse('effect')
  let amount = c.stats.attackDamage
  if (!first) {
    // How critical damage bonuses change the stated share is not known.
    if (c.stats.critDamage !== c.base.critDamage) refuse('effect')
    amount *= c.value('FioraE', 'AttackTwoPercentTAD', c.ranks.E)
  }
  return { ...hit('physical', amount), attack: true, onHit: true, fixedAttack: true }
}

export const fiora: Kit = {
  AA: (c) => {
    const left = running(c, 'bladeworkUntil') ? c.counters.bladework ?? 0 : 0
    if (!left) return [...attack(c), ...vital(c)]
    c.counters.bladework = left - 1
    if (left === 1) c.counters.bladeworkUntil = c.counters.kitSpeedUntil = 0
    return [bladework(c, left === 2), ...vital(c)]
  },
  Q: (c) => {
    premise(c, 'Q strikes the target', 'O Q acerta o alvo')
    c.refund?.({ keys: ['Q'], remaining: 1 - c.value('FioraQ', 'CDRefundPercent') })
    const lunge: DamageHit = { ...hit('physical', c.spell('FioraQ', 'TotalDamage')), onHit: true, tag: 'both' }
    return [lunge, ...vital(c)]
  },
  // The stab comes after 0.5 s of guard, and she cannot act for 0.75 s (ability page).
  W: (c) => {
    c.counters.channelUntil = after(c.time, 0.75)
    return [hit('magic', c.spell('FioraW', 'StabDamage')), ...vital(c, after(c.time, 0.5))]
      .map(one => ({ ...one, delay: 0.5 }))
  },
  E: (c) => {
    if (c.isolated) {
      premise(c, 'E: the second attack, the critical one', 'E: o segundo ataque, o crítico')
      return [bladework(c, false), ...vital(c)]
    }
    c.counters.bladework = 2
    // Four seconds, from the ability page.
    c.counters.bladeworkUntil = after(c.time, 4)
    frenzy(c, c.value('FioraE', 'ASPercent'), c.counters.bladeworkUntil)
    return []
  },
  R: (c) => {
    c.counters.challengeAt = c.time
    c.counters.challengeUntil = after(c.time, c.value('FioraR', 'MarkDuration'))
    c.counters.challenged = 0
    return []
  },
}
