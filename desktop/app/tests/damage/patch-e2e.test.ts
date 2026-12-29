import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { ActionKey } from '~/utils/damage'
import { comboCost } from '~/components/damage-calc/mana'
import { newBoard } from '~/components/damage-calc/scenario'
import { baseStats } from '~/utils/damage/stats'
import { cases } from './patch-cases'
import { file, play, serve } from './patch-fixtures'

// Real cut files through the loader, the review, the build and the engine.
// Growth of every stat is (n - 1) * (0.7025 + 0.0175 * (n - 1)) of one level.
const levels = [
  { level: 1, growth: 0, basic: 1, ultimate: 0 },
  { level: 6, growth: 3.95, basic: 3, ultimate: 1 },
  { level: 11, growth: 8.775, basic: 5, ultimate: 2 },
  { level: 18, growth: 17, basic: 5, ultimate: 3 },
]

/** Thresh, the target: 33 armor on every level, 30 magic resist + 1.55, 620 health + 120. */
function taken([physical, magic = 0, pure = 0]: [number, number?, number?], growth: number) {
  return physical / 1.33 + magic / (1 + (30 + 1.55 * growth) / 100) + pure
}

beforeEach(() => { serve() })
afterEach(() => { vi.unstubAllGlobals() })

it.each(Object.entries(cases))('%s: stats, attack and every calculated ability at 1, 6, 11 and 18', async (_, champion) => {
  const { id, stats, conditions } = champion
  const [hp, hpLevel, armor, armorLevel, mr, mrLevel, base, adLevel, speed, speedLevel, ratio] = stats
  for (const { level, growth, basic, ultimate } of levels) {
    const ad = base + adLevel * growth
    const plain = await play({ id, level, attacker: { conditions } })
    const own = baseStats(plain.data.champions[id]!, level)
    expect(own.health).toBeCloseTo(hp + hpLevel * growth, 4)
    expect(own.armor).toBeCloseTo(armor + armorLevel * growth, 4)
    expect(own.magicResist).toBeCloseTo(mr + mrLevel * growth, 4)
    expect(own.attackDamage).toBeCloseTo(ad, 4)
    expect(own.attackSpeed).toBeCloseTo(speed + ratio * speedLevel * growth / 100, 4)
    const attack = taken(champion.attack?.(ad, level) ?? [ad], growth)
    expect(plain.line('AA').total, `AA at ${level}`).toBeCloseTo(attack, 3)

    for (const [name, raw] of Object.entries(champion.lines)) {
      const key = name as ActionKey
      const rank = key === 'R' ? ultimate : basic
      const { line } = await play({ id, level, ranks: { [key]: rank }, attacker: { conditions } })
      if (!rank) {
        expect(line(key).state).toBe('unlearned')
        continue
      }
      expect(line(key).reason, `${key} at ${level}`).toBeNull()
      const damage = raw({ ad, r: rank - 1, level, health: 620 + 120 * growth })
      expect(line(key).total, `${key} at ${level}`).toBeCloseTo(taken(damage, growth), 3)
    }
  }
})

const withCombo = Object.entries(cases).flatMap(([name, { id, stats, conditions, combo }]) =>
  combo ? [{ name, id, conditions, combo, ad: stats[6] + 8.775 * stats[7] }] : [])

it.each(withCombo)('$name: a combo at level 11', async ({ id, conditions, combo, ad }) => {
  const { keys, ranks, raw, attacker } = combo
  const result = await play({ id, level: 11, ranks, combo: keys, attacker: { conditions, ...attacker } })
  expect(result.combo.reason).toBeNull()
  expect(result.combo.total).toBeCloseTo(taken(raw(ad), 8.775), 3)
})

it('matches totals worked out by hand', async () => {
  const total = async (id: number, level: number, ranks: object, key: ActionKey) =>
    (await play({ id, level, ranks })).line(key).total
  // Data Dragon lists zero AD growth. (60 + 3.75 * 17) / 1.33.
  expect(await total(81, 18, {}, 'AA')).toBeCloseTo(93.045, 3)
  // (120 + 1.3 * 92.90625) / 1.33
  expect(await total(81, 11, { Q: 5 }, 'Q')).toBeCloseTo(181.036, 3)
  // (150 + 1.5 * 145.5) / 1.33
  expect(await total(86, 18, { Q: 5 }, 'Q')).toBeCloseTo(276.88, 3)
  // 135 / 1.4360125 + 135
  expect(await total(103, 11, { Q: 5 }, 'Q')).toBeCloseTo(229.01, 3)
})

it('counts both full Blaze burns when Brand hits with E and Q', async () => {
  const { combo } = await play({ id: 63, level: 11, ranks: { Q: 5, E: 5 }, combo: ['E', 'Q'] })
  const health = 620 + 120 * 8.775
  expect(combo.reason).toBeNull()
  expect(combo.total).toBeCloseTo(taken([0, 155 + 190 + 2 * 0.02 * health], 8.775), 3)
})

it('applies the armor penetration of Darius E to his other lines', async () => {
  const { line } = await play({ id: 122, level: 11, ranks: { Q: 5, E: 5 }, attacker: { conditions: { blade: false } } })
  // 35% of (170 + 1.4 * 107.875), against 60% of 33 armor.
  expect(line('Q').total).toBeCloseTo(0.35 * (170 + 1.4 * 107.875) / 1.198, 3)
})

it('reads Noxian Might from the file only after the attack that completes Hemorrhage', async () => {
  const { combo } = await play({
    id: 122, level: 11, ranks: { R: 2 }, combo: ['AA', 'R'], attacker: { conditions: { bleedStacks: 4 } },
  })
  const might = 30 + 9 * 5 + 10
  const physical = 107.875 + 5 * (23 + 0.25 * might)
  expect(combo.total).toBeCloseTo(taken([physical, 0, 2 * (250 + 0.75 * might)], 8.775), 3)
})

it('adds real items, a rune and a summoner spell', async () => {
  const rabadon = await play({ id: 103, level: 11, ranks: { Q: 5 }, attacker: { items: [{ id: 3089 }] } })
  // 130 AP and 30% more: 135 + 0.5 * 169, out and back.
  expect(rabadon.line('Q').total).toBeCloseTo(219.5 / 1.4360125 + 219.5, 3)

  const ruined = await play({ id: 86, level: 18, attacker: { items: [{ id: 3153 }], conditions: { melee: true } } })
  // 145.5 + 40 AD and 9% of 2660 health.
  expect(ruined.line('AA').total).toBeCloseTo((185.5 + 239.4) / 1.33, 3)

  const plated = await play({ id: 86, level: 18, target: { items: [{ id: 3047 }] } })
  // 33 + 25 armor, then 10% less from attacks.
  expect(plated.line('AA').total).toBeCloseTo(0.9 * 145.5 / 1.58, 3)

  const attacker = { runes: [{ id: 8112 }], spells: [4, 14] }
  const electrocute = await play({ id: 81, level: 11, combo: ['AA', 'AA', 'AA'], attacker })
  // 70 + 10 per level after the first, magic without bonus AD.
  expect(electrocute.combo.total).toBeCloseTo(3 * 92.90625 / 1.33 + 170 / 1.4360125, 3)
  // Five ticks of 30 + 5 * 6 true damage.
  expect(electrocute.line('F').total).toBeCloseTo(300, 6)
})

it.each([
  [18, 'tristana', 'Q', 5, 35], [134, 'syndra', 'E', 5, 60], [63, 'brand', 'E', 5, 90],
] as const)('charges the current mana cost of champion %i (%s %s), not the stale one', (id, alias, key, rank, cost) => {
  const trial = newBoard('16.24.1').a
  trial.attacker.championId = id
  trial.attacker.ranks = { ...trial.attacker.ranks, [key]: rank }
  trial.combo = [{ key }]
  expect(comboCost(trial, { stats: {}, bin: file(`${alias}.bin.json`) })).toBe(cost)
})
