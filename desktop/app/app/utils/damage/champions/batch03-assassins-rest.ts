import type { DamageHit } from '../types'
import type { Cast, Kit } from './rule'
import { championStat } from '../champion-stats'
import { after, before, elapsed } from '../clock'
import { numeric, refuse } from '../errors'
import { spellRecord } from '../formula'
import { multiplier } from '../stats'
import { landing } from './batch03-assassins'
import { premise } from './impacts'
import { attack, count, hit, utility } from './rule'

// Values: 16.24 <name>.bin.json, by mScriptName and value name. Behaviour the
// files do not carry: the named ability page on wiki.leagueoflegends.com.

// 245. Z-Drive_Resonance: stacks last 4 s, the third consumes them.
const resonanceSeconds = 4

/** One damaging attack or ability hit landing at `at`, `delay` after this cast. */
function resonance(c: Cast, at: number, delay = 0): DamageHit[] {
  const { counters } = c
  if (before(at, counters.resonanceReady ?? 0)) {
    // Whether a hit during the lockout leaves a stack behind is not known.
    counters.resonanceUnsure = after(at, resonanceSeconds)
    return []
  }
  if (before(at, counters.resonanceUnsure ?? 0)) refuse('passive')
  // Stacks declared at the start come with their clock already set.
  if (counters.resonanceUntil == null)
    premise(c, 'Ekko starts without Resonance stacks on the target', 'Ekko começa sem cargas de Ressonância no alvo')
  const held = before(at, counters.resonanceUntil ?? 0) ? counters.resonance ?? 0 : 0
  counters.resonance = (held + 1) % 3
  counters.resonanceUntil = after(at, resonanceSeconds)
  if (held < 2) return []
  counters.resonanceReady = after(at, c.value('EkkoPassive', 'LockoutTime', 1))
  return [{ ...hit('magic', c.spell('EkkoPassive', 'ThreeHitDamage', 1), 'P'), delay, tag: 'ability' }]
}

/** Stacks are counted in the order the hits are written, so nothing may land before Timewinder is back. */
function returned(c: Cast) {
  if (before(c.time, c.counters.timewinder ?? 0)) refuse('timing')
}

export const ekko: Kit = {
  AA: (c) => {
    returned(c)
    const hits = attack(c)
    if (before(c.time, c.counters.dive ?? 0)) {
      c.counters.dive = 0
      hits.push({ ...hit('magic', c.spell('EkkoE', 'TotalDamage', c.ranks.E), 'E'), tag: 'ability' })
    }
    const proc = resonance(c, c.time)
    hits.push(...proc)
    if (!c.ranks.W) return hits
    const limit = c.value('EkkoW', 'BelowHealthThreshold', c.ranks.W) * c.target.health
    let health = c.currentHealth
    // Resonance lands first. Without items and runes only magic resistance stands between it and health.
    if (proc.length) {
      if (c.equipped) {
        if (health - 2 * proc[0]!.amount < limit) refuse('effect')
        return hits
      }
      health = Math.max(0, health - proc[0]!.amount * multiplier(c.target.magicResist))
    }
    if (health < limit) {
      const share = c.spell('EkkoW', 'MissingHealthPercent', c.ranks.W)
      hits.push({ ...hit('magic', share * (c.target.health - health), 'W'), tag: 'proc' })
    }
    return hits
  },
  Q: (c) => {
    returned(c)
    const expands = c.value('EkkoQ', 'ExpandDuration')
    const back = landing(c, expands, 0, 120)
    premise(c, 'Both passes of Q hit', 'As duas passagens do Q acertam')
    const first = [hit('magic', c.spell('EkkoQ', 'InitialDamage')), ...resonance(c, c.time)]
    const second = [
      { ...hit('magic', c.spell('EkkoQ', 'RecallDamage')), delay: back },
      ...resonance(c, after(c.time, back), back),
    ]
    c.counters.timewinder = after(c.time, back)
    return [...first, ...second]
  },
  // The sphere only shields Ekko and stuns. Its passive is read on the attack.
  W: utility,
  E: (c) => {
    if (c.isolated) {
      c.note('empowered')
      premise(c, 'Bonus of the empowered attack only', 'Só o bônus do ataque fortalecido')
      return [hit('magic', c.spell('EkkoE', 'TotalDamage'))]
    }
    c.counters.dive = after(c.time, c.value('EkkoE', 'BuffDuration'))
    premise(c, 'The empowered attack of E counts only with an attack after it', 'O ataque reforçado do E só entra com um ataque depois')
    return []
  },
  R: (c) => {
    premise(c, 'R reaches the target', 'O R alcança o alvo')
    // With Q still out, its return is written first: R's own Resonance hit counts when Q is back.
    const back = c.counters.timewinder ?? 0
    const early = before(c.time, back)
    if (early) premise(c, 'R before Q is back: its return still hits', 'R antes da volta do Q: a volta ainda acerta')
    const proc = early ? resonance(c, back, elapsed(back, c.time)) : resonance(c, c.time)
    return [hit('magic', c.spell('EkkoR', 'TotalDamage')), ...proc]
  },
}

// 55. A dagger is on the ground after Q or W, and picking it up is the passive step.
/**
 * The physical part of one Death Lotus knife: bonus AD times the ratio, grown by bonus attack speed.
 * The formula reader has no attack speed stat, so the two numbers are read from the calculation itself.
 */
function lotusRatio(c: Cast) {
  type Part = {
    mNumber?: unknown, mCoefficient?: unknown, mStat?: unknown, mStatFormula?: unknown
    mPart1?: Part, mPart2?: Part, mSubpart?: Part, mSubparts?: Part[], mFormulaParts?: Part[]
  }
  const calculations = spellRecord(c.numbers, 'KatarinaR').mSpellCalculations as Record<string, Part> | undefined
  const outer = calculations?.ADDamageCalc?.mFormulaParts
  const product = outer?.[0]?.mSubpart?.mSubparts?.[0]
  const speed = product?.mPart2?.mSubparts?.[1]
  if (outer?.length !== 1 || outer[0]!.mStat !== 2 || outer[0]!.mStatFormula !== 2
    || product?.mPart2?.mSubparts?.[0]?.mNumber !== 1 || speed?.mStat !== 4 || speed.mStatFormula !== 2) refuse('formula')
  if (c.stats.attackSpeed >= 3) refuse('stats')
  const bonus = (c.stats.attackSpeed - championStat(c.numbers, 'attackspeed')) / championStat(c.numbers, 'attackspeedratio')
  return numeric(product.mPart1?.mNumber, 'formula') * (1 + numeric(speed.mCoefficient, 'formula') * bonus)
}

const daggers = ['qDagger', 'wDagger']

// Death_Lotus: each knife applies reduced on-hit and on-attack effects, the page lists what takes the
// same reduction, and each knife is a hit of its own for Conqueror, Electrocute and Eclipse.
// Plain on-hit damage is not refused: a knife carries it as a share (OnHitRatio).
const lotusItems = new Set([
  // Listed: Scout's Slingshot, Blackfire Torch, Hextech Alternator, Liandry's Torment, Luden's Echo.
  3144, 2503, 3145, 6653, 6655,
  // On hit or on attack.
  2015, 2510, 3032, 3057, 3078, 3087, 3094, 3095, 3100, 3124, 3179, 3181,
  3302, 3508, 3742, 3748, 3877, 6610, 6662, 6672, 6699,
  // A stack per knife.
  6692,
])
const lotusRunes = new Set([8005, 8008, 8010, 8112, 8237, 9923])

/** Whether a knife would apply part of this build at a fraction, which a hit cannot say. */
function touched({ items, runes }: Cast['build']) {
  return items.some(item => lotusItems.has(item.id)) || runes.some(rune => lotusRunes.has(rune.id))
}

export const katarina: Kit = {
  AA: attack,
  P: (c) => {
    if (!c.isolated) {
      const thrown = daggers.filter(name => c.counters[name] != null)
      if (!thrown.length) refuse('passive')
      // Daggers last 4 s after landing, and when they land is not in the files.
      const usable = thrown.find(name => before(c.time, after(c.counters[name]!, c.value('KatarinaPassive', 'DaggerDuration', 1))))
      if (!usable) refuse('timing')
      Reflect.deleteProperty(c.counters, usable)
      premise(c, 'Dagger already on the ground', 'Adaga já no chão')
    }
    return [{ ...hit('magic', c.spell('KatarinaPassive', 'TotalDamage', 1)), onHit: true }]
  },
  Q: (c) => {
    c.counters.qDagger = c.time
    return [hit('magic', c.spell('KatarinaQ', 'TotalDamage'))]
  },
  W: (c) => {
    c.counters.wDagger = c.time
    return []
  },
  // Shunpo applies on-hit effects.
  E: c => [{ ...hit('magic', c.spell('KatarinaEWrapper', 'TotalDamage')), onHit: true }],
  R: (c) => {
    if (touched(c.build)) refuse('effect')
    const rate = c.value('KatarinaR', 'TicksPerSecond')
    const all = count(rate * c.value('KatarinaR', 'Duration'), 1, 32)
    const knives = count(c.conditions.knives ?? (c.isolated ? all : undefined), 1, all)
    const magical = c.spell('KatarinaR', 'DamageCalc')
    const onHitShare = c.value('KatarinaR', 'OnHitRatio')
    const physical = (c.stats.attackDamage - c.base.attackDamage) * lotusRatio(c)
    premise(c, `Death Lotus knives on the target: ${knives}`, `Adagas do R no alvo: ${knives}`)
    c.counters.channelUntil = after(c.time, knives / rate)
    return Array.from({ length: knives }, (_, i): DamageHit[] => [
      { ...hit('magic', magical), delay: i / rate, onHitShare },
      { ...hit('physical', physical), delay: i / rate },
    ]).flat()
  },
}
