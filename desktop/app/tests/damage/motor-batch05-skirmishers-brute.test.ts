import { expect, it } from 'vitest'
import { calc, modified, named, num, setup, spell, stat } from './motor-fixtures'

const all = (value: number) => Array<number>(5).fill(value)
const byName = (mDataValue: string, mStat = 0, mStatFormula = 0) =>
  ({ __type: 'StatByNamedDataValueCalculationPart', mStat, mDataValue, mStatFormula })

// Every champion: 100 base + 50 bonus AD, level 11, 3000 HP dummy, no resists.
const olaf = () => setup(2, [
  spell('OlafAxeThrowCast', { TotalDamage: calc(named('BaseDamage'), stat(1, 2, 2)) },
    { BaseDamage: [70, 120, 170, 220, 270], DebuffDuration: all(4), ShredAmount: all(0.2) }),
  spell('OlafFrenziedStrikes', {}, { Attackspeed: [0.4, 0.5, 0.6, 0.7, 0.8], Duration: all(5) }),
  spell('OlafRecklessStrike', { TotalDamage: calc(named('BaseDamage'), stat(0.5, 2)) },
    { BaseDamage: [70, 115, 160, 205, 250], ChampionRefresh: all(1) }),
  spell('OlafRagnarok', {}, {
    FlatAD: [10, 20, 30, 40, 50], PercentTotalADAmp: all(0.25), Duration: all(3), DurationExtension: all(2.5),
  }),
], { attackDamage: 50 })

it('Olaf breaks armor with Undertow', () => {
  const { scenario, run } = olaf()
  // Q = 70 + 50. E = 70 + 0.5 x 150.
  expect(run('Q').combo.total).toBeCloseTo(120)
  expect(run('E').combo.total).toBeCloseTo(145)
  scenario.targets[0]!.armor = 100
  expect(run('Q', 'AA').combo.total).toBeCloseTo(60 + 150 * 100 / 180)
  scenario.combo = [{ key: 'Q' }, { key: 'AA', delay: 4 }]
  expect(run().combo.total).toBeCloseTo(60 + 75)
})

it('Olaf raises all attack damage during Ragnarok, and hits keep it up', () => {
  const { scenario, run } = olaf()
  // (150 + 10) x 1.25 = 200.
  expect(run('R', 'AA').combo.total).toBeCloseTo(200)
  expect(run('R', 'E').combo.total).toBeCloseTo(170)
  scenario.combo = [{ key: 'R' }, { key: 'AA', delay: 2 }, { key: 'AA', delay: 2 }]
  expect(run().combo.total).toBeCloseTo(400)
  scenario.combo = [{ key: 'R' }, { key: 'AA', delay: 3.5 }]
  expect(run().combo.total).toBeCloseTo(150)
})

const hecarim = () => setup(120, [
  spell('HecarimRapidSlash', {
    Damage: calc(named('BaseDamage'), byName('BaseDamageBonusAD', 2, 2)),
    RampageBonusDamagePerc: calc(named('RampageBonusRatio'), stat(0.03, 2, 2)),
  }, {
    BaseDamage: [60, 90, 120, 150, 180], BaseDamageBonusAD: all(0.9), RampageBonusRatio: all(3), MaxStacks: all(3),
    BuffDuration: all(8), RampageCooldownReduction: all(0.75),
  }),
  spell('HecarimW', { TotalDamage: calc(named('Damage'), byName('APRatio')) },
    { Damage: [80, 120, 160, 200, 240], APRatio: all(0.8), TickTime: all(0.5), BuffDuration: all(4) }),
  spell('HecarimRamp', {
    MinDamage: calc(named('MinBaseDamage'), byName('BonusADRatio', 2, 2)),
    MaxDamage: modified('MinDamage', num(2)),
  }, { MinBaseDamage: [30, 45, 60, 75, 90], BonusADRatio: all(0.5), Duration: all(4) }),
  spell('HecarimUlt', { DamageDone: calc(named('BaseDamage'), byName('APRatio')) },
    { BaseDamage: [150, 250, 350, 450, 550], APRatio: all(1) }),
], { abilityPower: 100, attackDamage: 50 })

it('Hecarim builds Rampage stacks, three at most', () => {
  const { scenario, run } = hecarim()
  // Q = 60 + 45, then 4.5% more for each stack.
  expect(run('Q').combo.total).toBeCloseTo(105)
  expect(run('Q', 'Q').combo.total).toBeCloseTo(105 * 2.045)
  expect(run('Q', 'Q', 'Q', 'Q', 'Q').combo.total).toBeCloseTo(105 * 5.405)
  scenario.combo = [{ key: 'Q' }, { key: 'Q', delay: 9 }]
  expect(run().combo.total).toBeCloseTo(210)
  scenario.combo = [{ key: 'Q' }, { key: 'Q', delay: 8.5 }]
  expect(run().combo.reason).toBe('timing')
})

it('Hecarim adds Devastating Charge to the next attack only', () => {
  const { scenario, run } = hecarim()
  // W = 80 + 80. R = 150 + 100. E = 150 + 30 + 25, twice that part at full distance.
  expect(run('W').combo.total).toBeCloseTo(160)
  expect(run('R').combo.total).toBeCloseTo(250)
  expect(run().line('E').total).toBeCloseTo(205)
  expect(run('E', 'AA', 'AA').combo.total).toBeCloseTo(355)
  expect(run('E', 'Q').combo.reason).toBe('timing')
  scenario.attacker.conditions = { charged: true }
  expect(run('E', 'AA').combo.total).toBeCloseTo(260)
  scenario.attacker.conditions = {}
  // Stated at the press, the charge is kept for the attack that lands it, unless that step says otherwise.
  scenario.combo = [{ key: 'E', conditions: { charged: true } }, { key: 'AA' }]
  expect(run().combo.total).toBeCloseTo(260)
  expect(run().combo.assumptions).toContain('E: its damage comes with the next attack')
  scenario.attacker.conditions = { charged: false }
  expect(run().combo.total).toBeCloseTo(260)
  scenario.combo = [{ key: 'E', conditions: { charged: true } }, { key: 'AA', conditions: { charged: false } }]
  expect(run().combo.total).toBeCloseTo(205)
  scenario.crit = 'always'
  expect(run('E', 'AA').combo.total).toBeCloseTo(355)
})
