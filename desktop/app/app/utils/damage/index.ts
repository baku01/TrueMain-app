import type { ActionKey, CalculateDamage, CompareDamage, DamageLine, DamageScenario, DamageData, DamageTarget, TargetResult } from './types'
import { failure, refuse } from './errors'
import { fight, noFight } from './fight'
import { manaState } from './mana'
import { prepare } from './prepare'
import { noRotation, rotate } from './rotation'
import { simulate, unavailable } from './timeline'

export type * from './types'
export { loadDamageData } from './data'
export { chooseDamagePatch, supportedPatch } from './patch'
export { headshotWindow, initialOptions } from './initial'
export { damageReason } from './errors'
export { rotationOptions, suggestedRotation } from './buttons'

function evaluate(scenario: DamageScenario, target: DamageTarget, data: DamageData): TargetResult {
  const keys: ActionKey[] = ['P', 'Q', 'W', 'E', 'R', 'AA']
  if (scenario.attacker.spells[0]) keys.push('D')
  if (scenario.attacker.spells[1]) keys.push('F')
  try {
    if (scenario.targets.length > 6) refuse('target')
    const input = prepare(scenario, target, data)
    let mana
    try {
      mana = manaState(input)
    }
    catch (error) {
      if (scenario.attacker.mana != null) refuse(failure(error))
    }
    return {
      target, mana,
      lines: keys.map(key => simulate(input, key, [{ key }])),
      combo: simulate(input, 'combo', scenario.combo),
      fight: fight(input),
      rotation: rotate(input),
    }
  }
  catch (error) {
    const reason = failure(error)
    return {
      target, lines: keys.map(key => unavailable(key, reason)), combo: unavailable('combo', reason),
      fight: noFight(scenario.duration ?? 6, reason),
      rotation: noRotation(scenario.duration ?? 6, reason, scenario.rotation),
    }
  }
}

export const calculateDamage: CalculateDamage = (scenario, data) => ({
  patch: scenario.patch,
  targets: scenario.targets.map(target => evaluate(scenario, target, data)),
  assumptions: ['estimate', 'fresh', 'casts', 'potential'],
})

function delta(a: number | null, b: number | null) {
  return a == null || b == null ? null : a - b
}

/** Damage cut at the kill says nothing about which side deals more. */
const whole = ({ total, assumptions }: DamageLine) => assumptions.includes('untilKill') ? null : total

function identity(target: DamageTarget) {
  return JSON.stringify(target, (_, value) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return value
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]]))
  })
}

export const compareDamage: CompareDamage = (first, second, data) => {
  const a = calculateDamage(first, data)
  const b = calculateDamage(second, data)
  const differences = a.targets.map((left, i) => {
    const right = b.targets[i]
    if (!right || a.patch !== b.patch || identity(left.target) !== identity(right.target)) {
      return { combo: null, dps: null, timeToKill: null, rotationDps: null, rotationTimeToKill: null }
    }
    const equalWindow = left.fight.duration === right.fight.duration
    const paced = (field: 'dps' | 'timeToKill') =>
      equalWindow ? delta(left.rotation?.[field] ?? null, right.rotation?.[field] ?? null) : null
    return {
      combo: delta(whole(left.combo), whole(right.combo)),
      dps: equalWindow ? delta(left.fight.dps, right.fight.dps) : null,
      timeToKill: equalWindow ? delta(left.fight.timeToKill, right.fight.timeToKill) : null,
      rotationDps: paced('dps'), rotationTimeToKill: paced('timeToKill'),
    }
  })
  return { a, b, differences }
}
