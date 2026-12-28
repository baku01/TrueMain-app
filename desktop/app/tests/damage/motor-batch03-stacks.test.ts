import { expect, it } from 'vitest'
import { calc, num, setup, spell } from './motor-fixtures'

// Stacks held at the start by Jax, Vi, Sett and Irelia. Level 11, 100 AD, one attack a second,
// a ratio of 1 and a target of 3000 HP without resists.

// Level 11 gives 5% + 3 x 1.5% a stack.
const jax = () => setup(24, [
  spell('JaxPassive', { AttackSpeedPerStack: calc(num(0.095)) }, { BuffDuration: 2.5, MaxStacks: 8, FallOffRate: 0.35 }),
  spell('JaxR', { OnHitDamage: calc(num(75)) }, { PassiveFallOffTime: 2.5 }),
], {})

/** Attack speed the build reads on each cast of the lines. */
function speeds({ data }: ReturnType<typeof setup>) {
  const seen: number[] = []
  data.resolveBuild = ({ side }) => side === 'attacker'
    ? { onCast: ({ attacker }) => { seen.push(attacker.attackSpeed); return {} } }
    : {}
  return seen
}

it('Jax starts at the speed of the stacks he holds', () => {
  const subject = jax()
  const { scenario, run } = subject
  scenario.attacker.ranks.R = 0
  // From nothing, attacks at 0, 0.91, 1.75, 2.53, 3.25, 3.93, 4.57, 5.17 and 5.74 s.
  expect(run('AA').fight.total).toBeCloseTo(900)
  // From eight stacks, 1.76 a second: the eleventh lands at 5.68 s.
  scenario.attacker.initial = [{ key: 'relentless', stacks: 8, remaining: 2.5 }]
  expect(run('AA').fight.total).toBeCloseTo(1100)
  const seen = speeds(subject)
  run('AA')
  expect(seen[0]).toBeCloseTo(1.76)
})

it('Jax spends the stacks of his ultimate on the next attack, and says what was not declared', () => {
  const { scenario, run } = jax()
  const passive = 'Attacks start with no Relentless Assault stacks'
  const ultimate = 'Attacks start with no Grandmaster-at-Arms stacks'
  expect(run('AA').combo.assumptions).toEqual(expect.arrayContaining([passive, ultimate]))
  scenario.attacker.initial = [{ key: 'lantern', stacks: 2, remaining: 1 }]
  const { combo } = run('AA')
  expect(combo.total).toBeCloseTo(175)
  expect(combo.assumptions).toContain(passive)
  expect(combo.assumptions).not.toContain(ultimate)
  scenario.combo = [{ key: 'AA', delay: 1.5 }]
  expect(run().combo.total).toBeCloseTo(100)
})

it('Jax refuses the bolt of Lethal Tempo while his stacks leave one by one', () => {
  const { scenario, run } = jax()
  scenario.attacker.initial = [{ key: 'relentless', stacks: 8, remaining: 2.5 }]
  scenario.attacker.runes = [{ id: 8008, stacks: 6 }]
  // The eight are gone 8 x 0.35 s after the 2.5 s.
  scenario.combo = [{ key: 'AA', delay: 3 }]
  expect(run().combo.reason).toBe('timing')
  scenario.combo = [{ key: 'AA', delay: 5.5 }]
  expect(run().combo.reason).toBeNull()
  scenario.combo = [{ key: 'AA', delay: 3 }]
  scenario.attacker.runes = []
  expect(run().combo.total).toBeCloseTo(100)
})

it('Vi breaks armor on the first attack against a target with two stacks', () => {
  const { scenario, run } = setup(254, [spell('ViW', { TotalDamageTooltip: calc(num(0.04)) }, {
    StacksBeforeEffect: 2, MarkerBuffDuration: 4, SharedBuffsDuration: 4, ShredAmount: 20, AttackSpeed: 30,
  })], {})
  const none = 'The target starts with no W stacks'
  expect(run('AA').combo.assumptions).toContain(none)
  scenario.targets[0]!.marks = [{ key: 'denting', stacks: 2, remaining: 1 }]
  // 4% of 3000.
  expect(run('AA').combo.total).toBeCloseTo(220)
  expect(run('AA').combo.assumptions).not.toContain(none)
  scenario.combo = [{ key: 'AA', delay: 1.5 }]
  expect(run().combo.total).toBeCloseTo(100)
})

it('Sett opens with the right punch when it is declared', () => {
  const { scenario, run } = setup(875, [spell('SettPassive', { RightPunchBonus: calc(num(66)) })], {})
  expect(run('AA').combo.total).toBeCloseTo(100)
  scenario.attacker.initial = [{ key: 'right', stacks: 1, remaining: 1 }]
  expect(run('AA').combo.total).toBeCloseTo(166)
  scenario.combo = [{ key: 'AA', delay: 1.5 }]
  expect(run().combo.total).toBeCloseTo(100)
})

it('Irelia loses the declared stacks after six seconds without a hit', () => {
  const subject = setup(39, [spell('IreliaPassive', { SingleStackAS: calc(num(10)) }, { BuffDuration: 6, MaxStacks: 4 })], {})
  const { scenario, run } = subject
  const seen = speeds(subject)
  scenario.attacker.conditions = { fervor: 2 }
  run('AA')
  expect(seen[0]).toBeCloseTo(1.2)
  scenario.attacker.conditions = { fervor: 4 }
  scenario.combo = [{ key: 'AA', delay: 7 }]
  expect(run().combo.total).toBeCloseTo(100)
})
