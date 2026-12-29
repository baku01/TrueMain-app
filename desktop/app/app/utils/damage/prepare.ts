import type { AbilityKey, ChampionNumbers, Conditions, DamageData, DamageScenario, DamageTarget } from './types'
import { isMelee } from './champion-stats'
import { applyPassives, kits } from './champions'
import { premise } from './champions/impacts'
import { count } from './champions/rule'
import { convertsHealth, startingSpeed } from './champions/starting'
import { tenacity } from './control'
import { numeric, positive, refuse } from './errors'
import { valueAt } from './formula'
import { initialState } from './initial'
import { baseMana } from './mana'
import { supportedPatch, unmovedRules } from './patch'
import { unwatchedPremises } from './review'
import { baseStats, equipped, targetBase } from './stats'

const skills: AbilityKey[] = ['Q', 'W', 'E', 'R']

/** What the user states wins. A champion with two forms has to be asked. */
function fillMelee(conditions: Conditions, numbers?: ChampionNumbers) {
  const melee = numbers?.bin && isMelee(numbers)
  if (melee != null) conditions.melee ??= melee
}

/** Only the reviewed Rift kits use this standard rank progression. */
export function prepare(scenario: DamageScenario, target: DamageTarget, data: DamageData) {
  const { patch } = scenario
  const initial = initialState(scenario.attacker, target)
  const attacker = { ...scenario.attacker, conditions: initial.conditions }
  if (patch !== data.patch || !supportedPatch(patch)) refuse('patch')
  // Numbers of a later patch are only usable once compared with the reviewed ones.
  if (!data.review && !unmovedRules(patch)) refuse('patch')
  if (!['never', 'always', 'average'].includes(scenario.crit)) refuse('stats')
  const kit = kits[attacker.championId]
  if (!kit) refuse('champion')
  const numbers = data.champions[attacker.championId]
  if (!numbers) refuse('data')
  if ([...attacker.initial ?? [], ...target.marks ?? []].some(({ key }) => numbers.stale?.has(key))) refuse('changed')
  const base = baseStats(numbers, attacker.level)
  let spent = 0
  for (const key of skills) {
    const rank = attacker.ranks[key]
    const free = (attacker.championId === 76 || attacker.championId === 43) && key === 'R'
    const max = key === 'R' ? (free ? 1 : 0) + [6, 11, 16].filter(n => attacker.level >= n).length
      : Math.min(5, Math.ceil(attacker.level / 2))
    if (!Number.isInteger(rank) || rank < (free ? 1 : 0) || rank > max) refuse('rank')
    spent += free ? rank - 1 : rank
  }
  if (spent > attacker.level) refuse('rank')
  if (attacker.items.some(i => i.id === 3004) && initial.conditions.baseMana == null)
    initial.conditions.baseMana = baseMana(numbers, attacker.level)
  fillMelee(initial.conditions, numbers)
  const own = equipped({
    side: 'attacker', patch, championId: attacker.championId, level: attacker.level,
    base, build: attacker,
  }, data)
  if (attacker.championId === 31 && attacker.conditions.feastStacks != null) {
    const stacks = count(attacker.conditions.feastStacks, 0, 1000)
    if (stacks && !attacker.ranks.R) refuse('rank')
    // Reject unresolved health-to-AP and multiplicative health conversions.
    if (stacks && convertsHealth(attacker)) refuse('effect')
    if (stacks) own.stats.health += stacks * valueAt(numbers, 'Feast', 'RHealthPerStack', attacker.ranks.R)
    initial.counters.feastApplied = stacks
  }
  const said: string[] = []
  applyPassives(own.stats, attacker, numbers, base, { speed: own.effects, note: text => said.push(text) })
  startingSpeed(initial.counters, attacker, numbers, own.stats, base)
  const defense = targetBase(target, data)
  const targetConditions = { ...target.conditions }
  if (target.championId != null) fillMelee(targetConditions, data.champions[target.championId])
  const enemy = equipped({
    side: 'target', patch, championId: target.championId ?? null, level: target.level ?? attacker.level,
    base: defense,
    build: {
      items: target.items ?? [], runes: target.runes ?? [], spells: target.spells ?? [], conditions: targetConditions,
    },
  }, data)
  const health = positive(target.currentHealth ?? enemy.stats.health, 'target')
  const shield = numeric(target.shield ?? 0, 'target')
  if (health > enemy.stats.health || shield < 0) refuse('target')
  const assumptions = [...(own.effects.assumptions ?? []), ...(enemy.effects.assumptions ?? []), ...unwatchedPremises(patch, attacker, target), ...said]
  if (target.kind === 'champion') assumptions.push('baseTarget')
  if (shield) assumptions.push('shield')
  if (attacker.championId === 14 && attacker.conditions.soulHealth == null) {
    premise({ note: text => assumptions.push(text) },
      'Health stored by Soul Furnace: 0, not declared', 'Vida acumulada pelo W: 0, não declarada')
  }
  if (scenario.crit === 'average' && own.stats.critChance > 0) assumptions.push('expected')
  return { initial, kit, numbers, base, own, defense, enemy, health, shield, assumptions, scenario, target, tenacity: tenacity(target) }
}

export type Prepared = ReturnType<typeof prepare>
