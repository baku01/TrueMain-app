import { expect, it } from 'vitest'
import { createResolveBuild } from '~/utils/damage/build'
import { RUNE_TREE } from '../kit-fixtures'
import { example, real } from './form-cases'

it.each([
  [6, 2, 137 * 1.625, 124, 188],
  [11, 3, 162 * 1.75, 164, 248],
])('uses the rank of R for every cougar spell at level %i', (level, rank, bite, pounce, swipe) => {
  const { scenario, run } = example(76, 'cougar', level)
  scenario.attacker.ranks.R = rank
  scenario.targets[0]!.currentHealth = 1500
  const { line } = run()
  expect(line('Q').total).toBeCloseTo(bite)
  expect(line('W').total).toBeCloseTo(pounce)
  expect(line('E').total).toBeCloseTo(swipe)
  scenario.targets[0]!.marks = [{ key: 'hunted', stacks: 1, remaining: 4 }]
  const bites = run('Q', 'Q').combo.events
  expect(bites[0]!.damage).toBeCloseTo(bite * 1.3)
  const lost = (1500 + bite * 1.3) / 3000
  expect(bites[1]!.damage).toBeCloseTo(rank === 2 ? 137 * (1 + 1.25 * lost) : 162 * (1 + 1.5 * lost))
})

it('carries the spear mark and self buff through R, without spending another cast', () => {
  const { scenario, data, run } = example(76, 'human')
  scenario.attacker.conditions = { form: 'human', distance: 'min' }
  const seen: unknown[] = []
  data.resolveBuild = ({ side, build }) => side === 'target' ? {} : {
    bonus: { attackDamage: 20 },
    onCast: ({ key, attacker }) => {
      seen.push([key, build.conditions?.form, attacker.attackSpeed])
      return {}
    },
  }
  // 70 from the spear. The next Q is 5 + 75 with missing health and Hunted.
  const { combo } = run('Q', 'E', 'R', 'Q')
  expect(combo.total).toBeCloseTo(70 + 80 * (1 + 70 / 3000) * 1.3)
  expect(seen).toContainEqual(['Q', 'cougar', expect.closeTo(1.2)])
  expect(seen).not.toContainEqual(['R', expect.anything(), expect.anything()])
})

it('returns time to a short hunt with Pounce and never extends it past four seconds', () => {
  const { scenario, run } = example(76, 'cougar')
  const bite = (remaining: number, delay: number) => {
    scenario.targets[0]!.marks = [{ key: 'hunted', stacks: 1, remaining }]
    scenario.combo = [{ key: 'W' }, { key: 'Q', delay }]
    return run().combo.events.at(-1)!.damage
  }
  const base = 112 * (1 + 84 / 3000)
  expect(bite(1, 2)).toBeCloseTo(base * 1.3)
  expect(bite(1, 2.5)).toBeCloseTo(base)
  expect(bite(4, 4)).toBeCloseTo(base)
})

it('uses the form declared on the first step of a saved combo only for that line', () => {
  const { scenario, run } = example(76, 'human')
  delete scenario.attacker.conditions
  scenario.combo = [{ key: 'Q', conditions: { form: 'human', distance: 'min' } }, { key: 'R' }, { key: 'W' }]
  const { line, combo } = run()
  expect(combo.total).toBeCloseTo(110 + 84)
  expect(line('AA').reason).toBe('form')
})

it('includes Primal Surge in the ranged bolt until the seven seconds end', () => {
  const { scenario, data, run } = real(76, 'human')
  scenario.attacker.level = 1
  scenario.attacker.ranks = { Q: 0, W: 0, E: 1, R: 1 }
  scenario.attacker.conditions = { form: 'human', adaptive: 'physical' }
  scenario.attacker.runes = [{ id: 8008, stacks: 6 }]
  data.resolveBuild = createResolveBuild(data.patch, {}, RUNE_TREE, data.champions, 'en')
  expect(run('AA').combo.total).toBeCloseTo(65.731864)
  expect(run('E', 'AA').combo.total).toBeCloseTo(66.932464)
  // The first attack keeps the rune up for the second one.
  scenario.combo = [{ key: 'E' }, { key: 'AA', delay: 3 }, { key: 'AA', delay: 4 }]
  expect(run().combo.total).toBeCloseTo(66.932464 + 65.731864)
})
