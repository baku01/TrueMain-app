import { expect, it } from 'vitest'
import { createResolveBuild } from '~/utils/damage/build'
import { item, RUNE_TREE } from '../kit-fixtures'
import { example } from './form-cases'

const row = (id: number, stats = '') => item(id, { description: `<stats>${stats}</stats><passive>Effect</passive>` })
const shop = {
  1043: row(1043, '15% Attack Speed'),
  3057: row(3057),
  3124: row(3124, '30 Attack Damage<br>30 Ability Power<br>25% Attack Speed'),
  3153: row(3153, '40 Attack Damage<br>25% Attack Speed<br>10% Life Steal'),
}

function equipped(id: 60 | 76 | 126 | 150, form: string, ...ids: number[]) {
  const made = example(id, form)
  const { data, scenario } = made
  data.resolveBuild = createResolveBuild(data.patch, shop, RUNE_TREE, data.champions, 'en')
  scenario.attacker.items = ids.map(id => id === 3124 ? { id, stacks: 4 } : { id })
  return made
}

it('converts only Spellblade on Takedown, including after switching from human', () => {
  const { run } = equipped(76, 'human', 3057, 1043)
  const { combo } = run('E', 'R', 'Q', 'AA')
  expect(combo.reason).toBeNull()
  expect(combo.events.filter(h => h.source === '3057')).toMatchObject([{ step: 2, type: 'magic', raw: 80 }])
  expect(combo.events.filter(h => h.source === '1043').map(h => h.type)).toEqual(['physical', 'physical'])
  expect(run('E', 'AA').combo.events.find(h => h.source === '3057')?.type).toBe('physical')
})

it('counts only the cougar Q toward Phantom Hit', () => {
  const { run, scenario } = equipped(76, 'human', 3124)
  scenario.attacker.conditions = { form: 'human', distance: 'min' }
  const procs = run('Q', 'AA', 'R', 'Q', 'AA').combo.events.filter(h => h.source === '3124')
  expect(procs.map(h => h.step)).toEqual([1, 3, 4, 4])
})

it('applies on-hit damage only to Spider Q and uses the melee rate on the remaining health', () => {
  const { combo } = equipped(60, 'human', 3153).run('Q', 'R', 'Q')
  expect(combo.reason).toBeNull()
  const blades = combo.events.filter(h => h.source === '3153')
  expect(blades.map(h => h.step)).toEqual([2])
  expect(blades[0]!.raw).toBeCloseTo(0.09 * (3000 - combo.events[0]!.damage))
})

it('charges Spellblade once and applies on-hit damage to each of the three cannon attacks', () => {
  const { combo } = equipped(126, 'cannon', 3057, 1043).run('W', 'AA', 'AA', 'AA')
  expect(combo.reason).toBeNull()
  expect(combo.events.filter(h => h.source === '3057').map(h => h.step)).toEqual([1])
  expect(combo.events.filter(h => h.source === '1043').map(h => h.step)).toEqual([1, 2, 3])
})

it('uses Mega base attack damage for Sheen on an attack after transforming', () => {
  const { scenario, run } = equipped(150, 'mini', 3057)
  scenario.combo = [{ key: 'Q', conditions: { form: 'mega' } }, { key: 'AA' }]
  expect(run().combo.events.find(h => h.source === '3057')?.raw).toBeCloseTo(80 + 27.9375)
})
