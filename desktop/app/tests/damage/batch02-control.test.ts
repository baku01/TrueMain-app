import { expect, it } from 'vitest'
import type { ComboStep } from '~/utils/damage'
import { createResolveBuild } from '~/utils/damage/build'
import { item, RUNE_TREE } from '../kit-fixtures'
import { trial } from './batch-cases'
import { calc, linear, num, setup, spell } from './motor-fixtures'

it('checks impairment before a hit and distinguishes a slow from a root', () => {
  const { data, scenario, run } = setup(99, [
    spell('LuxLightBinding', { TotalDamageTT: linear(80, 0.75) }, { RootDuration: 2 }),
    spell('LuxLightStrikeKugel', { TotalDamageTT: linear(65, 0.6) }, { SlowLingerDuration: 1 }),
    spell('LuxIlluminationPassive', { TotalDamage: calc(num(50)) }, { DebuffDuration: 6 }),
  ])
  // Synthetic Cheap Shot at level one: +10 on the next impaired contact.
  data.resolveBuild = ({ side }) => side === 'target' ? {} : {
    onCast: c => c.conditions.impaired ? { hits: [{ type: 'true', amount: 10, source: c.immobilized ? 'root' : 'slow' }] } : {},
  }
  scenario.combo = [{ key: 'Q' }, { key: 'AA', delay: 1 }, { key: 'AA', delay: 1 }]
  const result = run().combo
  expect(result.events[0]?.control).toEqual({ kind: 'root', start: 0, end: 2 })
  expect(result.events.filter(e => e.type === 'true').map(e => [e.source, e.time])).toEqual([['root', 1]])
  expect(run('E', 'AA').combo.events.at(-1)?.source).toBe('slow')
  scenario.attacker.conditions = { ccImmune: true }
  expect(run('Q', 'AA').combo.byType?.true).toBe(0)
})

it('Sejuani consumes four fresh Frost stacks and shatters once before stun expiry', () => {
  const { scenario, run } = trial(113, [
    spell('SejuaniE', { TotalDamage: linear(55, 0.7) }, { CCDuration: 1, MaxStacks: 4 }),
    spell('SejuaniPassive', { PercentHPDamage: calc(num(0.1)) }),
  ])
  scenario.targets[0]!.marks = [{ key: 'freeze', stacks: 4, remaining: 5 }]
  expect(run('E', 'AA', 'AA').combo.total).toBe(125 + 240 + 0.1 * 3000)
  scenario.combo = [{ key: 'E' }, { key: 'AA', delay: 1 }]
  expect(run().combo.total).toBe(125 + 120)
  scenario.combo[0]!.delay = 5
  expect(run().combo.reason).toBe('stacks')
})

const treads = { 3111: item(3111, { totalGold: 1250, tags: ['Boots'], description: '<stats>30% Tenacity</stats>' }) }

it('Sejuani refuses a shatter that target tenacity could have ended', () => {
  const { data, scenario, run } = setup(113, [
    spell('SejuaniE', { TotalDamage: linear(55, 0.7) }, { CCDuration: 1, MaxStacks: 4 }),
    spell('SejuaniPassive', { PercentHPDamage: calc(num(0.1)) }),
  ])
  data.resolveBuild = createResolveBuild(data.patch, treads, null, data.champions, 'en')
  const target = scenario.targets[0]!
  target.marks = [{ key: 'freeze', stacks: 4, remaining: 5 }]
  scenario.combo = [{ key: 'E' }, { key: 'AA', delay: 0.8 }]
  expect(run().combo.total).toBe(55 + 100 + 0.1 * 3000)
  target.items = [{ id: 3111 }]
  expect(run().combo).toMatchObject({ total: null, reason: expect.stringMatching(/tenacity/) })
  // Past the full second there is no stun left, shortened or not.
  scenario.combo[1]!.delay = 1
  expect(run().combo.total).toBe(55 + 100)
})

it('Ashe refuses a Frost bonus that target tenacity could have ended', () => {
  const { data, scenario, run } = setup(22, [
    spell('AshePassive', { DamageBonus: calc(num(1.2)) }, { SlowDuration: 2 }),
  ])
  data.resolveBuild = createResolveBuild(data.patch, treads, null, data.champions, 'en')
  scenario.attacker.ranks.Q = 0
  const target = scenario.targets[0]!
  scenario.combo = [{ key: 'AA' }, { key: 'AA', delay: 1.5 }]
  expect(run().combo.total).toBeCloseTo(100 + 120)
  target.items = [{ id: 3111 }]
  expect(run().combo).toMatchObject({ total: null, reason: expect.stringMatching(/tenacity/) })
  scenario.combo[1]!.delay = 2
  expect(run().combo.total).toBeCloseTo(200)
  // A preset already states the time really left.
  target.marks = [{ key: 'frost', stacks: 1, remaining: 1 }]
  scenario.combo = [{ key: 'AA', delay: 0.5 }]
  expect(run().combo.total).toBeCloseTo(120)
})

it('asserts no control after Exhaust only for a reviewed kit', () => {
  const after = (id: number, script: unknown) => {
    const { data, scenario, run } = setup(id, [script])
    data.resolveBuild = createResolveBuild(data.patch, {}, RUNE_TREE, data.champions, 'en')
    Object.assign(scenario.attacker, { spells: [3], runes: [{ id: 8126 }], ranks: { Q: 0, W: 0, E: 0, R: 0 } })
    scenario.combo = [{ key: 'D' }, { key: 'AA', delay: 4 }]
    return run().combo
  }
  expect(after(99, spell('LuxR', {})).total).toBe(100)
  // Ashe's own slow is not timed here, so Cheap Shot stays unknown.
  expect(after(22, spell('AshePassive', { DamageBonus: calc(num(1.2)) }, { SlowDuration: 2 })))
    .toMatchObject({ total: null, reason: 'passive' })
})

it('leaves impairment unknown after an untimed control, a slowing item or a preset mark', () => {
  const lux = [
    spell('LuxLightBinding', { TotalDamageTT: linear(80, 0.75) }, { RootDuration: 2 }),
    spell('LuxR', { TotalDamage: linear(300, 1.2) }),
    spell('LuxIlluminationPassive', { TotalDamage: calc(num(50)) }, { DebuffDuration: 6 }),
  ]
  const morgana = [
    spell('MorganaQ', { TotalDamage: linear(80, 0.9) }, { RootDuration: 2 }),
    spell('MorganaR', { TotalDamage: linear(150, 0.7) }),
  ]
  // Only the combo steps carry the mobility flag, not the isolated lines.
  const conditions = { mobility: true, tether: false }
  const steps: ComboStep[] = [{ key: 'Q', conditions }, { key: 'R', delay: 1, conditions }, { key: 'AA', delay: 1.5, conditions }]
  const seen = (id: number, spells: unknown[], change: (input: ReturnType<typeof setup>) => void = () => {}) => {
    const input = setup(id, spells)
    const states: unknown[] = []
    input.data.resolveBuild = ({ side }) => side === 'target' ? {} : {
      onCast: (c) => {
        if (c.conditions.mobility) states.push(c.conditions.impaired)
        return {}
      },
    }
    input.scenario.combo = steps
    change(input)
    expect(input.run().combo.reason).toBeNull()
    return states
  }
  expect(seen(99, lux)).toEqual([false, true, false])
  expect(seen(25, morgana)).toEqual([false, true, undefined])
  expect(seen(99, lux, ({ scenario }) => { scenario.attacker.items = [{ id: 3116 }] })).toEqual([false, true, undefined])
  expect(seen(99, lux, ({ scenario }) => {
    scenario.combo = [steps[0]!]
    scenario.targets[0]!.marks = [{ key: 'lux', stacks: 1, remaining: 6 }]
  })).toEqual([undefined])
})
