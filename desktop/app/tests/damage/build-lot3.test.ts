import { expect, it } from 'vitest'
import { createResolveBuild } from '~/utils/damage/build'
import { secondContact } from '~/utils/damage/build/item-attacks'
import { abilitySource, itemOnImpact } from '~/utils/damage/build/item-impact'
import type { BuildContext, DamageHit, Impact } from '~/utils/damage/types'
import { item, RUNE_TREE } from '../kit-fixtures'
import { calc, linear, num, setup, spell, stat } from './motor-fixtures'

const row = (id: number, stats: string) => item(id, { description: '<stats>' + stats + '</stats><passive>Effect</passive>' })
const items = {
  2520: row(2520, '18 Lethality'),
  3032: row(3032, '50 Attack Damage<br>45% Attack Speed'),
  3047: row(3047, '25 Armor'),
  3124: row(3124, '30 Attack Damage<br>30 Ability Power<br>25% Attack Speed'),
  4645: row(4645, '110 Ability Power'),
  6610: row(6610, '40 Attack Damage<br>400 Health<br>10 Ability Haste'),
  6655: row(6655, '100 Ability Power'),
}

function fixture(championId: number, scripts: unknown[], ids: number[]) {
  const input = setup(championId, scripts)
  const { scenario, data } = input
  scenario.attacker.items = ids.map(id => ({ id }))
  scenario.attacker.conditions = { melee: true }
  data.resolveBuild = createResolveBuild(data.patch, items, RUNE_TREE, data.champions, 'en')
  return input
}

const katarina = () => [spell('KatarinaPassive', { TotalDamage: calc(num(100)) }, { DaggerDuration: 4 })]

it('lets the dagger pickup set off Luden and Bastionbreaker', () => {
  // W then the dagger. Luden at 100 AP: 80, then five repeats of 16. Without it the pickup loses 160.
  expect(fixture(55, katarina(), [6655]).run('W', 'P').combo.total).toBeCloseTo(100 + 160)
  // 40 + 1.5 x 18 lethality, melee.
  expect(fixture(55, katarina(), [2520]).run('W', 'P').combo.total).toBeCloseTo(100 + 67)
})

it('refuses a repeated on-hit on champions whose kit counts contacts', () => {
  const attack: DamageHit = { type: 'physical', amount: 100, attack: true, onHit: true }
  const blade: DamageHit = { type: 'magic', amount: 50, source: '2510' }
  for (const championId of [4, 11, 23, 24, 131, 234, 245, 254, 887, 893]) {
    const owner = { championId, build: { items: [], runes: [] } } as unknown as BuildContext
    expect(() => secondContact(owner, [attack], [blade]), String(championId)).toThrow()
  }
  // Stacked Deck is listed among what the Phantom Hit advances: the third attack
  // at full stacks would move the fourth-attack bonus forward.
  const twisted = fixture(4, [spell('CardmasterStack', { BonusDamage: linear(65, 0.4, 0, 0.2) }, { AttackSpeedBonus: 15 })], [3124])
  twisted.scenario.attacker.items = [{ id: 3124, stacks: 4 }]
  expect(twisted.run('AA', 'AA').combo.total).not.toBeNull()
  expect(twisted.run('AA', 'AA', 'AA').combo.reason).toBe('effect')
})

it('counts the Q of an on-attack champion toward the Phantom Hit', () => {
  const yasuo = fixture(157, [
    spell('YasuoPassive', {}, { YasuoCritToAD: 0.5, CritChanceMultiplier: 1, CritDamageMod: 0.95 }),
    spell('YasuoQ1Wrapper', { TotalDamage: calc(num(20), stat(1, 2)) }),
  ], [3124])
  yasuo.scenario.attacker.items = [{ id: 3124, stacks: 4 }]
  // Two thrusts and an attack are three swings: the third repeats the 30 magic on-hit.
  expect(yasuo.run('Q', 'Q', 'AA').combo.byType?.magic).toBeCloseTo(4 * 30)
})

const garenQ = () => [spell('GarenQ', { TotalDamage: calc(num(30), stat(1.5, 2)) })]
const card = () => [
  spell('PickACard', { GoldDamage: calc(num(88.94)) }),
  spell('CardmasterStack', { BonusDamage: calc(num(65)) }, { AttackSpeedBonus: 15 }),
]

it('counts an empowered attack of another step for the Phantom Hit', () => {
  // Garen at level 11, 108.4875 base AD and 30 from the item: Decisive Strike is the third swing.
  const garen = fixture(86, garenQ(), [3124])
  Object.assign(garen.stats, { attackdamage: 69, attackdamageperlevel: 4.5 })
  garen.scenario.attacker.items = [{ id: 3124, stacks: 4 }]
  expect(garen.run('AA', 'AA', 'Q').combo.total).toBeCloseTo(634.706, 2)
})

it('counts Frenzied Maul as a swing and refuses the repeat on Volibear', () => {
  const volibear = fixture(106, [
    spell('VolibearP', { AttackSpeedCalc: calc(num(0.05)) }, { BuffDuration: 6 }),
    spell('VolibearW', { TotalDamage: calc(num(5), stat(1.1, 2)) },
      { MarkDuration: 8, W2DamageMultiplier: 1.5, W2BonusADDamageMultiplier: 0.0025 }),
  ], [3124])
  volibear.scenario.attacker.items = [{ id: 3124, stacks: 4 }]
  expect(volibear.run('W', 'AA').combo.total).not.toBeNull()
  // The third swing would repeat the hit, which also feeds The Relentless Storm.
  expect(volibear.run('W', 'AA', 'AA').combo.reason).toBe('effect')
})

it('refuses on-attack items where nothing says how the attack counts', () => {
  const garen = fixture(86, garenQ(), [3032])
  garen.scenario.attacker.items = [{ id: 3032, stacks: 0 }]
  expect(garen.run('Q', 'AA').combo.reason).toBe('effect')
  expect(fixture(4, card(), [3124]).run('W', 'AA').combo.reason).toBe('effect')
})

it('leaves the card of Twisted Fate whole against Plated Steelcaps', () => {
  const twisted = fixture(4, card(), [])
  twisted.scenario.targets[0]!.items = [{ id: 3047 }]
  expect(twisted.run('W').combo.total).toBeCloseTo(88.94)
})

it('refuses Sundered Sky on Yasuo and Yone', () => {
  const passive = (name: string) => [spell(`${name}Passive`, {}, {
    [`${name}CritToAD`]: 0.5, CritChanceMultiplier: 1, CritDamageMod: 0.95, MagicDamageSplit: 0.5,
  })]
  expect(fixture(157, passive('Yasuo'), [6610]).run('AA').combo.reason).toBe('effect')
  expect(fixture(777, passive('Yone'), [6610]).run('AA').combo.reason).toBe('effect')
})

it('refuses Shadowflame on Yasuo and Yone only when it would strike', () => {
  const stats = { health: 3000, critDamage: 2 }
  const owner = (championId: number) => ({
    side: 'attacker', championId, base: stats, build: { items: [{ id: 4645 }], runes: [] },
  }) as unknown as BuildContext
  const impact = (healthBefore: number) => ({
    time: 0, type: 'magic', source: 'W', key: 'W', counters: {}, conditions: {},
    attacker: stats, target: stats, healthBefore,
  }) as unknown as Impact
  // Below 40% of 3000. A champion of the sheet gets 20% more.
  expect(itemOnImpact(owner(103), impact(1000)).multiplier).toBeCloseTo(1.2)
  for (const championId of [157, 777]) {
    expect(itemOnImpact(owner(championId), impact(2000)).multiplier).toBe(1)
    expect(() => itemOnImpact(owner(championId), impact(1000))).toThrow()
  }
})

it('lets a stated tag decide what counts as ability and basic damage', () => {
  const impact = (key: string, tag?: string, attack = false) =>
    ({ key, tag, attack, origin: 'cast', source: 'P', type: 'magic', time: 0, counters: {}, conditions: {} }) as unknown as Impact
  expect(abilitySource(impact('AA', 'ability'))).toBe(true)
  expect(abilitySource(impact('AA', 'both'))).toBe(true)
  expect(abilitySource(impact('Q', 'proc'))).toBe(false)
  expect(abilitySource(impact('Q', 'basic'))).toBe(false)
  // Plated Steelcaps also cut the basic half that does not make contact.
  const boots = { side: 'target', build: { items: [{ id: 3047 }], runes: [] } } as unknown as BuildContext
  expect(itemOnImpact(boots, impact('AA', 'basic')).multiplier).toBeCloseTo(0.9)
  expect(itemOnImpact(boots, impact('Q', 'both')).multiplier).toBeCloseTo(0.9)
  expect(itemOnImpact(boots, impact('AA', 'ability')).multiplier).toBe(1)
})

it('counts Empower spent by an attack as ability damage', () => {
  const jax = fixture(24, [
    spell('JaxPassive', { AttackSpeedPerStack: calc(num(0.05)) }, { BuffDuration: 2.5, MaxStacks: 8 }),
    spell('JaxW', { TotalDamage: calc(num(50), stat(0.6)) }),
    spell('JaxR', { OnHitDamage: calc(num(75)) }, { PassiveFallOffTime: 2.5 }),
  ], [2520])
  // Attack 100, Empower 50, Bastionbreaker 67 set off by the latter.
  expect(jax.run('W', 'AA').combo.total).toBeCloseTo(100 + 50 + 67)
  // A plain attack is no ability damage.
  expect(jax.run('AA').combo.total).toBeCloseTo(100)
})
