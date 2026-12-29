import type { Cast } from '~/utils/damage/champions/rule'
import type { InitialEffect } from '~/utils/damage'
import { expect, it } from 'vitest'
import { activation, activations, noRepeat, policyFor } from '~/utils/damage/champions/activation'
import { kits } from '~/utils/damage/champions'
import { controlEnd } from '~/utils/damage/control'
import { initialOptions, initialState } from '~/utils/damage/initial'
import { Unavailable } from '~/utils/damage/errors'
import { baseStats } from '~/utils/damage/stats'
import { setup } from './motor-fixtures'

const thresholds: Record<string, number> = {
  MaxStacks: 4, StackCap: 4, MarkDuration: 6, MaxStackAmount: 120, PassiveStacksPerLevel: 5,
  WUpgradeThreshold: 60, RUpgradeThreshold: 100, MaxSpheresToUse: 7, MinSpheresToUse: 3,
  MaximumAttacks: 3, NumTicks: 7, StacksToShred: 6, RMaxCasts: 3,
}

// No network. Feed the real buttons synthetic equal coefficients to test
// dispatch at each boundary independently of the per-champion math tests.
function presets(id: number) {
  const cases: { initial: InitialEffect[], marks: InitialEffect[] }[] = [{ initial: [], marks: [] }]
  for (const option of initialOptions(id)) {
    const levels = option.key === 'splinters' ? [39, 40, 59, 60, 79, 80, 99, 100, 119, 120]
      : option.max < 10 ? Array.from({ length: option.max }, (_, i) => i + 1) : [1, option.max - 1, option.max]
    for (const stacks of levels) {
      const effect = { key: option.key, stacks, remaining: option.seconds }
      cases.push(option.owner === 'target' ? { marks: [effect], initial: [] } : { marks: [], initial: [effect] })
    }
  }
  return cases
}

it('each reviewed button declares independent, repeated, zero or unsupported damage at its initial thresholds', () => {
  expect(Object.keys(kits)).toHaveLength(115)
  expect(Object.keys(activations).sort()).toEqual(Object.keys(kits).sort())
  const tested = new Set<string>()
  const zero = new Set<string>()
  for (const [raw, kit] of Object.entries(kits)) {
    const id = Number(raw)
    const { scenario, data } = setup(id)
    const numbers = data.champions[id]!
    const stats = baseStats(numbers, 11)
    for (const { initial, marks } of presets(id)) {
      for (const key of ['Q', 'W', 'E', 'R'] as const) {
        const policy = policyFor(id, key)
        const { counters, conditions } = initialState({ ...scenario.attacker, initial }, { ...scenario.targets[0]!, marks })
        const c: Cast = {
          key, time: 0, step: 0, rank: 1, level: 11, counters, conditions, numbers, stats,
          base: stats, attacker: stats, target: stats, currentHealth: 1000,
          ranks: scenario.attacker.ranks, isolated: false, equipped: false, build: { items: [], runes: [] }, shield: 0, targetBase: stats, speed: {}, crit: 'never',
          note: () => {}, amend: () => {}, controlEnd: (kind, seconds) => controlEnd(kind, c.time, seconds, 0),
          spell: (_, name) => name === 'StacksPerProc' ? 2 : 10,
          value: (_, name) => name === 'MaxStacks' && [110, 161].includes(id) ? 3 : thresholds[name] ?? 1,
        }
        // A kit never writes in what the player stated.
        Object.freeze(conditions)
        const press = () => {
          try {
            if (activation(id, c) === 'zero') return 0
            return kit[key]?.(c).reduce((total, hit) => total + hit.amount, 0) ?? null
          }
          catch (error) {
            if (!(error instanceof Unavailable)) throw error
            return null
          }
        }
        const first = press()
        c.step++
        c.time = 0.1
        const second = press()
        const button = raw + key
        tested.add(button)
        if (policy === 'Z') {
          expect(second, button).toBe(0)
          zero.add(button)
        }
        if (policy === 'X') expect(second, button).toBeNull()
        if (first && second) expect(['F', 'H'], button).toContain(policy)
      }
    }
  }
  expect(tested.size).toBe(115 * 4)
  expect([...zero].sort()).toEqual(Object.keys(noRepeat).sort())
})
