import { expect, it } from 'vitest'
import { createResolveBuild } from '~/utils/damage/build'
import { item, RUNE_TREE } from '../kit-fixtures'
import { example, real } from './form-cases'

it.each([
  [60, 'human', 'spider'], [76, 'human', 'cougar'], [126, 'cannon', 'hammer'], [150, 'mini', 'mega'],
] as const)('validates form and range on each independent line for %i', (id, ranged, melee) => {
  const { scenario, run } = example(id, ranged)
  const before = structuredClone(scenario)
  expect(run('AA').combo.total).toBe(100)
  expect(scenario).toEqual(before)
  scenario.combo = [{ key: 'AA', conditions: { form: melee } }]
  expect(run().combo.reason).toBe('form')
  scenario.attacker.conditions = { form: ranged, melee: true }
  expect(run('AA').combo.reason).toBe('form')
  delete scenario.attacker.conditions
  expect(run('AA').combo.reason).toBe('form')
})

it.each([
  [60, 'spider'], [76, 'cougar'], [126, 'hammer'],
] as const)('changes range without triggering a cast on the R of %i', (id, form) => {
  const { scenario, data, run } = example(id, form)
  scenario.combo = [{ key: 'AA' }, { key: 'R' }, { key: 'AA' }]
  const before = structuredClone(scenario)
  const ranges: unknown[] = []
  data.resolveBuild = ({ side, build }) => side === 'target' ? {} : {
    onCast: ({ key, step, conditions }) => {
      if (key === 'R') return { reason: 'effect' }
      if (step === 2) ranges.push([conditions.melee, build.conditions?.melee])
      return {}
    },
  }
  expect(run().combo.reason).toBeNull()
  expect(ranges).toContainEqual([false, false])
  expect(scenario).toEqual(before)
})

it.each([[60, 'human'], [76, 'human'], [126, 'cannon']] as const)('neither primes nor spends Sheen on a toggle by %i', (id, form) => {
  const { scenario, data, run } = example(id, form)
  const shop = { 3057: item(3057, { description: '<stats></stats><passive>Fixture</passive>' }) }
  data.resolveBuild = createResolveBuild(data.patch, shop, RUNE_TREE, data.champions, 'en')
  scenario.attacker.items = [{ id: 3057 }]
  const fresh = run('R', 'AA').combo
  expect(fresh.reason).toBeNull()
  expect(fresh.events.some(hit => hit.source === '3057')).toBe(false)
  scenario.attacker.items = [{ id: 3057, active: true }]
  const held = run('R', 'AA', 'AA').combo
  expect(held.events.filter(hit => hit.source === '3057').map(hit => hit.step)).toEqual([1])
})

it.each([
  [60, 'human'], [60, 'spider'], [76, 'human'], [76, 'cougar'],
  [126, 'hammer'], [126, 'cannon'], [150, 'mini'], [150, 'mega'],
] as const)('keeps the initial form in a rotation of %i in %s', (id, form) => {
  const { scenario, run } = real(id, form)
  scenario.rotation = { priority: [{ key: 'AA' }] }
  const { rotation } = run()
  expect(rotation?.total).toBeGreaterThan(0)
  expect(rotation?.assumptions.some(note => note.includes('form'))).toBe(true)
  if (id !== 150 || form === 'mini') expect(rotation?.rows.find(row => row.key === 'R')?.reason).toBe('idle')
})
