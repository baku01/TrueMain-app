import { expect, it } from 'vitest'
import { example, real } from './form-cases'

it.each([[6, 2, 24], [11, 3, 34]])('separates the bite from the attack passive at level %i', (level, rank, passive) => {
  const { scenario, run } = example(60, 'human', level)
  scenario.attacker.ranks.R = rank
  scenario.targets[0]!.currentHealth = 1500
  // 40 + 6.4% current health, then 50 + 10.4% missing health. Only AA adds the passive.
  const human = 40 + 0.064 * 1500
  const spider = 50 + 0.104 * (1500 + human)
  const { combo } = run('Q', 'R', 'Q', 'AA')
  expect(combo.total).toBeCloseTo(human + spider + 100 + passive + 12)
  expect(combo.events.filter(event => event.source === 'P')).toHaveLength(1)
})

it('preserves Rappel, drops Frenzy and keeps Cocoon exclusive to the human form', () => {
  const { data, run } = example(60, 'spider')
  data.resolveBuild = ({ side }) => side === 'target' ? {} : {
    bonus: { attackDamage: 20 },
    onCast: ({ key, attacker }) => {
      if (key === 'AA' && attacker.attackSpeed !== 1) return { reason: 'timing' }
      return {}
    },
  }
  const { combo } = run('E', 'W', 'R', 'R', 'AA')
  expect(combo.total).toBeCloseTo(100 + 14 * 1.4)
  const controls = (human: boolean) => {
    const { data, run } = example(60, human ? 'human' : 'spider')
    data.resolveBuild = ({ side }) => side === 'target' ? {} : {
      onCast: ({ key, immobilized }) => key === 'AA' && Boolean(immobilized) !== human ? { reason: 'effect' } : {},
    }
    return run('E', 'AA').combo.reason
  }
  expect(controls(true)).toBeNull()
  expect(controls(false)).toBeNull()
})

it('allows Frenzy to exceed the attack speed cap during a fixed-form rotation', () => {
  const { scenario, data, run } = real(60, 'spider')
  scenario.duration = 1
  scenario.attacker.ranks.W = 5
  scenario.rotation = { opening: [{ key: 'W' }], priority: [{ key: 'AA' }] }
  data.resolveBuild = ({ side }) => side === 'target' ? {} : { bonus: { attackSpeed: 2 } }
  const result = run().rotation!
  expect(result.casts.filter(cast => cast.key === 'AA').length).toBeGreaterThanOrEqual(3)
})
