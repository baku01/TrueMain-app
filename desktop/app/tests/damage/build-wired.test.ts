import { expect, it } from 'vitest'
import { createResolveBuild } from '~/utils/damage/build'
import { burnHits } from '~/utils/damage/build/item-burn'
import type { BuildContext, ComboStep, DamageBuild, ImpactOutcome } from '~/utils/damage/types'
import { item, RUNE_TREE } from '../kit-fixtures'
import { calc, linear, num, setup, spell } from './motor-fixtures'

// What the impact hooks calculate and the cast hook used to refuse, then the
// items they add. Stats of the 16.24.1 items, effects of items.cdtb.bin.json.
const row = (id: number, stats: string) => item(id, { description: '<stats>' + stats + '</stats><passive>Effect</passive>' })
const items = {
  1043: row(1043, '15% Attack Speed'),
  3032: row(3032, '50 Attack Damage<br>45% Attack Speed'),
  2503: row(2503, '80 Ability Power<br>600 Mana<br>20 Ability Haste'),
  3071: row(3071, '45 Attack Damage<br>400 Health<br>20 Ability Haste'),
  3107: row(3107, '30 Ability Power<br>15 Ability Haste'),
  3118: row(3118, '90 Ability Power<br>600 Mana<br>15 Ability Haste'),
  3146: row(3146, '80 Ability Power<br>40 Attack Damage<br>10% Omnivamp'),
  3877: row(3877, '200 Health<br>9 Gold Per 10 Seconds'),
  4401: row(4401, '400 Health<br>55 Magic Resist<br>4% Move Speed'),
  4633: row(4633, '70 Ability Power<br>350 Health<br>15 Ability Haste'),
  4645: row(4645, '110 Ability Power<br>15 Magic Penetration'),
  4646: row(4646, '90 Ability Power<br>15 Magic Penetration<br>6% Move Speed'),
  6653: row(6653, '60 Ability Power<br>300 Health'),
  8010: row(8010, '65 Ability Power<br>400 Health<br>15 Ability Haste'),
  6655: row(6655, '100 Ability Power<br>600 Mana<br>10 Ability Haste'),
  6665: row(6665, '350 Health<br>45 Armor<br>45 Magic Resist'),
  6695: row(6695, '55 Attack Damage<br>15 Lethality'),
  6699: row(6699, '55 Attack Damage<br>10 Lethality<br>10 Ability Haste'),
}
const tree = {
  ...RUNE_TREE,
  styles: [...RUNE_TREE.styles,
    { styleId: 8300, name: 'Inspiration', iconUrl: '', keystones: [8369], subRows: [[8306], [8313], [8347]] }],
}
const ids = (...list: number[]) => list.map(id => ({ id }))
const q = (delay = 0): ComboStep => ({ key: 'Q', delay })

function play(build: Partial<DamageBuild>, combo: ComboStep[], championId = 25, spells: unknown[] = [
  spell('MorganaQ', { TotalDamage: calc(num(100)) }),
]) {
  const fixture = setup(championId, spells)
  const { scenario, data } = fixture
  data.resolveBuild = createResolveBuild(data.patch, items, tree, data.champions, 'en')
  Object.assign(scenario.attacker, { conditions: { melee: true }, ...build })
  scenario.combo = combo
  return fixture
}
const total = (...args: Parameters<typeof play>) => play(...args).run().combo.total

it('lets item spell damage set off Luden', () => {
  // 180 AP: 175 + 78 x 10/17 + 54 from Gunblade, 84 + 5 x 16.8 from the echo.
  expect(total({ items: ids(3146, 6655) }, [{ key: 'item', itemId: 3146 }])).toBeCloseTo(175 + 780 / 17 + 54 + 168)
})

it('lets an item active set off Liandry\'s burn', () => {
  // 140 AP. Six ticks of 1% of 3000, at 2% more per second of combat up to 6%.
  const burn = 30 * (1 + 2 * 1.02 + 2 * 1.04 + 1.06)
  expect(total({ items: ids(3146, 6653) }, [{ key: 'item', itemId: 3146 }])).toBeCloseTo(175 + 780 / 17 + 42 + burn)
})

it('reads the Shadowflame threshold on each echo', () => {
  const { scenario, run } = play({ items: ids(4645, 6655) }, [q()])
  scenario.targets[0]!.currentHealth = 1400
  // 210 AP. 1400 - 100 - 85.5 - 17.1 is under 1200: the last four echoes strike for 20% more.
  expect(run().combo.total).toBeCloseTo(100 + 85.5 + 17.1 + 4 * 17.1 * 1.2)
})

it('shreds with Black Cleaver across two hits of one attack', () => {
  const { scenario, run } = play({ items: ids(3071, 1043) }, [{ key: 'AA' }])
  scenario.targets[0]!.armor = 100
  expect(run().combo.total).toBeCloseTo((145 + 15) * 100 / 194)
})

it('amplifies echoes still in flight, by Riftmaker and by Bloodsong', () => {
  // 177 AP with the 2% of 350 health. Four starting stacks: 8% on every hit.
  expect(total({ items: [{ id: 4633, stacks: 4 }, { id: 6655 }] }, [q()])).toBeCloseTo((100 + 2 * 83.85) * 1.08)
  // Bloodsong marks at 0.6 s: the attack, its Spellblade and three echoes left get 8%.
  expect(total({ items: ids(3877, 6655) }, [q(), { key: 'AA', delay: 0.6 }]))
    .toBeCloseTo(100 + 80 + 2 * 16 + 200 * 1.08 + 3 * 16 * 1.08)
})

it('counts Force of Nature stacks between echoes of a target known to move freely', () => {
  const { scenario, run } = play({ items: ids(6655), conditions: { impaired: false } }, [q()], 51,
    [spell('CaitlynQ', { InitialDamage: calc(num(100)) })])
  scenario.targets[0]!.items = [{ id: 4401, stacks: 7 }]
  // The first Luden hit meets 55 MR and fills the eighth stack: the echoes meet 125.
  expect(run().combo.total).toBeCloseTo(100 + 80 * 100 / 155 + 80 * 100 / 225)
})

it('keeps Jak\'Sho on delayed hits', () => {
  const { scenario, run } = play({ items: ids(6655) }, [q()])
  scenario.targets[0]!.items = [{ id: 6665, stacks: 5 }]
  // 45 armor and magic resist, 30% more after five seconds of combat.
  expect(run().combo.total).toBeCloseTo(260 * 100 / 158.5)
})

it('adds First Strike to a delayed Redemption', () => {
  const build = { items: ids(3107), runes: ids(8369) }
  expect(total(build, [{ key: 'item', itemId: 3107 }])).toBeCloseTo(300 * 1.07)
})

it('burns with Blackfire Torch and reads its 4% on the next cast', () => {
  const spells = [spell('MorganaQ', { TotalDamage: linear(100, 1) })]
  // Ticks of 10 + 1% of 83.2. The second Q renews the running burn up to 4 s: eight in all.
  expect(total({ items: ids(2503) }, [q(), q(1)], 25, spells)).toBeCloseTo(180 + 183.2 + 8 * 10.832)
})

it('lays Malignance under the ultimate and lowers magic resist by 10', () => {
  const spells = [spell('GarenR', {}, { BaseDamage: 125, ExecuteDamage: 0.25 })]
  const { scenario, run } = play({ items: ids(3118) }, [{ key: 'R' }], 86, spells)
  scenario.targets[0]!.magicResist = 100
  // Twelve ticks of (60 + 5% of 90) / 4 against 90 magic resist.
  expect(run().combo.total).toBeCloseTo(125 + 12 * 16.125 * 100 / 190)
})

it('strikes with Stormsurge two seconds after a quarter of maximum health', () => {
  const { scenario, run } = play({ items: ids(4646) }, [q()], 25, [spell('MorganaQ', { TotalDamage: calc(num(300)) })])
  scenario.targets[0]!.health = 1000
  const { combo } = run()
  expect(combo.total).toBeCloseTo(300 + 134)
  expect(combo.events.at(-1)?.time).toBe(2)
})

it('lets the Stormsurge squall renew Liandry\'s burn, or refuses what it cannot reach', () => {
  const spells = [spell('MorganaQ', { TotalDamage: calc(num(300)) })]
  const { scenario, run } = play({ items: ids(4646, 6653) }, [q()], 25, spells)
  scenario.targets[0]!.health = 1000
  // Ticks of 10 up to 5 s instead of 3 s, at 2% more per second of combat up to 6%.
  const burn = 10 * (1 + 2 * 1.02 + 2 * 1.04 + 5 * 1.06)
  // The squall of 125 + 10% of 150 AP lands at 2 s, two stacks in.
  expect(run().combo.total).toBeCloseTo(300 + burn + 140 * 1.04)
  scenario.attacker.runes = ids(8126)
  expect(run().combo.reason).toBe('effect')
})

it('misses on the squall only a Comet or Scorch that was ready', () => {
  const spells = [spell('MorganaQ', { TotalDamage: calc(num(300)) })]
  // The Q that sets off the squall has just spent the rune.
  for (const rune of [8229, 8237]) {
    const build = { items: ids(4646), runes: ids(rune), conditions: { melee: true, cometDistance: 0 } }
    const { scenario, run } = play(build, [q()], 25, spells)
    scenario.targets[0]!.health = 1000
    expect(run().combo.reason).toBeNull()
    expect(run().combo.events.some(hit => hit.source === '4646')).toBe(true)
  }
  // An attack of 100 on 400 health sets it off with Scorch still unused.
  const { scenario, run } = play({ items: ids(4646), runes: ids(8237) }, [{ key: 'AA' }], 25, spells)
  scenario.targets[0]!.health = 400
  expect(run().combo.reason).toBe('effect')
})

it('keeps Vile Decay off the squall', () => {
  const { scenario, run } = play({ items: ids(4646, 8010) }, [q()], 25, [spell('MorganaQ', { TotalDamage: calc(num(300)) })])
  scenario.targets[0]!.health = 1000
  // The squall of 125 + 10% of 155 AP, on a target without magic resist to lower.
  expect(run().combo.total).toBeCloseTo(300 + 140.5)
})

it('restarts Malignance while the ultimate keeps hitting inside it', () => {
  const spells = [spell('GarenR', {}, { BaseDamage: 125, ExecuteDamage: 0.25 })]
  const { scenario, run } = play({ items: ids(3118) }, [{ key: 'R' }, { key: 'R', delay: 2.5 }], 86, spells)
  scenario.targets[0]!.magicResist = 100
  const ticks = run().combo.events.filter(hit => hit.source === '3118')
  // One zone from 0 to 5.5 s: 22 ticks of (60 + 5% of 90) / 4, not two of 12.
  expect(ticks).toHaveLength(22)
  expect(ticks.at(-1)?.time).toBe(5.5)
})

it('does not refresh Serpent\'s Fang venom within its 3 s', () => {
  const { scenario, run } = play({ items: ids(6695) }, [{ key: 'AA' }, { key: 'AA', delay: 2 }, { key: 'AA', delay: 1.5 }])
  scenario.targets[0]!.shield = 1000
  // Attacks of 155 at 0, 2 and 3.5 s: the venom ran out, so the third cuts the 190 left to 95.
  expect(run().combo.healthLost).toBeCloseTo(60)
})

it('cuts the shield before Serpent\'s Fang hits it', () => {
  const { scenario, run } = play({ items: ids(6695) }, [{ key: 'AA' }])
  scenario.targets[0]!.shield = 200
  // A melee attack halves it: 100 absorbed, 55 to health.
  expect(run().combo.healthLost).toBeCloseTo(55)
})

it('lands Voltaic\'s Firmament first, with its lethality on both hits', () => {
  const { scenario, run } = play({ items: [{ id: 6699, stacks: 100 }] }, [{ key: 'AA' }])
  scenario.targets[0]!.armor = 100
  // 8% of 3000 and the 155 attack into 100 - 10 - 15 armor.
  expect(run().combo.total).toBeCloseTo((240 + 155) * 100 / 175)
})

it('never reads unstated Yun Tal stacks as none', () => {
  const { scenario, run } = play({ items: ids(3032) }, [{ key: 'AA' }])
  scenario.crit = 'average'
  expect(run().combo).toMatchObject({ total: null, reason: 'stacks' })
  // 25 points already earned: a quarter of the 150 AD attacks deal double.
  scenario.attacker.items = [{ id: 3032, stacks: 25 }]
  expect(run().combo.total).toBeCloseTo(150 * 1.25)
})

it('refuses Blackfire Torch on a Thresh with souls, whose power its 4% would miss', () => {
  const owner = { championId: 412, build: { items: ids(2503) } } as unknown as BuildContext
  const hit = { key: 'Q', source: 'Q', origin: 'cast', attack: false, conditions: { souls: 100 } } as unknown as ImpactOutcome
  expect(() => burnHits(owner, 2503, hit)).toThrow('effect')
})
