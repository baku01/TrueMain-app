import { expect, it } from 'vitest'
import { calculateDamage } from '~/utils/damage'
import { createDamageShop, createResolveBuild, searchBuilds } from '~/utils/damage/build'
import { item } from '../kit-fixtures'
import { calc, linear, num, setup, spell, stat } from './motor-fixtures'

// Patch 16.24.1 en_US/item.json. Only the relevant stat blocks.
const boots = {
  1001: item(1001, { totalGold: 300, tags: ['Boots'], description: '<stats>25 Move Speed</stats>' }),
  3006: item(3006, { totalGold: 1100, from: [1001, 1042, 1042], tags: ['Boots'],
    description: '<stats>30% Attack Speed<br>45 Move Speed</stats>' }),
}

async function score(input: ReturnType<typeof setup>, id: number) {
  const { scenario, data } = input
  data.resolveBuild = createResolveBuild(data.patch, boots, null, data.champions)
  const result = await searchBuilds({ pool: [id], slots: 1, budget: 1500, objective: 'combo' },
    createDamageShop(boots), scenario, data, calculateDamage)
  return result?.best[0]?.score
}

it('recomputes Garen spins after buying attack speed despite a stale zero in the original save', async () => {
  const input = setup(86, [spell('GarenE', { TotalDamage: calc(num(4), stat(0.4, 2)) }, {
    NumTicks: 7, ASPerTick: 0.25, Duration: 3, StacksToShred: 6,
    ShredDuration: 6, ShredAmount: 0.25, NearestEnemyBonus: 0.25,
  })])
  input.stats.attackdamage = 69
  input.scenario.attacker.level = 1
  input.scenario.attacker.ranks = { Q: 0, W: 0, E: 1, R: 0 }
  input.scenario.attacker.conditions = { itemAttackSpeed: 0 }
  input.scenario.combo = [{ key: 'E' }]
  // 7 + floor(.30/.25) = 8. Each spin 39.5.
  expect(await score(input, 3006)).toBeCloseTo(8 * (4 + 0.4 * 69) * 1.25)
})

it('recomputes Janna movement on each purchase rather than reusing 19.5', async () => {
  const input = setup(40, [
    spell('SowTheWind', { TotalMS: linear(0.06, 0.0002), TotalDamage: linear(55, 0.5) }),
    spell('TailwindSelf', {}, { MSBonusMagicDamage: 0.3 }),
  ])
  Object.assign(input.stats, { movespeed: 325 })
  input.scenario.attacker.conditions = { bonusMoveSpeed: 19.5 }
  input.scenario.combo = [{ key: 'W' }]
  // (325+25)*1.06 - 325 = 46. The 45-speed purchase yields 67.2.
  expect(await score(input, 1001)).toBeCloseTo(55 + 46 * 0.3)
  expect(await score(input, 3006)).toBeCloseTo(55 + 67.2 * 0.3)
})
