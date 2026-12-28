import { expect, it } from 'vitest'
import { trial } from './batch-cases'
import { calc, linear, num, setup, spell, stat } from './motor-fixtures'

it('Malphite reads the shield at each cast, with a five-second W and no repeated base attack', () => {
  const { scenario, stats, run } = trial(54, [
    spell('Obduracy', { TotalBonusDamage: calc(num(30), stat(0.2), stat(0.15, 1)),
      ThunderclapSplash: calc(num(15), stat(0.3), stat(0.15, 1)) },
    { BonusArmorPassive: 0.1, BonusArmorPassiveMultiplier: 3, ThunderclapBuffDuration: 5 }),
    spell('Landslide', { EDamageCalc: calc(num(60), stat(0.6), stat(0.4, 1)) }),
  ])
  stats.armor = 100
  scenario.attacker.conditions = { graniteShield: true }
  scenario.combo = [{ key: 'W' }, { key: 'E', conditions: { graniteShield: false } }, { key: 'AA', delay: 5 }]
  // W armor 130. E armor 110. No splash at expiry.
  expect(run('W').combo.events.map(e => e.damage)).toEqual([120, 69.5, 64.5])
  expect(run().combo.total).toBeCloseTo(254 + 164 + 120)
  expect(run('W', 'AA').combo.total).toBeCloseTo(254 + 120 + 64.5)
})

it('Janna computes W movement and removes the AD bonus at shield expiry', () => {
  const { scenario, stats, run, data } = trial(40, [
    spell('SowTheWind', { TotalMS: linear(0.06, 0.0002), TotalDamage: linear(55, 0.5) }),
    spell('TailwindSelf', {}, { MSBonusMagicDamage: 0.3 }),
    spell('EyeOfTheStorm', { TotalAD: linear(10, 0.1) }, { ShieldDuration: 4 }),
  ])
  Object.assign(stats, { movespeed: 325 })
  data.resolveBuild = ({ side }) => side === 'target' ? {} : {
    bonus: { abilityPower: 100, attackDamage: 20 }, moveSpeedFlat: 0, moveSpeedPercent: 0,
  }
  scenario.attacker.conditions = { selfShield: true, bonusMoveSpeed: 999 }
  // 325*.08*.3=7.8 magic. Only first attack gets 10+10 AD.
  scenario.combo = [{ key: 'E' }, { key: 'AA' }, { key: 'AA', delay: 4 }]
  expect(run().combo.total).toBeCloseTo(140 + 120 + 2 * 7.8)
  expect(run('W').combo.total).toBeCloseTo(105 + 7.8)
  // With 0 AP and W1, (325+75)*(1+.44+.06) = 600, capped to 530.
  data.resolveBuild = () => ({ moveSpeedFlat: 75, moveSpeedPercent: 0.44 })
  expect(run('W').combo.total).toBeCloseTo(55 + (530 - 325) * 0.3)
  data.resolveBuild = () => ({ moveSpeedFlat: 75 })
  expect(run('W').combo.reason).toBe('stats')
  data.resolveBuild = () => ({})
  expect(run('W').combo.total).toBeCloseTo(55 + 999 * 0.3)
  scenario.attacker.items = [{ id: 1001 }]
  expect(run('W').combo.reason).toBe('stats')
})

it('Cho adds Feast health once before computing the R bonus', () => {
  const { scenario, run, data } = setup(31, [
    spell('Feast', { RDamage: calc(num(300), stat(0.5), stat(0.1, 12, 2)) }, { RHealthPerStack: 80 }),
  ])
  scenario.attacker.initial = [{ key: 'feastStacks', stacks: 2 }]
  expect(run('R').combo.total).toBe(300 + 50 + 2 * 80 * 0.1)
  scenario.combo = [{ key: 'AA', conditions: { feastStacks: 0 } }]
  expect(run().combo.reason).toBe('stacks')
  delete scenario.attacker.initial
  scenario.attacker.conditions = { feastStacks: 2 }
  data.resolveBuild = ({ side }) => side === 'target' ? {} : {
    bonus: { health: 600 },
    onCast: c => ({ hits: [{ type: 'physical', amount: 0.01 * c.attacker.health }] }),
  }
  // Legacy preset also supplies Titanic with 1000 + 600 + 160 health.
  expect(run('AA').combo.total).toBeCloseTo(100 + 17.6)
})

it('Ashe reads Frost and Focus independently and expires the flurry', () => {
  const { scenario, run, data } = setup(22, [
    spell('AshePassive', { DamageBonus: calc(num(1), stat(1, 8)) }, { SlowDuration: 2 }),
    spell('AsheQ', { EmpoweredDamage: calc(stat(1.1, 2)) }, { MaxStacks: 4, StackDuration: 4, StackFalloffDuration: 1, BuffDuration: 6, BonusAS: 20, ShotsPerStrike: 5 }),
  ], { critChance: 0.5 })
  scenario.attacker.initial = [{ key: 'focus', stacks: 4, remaining: 2 }]
  scenario.combo = [{ key: 'Q' }, { key: 'AA' }, { key: 'AA' }, { key: 'AA', delay: 6 }]
  const speeds: number[] = []
  data.resolveBuild = ({ side }) => side === 'target' ? {} : {
    bonus: { critChance: 0.5 },
    onCast(c, hits) {
      if (c.key === 'AA') {
        expect(hits.filter(h => h.onHit)).toHaveLength(1)
        speeds.push(c.attacker.attackSpeed)
      }
      return {}
    },
  }
  expect(run().combo.total).toBeCloseTo(22 + 4 * 33 + 165 + 100)
  expect(speeds.slice(1, 4)).toEqual([1.2, 1.2, 1])
  scenario.targets[0]!.marks = [{ key: 'frost', stacks: 1, remaining: 2 }]
  expect(run().combo.total).toBeCloseTo(165 + 165 + 100)
  scenario.attacker.items = [{ id: 3071 }]
  expect(run().combo.reason).toBe('timing')
  scenario.attacker.items = []
  scenario.attacker.initial[0]!.remaining = 1
  scenario.combo = [{ key: 'AA', delay: 1.2 }, { key: 'Q' }, { key: 'AA' }]
  expect(run().combo.total).toBeCloseTo(150 + 165)
})

it('Garen uses the permanent item fraction, excluding temporary speed', () => {
  const { scenario, run, data } = setup(86, [spell('GarenE', { TotalDamage: linear(4, 0, 0.4) }, {
    NumTicks: 7, ASPerTick: 0.25, Duration: 3, StacksToShred: 6,
    ShredDuration: 6, ShredAmount: 0.25, NearestEnemyBonus: 0.25,
  })], { attackSpeed: 0.6 })
  scenario.attacker.conditions = { itemAttackSpeed: 0.25 }
  expect(run('E').combo.total).toBe(8 * (4 + 40) * 1.25)
  // An explicit zero from the resolver overrides a stale .25 in the save.
  data.resolveBuild = () => ({ itemAttackSpeed: 0 })
  expect(run('E').combo.total).toBe(7 * 55)
  data.resolveBuild = () => ({ itemAttackSpeed: 0.25 })
  scenario.targets[0]!.armor = 100
  // Refresh on spin seven: 3*7/8 + 6 = 8.625. The last AA sees full armor.
  scenario.combo = [{ key: 'E' }, { key: 'AA', delay: 8.624 }, { key: 'AA', delay: 0.001 }]
  expect(run().combo.total).toBeCloseTo(6 * 55 / 2 + (2 * 55 + 100) / 1.75 + 100 / 2)
})

it('Static Field uses total mana and shocks one second later', () => {
  const { stats, scenario, run } = trial(53, [
    spell('StaticField', { PassiveDamage: calc(num(50), stat(0.3),
      { __type: 'AbilityResourceByCoefficientCalculationPart', mCoefficient: 0.02 }) }, { ZapCountdown: 1 }),
  ])
  Object.assign(stats, { mp: 500, mpperlevel: 0 })
  scenario.attacker.conditions = { staticReady: true }
  expect(run('AA').combo.events.map(e => [e.time, e.damage])).toEqual([[0, 120], [1, 50 + 30 + 10]])
})
