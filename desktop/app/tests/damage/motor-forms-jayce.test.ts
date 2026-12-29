import { expect, it } from 'vitest'
import { createResolveBuild } from '~/utils/damage/build'
import { item, RUNE_TREE } from '../kit-fixtures'
import { example } from './form-cases'

it.each([[6, 60, 0.25], [11, 95, 0.3]])('spends each stance bonus on one attack at level %i', (level, bonus, shred) => {
  const { scenario, run } = example(126, 'cannon', level)
  expect(run('R', 'AA', 'AA').combo.total).toBeCloseTo(200 + bonus + 0.3 * 20)
  scenario.attacker.conditions = { form: 'hammer' }
  Object.assign(scenario.targets[0]!, { armor: 100, magicResist: 100 })
  // The first attack still meets 100 armor. The next attack and hammer bonus see reduced defenses.
  const reduced = 1 / (2 - shred)
  expect(run('R', 'AA', 'AA', 'R', 'AA').combo.total).toBeCloseTo(50 + (200 + bonus + 6) * reduced)
})

it('waits for the leap and separates the buttons and the gate of the other stance', () => {
  const { scenario, run } = example(126, 'hammer')
  const { combo } = run('Q', 'E', 'R', 'E', 'Q')
  expect(combo.total).toBeCloseTo(87 + 20 + 240 + 106 * 1.4)
  expect(combo.events.filter(e => e.key === 'Q').map(e => e.time)).toEqual([0.5, 0.9])
  scenario.combo = [{ key: 'Q' }, { key: 'R', delay: 0.1 }]
  expect(run().combo.reason).toBe('timing')
  scenario.combo = [{ key: 'R' }, { key: 'E' }, { key: 'Q', conditions: { gate: false } }]
  expect(run().combo.total).toBeCloseTo(106)
})

it('retains the hammer build and effects for all four pulses after switching', () => {
  const { data, run } = example(126, 'hammer')
  const pulses: unknown[] = []
  data.resolveBuild = ({ side, build }) => side === 'target' ? {} : {
    bonus: { abilityPower: build.conditions?.melee ? 80 : 0 },
    afterImpact: ({ key, conditions, attacker, counters }) => {
      if (key === 'W' && counters.form === 1) pulses.push([build.conditions?.form, conditions.melee, attacker.abilityPower])
      return undefined
    },
  }
  const { combo } = run('W', 'R', 'Q')
  expect(combo.total).toBeCloseTo(140 + 80 + 80)
  expect(pulses).toEqual(Array.from({ length: 4 }, () => ['hammer', true, 80]))
})

it('uses three charged attacks and admits rank six only with a fixed rank-one R', () => {
  const { scenario, run } = example(126, 'cannon')
  expect(run('W', 'AA', 'AA', 'AA', 'AA').combo.total).toBeCloseTo(3 * 70 + 100)
  expect(run('W', 'R', 'AA').combo.reason).toBe('form')
  scenario.attacker.ranks.Q = 6
  expect(run('Q').combo.total).toBeCloseTo(285 + 26)
  scenario.attacker.ranks.R = 2
  expect(run('Q').combo.reason).toBe('rank')
})

it('resolves the isolated cannon W as three timed attacks with fresh health and one Sheen proc', () => {
  const { scenario, data, run } = example(126, 'cannon')
  const shop = {
    3057: item(3057, { description: '<stats></stats><passive>Effect</passive>' }),
    3153: item(3153, { description: '<stats>40 Attack Damage<br>25% Attack Speed<br>10% Life Steal</stats><passive>Effect</passive>' }),
  }
  data.resolveBuild = createResolveBuild(data.patch, shop, RUNE_TREE, data.champions, 'en')
  scenario.attacker.items = [{ id: 3057 }, { id: 3153 }]
  const { line, combo } = run('W', 'AA', 'AA', 'AA')
  const w = line('W')
  expect(w.reason).toBeNull()
  expect(w.events.filter(h => h.source === '3057').map(h => h.step)).toEqual([1])
  const blades = w.events.filter(h => h.source === '3153')
  expect(blades.map(h => h.step)).toEqual([1, 2, 3])
  // Each shot deals 70% of 120 AD. The first also spends Sheen for 80 base AD.
  let health = 3000
  for (const [i, hit] of blades.entries()) {
    expect(hit.time).toBeCloseTo(i / 3)
    expect(hit.raw).toBeCloseTo(health * 0.06)
    health -= 84 + health * 0.06 + (i === 0 ? 80 : 0)
  }
  expect(w.total).toBeCloseTo(3000 - health)
  expect(combo.total).toBeCloseTo(3000 - health)
  expect(run('W').combo.total).toBe(0)
})
