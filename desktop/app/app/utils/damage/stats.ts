import type { BuildContext, BuildEffects, ChampionNumbers, CombatStats, CritMode, DamageData, DamageTarget, DamageType } from './types'
import { championStat, decimal, growth, hasStat } from './champion-stats'
import { numeric, positive, refuse } from './errors'
import { hasSpell, valueAt } from './formula'
import { checkBuild } from './review'

export { growth }

function blank(): CombatStats {
  return {
    health: 0, armor: 0, magicResist: 0, attackDamage: 0, abilityPower: 0,
    attackSpeed: 0, abilityHaste: 0, critChance: 0, critDamage: 0,
    armorPen: 0, armorPenPercent: 0, magicPen: 0, magicPenPercent: 0,
    bonusArmorPenPercent: 0, bonusMagicPenPercent: 0,
  }
}

function defenses(numbers: ChampionNumbers, level: number) {
  const progress = growth(level)
  return {
    ...blank(),
    health: positive(championStat(numbers, 'hp'), 'stats') + progress * championStat(numbers, 'hpperlevel'),
    armor: championStat(numbers, 'armor') + progress * championStat(numbers, 'armorperlevel'),
    magicResist: championStat(numbers, 'spellblock') + progress * championStat(numbers, 'spellblockperlevel'),
  }
}

/**
 * Jhin's record has a ratio of zero and no growth, because levels are all that raise his attack
 * speed. Both numbers are in his passive, `JhinPassive` of the 16.24 champion file.
 * https://wiki.leagueoflegends.com/en-us/Template:Data_Jhin/Whisper
 */
function whisper(numbers: ChampionNumbers, speed: number, progress: number) {
  const read = (name: string) => positive(decimal(valueAt(numbers, 'JhinPassive', name, 1)), 'stats')
  if (read('BaseAttackSpeed') !== speed) refuse('stats')
  return speed * (1 + read('PercentAttackSpeedPerLevel') * progress)
}

function speedAt(numbers: ChampionNumbers, progress: number) {
  const speed = positive(championStat(numbers, 'attackspeed'), 'stats')
  // Attack speed uses its own ratio, which need not equal base attack speed.
  const ratio = championStat(numbers, 'attackspeedratio')
  if (ratio === 0 && !hasStat(numbers, 'attackspeedperlevel') && hasSpell(numbers, 'JhinPassive')) {
    return whisper(numbers, speed, progress)
  }
  return speed + positive(ratio, 'stats') * championStat(numbers, 'attackspeedperlevel') * progress / 100
}

export function baseStats(numbers: ChampionNumbers, level: number): CombatStats {
  const progress = growth(level)
  // Champions have no critical strike chance of their own, nor a field for it.
  return {
    ...defenses(numbers, level),
    attackDamage: championStat(numbers, 'attackdamage') + progress * championStat(numbers, 'attackdamageperlevel'),
    attackSpeed: speedAt(numbers, progress),
    critDamage: positive(championStat(numbers, 'critdamage'), 'stats'),
  }
}

/** A champion target only needs its defenses. Its offensive stats stay at zero, like a dummy's. */
export function targetBase(target: DamageTarget, data: DamageData): CombatStats {
  if (!['champion', 'dummy', 'squishy', 'bruiser', 'tank'].includes(target.kind)) refuse('target')
  if (target.kind === 'champion') {
    const numbers = target.championId && data.champions[target.championId]
    if (!numbers || target.level == null) refuse('target')
    return defenses(numbers, target.level)
  }
  return {
    ...blank(),
    health: positive(target.health, 'target'),
    armor: numeric(target.armor, 'target'),
    magicResist: numeric(target.magicResist, 'target'),
  }
}

/** Critical chance over 100% still counts for these: swordCrit turns it into attack damage. */
export const swords: Readonly<Record<number, 'Yasuo' | 'Yone'>> = { 157: 'Yasuo', 777: 'Yone' }

export function equipped(context: BuildContext, data: DamageData) {
  const { base, build } = context
  if (build.items.length > 6 || build.spells.length > 2) refuse('build')
  if (!data.resolveBuild && (build.items.length || build.runes.length)) refuse('build')
  checkBuild(data.review, context)
  const effects: BuildEffects = data.resolveBuild?.(context) ?? {}
  if (effects.reason) refuse(effects.reason)
  const stats = { ...base }
  for (const key of Object.keys(stats) as (keyof CombatStats)[]) {
    stats[key] = numeric(base[key] + numeric(effects.bonus?.[key] ?? 0, 'stats'), 'stats')
  }
  if (stats.health <= 0 || stats.attackDamage < 0 || stats.attackSpeed < 0 || stats.critChance < 0) refuse('stats')
  if (context.side === 'target' || !swords[context.championId ?? 0]) stats.critChance = Math.min(1, stats.critChance)
  return { stats, effects }
}

export interface ResistanceModifiers {
  reduction?: number
  reductionPercent?: number
  penetration?: number
  penetrationPercent?: number
  bonusPenetrationPercent?: number
}

function fraction(n = 0) {
  if (numeric(n, 'stats') < 0 || n > 1) refuse('stats')
  return n
}

/** Flat and percent reductions affect the target. Only reductions can take it below zero. */
export function effectiveResistance(total: number, bonus: number, modifiers: ResistanceModifiers) {
  const flat = numeric(modifiers.reduction ?? 0, 'stats')
  const pen = numeric(modifiers.penetration ?? 0, 'stats')
  if (flat < 0 || pen < 0) refuse('stats')
  const reduced = numeric(total, 'stats') - flat
  if (reduced <= 0) return reduced
  const bonusShare = Math.min(1, Math.max(0, numeric(bonus, 'stats') / total))
  const afterReduction = reduced * (1 - fraction(modifiers.reductionPercent))
  const afterPercent = afterReduction * (1 - fraction(modifiers.penetrationPercent))
  return Math.max(0, afterPercent * (1 - bonusShare * fraction(modifiers.bonusPenetrationPercent)) - pen)
}

export function multiplier(resistance: number) {
  return resistance >= 0 ? 100 / (100 + resistance) : 2 - 100 / (100 - resistance)
}

export function mitigation(type: DamageType, attacker: CombatStats, target: CombatStats, base: CombatStats, reductionPercent = 0) {
  if (type === 'true') return 1
  const physical = type === 'physical'
  const field = physical ? 'armor' : 'magicResist'
  return multiplier(effectiveResistance(target[field], target[field] - base[field], {
    reductionPercent,
    penetration: physical ? attacker.armorPen : attacker.magicPen,
    penetrationPercent: physical ? attacker.armorPenPercent : attacker.magicPenPercent,
    bonusPenetrationPercent: physical ? attacker.bonusArmorPenPercent : attacker.bonusMagicPenPercent,
  }))
}

export function critMultiplier(stats: CombatStats, mode: CritMode) {
  if (mode === 'never') return 1
  if (mode === 'always') return stats.critDamage
  if (mode !== 'average') refuse('stats')
  return 1 + stats.critChance * (stats.critDamage - 1)
}
