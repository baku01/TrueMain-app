import { expect, it } from 'vitest'
import { example } from './form-cases'

it.each([[6, 15.875, 269.85], [11, 27.9375, 477.325]])('applies Mega stats before equipping items at level %i', (level, ad, hp) => {
  const { data, run } = example(150, 'mega', level)
  const bases: number[] = []
  data.resolveBuild = ({ side, base }) => {
    if (side === 'target') return {}
    bases.push(base.attackDamage)
    return { bonus: { attackDamage: 0.5 * base.attackDamage } }
  }
  const { line } = run()
  expect(bases).toEqual([80, expect.closeTo(80 + ad)])
  expect(line('AA').total).toBeCloseTo(1.5 * (80 + ad))
  expect(line('E').total).toBeCloseTo(80 + 0.06 * (1000 + hp))
  expect(line('R').total).toBeCloseTo(200 + 0.25 * (80 + ad))
})

it('spends Hyper once, even when the passive and Mini R are written as steps', () => {
  const { scenario, data, run } = example(150, 'mini')
  scenario.targets[0]!.marks = [{ key: 'hyper', stacks: 2, remaining: 3.5 }]
  const casts = new Set<string>()
  data.resolveBuild = ({ side }) => side === 'target' ? {} : {
    bonus: { attackDamage: 20 },
    onCast: ({ key }) => {
      casts.add(key)
      return {}
    },
  }
  const { combo, line } = run('W', 'R', 'AA', 'AA')
  expect(combo.total).toBeCloseTo(200 + 0.06 * 3000)
  expect(combo.events.filter(event => event.source === 'W' && event.damage > 0)).toHaveLength(1)
  expect(combo.assumptions.some(note => note.includes('Mega'))).toBe(true)
  expect(casts.has('R')).toBe(false)
  expect(line('R')).toMatchObject({ reason: null, total: 0 })
  scenario.attacker.ranks.R = 0
  expect(run('R').combo.total).toBe(0)
})

it('changes on a declared Mega Q, W or R, never on E or back to Mini', () => {
  const { scenario, run } = example(150, 'mini')
  const mega = { form: 'mega' }
  scenario.combo = [{ key: 'Q' }, { key: 'Q', conditions: mega }]
  expect(run().combo.total).toBeCloseTo(5 + 135 + 45 + 1.5 * 127.9375)
  scenario.combo = [{ key: 'W', conditions: mega }, { key: 'AA', conditions: { form: 'mini' } }]
  expect(run().combo.reason).toBe('form')
  scenario.combo = [{ key: 'E', conditions: mega }]
  expect(run().combo.reason).toBe('form')
  scenario.combo = [{ key: 'R', conditions: { ...mega, wall: true } }]
  expect(run().combo.total).toBeCloseTo((200 + 80 + 10) * 1.5)
  expect(run('E').combo.total).toBe(0)
  expect(run().line('E').total).toBeCloseTo(50 + 60)
})

it('limits a fixed Mega window to fifteen seconds', () => {
  const { scenario, run } = example(150, 'mega')
  scenario.duration = 15
  expect(run().fight.total).toBeCloseTo(15 * 127.9375)
  scenario.duration = 15.1
  expect(run().fight.reason).toBe('form')
  expect(run().rotation?.reason).toBe('form')
})
