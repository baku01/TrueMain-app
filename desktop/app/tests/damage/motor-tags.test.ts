import { describe, expect, it } from 'vitest'
import type { ActionKey, Conditions, DamageTag } from '~/utils/damage/types'
import { createResolveBuild } from '~/utils/damage/build'
import { prepare } from '~/utils/damage/prepare'
import { simulate } from '~/utils/damage/timeline'
import { item, RUNE_TREE } from '../kit-fixtures'
import { calc, named, num, setup, spell } from './motor-fixtures'

// How the pages of the 16.24 wiki tag what each button deals. Items and runes read it.

const flat = (value: number) => calc(num(value))

/** Source and tag of every impact of the combo, in order. */
function tags(id: number, spells: unknown[], keys: ActionKey[], conditions: Conditions = {}) {
  const { data, scenario } = setup(id, spells)
  const seen: [string, DamageTag | undefined][] = []
  data.resolveBuild = ({ side }) => side === 'attacker'
    ? { onImpact: ({ source, tag }) => { seen.push([source, tag]); return undefined } }
    : {}
  scenario.attacker.conditions = conditions
  const line = simulate(prepare(scenario, scenario.targets[0]!, data), 'combo', keys.map(key => ({ key })))
  expect(line.reason).toBeNull()
  return seen
}

function dressed(id: number, spells: unknown[], itemId: number, stats: string, owner: 'attacker' | 'target') {
  const input = setup(id, spells)
  const shop = { [itemId]: item(itemId, { description: `<stats>${stats}</stats><passive>Effect</passive>` }) }
  input.data.resolveBuild = createResolveBuild(input.data.patch, shop, RUNE_TREE, input.data.champions, 'en')
  if (owner === 'attacker') input.scenario.attacker.items = [{ id: itemId }]
  else input.scenario.targets[0]!.items = [{ id: itemId }]
  input.scenario.attacker.conditions = { melee: true }
  return input
}

describe('empowered attacks that are also ability damage', () => {
  it.each([
    [75, 'NasusQ', 'TotalDamage', { nasusStacks: 0 }],
    [86, 'GarenQ', 'TotalDamage', {}],
    [81, 'EzrealQ', 'Damage', {}],
  ] as const)('tags Q of %d as both', (id, script, name, conditions) => {
    expect(tags(id, [spell(script, { [name]: flat(10) }, { CDRefund: 1.5 })], ['Q'], conditions)).toEqual([['Q', 'both']])
  })

  it('sets off Luden with Siphoning Strike', () => {
    const { scenario, run } = dressed(75, [spell('NasusQ', { TotalDamage: flat(130) })], 6655, '100 Ability Power', 'attacker')
    scenario.attacker.conditions = { melee: true, nasusStacks: 0 }
    // Luden at 100 AP: 80, then five repeats of 16.
    expect(run('Q').combo.total).toBeCloseTo(130 + 160)
  })

  it('reduces Mystic Shot with Plated Steelcaps', () => {
    const { run } = dressed(81, [spell('EzrealQ', { Damage: flat(200) }, { CDRefund: 1.5 })], 3047, '25 Armor', 'target')
    // 25 armor, then 10% less basic damage.
    expect(run('Q').combo.total).toBeCloseTo(200 / 1.25 * 0.9)
  })
})

describe('what rides on an attack', () => {
  it('tells ability damage from passive damage', () => {
    const essence = [spell('EzrealW', { Damage: flat(80) }, { DetonationTimeout: 4 })]
    expect(tags(81, essence, ['W', 'AA'])).toEqual([['AA', undefined], ['W', 'ability']])
    const light = [spell('LuxIlluminationPassive', { TotalDamage: flat(30) }, { DebuffDuration: 6 }),
      spell('LuxLightBinding', { TotalDamageTT: flat(80) })]
    expect(tags(99, light, ['Q', 'AA'])).toEqual([['Q', undefined], ['AA', undefined], ['P', 'proc']])
  })

  it('keeps the card of Twisted Fate out of basic damage and Stacked Deck out of ability damage', () => {
    const deck = [spell('PickACard', { GoldDamage: flat(100) }),
      spell('CardmasterStack', { BonusDamage: flat(65) }, { AttackSpeedBonus: 15 })]
    expect(tags(4, deck, ['W'], { deckStacks: 3 })).toEqual([['W', 'ability'], ['E', 'proc']])
  })

  it('splits Thunderclap into the hit and the cone', () => {
    const clap = [spell('Obduracy', { TotalBonusDamage: flat(30), ThunderclapSplash: flat(15) }, {
      ThunderclapBuffDuration: 5, BonusArmorPassive: 0.1, BonusArmorPassiveMultiplier: 3,
    })]
    expect(tags(54, clap, ['W', 'AA'], { graniteShield: false })).toEqual([
      ['W', undefined], ['W', 'basic'], ['W', 'proc'], ['AA', undefined], ['W', 'proc'],
    ])
  })
})

it('counts the poison of Teemo as passive damage', () => {
  const poison = [spell('TeemoE', { ImpactCalculatedDamage: flat(9), TickCalculatedDamage: calc(named('Tick')) }, {
    Tick: 6, PoisonDuration: 4, TickFrequency: 1,
  })]
  expect(new Set(tags(17, poison, ['AA']).map(([, tag]) => tag))).toEqual(new Set([undefined, 'proc']))
})
