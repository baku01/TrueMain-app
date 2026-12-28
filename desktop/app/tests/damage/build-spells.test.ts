import { describe, expect, it } from 'vitest'
import { createResolveBuild, itemTenacity } from '~/utils/damage/build'
import { RUNE_TREE } from '../kit-fixtures'
import { setup, spell } from './motor-fixtures'

const d = { key: 'D' as const }
const aa = { key: 'AA' as const }

describe('summoner spells that a champion reacts to', () => {
  it('refuses Zoe spell casts once W can add its bolts', () => {
    const { scenario, data, run } = setup(142)
    data.resolveBuild = createResolveBuild(data.patch, {}, null, data.champions, 'en')
    scenario.attacker.spells = [14]
    scenario.combo = [d]
    expect(run().combo.total).toBeNull()
    expect(run().combo.reason).toMatch(/bolts/)
    scenario.attacker.ranks = { Q: 1, W: 0, E: 1, R: 1 }
    // Ignite at level 11: five ticks of 30 + 6 * 5.
    expect(run().combo.total).toBe(300)
  })

  it('refuses the Janna passive after Ghost adds movement speed', () => {
    const { scenario, stats, data, run } = setup(40, [spell('TailwindSelf', {}, { MSBonusMagicDamage: 0.3 })])
    Object.assign(stats, { movespeed: 315 })
    data.resolveBuild = createResolveBuild(data.patch, {}, null, data.champions, 'en')
    scenario.attacker = { ...scenario.attacker, ranks: { Q: 1, W: 0, E: 1, R: 1 }, spells: [6] }
    scenario.combo = [aa]
    expect(run().combo.total).toBe(100) // no bonus movement speed
    scenario.combo = [d, aa]
    expect(run().combo.total).toBeNull()
    expect(run().combo.reason).toMatch(/Ghost or Heal/)
  })
})

describe('upgraded Smite', () => {
  it('slows the champion for two seconds after its own hit', () => {
    const { scenario, data, run } = setup(25)
    data.resolveBuild = createResolveBuild(data.patch, {}, RUNE_TREE, data.champions, 'en')
    scenario.attacker = {
      ...scenario.attacker, spells: [11], runes: [{ id: 8126 }],
      conditions: { smite: 'primal', impaired: false },
    }
    // Cheap Shot at level 11: 10 + 35 * 10 / 17.
    scenario.combo = [d, { key: 'AA', delay: 1 }]
    expect(run().combo.total).toBeCloseTo(40 + 100 + 10 + 35 * 10 / 17)
    scenario.combo = [d, { key: 'AA', delay: 2 }]
    expect(run().combo.total).toBe(140)
  })
})

describe('item tenacity', () => {
  it('stacks the reviewed item sources multiplicatively', () => {
    expect(itemTenacity([])).toBe(0)
    expect(itemTenacity([{ id: 3111 }])).toBeCloseTo(0.3)
    // 1 - 0.7 * 0.8
    expect(itemTenacity([{ id: 3111 }, { id: 3091 }, { id: 1036 }])).toBeCloseTo(0.44)
  })
})
