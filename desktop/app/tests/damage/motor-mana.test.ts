import { expect, it } from 'vitest'
import { champion, setup } from './motor-fixtures'

it('separates level, item and available mana, including explicit zero', () => {
  const { scenario, data, stats, run } = setup(99)
  Object.assign(stats, { mp: 440, mpperlevel: 23.5 })
  scenario.attacker.items = [{ id: 1027 }]
  data.resolveBuild = ({ side }) => side === 'attacker' ? { bonusMana: 300 } : {}
  scenario.attacker.level = 18
  // 440 + 17*23.5 = 839.5
  expect(run().mana).toEqual({ base: 839.5, bonus: 300, maximum: 1139.5, available: 1139.5 })
  scenario.attacker.mana = 0
  expect(run().mana?.available).toBe(0)
  scenario.attacker.mana = 1140
  expect(run().combo.reason).toBe('mana')
})

it('rejects an energy bar instead of treating it as mana', () => {
  const { scenario, data, stats, run } = setup(99)
  Object.assign(stats, { mp: 200, mpperlevel: 0 })
  data.champions[99] = champion(stats, [], { primaryAbilityResource: { 'arType': 1, '{726ee5cd}': { baseValue: 200 } } })
  expect(run().mana).toBeUndefined()
  expect(run().combo.total).toBe(100)
  scenario.attacker.mana = 200
  expect(run().combo.reason).toBe('stats')
})
