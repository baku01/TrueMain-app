import { expect, it } from 'vitest'
import { calc, linear, modified, named, num, setup, spell, stat } from './motor-fixtures'

it('Ezreal detonates W only once and uses bonus AD for W, E and R', () => {
  const { run, scenario } = setup(81, [
    spell('EzrealQ', { Damage: linear(20, 0.4, 1.3) }),
    spell('EzrealW', { Damage: linear(80, 1, 0, 1.15) }, { DetonationTimeout: 4 }),
    spell('EzrealE', { Damage: linear(80, 0.75, 0, 0.6) }),
    spell('EzrealR', { Damage: linear(350, 1.2, 0, 1.1) }),
  ], { abilityPower: 100, attackDamage: 20 })
  // Q=20+1.3*120+40. W=80+100+23, E=80+75+12, R=350+120+22.
  const { line, combo } = run('W', 'Q', 'E', 'R', 'AA')
  expect(line('W').state).toBe('noDamage')
  expect(combo.byType).toEqual({ physical: 216 + 120, magic: 203 + 167 + 492, true: 0 })
  expect(run('W', 'AA').combo.total).toBe(203 + 120)
  scenario.combo = [{ key: 'W' }, { key: 'Q', delay: 4 }]
  expect(run().combo.total).toBe(216)
})

it('Ashe keeps Volley physical and the primary arrow magical', () => {
  const { run } = setup(22, [
    spell('Volley', { TotalDamage: linear(60, 0, 0, 1) }),
    spell('EnchantedCrystalArrow', { RMainDamage: linear(200, 1.2) }),
  ], { abilityPower: 100, attackDamage: 40 })
  // W = 60+40 bonus AD. R = 200+1.2*100. E only grants vision.
  const { line, combo } = run('W', 'E', 'R')
  expect(combo.byType).toEqual({ physical: 100, magic: 320, true: 0 })
  expect(line('E').state).toBe('noDamage')
  expect(line('AA').reason).toBe('attack')
})

it('Vayne counts an empowered attack and a wall stun once each toward Silver Bolts', () => {
  const { scenario, run } = setup(67, [
    spell('VayneSilveredBolts', { TotalDamage: calc(named('MaxHealthRatio')) },
      { MaxHealthRatio: 0.04, DamageFloor: 40, DebuffDuration: 3.5 }),
    spell('VayneInquisition', {}, { BaseDuration: 8, BonusAttackDamage: 35 }),
    spell('VayneTumble', { ADRatioBonus: linear(0, 0.5, 0.85) }),
    spell('VayneCondemn', { TotalDamage: linear(50, 0, 0, 0.5), EmpoweredDamageTT: modified('TotalDamage', num(1.5)) }),
  ])
  scenario.attacker.conditions = { wall: true }
  // Q attack = 100+85+50. E = 50+75. W = max(40,3000*.04) once on attack 3.
  const { line, combo } = run('Q', 'E', 'AA')
  expect(combo.byType).toEqual({ physical: 235 + 125 + 100, magic: 0, true: 120 })
  expect(line('W').total).toBe(120)
  expect(run('AA', 'W').combo.total).toBeNull()
  scenario.combo = [{ key: 'AA' }, { key: 'AA' }, { key: 'AA', delay: 3.5 }]
  expect(run().combo.total).toBe(300)
  scenario.combo = [{ key: 'R' }, { key: 'AA' }, { key: 'AA', delay: 8 }]
  expect(run().combo.total).toBe(135 + 100)
  expect(run('R', 'Q').combo.total).toBeCloseTo(135 + 0.85 * 135 + 50)
  scenario.targets[0]!.health = 500
  scenario.attacker.conditions = { silverStacks: 2, wall: false }
  expect(run('E').combo.total).toBe(50 + 40)
})

it('Miss Fortune applies Love Tap on the first target, ticks the zone and schedules each wave', () => {
  const { scenario, run } = setup(21, [
    spell('MissFortunePassive', { TotalDamage: calc({
      __type: 'StatBySubPartCalculationPart', mStat: 2, mSubpart: {
        __type: 'ByCharLevelBreakpointsCalculationPart', mLevel1Value: 0.5,
        mBreakpoints: [4, 7, 9, 11].map(mLevel => ({ mLevel, mAdditionalBonusAtThisLevel: 0.1 })),
      },
    }) }),
    spell('MissFortuneRicochetShot', { TotalDamageTooltip: linear(20, 0.35, 1) }),
    spell('MissFortuneScattershot', { TotalDamagePerSecond: linear(45, 0.6) }, { TicksPerSecond: 4, BaseDuration: 2 }),
    spell('MissFortuneBulletTime', {
      PhysicalDamagePerWave: linear(20, 0.25, 0.6),
      CritDamagePerWave: modified('PhysicalDamagePerWave', {
        __type: 'SumOfSubPartsCalculationPart', mSubparts: [num(1), {
          __type: 'ProductOfSubPartsCalculationPart', mPart1: num(0.45),
          mPart2: { __type: 'SumOfSubPartsCalculationPart', mSubparts: [stat(1, 9), num(-1)] },
        }],
      }),
    }, { BaseWaves: 14, BaseChannelDuration: 3 }),
  ])
  const { line, combo } = run('Q', 'AA', 'W', 'E', 'R')
  // Level 11 Love Tap = .9*100 once. Q=20+100+35. E=2*(45+60). R=14*(20+60+25).
  expect(combo.total).toBeCloseTo(90 + 155 + 100 + 210 + 1470)
  expect(line('AA').total).toBeCloseTo(190)
  expect(line('W').state).toBe('noDamage')
  expect(line('E').events).toHaveLength(8)
  expect(line('R').events).toHaveLength(14)
  // The attack waits for the 3 s of the channel.
  expect(run('R', 'AA').combo.total).toBeCloseTo(1470 + 190)
  expect(run('R', 'AA').combo.events.find(event => event.key === 'AA')?.time).toBe(3)
  scenario.crit = 'always'
  expect(run('R').combo.total).toBeCloseTo(1470 * (1 + 0.45 * (2 - 1)))
})
