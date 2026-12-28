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

  it('counts the bites of Volibear as both and his claws as passive damage', () => {
    const bear = [
      spell('VolibearP', { ChainLightningDamage: flat(34), AttackSpeedCalc: flat(0.05) }, { BuffDuration: 6 }),
      spell('VolibearQ', {}, { BaseDamage: 10, BonusADRatio: 1.6 }),
      spell('VolibearW', { TotalDamage: flat(200) }, { MarkDuration: 8 }),
    ]
    expect(tags(106, bear, ['Q', 'W', 'AA'], { stacks: 3 })).toEqual([
      ['Q', 'both'], ['Q', 'both'], ['W', 'both'], ['P', 'proc'], ['AA', undefined], ['P', 'proc'],
    ])
    const { run } = dressed(106, bear, 3047, '25 Armor', 'target')
    expect(run('W').combo.total).toBeCloseTo(200 / 1.25 * 0.9)
  })

  it('tells the burn of Darkness Rise from the bonus on the attacks of Mordekaiser', () => {
    const rise = [spell('MordekaiserPassive', {
      AuraDamagePerStack: flat(35), PercentHealthForAura: flat(1), BonusAPAuto: flat(40),
    }, { CombatTrackingDuration: 4, MaximumStacks: 3 }), spell('MordekaiserE', {}, { MagicPen: 0.05 })]
    expect(tags(82, rise, ['AA'], { stacks: 2 })).toEqual([
      ['AA', undefined], ['P', 'proc'], ...Array.from({ length: 32 }, () => ['P', 'ability']),
    ])
    const { run } = dressed(82, rise, 6653, '100 Ability Power', 'attacker')
    // Woken by an attack, the burn still feeds Liandry's: from 0.125 s to three seconds after the last tick.
    const torment = run('AA', 'AA', 'AA').combo.events.filter(event => event.source === '6653')
    expect(torment).toHaveLength(13)
    expect(torment[0]!.damage).toBeCloseTo(30)
  })

  it('tags Brittle as passive damage', () => {
    const breath = [spell('OrnnW', { BrittlePercentMaxHPCalc: flat(0.1) }, {
      NumberOfTicks: 1, BreathDuration: 0, BrittleDuration: 3, MinimumDamagePerTick: 10, PercentHPPerTick: 0.02,
    }), spell('OrnnP', {}, { BaseStatAmp: 0.1 })]
    expect(tags(516, breath, ['W', 'AA'])).toEqual([['W', undefined], ['AA', undefined], ['W', 'proc']])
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
