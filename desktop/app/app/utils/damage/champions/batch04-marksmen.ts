import type { DamageHit } from '../types'
import type { Cast, Kit } from './rule'
import { championStat } from '../champion-stats'
import { after, before } from '../clock'
import { refuse } from '../errors'
import { growth } from '../stats'
import { premise } from './impacts'
import { attack, count, hit, utility } from './rule'

// Values: 16.24 <name>.bin.json, by mScriptName and value name. Behaviour the
// files do not carry: the named ability page on wiki.leagueoflegends.com.

// 145. Second_Skin: an ability evolves with stats of items and level growth only. `most` is the
// largest amount those could add up to here; under the threshold nothing has to be asked.
function evolved(c: Cast, key: 'evolvedQ' | 'evolvedW', most: number, threshold: number) {
  const stated = c.conditions[key]
  if (most < threshold) {
    if (stated === true) refuse('variant')
    return false
  }
  if (typeof stated !== 'boolean') refuse('variant')
  return stated
}

/**
 * Caustic_Wounds, one application at a time. The application past the last stack also bursts for
 * missing health, which is only known once it lands: `afterImpact` pays it.
 */
function plasma(c: Cast, applications: number): DamageHit[] {
  const { counters, time } = c
  const max = c.value('KaisaPassive', 'PMaxStacks', 1)
  // A preset mark arrives in these two counters.
  let stacks = before(time, counters.plasmaUntil ?? 0) ? Math.min(max, counters.plasma ?? 0) : 0
  const base = c.spell('KaisaPassive', 'PBaseDamage', 1)
  const per = c.spell('KaisaPassive', 'PCurrentPerStackDamage', 1)
  const hits = Array.from({ length: applications }, (_, i): DamageHit => {
    const amount = base + stacks * per
    if (stacks === max) {
      // A second burst of the same cast cannot happen: an application never brings five stacks.
      counters.burstStep = c.step + 1
      counters.burstAfter = i + 1
      counters.burstShare = c.spell('KaisaPassive', 'PExecutePercentage', 1)
      stacks = 0
    }
    else stacks++
    return { ...hit('magic', amount, 'P'), tag: 'proc' }
  })
  counters.plasma = stacks
  counters.plasmaUntil = after(time, c.value('KaisaPassive', 'PDuration', 1))
  return hits
}

/** Each missile or feather stacks Black Cleaver on its own, and here they land as one hit. */
function oneByOne(c: Cast) {
  if (c.build.items.some(item => item.id === 3071)) refuse('effect')
}

/** Icathian_Rain: with nobody else around, every missile takes the same target. */
function missiles(c: Cast) {
  const growthAd = championStat(c.numbers, 'attackdamageperlevel') * growth(c.level)
  const up = evolved(c, 'evolvedQ', c.stats.attackDamage - c.base.attackDamage + growthAd, c.value('KaisaQ', 'Effect6Amount'))
  const all = c.value('KaisaQ', up ? 'Effect7Amount' : 'Effect2Amount')
  const landed = count(c.conditions.qMissiles ?? all, 1, all)
  premise(c, `Q missiles on the target: ${landed}`, `Mísseis do Q no alvo: ${landed}`)
  return c.spell('KaisaQ', 'TotalIndividualMissileDamage') * (1 + (landed - 1) * c.value('KaisaQ', 'ExtraHitReduction'))
}

export const kaisa: Kit = {
  AA: c => [...plasma(c, 1), ...attack(c)],
  Q: (c) => {
    oneByOne(c)
    return [hit('physical', missiles(c))]
  },
  W: (c) => {
    const up = evolved(c, 'evolvedW', c.stats.abilityPower, c.value('KaisaW', 'Effect2Amount'))
    const applied = c.value('KaisaW', up ? 'Effect5Amount' : 'Effect4Amount')
    return [hit('magic', c.spell('KaisaW', 'TotalDamage')), ...plasma(c, count(applied, 1, 5))]
  },
  // Supercharge gives speed, Killer_Instinct a shield. Neither deals damage.
  E: (c) => {
    premise(c, 'The attack speed of E is not counted', 'A velocidade de ataque do E não entra na conta')
    return []
  },
  R: utility,
  // The health left is read only for the burst: reading it on a line with an averaged health refuses the line.
  afterImpact: (outcome) => {
    const { counters, source, step, origin, target } = outcome
    if (source !== 'P' || origin === 'impact' || counters.burstStep !== step + 1) return
    counters.burstAfter! -= 1
    if (counters.burstAfter) return
    counters.burstStep = 0
    const missing = Math.max(0, target.health - outcome.healthAfter)
    return { hits: [{ ...hit('magic', missing * counters.burstShare!, 'P'), tag: 'proc' }] }
  },
}

// 498. Clean_Cuts only feeds Bladecaller here: a feather attack hits its primary target as before.
export const xayah: Kit = {
  AA: (c) => {
    const [main] = attack(c)
    if (!before(c.time, c.counters.plumageUntil ?? 0)) return [main!]
    // Deadly_Plumage: the extra blade shares a critical strike of the attack and cannot crit itself.
    const share = c.value('XayahW', 'BonusDamagePercent', c.ranks.W) / 100
    return [main!, { ...hit('physical', main!.amount * share, 'W'), canCrit: true, tag: 'proc' }]
  },
  Q: (c) => {
    const behind = c.conditions.behindEnemy === true
    if (!behind) premise(c, 'Both daggers of Q reach this target first', 'As duas adagas do Q chegam primeiro neste alvo')
    const each = c.spell('XayahQ', behind ? 'MultiHitDamage' : 'TotalDamage')
    return [hit('physical', each), hit('physical', each)]
  },
  W: (c) => {
    c.counters.plumageUntil = after(c.time, c.value('XayahW', 'WAttackSpeedDuration'))
    premise(c, 'The attack speed of W is not counted', 'A velocidade de ataque do W não entra na conta')
    return []
  },
  // Bladecaller: each feather after the first deals 5% less, never under 10%. Positions decide how many cross.
  E: (c) => {
    oneByOne(c)
    const feathers = count(c.conditions.feathersHit, 0, 40)
    premise(c, `Feathers of E through the target: ${feathers}`, `Penas do E que atravessam o alvo: ${feathers}`)
    const falloff = c.value('XayahE', 'FeatherFalloff')
    const share = Array.from({ length: feathers }, (_, i) => Math.max(0.1, 1 - falloff * i))
      .reduce((sum, part) => sum + part, 0)
    const amount = c.spell('XayahE', 'FeatherDamage') * share
    return feathers ? [hit('physical', amount)] : []
  },
  // Featherstorm: the daggers leave after a second, and the page holds her for one and a half.
  R: (c) => {
    const delay = c.value('XayahR', 'RAttackDelay')
    c.counters.channelUntil = after(c.time, 1.5)
    return [{ ...hit('physical', c.spell('XayahR', 'Damage')), delay }]
  },
}

/** Spinning_Axe: one instance of basic damage. The bonus does not grow with the critical strike. */
function axe(c: Cast): DamageHit[] {
  const [main] = attack(c)
  return [{ ...main!, amount: main!.amount + c.spell('DravenSpinning', 'TotalDamage', c.ranks.Q) }]
}

// 119. Q is the press with the attack that throws the axe. An attack spends the axe in hand, and
// catching it again depends on where he walks, so every later catch is declared on its own step.
export const draven: Kit = {
  AA: (c) => {
    // What the attacker declares is the axe in hand when the line starts: it serves the first attack only.
    const spinning = c.stated?.spinningAxe ?? (c.counters.axeSettled ? undefined : c.conditions.spinningAxe)
    c.counters.axeSettled = 1
    if (spinning === true) {
      if (!c.ranks.Q) refuse('rank')
      c.counters.axe = 1
      return axe(c)
    }
    if (spinning == null && c.counters.axe) refuse('passive')
    premise(c, 'Attack without a Spinning Axe', 'Ataque sem Machado Giratório')
    return attack(c)
  },
  Q: (c) => {
    c.counters.axe = 1
    c.counters.axeSettled = 1
    c.note('empowered')
    premise(c, 'Q with the attack that throws the axe', 'Q com o ataque que lança o machado')
    return axe(c)
  },
  // Blood_Rush gives speed only.
  W: (c) => {
    premise(c, 'The attack speed of W is not counted', 'A velocidade de ataque do W não entra na conta')
    return []
  },
  E: c => [hit('physical', c.spell('DravenDoubleShot', 'TotalDamage'))],
  // Whirling_Death hits once on the way out and once on the way back. The execute is not counted.
  R: (c) => {
    const amount = c.spell('DravenRCast', 'RCalculatedDamage')
    const passes = count(c.conditions.passes ?? 2, 1, 2)
    premise(c, `R passes on the target: ${passes}, without the execute of Adoration`,
      `Passagens do R no alvo: ${passes}, sem a execução da Adoração`)
    return Array.from({ length: passes }, () => hit('physical', amount))
  },
}
