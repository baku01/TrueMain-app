import { describe, expect, it } from 'vitest'
import { calculateDamage } from '~/utils/damage'
import { createDamageShop, createResolveBuild, searchBuilds } from '~/utils/damage/build'
import type { DamageBuild } from '~/utils/damage/types'
import { item, RUNE_TREE } from '../kit-fixtures'
import { calc, linear, num, setup, spell } from './motor-fixtures'

// Data Dragon 16.24.1 stat rows. Keep 100 base AD and zero defenses
// throughout so the spell, proc and health calculations are independent.
const row = (id: number, stats: string) => item(id, { description: '<stats>' + stats + '</stats><passive>Effect</passive>' })
const items = {
  1038: item(1038, { description: '<stats>40 Attack Damage</stats>' }),
  3152: row(3152, '60 Ability Power<br>350 Health<br>10 Ability Haste'),
  3153: row(3153, '40 Attack Damage<br>25% Attack Speed<br>10% Life Steal'),
  4628: row(4628, '75 Ability Power<br>25 Ability Haste'),
  4633: row(4633, '70 Ability Power<br>350 Health<br>15 Ability Haste'),
  4645: row(4645, '110 Ability Power<br>15 Magic Penetration'),
  6655: row(6655, '100 Ability Power<br>600 Mana<br>10 Ability Haste'),
  8020: row(8020, '350 Health<br>45 Magic Resist<br>15 Ability Haste'),
}
const ids = (...list: number[]) => list.map(id => ({ id }))

function equip(input: ReturnType<typeof setup>, build: Partial<DamageBuild>) {
  const { scenario, data } = input
  Object.assign(scenario.attacker, build)
  data.resolveBuild = createResolveBuild(data.patch, items, RUNE_TREE, data.champions, 'en')
  return input
}

async function score({ scenario, data }: ReturnType<typeof setup>, id: number) {
  const result = await searchBuilds({ pool: [id], slots: 1, budget: 12000, objective: 'combo' },
    createDamageShop(items), scenario, data, calculateDamage)
  return result?.best[0]?.score
}

function garen(build: Partial<DamageBuild>, currentHealth = 900) {
  const input = equip(setup(86, [spell('GarenR', {}, { BaseDamage: 125, ExecuteDamage: 0.25 })]), build)
  input.scenario.attacker.level = 6
  input.scenario.targets[0]!.currentHealth = currentHealth
  input.scenario.combo = [{ key: 'R' }]
  return input
}

describe('amplification by damage origin', () => {
  it('amplifies Demacian Justice and clamps health lost only after amplification', async () => {
    // GarenR rank 1: 125 + .25 * (3000 - 900) = 650.
    expect(garen({}).run().combo.total).toBe(650)
    const coup = garen({ runes: ids(8014) })
    expect(coup.run().combo.byType?.true).toBeCloseTo(702)
    expect(await score(coup, 1038)).toBeCloseTo(650 * 1.08)
    const stand = { runes: ids(8299), conditions: { attackerHealthFraction: 0.25 } }
    expect(garen(stand).run().combo.total).toBeCloseTo(721.5)
    // wiki.leagueoflegends.com/en-us/Last_Stand (Notes): 7% at 50% health, 9% at 40%.
    const at = (attackerHealthFraction: number) => garen({ runes: ids(8299), conditions: { attackerHealthFraction } }).run().combo.total
    expect(at(0.5)).toBeCloseTo(650 * 1.07)
    expect(at(0.4)).toBeCloseTo(650 * 1.09)
    expect(at(0.6)).toBe(650)
    const rift = [{ id: 4633, stacks: 4 }]
    expect(garen({ items: rift }).run().combo.total).toBeCloseTo(702)
    expect(garen({ items: rift, runes: ids(8014) }).run().combo.total).toBeCloseTo(650 * (1 + 0.08 + 0.08))
    const lethal = garen({ runes: ids(8014) }, 720).run().combo
    expect(lethal.total).toBeCloseTo((125 + 0.25 * 2280) * 1.08) // 750.6
    expect(lethal.healthLost).toBe(720)
  })

  it('includes Cut Down, Press the Attack and Hypershot but excludes magic vulnerability', () => {
    expect(garen({ runes: ids(8017) }, 2100).run().combo.total).toBeCloseTo((125 + 900 * 0.25) * 1.08)
    const press = garen({ runes: ids(8005), conditions: { adaptive: 'physical' } }, 3000)
    const result = press.run('AA', 'AA', 'AA', 'R')
    const missing = 300 + 40 + 120 * 5 / 17
    expect(result.combo.byType?.true).toBeCloseTo((125 + missing * 0.25) * 1.08)
    const back = equip(setup(103, [spell('AhriQ', { TotalDamage: calc(num(100)) })]), {
      items: ids(4628, 8020), conditions: { pass: 'back', distance: 650 },
    })
    expect(back.run('Q').combo.byType?.true).toBeCloseTo(110) // +10%, no 12% magic vulnerability
    expect(garen({ items: ids(4645) }).run().combo.total).toBeCloseTo(650 * 1.2)
  })

  it('leaves Ignite and upgraded Smite unchanged and refuses mixed true damage with different eligibility', () => {
    const input = garen({
      spells: [14, 11], runes: ids(8014), items: [{ id: 4633, stacks: 4 }, { id: 4645 }],
      conditions: { smite: 'primal' },
    })
    expect(input.run('D').combo.total).toBe(5 * 35)
    expect(input.run('F').combo.total).toBe(40)
    const mixed = garen({ spells: [4, 11], runes: ids(8143, 8014), conditions: { smite: 'primal' } })
    // Smite is not amplified; Sudden Impact beside it is (level 6, target under 40%).
    expect(mixed.run('D', 'F').combo.total).toBeCloseTo(40 + (20 + 60 * 5 / 17) * 1.08)
  })

  it('does not shorten combat when an attack lands between Ignite ticks', () => {
    const input = garen({ spells: [14], runes: [{ id: 8005, stacks: 2 }], conditions: { adaptive: 'physical' } }, 3000)
    input.scenario.combo = [{ key: 'D' }, { key: 'AA', delay: 1 }, { key: 'AA', delay: 1 }, { key: 'R', delay: 6 }]
    // At t=8 the last Ignite tick (4.224) is still within five seconds.
    const missing = 175 + 100 + 40 + 120 * 5 / 17 + 108
    const { combo } = input.run()
    expect(combo.events.filter(h => h.source === 'D').map(h => h.damage)).toEqual([35, 35, 35, 35, 35])
    expect(combo.events.at(-1)?.damage).toBeCloseTo((125 + missing * 0.25) * 1.08)
  })

  it('reads Coup de Grace again for a later true hit', () => {
    const input = equip(setup(103, [spell('AhriQ', { TotalDamage: calc(num(100)) })]), { runes: ids(8014) })
    input.scenario.targets[0]!.currentHealth = 1250
    // 1250 - 100 = 1150, below 40% of 3000 before the return hit alone.
    expect(input.run('Q').combo.total).toBeCloseTo(100 + 108)
    input.scenario.targets[0]!.currentHealth = 1100
    expect(input.run('Q').combo.total).toBeCloseTo(2 * 108)
  })
})

describe('on-hit health and activation order', () => {
  it('queues five repeats and samples current health between them, including at an exact tie', async () => {
    const input = equip(setup(25, [spell('MorganaQ', { TotalDamage: linear(300, 0.9) })]), {
      items: ids(6655, 3153), conditions: { melee: false },
    })
    const { scenario, run } = input
    scenario.attacker.ranks.Q = 5
    scenario.targets[0]!.health = 2000
    // Q = 300 + .9 * 100 = 390. Echo = 80 + 5 * 16. AA = 100 + 40.
    for (const [delay, edge] of [[0.5, 89.88], [0.6, 89.88], [1.5, 87]] as const) {
      scenario.combo = [{ key: 'Q' }, { key: 'AA', delay }]
      const { combo } = run()
      expect(combo.events.filter(h => h.source === '6655').map(h => [h.time, h.damage])).toEqual([
        [0, 80], [0.25, 16], [0.5, 16], [0.75, 16], [1, 16], [1.25, 16],
      ])
      // .06 * (2000 - 390 - 112) = 89.88, or .06 * (2000 - 390 - 160) = 87.
      expect(combo.events.find(h => h.source === '3153')?.damage).toBeCloseTo(edge)
      expect(combo.total).toBeCloseTo(390 + 160 + 140 + edge)
    }
    scenario.targets[0]!.shield = 100
    scenario.combo = [{ key: 'Q' }, { key: 'AA', delay: 0.6 }]
    // The shield absorbs 100 before the attack. 6% of 1598 = 95.88.
    expect(run().combo.events.find(h => h.source === '3153')?.damage).toBeCloseTo(95.88)
    scenario.targets[0]!.shield = 0
    scenario.combo = [{ key: 'Q' }, { key: 'Q', delay: 11 }, { key: 'Q', delay: 1 }]
    expect(run().combo.total).toBe(3 * 390 + 2 * 160)
    scenario.attacker.items = ids(3153)
    scenario.combo = [{ key: 'Q' }, { key: 'AA', delay: 0.6 }]
    expect(await score(input, 6655)).toBeCloseTo(779.88)
  })

  it('boosts the echoes that land after Press the Attack starts', () => {
    const { scenario, run } = equip(setup(25, [spell('MorganaQ', { TotalDamage: calc(num(100)) })]), {
      items: ids(6655), runes: [{ id: 8005, stacks: 2 }],
    })
    // Three echoes remain at .6 s. The next AA would boost 3 * 16 by 8%.
    scenario.combo = [{ key: 'Q' }, { key: 'AA', delay: 0.6 }]
    expect(run().combo.total).toBeCloseTo(100 + 160 + 100 + 40 + 120 * 10 / 17 + 3 * 16 * 0.08)
    scenario.combo = [{ key: 'Q' }, { key: 'AA', delay: 1.25 }]
    expect(run().combo.total).toBeCloseTo(100 + 160 + 100 + 40 + 120 * 10 / 17)
  })

  it('primes Sudden Impact on a validated Rocketbelt dash with or without a previous Flash', async () => {
    const input = equip(setup(25), { items: ids(3152), runes: ids(8143), spells: [4] })
    const { scenario, run } = input
    scenario.attacker.level = 18
    scenario.combo = [{ key: 'item', itemId: 3152 }, { key: 'AA', delay: 1 }]
    expect(run().combo.total).toBe(144 + 80 + 100) // 135 + .15 * 60, one proc
    scenario.combo = [{ key: 'D' }, { key: 'AA' }, { key: 'item', itemId: 3152, delay: 11 }, { key: 'AA', delay: 1 }]
    const { combo } = run()
    expect(combo.byType).toEqual({ physical: 200, magic: 144, true: 160 })
    expect(combo.events.filter(h => h.source === '8143').map(h => h.time)).toEqual([0, 11])
    scenario.attacker.items = []
    expect(await score(input, 3152)).toBe(504) // 200 + 144 + 2 * 80
  })
})
