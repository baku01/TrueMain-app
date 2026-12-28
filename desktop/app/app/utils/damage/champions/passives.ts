import type { BuildEffects, ChampionNumbers, CombatStats, DamageAttacker } from '../types'
import type { Cast } from './rule'
import { championStat } from '../champion-stats'
import { numeric, positive, refuse } from '../errors'
import { calculateSpell, valueAt } from '../formula'
import { premise } from './impacts'

/** What a passive may read or say besides the stats it changes. */
export interface PassiveContext extends Pick<Cast, 'note'> {
  speed: Pick<BuildEffects, 'moveSpeedFlat' | 'moveSpeedPercent' | 'standingSpeed'>
}

/** Units per second above the champion's own speed, after the soft caps. */
export function bonusMoveSpeed(numbers: ChampionNumbers, flat: number, percent: number) {
  const base = championStat(numbers, 'movespeed')
  if (base <= 0 || flat < 0 || percent < 0) refuse('stats')
  const raw = (base + flat) * (1 + percent)
  // https://wiki.leagueoflegends.com/en-us/Movement_speed
  const effective = raw > 490 ? 475 + (raw - 490) * 0.5 : raw > 415 ? 415 + (raw - 415) * 0.8 : raw
  return effective - base
}

/** Passives that read the attacker's own health once, with the build. No step may state another. */
export const readsOwnHealth: ReadonlySet<number> = new Set([2, 23])

/** How far the missing health has taken a passive, from 0 to 1. It is full at `threshold` health left. */
function wounded({ conditions }: DamageAttacker, note: Cast['note'], threshold: () => number) {
  if (conditions?.attackerHealthFraction == null) {
    premise({ note }, 'Own health: full, not declared', 'Vida própria: cheia, não informada')
    return 0
  }
  const health = numeric(conditions.attackerHealthFraction, 'stats')
  if (health <= 0 || health > 1) refuse('stats')
  return health === 1 ? 0 : Math.min(1, (1 - health) / (1 - threshold()))
}

/** 23, Bloodlust: attack damage from missing health. After items. */
export function bloodlust(stats: CombatStats, attacker: DamageAttacker, numbers: ChampionNumbers, { note }: PassiveContext) {
  const rank = attacker.ranks.Q
  if (!rank) return
  const value = (name: string) => valueAt(numbers, 'TryndamereQ', name, rank)
  const share = wounded(attacker, note, () => value('RemainingHealthThreshold'))
  if (share) stats.attackDamage += share * value('MaximumBonusAD')
}

/** 2, Berserker Rage: attack speed from missing health. After items. */
export function berserkerRage(
  stats: CombatStats, attacker: DamageAttacker, numbers: ChampionNumbers, base: CombatStats, { note }: PassiveContext,
) {
  const script = 'OlafBerzerkerRage'
  const share = wounded(attacker, note, () => valueAt(numbers, script, 'MaxStatsThreshold', 1))
  if (!share) return
  const most = calculateSpell({ numbers, level: attacker.level, stats, base }, script, 'MaxAttackSpeed', 1)
  stats.attackSpeed += positive(championStat(numbers, 'attackspeedratio'), 'stats') * share * most
}

/** 56, the permanent attack speed of Shroud of Darkness. */
export function shroud(stats: CombatStats, attacker: DamageAttacker, numbers: ChampionNumbers) {
  const rank = attacker.ranks.W
  if (!rank) return
  stats.attackSpeed += positive(championStat(numbers, 'attackspeedratio'), 'stats')
    * valueAt(numbers, 'NocturneShroudofDarkness', 'ActiveAS', rank) / 100
}

/** 120, Warpath: attack damage from bonus move speed. After items. The kit says what E leaves out. */
export function warpath(
  stats: CombatStats, attacker: DamageAttacker, numbers: ChampionNumbers, base: CombatStats, { speed, note }: PassiveContext,
) {
  const { moveSpeedFlat: flat, moveSpeedPercent: percent, standingSpeed } = speed
  const equipped = attacker.items.length || attacker.runes.length
  const stated = equipped ? undefined : attacker.conditions?.bonusMoveSpeed
  let bonus = 0
  if (flat != null && percent != null) bonus = bonusMoveSpeed(numbers, flat, percent)
  else if (standingSpeed) {
    bonus = bonusMoveSpeed(numbers, standingSpeed.flat, standingSpeed.percent)
    premise({ note }, 'Warpath leaves out move speed that items and runes only give for a time',
      'A passiva não soma a velocidade de movimento que itens e runas dão só por um tempo')
  }
  else if (stated != null) bonus = numeric(stated, 'stats')
  else premise({ note }, 'Warpath counts no bonus move speed', 'A passiva não soma velocidade de movimento bônus')
  if (bonus < 0) refuse('stats')
  if (!bonus) return
  stats.attackDamage += calculateSpell(
    { numbers, level: attacker.level, stats, base, bonusMoveSpeed: () => bonus }, 'HecarimPassive', 'BonusAD', 1,
  )
}
