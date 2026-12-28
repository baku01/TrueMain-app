import { expect, it } from 'vitest'
import type { ChampionNumbers } from '~/utils/damage'
import { calculateDamage } from '~/utils/damage'
import { championStat } from '~/utils/damage/champion-stats'
import { baseMana } from '~/utils/damage/mana'
import { baseStats } from '~/utils/damage/stats'
import { setup, spell } from './motor-fixtures'

// Verbatim numbers of CharacterRecords/Root in the 16.24 champion files, 32-bit
// floats included, beside the Data Dragon 16.24.1 fields that disagree with them.
const records = {
  Garen: [690, 98, 38, 4.199999809265137, 32, 1.5499999523162842, 69, 4.5, 0.625, 3.6500000953674316, 340],
  Morgana: [630, 104, 25, 4.199999809265137, 30, 1.2999999523162842, 56, 3.5, 0.625, 1.5299999713897705, 335],
  Ezreal: [600, 102, 24, 4.199999809265137, 33, 1.100000023841858, 60, 3.75, 0.625, 2.5, 325],
  Darius: [652, 114, 37, 5.199999809265137, 32, 2.049999952316284, 64, 5, 0.625, 1, 340],
  Ahri: [590, 104, 21, 4.199999809265137, 30, 1.2999999523162842, 53, 3, 0.6679999828338623, 2.200000047683716, 330],
  Jhin: [655, 107, 24, 4.699999809265137, 33, 1.100000023841858, 61, 4.400000095367432, 0.625, null, 330],
  Thresh: [620, 120, 33, null, 30, 1.5499999523162842, 54, 2.200000047683716, 0.625, 3.5, 330],
}
const fields = [
  'baseHPModifiable', 'hpPerLevelModifiable', 'baseArmorModifiable', 'armorPerLevelModifiable', 'baseMR', 'mrPerLevel',
  'baseDamageModifiable', 'damagePerLevelModifiable', 'attackSpeedModifiable', 'attackSpeedPerLevelModifiable',
  'baseMoveSpeedModifiable',
]
function patch(name: keyof typeof records, change: Record<string, unknown> = {}): ChampionNumbers {
  const root: Record<string, unknown> = {
    mCharacterName: name, attackSpeedRatioModifiable: { baseValue: 0.625 }, critDamageMultiplier: 2,
  }
  for (const [i, baseValue] of records[name].entries()) {
    if (baseValue != null) root[fields[i]!] = { baseValue, __type: 'ModifiableFloat' }
  }
  return {
    stats: { attackdamage: records[name][6]!, attackdamageperlevel: 0 },
    bin: { [`Characters/${name}/CharacterRecords/Root`]: { ...root, ...change } },
  }
}

// AD(n) = base + growth * (n - 1) * (0.7025 + 0.0175 * (n - 1)).
// The factor is 0, 3.95, 8.775 and 17 at levels 1, 6, 11 and 18.
it.each([
  ['Garen', 69, 86.775, 108.4875, 145.5],
  ['Morgana', 56, 69.825, 86.7125, 115.5],
  ['Ezreal', 60, 74.8125, 92.90625, 123.75],
  ['Darius', 64, 83.75, 107.875, 149],
  ['Ahri', 53, 64.85, 79.325, 104],
] as const)('%s gains the attack damage that Data Dragon lists as zero', (name, ...expected) => {
  for (const [i, level] of [1, 6, 11, 18].entries())
    expect(baseStats(patch(name), level).attackDamage, `level ${level}`).toBeCloseTo(expected[i]!, 10)
})

it('reaches the attack line, and reads the other stats from the same record', () => {
  const { scenario, data } = setup(86)
  data.champions[86] = patch('Garen')
  data.resolveBuild = undefined
  Object.assign(scenario.attacker, { level: 18, ranks: { Q: 0, W: 0, E: 0, R: 0 } })
  expect(calculateDamage(scenario, data).targets[0]!.combo.total).toBeCloseTo(145.5)

  const ahri = baseStats(patch('Ahri'), 18)
  expect(ahri.health).toBeCloseTo(590 + 17 * 104)
  expect(ahri.armor).toBeCloseTo(21 + 17 * 4.2, 10)
  expect(ahri.magicResist).toBeCloseTo(30 + 17 * 1.3, 10)
  // 0.668 + 0.625 * 17 * 2.2%
  expect(ahri.attackSpeed).toBeCloseTo(0.90175, 10)
  expect(ahri).toMatchObject({ critChance: 0, critDamage: 2 })
  expect(championStat(patch('Ahri'), 'spellblockperlevel')).toBe(1.3)
  // Ryze, 300 + 17 * 70.
  const primaryAbilityResource = { 'arType': 0, '{726ee5cd}': { baseValue: 300 }, '{6216bf7b}': { baseValue: 70 } }
  expect(baseMana(patch('Ahri', { primaryAbilityResource }), 18)).toBeCloseTo(1490)
})

it('refuses an absent, contradicted or ambiguous stat instead of using zero', () => {
  const garen = patch('Garen')
  expect(() => baseStats({ stats: garen.stats }, 1)).toThrow('data')
  expect(() => baseStats({ stats: garen.stats, bin: {} }, 1)).toThrow('stats')
  // Data Dragon's zero must not stand in for the missing growth.
  expect(() => baseStats(patch('Garen', { damagePerLevelModifiable: undefined }), 18)).toThrow('stats')
  expect(() => baseStats(patch('Garen', { baseDamageModifiable: { baseValue: 0 } }), 1)).toThrow('stats')
  const bin = { ...garen.bin, ...patch('Darius').bin }
  expect(() => baseStats({ stats: {}, bin }, 1)).toThrow('ambiguous')
})

it('keeps Thresh at 33 armor on every level, and only Thresh', () => {
  expect(baseStats(patch('Thresh'), 1).armor).toBe(33)
  expect(baseStats(patch('Thresh'), 18).armor).toBe(33)
  expect(() => baseStats(patch('Garen', { armorPerLevelModifiable: undefined }), 1)).toThrow('stats')
})

it('reads the attack speed of Jhin from his passive, and only his', () => {
  const zero = { attackSpeedRatioModifiable: { baseValue: 0 } }
  const passive = { BaseAttackSpeed: 0.625, PercentAttackSpeedPerLevel: 0.029999999329447746 }
  const jhin = (values: Record<string, number> = passive, change = {}) => {
    const numbers = patch('Jhin', { ...zero, ...change })
    return { ...numbers, bin: { ...numbers.bin, passive: spell('JhinPassive', {}, values) } }
  }
  // 0.625 x (1 + 3% x 0, 3.95, 8.775 and 17).
  for (const [level, speed] of [[1, 0.625], [6, 0.6990625], [11, 0.78953125], [18, 0.94375]] as const)
    expect(baseStats(jhin(), level).attackSpeed, `level ${level}`).toBeCloseTo(speed, 10)
  // 61 + 4.4 x 8.775.
  expect(baseStats(jhin(), 11).attackDamage).toBeCloseTo(99.61, 10)

  expect(() => baseStats(patch('Jhin', zero), 11)).toThrow('stats')
  expect(() => baseStats(jhin({ ...passive, BaseAttackSpeed: 0.65 }), 11)).toThrow('stats')
  // A record that gains the missing growth is no longer the reviewed one.
  expect(() => baseStats(jhin(passive, { attackSpeedPerLevelModifiable: { baseValue: 3 } }), 11)).toThrow('stats')
  // The same hole in another champion stays refused.
  expect(() => baseStats(patch('Garen', { ...zero, attackSpeedPerLevelModifiable: undefined }), 11)).toThrow('stats')
})

it('needs only the defenses of a champion target', () => {
  const { scenario, data } = setup(86)
  data.champions[412] = patch('Thresh', { damagePerLevelModifiable: undefined, attackSpeedPerLevelModifiable: undefined })
  scenario.targets = [{ kind: 'champion', championId: 412, level: 18 }]
  const { combo } = calculateDamage(scenario, data).targets[0]!
  // 100 AD against 33 armor and 620 + 17 * 120 health.
  expect(combo.total).toBeCloseTo(100 / 1.33)
  expect(combo.healthLostPercent).toBeCloseTo(100 / 1.33 / 2660)
})
