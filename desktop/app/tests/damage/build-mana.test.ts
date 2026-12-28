import { expect, it } from 'vitest'
import { createResolveBuild } from '~/utils/damage/build'
import { item, RUNE_TREE } from '../kit-fixtures'
import { calc, num, setup, spell, stat } from './motor-fixtures'

function ryzeBuild() {
  const mana = { __type: 'AbilityResourceByCoefficientCalculationPart', mStatFormula: 2, mCoefficient: 0.02 }
  const input = setup(13, [
    spell('RyzeQWrapper', { QDamageCalc: calc(num(75), stat(0.6), mana) }),
    spell('RyzePassive', { PassiveManaCalcTooltip: calc(stat(0.1)) }),
  ])
  const { data, scenario, stats } = input
  Object.assign(stats, { mp: 300, mpperlevel: 0 })
  scenario.attacker.level = 1
  scenario.attacker.ranks = { Q: 1, W: 0, E: 0, R: 0 }
  const items = {
    1036: item(1036, { description: '<stats>10 Attack Damage</stats>' }),
    3070: item(3070, { description: '<stats>240 Mana</stats><passive>Manaflow</passive>' }),
    3802: item(3802, { description: '<stats>40 Ability Power<br>300 Mana<br>10 Ability Haste</stats>' }),
  }
  data.resolveBuild = createResolveBuild(data.patch, items, RUNE_TREE, data.champions, 'en')
  return input
}

it('passes flat bonus mana to Ryze before his passive, including an explicit zero', () => {
  const { scenario, run } = ryzeBuild()
  scenario.attacker.items = [{ id: 1036 }]
  expect(run('Q').combo.total).toBe(75)
  scenario.attacker.items = [{ id: 3802 }]
  scenario.attacker.runes = [{ id: 8226, stacks: 10 }]
  // 300 from Lost Chapter + 250 from Manaflow, then 4% of (300 + 550).
  // Only bonus mana contributes to the ratio. Q = 75 + 24 + 11.68.
  expect(run('Q').combo.total).toBeCloseTo(75 + 0.6 * 40 + 0.02 * (550 + 850 * 0.04))
})

it('rejects stale mana on later casts until both sources are capped', () => {
  const { scenario, run } = ryzeBuild()
  scenario.attacker.items = [{ id: 3070, stacks: 354 }]
  expect(run('Q').combo.total).toBeCloseTo(75 + 0.02 * (240 + 354))
  expect(run('Q', 'Q').combo.reason).toContain('Mana')
  scenario.attacker.items = [{ id: 3070, stacks: 360 }]
  scenario.attacker.runes = [{ id: 8226, stacks: 9 }]
  expect(run('Q').combo.total).toBeCloseTo(75 + 0.02 * (600 + 225))
  expect(run('Q', 'Q').combo.reason).toContain('Mana')
  scenario.attacker.runes = [{ id: 8226, stacks: 10 }]
  expect(run('Q', 'Q').combo.total).toBe(2 * (75 + 0.02 * 850))
  scenario.attacker.runes = [{ id: 8226 }]
  expect(run('Q').combo.reason).toBe('stacks')
})
