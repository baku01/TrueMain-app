import type { CombatStats, DamageAttacker, ChampionNumbers } from '../types'
import { after } from '../clock'
import { refuse } from '../errors'
import { calculateSpell, valueAt } from '../formula'
import { count } from './rule'

/** Items and runes that turned the permanent health into other stats before a champion added more. */
export function convertsHealth({ items, runes }: Pick<DamageAttacker, 'items' | 'runes'>) {
  // Riftmaker, Overlord's Bloodmail and Overgrowth.
  return items.some(({ id }) => id === 4633 || id === 2501) || runes.some(({ id }) => id === 8451)
}

/** 14, Soul Furnace: the health its kills have stored, which has no limit. After items. */
export function soulFurnace(stats: CombatStats, attacker: DamageAttacker) {
  const stored = count(attacker.conditions?.soulHealth ?? 0, 0, Number.MAX_SAFE_INTEGER)
  if (!stored) return
  if (!attacker.ranks.W) refuse('rank')
  if (convertsHealth(attacker)) refuse('effect')
  stats.health += stored
}

/** Attack speed of the stacks the player declares as already held. The kits renew it from the first hit on. */
export function startingSpeed(
  counters: Record<string, number>, attacker: DamageAttacker, numbers: ChampionNumbers,
  stats: CombatStats, base: CombatStats,
) {
  const { championId, level, conditions = {} } = attacker
  const each = (script: string, name: string) => calculateSpell({ numbers, level, stats, base }, script, name, 1)
  const start = (script: string, speed: number) => {
    counters.kitSpeed = speed
    counters.kitSpeedUntil = after(0, valueAt(numbers, script, 'BuffDuration', 1))
  }
  // The player states how long Relentless Assault still lasts.
  if (championId === 24 && counters.relentless) {
    counters.kitSpeed = counters.relentless * each('JaxPassive', 'AttackSpeedPerStack')
  }
  if (championId === 39 && conditions.fervor) {
    const stacks = count(conditions.fervor, 0, valueAt(numbers, 'IreliaPassive', 'MaxStacks', 1))
    start('IreliaPassive', stacks * each('IreliaPassive', 'SingleStackAS') / 100)
  }
  if (championId === 106 && conditions.stacks) {
    start('VolibearP', count(conditions.stacks, 0, 5) * each('VolibearP', 'AttackSpeedCalc'))
  }
}
