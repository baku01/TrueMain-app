import { describe, expect, it } from 'vitest'
import { calculateDamage } from '~/utils/damage'
import { createDamageShop, createResolveBuild, searchBuilds } from '~/utils/damage/build'
import type { DamageRune } from '~/utils/damage/types'
import { item, RUNE_TREE } from '../kit-fixtures'
import { setup } from './motor-fixtures'

const tree = {
  ...RUNE_TREE,
  styles: [...RUNE_TREE.styles, {
    styleId: 8300, name: 'Inspiration', iconUrl: '', keystones: [8351, 8360, 8369],
    subRows: [[8306, 8304, 8321], [8313, 8352, 8345], [8347, 8410, 8316]],
  }],
}
function row(id: number, totalGold: number, stats: string) {
  return item(id, { totalGold, description: '<mainText><stats>' + stats + '</stats></mainText>' })
}

// Data Dragon 16.24.1. The five candidates contribute no AD directly.
const items = {
  1036: row(1036, 350, '10 Attack Damage'),
  1028: row(1028, 400, '150 Health'),
  1029: row(1029, 300, '15 Armor'),
  1033: row(1033, 400, '20 Magic Resist'),
  1001: row(1001, 300, '<attention>25</attention> Move Speed'),
  3009: row(3009, 1000, '55 Move Speed'),
  1004: row(1004, 200, '50% Base Mana Regen'),
  1006: row(1006, 300, '100% Base Health Regen'),
  3114: row(3114, 600, '50% Base Mana Regen<br>8% Heal and Shield Power'),
  1031: row(1031, 800, '40 Armor'),
}

const ids = (...list: number[]) => list.map(id => ({ id }))
function garen(rune: DamageRune, level = 1) {
  const input = setup(86)
  const { stats, data, scenario } = input
  // garen.bin.json. Data Dragon 16.24.1 lists zero AD growth.
  Object.assign(stats, { attackdamage: 69, attackdamageperlevel: 4.5, hp: 690, hpperlevel: 98, armor: 38 })
  scenario.attacker = {
    ...scenario.attacker, level, ranks: { Q: 1, W: 0, E: 0, R: 0 },
    runes: [rune], conditions: { adaptive: 'physical' },
  }
  data.resolveBuild = createResolveBuild(data.patch, items, tree, data.champions, 'en')
  return input
}

describe('Jack of All Trades recounts the current inventory', () => {
  it('counts move speed, either regeneration and shield power, but not a second armor item', async () => {
    const { scenario, data, run } = garen({ id: 8316, stacks: 4 })
    scenario.attacker.items = ids(1036, 1028, 1029, 1033)
    expect(run().combo.total).toBe(79)
    const pool = [1001, 3009, 1004, 1006, 3114, 1031]
    const result = await searchBuilds({
      pool, slots: 1, budget: 3000, objective: 'combo', limit: 6,
    }, createDamageShop(items), scenario, data, calculateDamage)
    expect(result?.evaluated).toBe(6)
    for (const id of pool) {
      scenario.attacker.items = ids(1036, 1028, 1029, 1033, id)
      const direct = run().combo.total
      expect(direct).toBeCloseTo(id === 1031 ? 79 : 69 + 10 + 8 * 0.6)
      expect(result?.best.find(entry => entry.ids[0] === id)?.score).toBe(direct)
    }
    scenario.attacker.runes = [{ id: 8316, stacks: 10 }]
    scenario.attacker.items = []
    expect(run().combo.total).toBe(69)
  })

  it('applies Elixir of Force at level six and refuses to carry it past 60 s', () => {
    const active = { id: 8313, active: true }
    expect(garen(active, 5).run().combo.total).toBeNull()
    const { run, scenario } = garen(active, 6)
    // Level 6 AD: 69 + 4.5 * 3.95.
    expect(run().combo.total).toBeCloseTo(86.775 + 25 * 0.6)
    scenario.combo = [{ key: 'AA', delay: 60 }]
    expect(run().combo.reason).toBe('timing')
  })

  it('requires a legal biscuit count and applies max health even on the target', () => {
    const { scenario, run } = garen({ id: 8345, stacks: 0 })
    scenario.targets[0] = {
      kind: 'champion', championId: 86, level: 1, runes: [{ id: 8345, stacks: 3 }],
    }
    expect(run().combo.events[0]?.healthAfter).toBeCloseTo(690 + 90 - 69 * 100 / 138)
    scenario.targets[0].runes = [{ id: 8345, stacks: 4 }]
    expect(run().combo.reason).toBe('stacks')
  })
})
