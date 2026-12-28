import type { Prepared } from './prepare'
import type { ChampionNumbers, ManaState } from './types'
import { championStat } from './champion-stats'
import { numeric, positive, refuse } from './errors'
import { calculateSpell } from './formula'
import { growth } from './stats'

export function baseMana(numbers: ChampionNumbers, level: number) {
  const start = positive(championStat(numbers, 'mp'), 'stats')
  const perLevel = championStat(numbers, 'mpperlevel')
  if (perLevel < 0) refuse('stats')
  return start + perLevel * growth(level)
}

/** Per second, from the champion alone. */
export function baseRegen(numbers: ChampionNumbers, level: number) {
  return positive(championStat(numbers, 'mpregen'), 'stats') + championStat(numbers, 'mpregenperlevel') * growth(level)
}

export function bonusMana(input: Prepared) {
  const { own, numbers, base, scenario } = input
  const { items, runes, level } = scenario.attacker
  // Do not assume an evaluation order for conversions from mana back into stats.
  if (scenario.attacker.championId === 13 && items.some(item => [3003, 3004, 3040, 3042, 3119, 3121].includes(item.id))) refuse('effect')
  const flat = numeric(own.effects.bonusMana ?? (items.length || runes.length ? undefined : 0), 'stats')
  if (flat < 0) refuse('stats')
  if (scenario.attacker.championId !== 13 || own.stats.abilityPower === 0) return flat
  const mana = baseMana(numbers, level)
  const increase = calculateSpell({ numbers, base, level, stats: own.stats }, 'RyzePassive', 'PassiveManaCalcTooltip', 1)
  return numeric(flat + (mana + flat) * increase / 100, 'stats')
}

export function manaState(input: Prepared): ManaState {
  const { attacker } = input.scenario
  const base = baseMana(input.numbers, attacker.level)
  const bonus = bonusMana(input)
  const maximum = numeric(base + bonus, 'stats')
  const available = numeric(attacker.mana ?? maximum, 'stats')
  if (available < 0 || available > maximum) refuse('mana')
  return { base, bonus, maximum, available }
}
