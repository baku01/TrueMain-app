import { expect, it } from 'vitest'
import { compareDamage } from '~/utils/damage'
import { simple, trial } from './batch-cases'
import { calc, linear, modified, named, num, spell, stat } from './motor-fixtures'

it('L2-01/06: Viktor moves R, uses separate Q timers and can land the evolved E', () => {
  const { scenario, data, run } = trial(112, [
    spell('ViktorQ', { TotalMissileDamage: linear(60, 0.4), AttackTotalDMG: linear(20, 0.5, 1) }, { BuffDuration: 2.5 }),
    spell('ViktorR', { InitialBurstDamage: linear(100, 0.6), SubsequentBurstDamage: linear(65, 0.35) },
      { MaxTicks: 6, TickCadence: 1, StormDuration: 6.5 }),
    spell('ViktorE', { LaserDamage: linear(70, 0.5), AftershockDamage: linear(20, 0.8) }, { Delay: 1 }),
  ])
  // 160 + 6*100 once. The next press repositions the existing storm.
  expect(run('R').combo.events.map(e => [e.time, e.damage])).toEqual([
    [0, 160], [1, 100], [2, 100], [3, 100], [4, 100], [5, 100], [6, 100],
  ])
  scenario.combo = [{ key: 'R' }, { key: 'R', delay: 2 }]
  expect(run().combo).toMatchObject({ total: null, reason: 'timing' })
  expect(compareDamage(scenario, { ...scenario, combo: [{ key: 'R' }] }, data).differences[0]?.combo).toBeNull()
  scenario.combo = [{ key: 'Q' }, { key: 'AA', delay: 3 }]
  expect(run().combo.byType).toEqual({ magic: 100 + 20 + 50 + 120, physical: 0, true: 0 })
  scenario.combo[1]!.delay = 5
  expect(run().combo.byType).toEqual({ magic: 100, physical: 120, true: 0 })
  scenario.attacker.conditions = { upgraded: true }
  expect(run('E').combo.events.map(e => [e.time, e.damage])).toEqual([[0, 70 + 50], [1, 20 + 80]])
})

it('L2-02: Syndra W has an unavoidable true part at 60 splinters', () => {
  const { scenario, run } = trial(134, [
    spell('SyndraPassive', { StacksPerProc: calc(num(2)) }, {
      MarkDuration: 4, PassiveMarkCooldown: 8, PassiveStacksPerLevel: 5,
      WUpgradeThreshold: 60, RUpgradeThreshold: 100, MaxStackAmount: 120,
    }),
    spell('SyndraW', { ThrowDamage: linear(70, 0.65), PassiveBonusDamage: modified('ThrowDamage', {
      __type: 'SumOfSubPartsCalculationPart', mSubparts: [num(0.12), stat(0.0002)],
    }) }),
  ])
  scenario.attacker.conditions = { splinters: 59 }
  expect(run('W').combo.total).toBe(135)
  scenario.attacker.conditions.splinters = 60
  // 135 M + 135*(.12+.02)=18.9 true, unaffected by resistance.
  expect(run('W').combo.total).toBeCloseTo(153.9)
  scenario.attacker.level = 18
  expect(run('W').combo.reason).toBe('stacks')
  delete scenario.attacker.conditions
  scenario.targets[0]!.magicResist = 100
  const { combo } = run('W')
  expect(combo.events.map(e => [e.source, e.type])).toEqual([['W', 'magic'], ['W', 'true']])
  expect(combo.total).toBeCloseTo(67.5 + 18.9)
})

it('L2-03: Requiem channels, ongoing Defile ticks continue and the wall expires', () => {
  const { scenario, run } = trial(30, [
    simple('KarthusFallenOne', 200, 0.7), simple('KarthusLayWasteA1', 80, 0.7, 'QSingleTargetDamage'),
    spell('KarthusDefile', { '{57456bbc}': linear(7.5, 0.05) }),
    spell('KarthusWallOfPain', {}, { MagicResistShred: 25, DebuffDuration: 5 }),
  ])
  expect(run('R').combo.events[0]).toMatchObject({ time: 3, damage: 200 + 70 })
  scenario.combo = [{ key: 'R' }, { key: 'AA', delay: 1 }]
  expect(run().combo.reason).toBe('timing')
  scenario.combo[1]!.delay = 3
  expect(run().combo.total).toBe(270 + 120)
  scenario.attacker.conditions = { seconds: 1, crossed: true }
  expect(run('E', 'R').combo.total).toBe(4 * 12.5 + 270)
  scenario.targets[0]!.magicResist = 100
  scenario.combo = [{ key: 'W' }, { key: 'Q' }, { key: 'Q', delay: 5 }]
  expect(run().combo.total).toBeCloseTo(150 / 1.75 + 150 / 2)
})

it('L2-04: Milio fire guards every positive impact and the comparison', () => {
  const { run, scenario, data } = trial(902, [simple('MilioQ', 80, 1.2, 'Damage')])
  // Q alone 80+120. Fire adds at least .15*120 before the unresolved burn.
  expect(run('Q').combo.total).toBe(200)
  for (const key of ['Q', 'AA'] as const) {
    scenario.combo = [{ key: 'E' }, { key }]
    expect(run().combo).toMatchObject({ reason: 'passive', total: null })
    expect(compareDamage(scenario, { ...scenario, combo: [{ key }] }, data).differences[0]?.combo).toBeNull()
  }
})

it('L2-05: Karma gets one free rank and pays for the next three', () => {
  const { scenario, run } = trial(43, [
    simple('KarmaQ', 60, 0.7),
    spell('KarmaMantra', {
      RQImpactDamage: calc(named('QBonusDamage'), stat(0.3)), RQFieldDamage: calc(named('QDetonationDamage'), stat(0.5)),
    }, { QBonusDamage: [40, 100, 160, 220], QDetonationDamage: [40, 130, 220, 310], RQSlowDuration: [1.5, 1.5, 1.5, 1.5] }),
  ])
  for (const [level, rank] of [[1, 1], [6, 2], [11, 3], [16, 4]] as const) {
    scenario.attacker.level = level
    scenario.attacker.ranks = { Q: 1, W: 0, E: 0, R: rank }
    expect(run('Q').combo.total).toBe(130)
    scenario.attacker.ranks.R++
    expect(run('AA').combo.reason).toBe('rank')
    scenario.attacker.ranks.R = 0
    expect(run('AA').combo.reason).toBe('rank')
  }
  scenario.attacker.ranks.R = 4
  expect(run('R', 'Q').combo.events.map(e => [e.time, e.damage])).toEqual([[0, 130], [0, 220 + 30], [1.5, 310 + 50]])
  scenario.attacker.ranks = { Q: 5, W: 5, E: 3, R: 4 }
  expect(run('AA').combo.total).toBe(120)
  scenario.attacker.ranks.E++
  expect(run('AA').combo.reason).toBe('rank')
})

it('L2-07: Ryze distinguishes base, flat, passive and unavailable mana', () => {
  const mana = (mCoefficient: number) => ({ __type: 'AbilityResourceByCoefficientCalculationPart', mStatFormula: 2, mCoefficient })
  const warp = spell('RyzeR', {}, { OverloadDamageBonus: [40, 70, 100] })
  warp.mSpell.DataValues[0]!.values[0] = 10
  const { stats, data, scenario, check, run } = trial(13, [
    spell('RyzeQWrapper', { QDamageCalc: calc(num(75), stat(0.6), mana(0.02)) }),
    spell('RyzeW', { WDamageCalc: calc(num(60), stat(0.7), mana(0.03)) }),
    spell('RyzeE', { EDamageCalc: calc(num(60), stat(0.6), mana(0.02)) }, { DebuffDuration: 4 }),
    simple('RyzePassive', 0, 0.1, 'PassiveManaCalcTooltip'), warp,
  ])
  check('stats', 'stats', 'stats', 0, 120)
  Object.assign(stats, { mp: 300, mpperlevel: 70 })
  // 300+70*8.775 = 914.25. With 100 AP, M = 91.425.
  check(136.8285, 132.74275, 121.8285, 0, 120)
  expect(run('E', 'Q').combo.total).toBeCloseTo(121.8285 + 136.8285 * 1.4)
  expect(run('E', 'W', 'Q').combo.total).toBeCloseTo(121.8285 + 132.74275 + 136.8285)
  scenario.combo = [{ key: 'E' }, { key: 'Q', delay: 4 }]
  expect(run().combo.total).toBeCloseTo(121.8285 + 136.8285)
  scenario.attacker.ranks.R = 0
  expect(run('E', 'Q').combo.total).toBeCloseTo(121.8285 + 136.8285 * 1.1)
  scenario.attacker.ranks.R = 1
  scenario.attacker.items = [{ id: 1 }]
  expect(run('Q').combo.reason).toBe('stats')
  data.resolveBuild = ({ side }) => side === 'attacker' ? { bonus: { abilityPower: 100 }, bonusMana: 500 } : {}
  // M = 500 + 1414.25 * .1 = 641.425
  expect(run('E', 'Q').combo.total).toBeCloseTo(132.8285 + 147.8285 * 1.4)
  data.resolveBuild = () => ({ bonusMana: 0 })
  expect(run('Q', 'W', 'E').combo.total).toBe(75 + 60 + 60)
})
