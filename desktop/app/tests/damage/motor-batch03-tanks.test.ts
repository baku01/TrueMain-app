import { expect, it } from 'vitest'
import { deathsGrasp, ornn as ornnKit } from '~/utils/damage/champions/batch03-tanks'
import type { Cast } from '~/utils/damage/champions/rule'
import type { CombatStats } from '~/utils/damage'
import { calc, champion, modified, named, num, setup, spell, stat } from './motor-fixtures'

// Level 11, rank one, target of 3000 HP without resists, unless a test says otherwise.
const all = (value: number) => Array<number>(5).fill(value)
const byName = (mStat: number, mDataValue: string, mStatFormula = 0) =>
  ({ __type: 'StatByNamedDataValueCalculationPart', mStat, mDataValue, mStatFormula })
const interp = (mStartValue: number, mEndValue: number) =>
  ({ __type: 'ByCharLevelInterpolationCalculationPart', mStartValue, mEndValue })
const breakpoints = (mLevel1Value: number, mInitialBonusPerLevel: number, at: [number, number][]) => ({
  __type: 'ByCharLevelBreakpointsCalculationPart', mLevel1Value, mInitialBonusPerLevel,
  mBreakpoints: at.map(([mLevel, mBonusPerLevelAtAndAfter]) => ({ mLevel, mBonusPerLevelAtAndAfter })),
})

// 150 AD, 100 AP.
const mordekaiser = () => setup(82, [
  spell('MordekaiserPassive', {
    AuraDamagePerStack: calc(num(5), stat(0.3)), PercentHealthForAura: calc(interp(1, 5)), BonusAPAuto: calc(stat(0.4)),
  }, { CombatTrackingDuration: 4, MaximumStacks: 3 }),
  spell('MordekaiserQ', {
    QDamage: calc(named('QBaseDamage'), breakpoints(0, 0, [[10, 7]]), stat(1.2, 2, 2), stat(0.7)),
    EmpoweredDamageTooltip: modified('QDamage', named('IsolationScalar')),
  }, { QBaseDamage: [80, 115, 150, 185, 220], IsolationScalar: [1.3, 1.35, 1.4, 1.45, 1.5] }),
  spell('MordekaiserE', { TotalDamage: calc(named('Damage'), stat(0.45)) },
    { Damage: [60, 80, 100, 120, 140], DelayBeforeMovement: all(0.5), MagicPen: [0.05, 0.075, 0.1, 0.125, 0.15] }),
], { abilityPower: 100, attackDamage: 50 })

// (5 + 30 + (1 + 4 x 10/17)% of 3000) a second, for the four seconds the stacks last.
const burn = 4 * (35 + (1 + 4 * 10 / 17) * 30)

it('Mordekaiser hits a lone target harder and burns from the third hit', () => {
  const { scenario, run } = mordekaiser()
  // Q = (80 + 14 + 60 + 70) x 1.3. AA = 150 + 40.
  expect(run('Q').combo.total).toBeCloseTo(291.2)
  expect(run('AA').combo.total).toBeCloseTo(190)
  // R deals nothing and closes the line: the stats it steals are not computed.
  expect(run('R').line('R').state).toBe('noDamage')
  expect(run('Q', 'R').combo.total).toBeCloseTo(291.2)
  expect(run('R', 'Q').combo.reason).toBe('effect')
  scenario.attacker.conditions = { multipleTargets: true, stacks: 2 }
  expect(run('Q').combo.total).toBeCloseTo(224 + burn)
  scenario.attacker.conditions = { stacks: 2 }
  expect(run('AA').combo.total).toBeCloseTo(190 + burn)
  scenario.attacker.level = 16
  scenario.attacker.ranks.Q = 5
  scenario.attacker.conditions = {}
  // (220 + 49 + 130) x 1.5.
  expect(run('Q').combo.total).toBeCloseTo(598.5)
})

it('Mordekaiser does not count the claw before it lands', () => {
  const { scenario, run } = mordekaiser()
  scenario.attacker.conditions = { stacks: 1 }
  scenario.combo = [{ key: 'E' }, { key: 'AA', delay: 1 }]
  // E = 60 + 45.
  expect(run().combo.total).toBeCloseTo(105 + 190 + burn)
  scenario.combo = [{ key: 'E' }, { key: 'AA', delay: 0.25 }]
  expect(run().combo.reason).toBe('timing')
})

it("Death's Grasp stacks its magic penetration on the build's", () => {
  const numbers = champion({}, [spell('MordekaiserE', {}, { MagicPen: [0.05, 0.075, 0.1, 0.125, 0.15] })])
  const stats = { magicPenPercent: 0.4 } as CombatStats
  deathsGrasp(stats, { Q: 0, W: 0, E: 1, R: 0 }, numbers)
  expect(stats.magicPenPercent).toBeCloseTo(0.43)
})

// 150 AD, 100 AP.
const sion = () => setup(14, [
  spell('SionQ', {
    MinDamageTotal: calc(named('LowDamage'), byName(2, 'ADRatioMin')),
    MaxDamageTotal: calc(named('HighDamage'), byName(2, 'ADRatioMax')),
  }, {
    LowDamage: [30, 45, 60, 75, 90], ADRatioMin: [0.4, 0.5, 0.6, 0.7, 0.8],
    HighDamage: [90, 155, 220, 285, 350], ADRatioMax: [1.2, 1.5, 1.8, 2.1, 2.4],
  }),
  spell('SionW', { TotalDamage: calc(named('BaseDamage'), stat(0.4)) },
    { BaseDamage: [40, 65, 90, 115, 140], MaxHPDamageRatio: all(14), DetonateRecastCooldown: all(3) }),
  spell('SionE', { TotalDamage: calc(named('BaseDamage'), stat(0.55)) },
    { BaseDamage: [65, 100, 135, 170, 205], ArmorShred: all(25), ArmorShredDuration: all(4) }),
  spell('SionR', {
    MinDamageTotal: calc(named('MinDamage'), stat(0.4, 2, 2)), MaxDamageTotal: calc(named('MaxDamage'), stat(1.2, 2, 2)),
  }, { MinDamage: [150, 300, 450], MaxDamage: [450, 900, 1350] }),
], { abilityPower: 100, attackDamage: 50 })

it('Sion needs the charge stated and detonates his shield once', () => {
  const { scenario, run } = sion()
  expect(run('Q').line('Q').reason).toBe('variant')
  expect(run('R').line('R').reason).toBe('variant')
  // W = 40 + 40 + 14% of 3000.
  expect(run('W').combo.total).toBeCloseTo(500)
  scenario.attacker.conditions = { charged: true, fullCharge: true }
  expect(run('Q').combo.total).toBeCloseTo(270)
  expect(run('R').combo.total).toBeCloseTo(510)
  scenario.attacker.conditions = { charged: false, fullCharge: false }
  expect(run('Q').combo.total).toBeCloseTo(90)
  expect(run('R').combo.total).toBeCloseTo(170)
  scenario.attacker.level = 16
  scenario.attacker.ranks.Q = 5
  scenario.attacker.conditions = { charged: true }
  expect(run('Q').combo.total).toBeCloseTo(710)
})

it('Sion shreds armor with E for what follows', () => {
  const { scenario, run } = sion()
  scenario.targets = [{ kind: 'dummy', health: 3000, armor: 100, magicResist: 0 }]
  expect(run('AA').combo.total).toBeCloseTo(75)
  // E = 65 + 55. The attack meets 75 armor.
  expect(run('E', 'AA').combo.total).toBeCloseTo(120 + 150 * 100 / 175)
})

// Living Forge is on: 50 bonus armor and 25 bonus magic resist become 55 and 27.5.
const ornn = () => setup(516, [
  spell('OrnnP', {}, { BaseStatAmp: 0.1 }),
  spell('OrnnQ', { TotalDamage: calc(named('BaseDamage'), stat(1.1, 2)) }, { BaseDamage: [20, 45, 70, 95, 120] }),
  spell('OrnnW', { BrittlePercentMaxHPCalc: calc(interp(0.09, 0.17)) }, {
    NumberOfTicks: all(5), BreathDuration: all(0.75), BrittleDuration: all(3),
    MinimumDamagePerTick: [16, 26, 36, 46, 56], PercentHPPerTick: [0.024, 0.026, 0.028, 0.03, 0.032],
  }),
  spell('OrnnE', {}, { BaseDamage: [80, 125, 170, 215, 260], ArmorRatio: all(0.4), MRRatio: all(0.4) }),
  spell('OrnnR', { RDamageCalc: calc(named('RBaseDamage'), stat(0.2)) },
    { RBaseDamage: [125, 175, 225], RCastRange: all(2500) }),
], { armor: 50, magicResist: 25 })

const brittleAt11 = (0.09 + 0.08 * 10 / 17) * 3000

it('Ornn breaks the Brittle his breath leaves with one attack or a knock up', () => {
  const { scenario, run } = ornn()
  // Q = 20 + 110. W = 5 x 2.4% of 3000. E = 80 + 22 + 11.
  expect(run('Q').combo.total).toBeCloseTo(130)
  expect(run('W').combo.total).toBeCloseTo(360)
  expect(run('E').combo.total).toBeCloseTo(113)
  scenario.combo = [{ key: 'W' }, { key: 'AA', delay: 1 }, { key: 'AA', delay: 1 }]
  expect(run().combo.total).toBeCloseTo(360 + brittleAt11 + 200)
  scenario.attacker.conditions = { wall: true }
  scenario.combo = [{ key: 'W' }, { key: 'E', delay: 1 }]
  expect(run().combo.total).toBeCloseTo(360 + 113 + brittleAt11)
})

it('Ornn states the headbutt, and the elemental leaves no instant for a later attack', () => {
  const { scenario, run } = ornn()
  expect(run('R').line('R').reason).toBe('variant')
  scenario.attacker.conditions = { redirected: false }
  expect(run('R').combo.total).toBeCloseTo(125)
  expect(run('R', 'AA').combo.reason).toBe('timing')
  // A knock up spends the same Brittle. Without the wall nothing asks for it.
  expect(run('R', 'E').combo.total).toBeCloseTo(125 + 113)
  scenario.attacker.conditions = { redirected: false, wall: true }
  expect(run('R', 'E').combo.reason).toBe('timing')
  scenario.attacker.conditions = { redirected: true }
  expect(run('R').combo.total).toBeCloseTo(250 + brittleAt11)
})

it('Ornn holds the minimum breath damage and refuses masterwork builds', () => {
  const { scenario, run } = ornn()
  scenario.attacker.level = 16
  scenario.attacker.ranks.W = 5
  // 3.2% of 500 is under the 56 floor.
  scenario.targets = [{ kind: 'dummy', health: 500, armor: 0, magicResist: 0 }]
  expect(run('W').combo.total).toBeCloseTo(280)
  const forged = { level: 13, equipped: true } as Cast
  for (const key of ['AA', 'Q', 'E'] as const) expect(() => ornnKit[key]!(forged)).toThrow()
})

// 150 AD, 100 AP, 300 bonus HP.
const volibear = () => setup(106, [
  spell('VolibearP', {
    ChainLightningDamage: calc(breakpoints(11, 1, [[4, 2], [7, 3], [14, 4]]), stat(0.45), stat(0.2, 2, 2)),
    AttackSpeedCalc: calc(named('PAttackSpeed'), stat(0.0004)),
  }, { BuffDuration: 6, PAttackSpeed: 0.05 }),
  spell('VolibearQ', {}, { BaseDamage: [10, 20, 30, 40, 50], BonusADRatio: all(1.6) }),
  spell('VolibearW', { TotalDamage: calc(named('BaseDamage'), stat(1.1, 2), stat(0.06, 12, 2)) }, {
    BaseDamage: [5, 30, 55, 80, 105], BonusHealthRatio: all(0.06), MarkDuration: all(8),
    W2DamageMultiplier: all(1.5), W2BonusADDamageMultiplier: all(0.0025),
  }),
  spell('VolibearE', { TotalDamageTooltip: calc(named('BaseDamage'), stat(0.7)) },
    { BaseDamage: [80, 110, 140, 170, 200], PercentDamage: [0.11, 0.12, 0.13, 0.14, 0.15] }),
  spell('VolibearR', { SweetSpotDamageTooltip: calc(named('SweetSpotDamage'), stat(1.25), stat(2.5, 2, 2)) },
    { SweetSpotDamage: [300, 500, 700], HealthAmount: [175, 350, 525], TransformDuration: all(12) }),
], { abilityPower: 100, attackDamage: 50, health: 300 })

// Lightning at level 11: 34 + 45 + 10.
const claws = 89

it('Volibear bites the wounded target and grows with Stormbringer', () => {
  const { scenario, run } = volibear()
  // Q = 150 + 10 + 80. W = 5 + 165 + 18. E = 80 + 70 + 11% of 3000. R = 300 + 125 + 125.
  expect(run('Q').combo.total).toBeCloseTo(240)
  expect(run('W').combo.total).toBeCloseTo(188)
  expect(run('E').combo.total).toBeCloseTo(480)
  expect(run('R').combo.total).toBeCloseTo(550)
  scenario.combo = [{ key: 'W' }, { key: 'W', delay: 5 }]
  expect(run().combo.total).toBeCloseTo(188 + 188 * 1.625)
  scenario.combo = [{ key: 'R' }, { key: 'W', delay: 1 }]
  expect(run().combo.total).toBeCloseTo(550 + 188 + 10.5)
})

it('Volibear arms his claws on the fifth stack, counting E only once it lands', () => {
  const { scenario, run } = volibear()
  expect(run('AA').combo.total).toBeCloseTo(150)
  scenario.attacker.conditions = { stacks: 4 }
  expect(run('AA').combo.total).toBeCloseTo(150 + claws)
  expect(run('Q').combo.total).toBeCloseTo(240 + claws)
  scenario.attacker.conditions = { stacks: 3 }
  scenario.combo = [{ key: 'E' }, { key: 'AA', delay: 1 }]
  expect(run().combo.total).toBeCloseTo(480 + 150)
  scenario.combo = [{ key: 'E' }, { key: 'AA', delay: 2.5 }]
  expect(run().combo.total).toBeCloseTo(480 + 150 + claws)
  scenario.attacker.level = 16
  scenario.attacker.ranks.W = 5
  scenario.attacker.conditions = { stacks: 4 }
  // W = 105 + 165 + 18. Lightning = 52 + 45 + 10.
  expect(run('W').combo.total).toBeCloseTo(288 + 107)
})

it('Volibear attacks faster with each stack, declared ones included', () => {
  const { scenario, stats, data, run } = volibear()
  Object.assign(stats, {
    attackdamage: 65, attackdamageperlevel: 3.5, attackspeed: 0.625, attackspeedperlevel: 2, attackspeedratio: 0.7,
  })
  const power = (abilityPower: number) => {
    data.resolveBuild = ({ side }) => side === 'attacker' ? { bonus: { abilityPower } } : {}
  }
  power(0)
  // Level 11: 95.7125 AD, 0.74785 attacks a second and 0.035 more per stack. The sixth attack lands at 5.88 s.
  // Lightning of 34 on the last two.
  expect(run('AA').fight.total).toBeCloseTo(6 * 95.7125 + 2 * 34)
  power(100)
  // 9% a stack and 45 more damage: the sixth attack lands at 5.39 s.
  expect(run('AA').fight.total).toBeCloseTo(6 * 95.7125 + 2 * 79)
  power(0)
  // Five stacks from the start: 0.92285 attacks a second, the sixth at 5.42 s.
  scenario.attacker.conditions = { stacks: 5 }
  expect(run('AA').fight.total).toBeCloseTo(6 * (95.7125 + 34))
})

it('Stormbringer gives its health to the build, not only to W', () => {
  const { scenario, data, run } = volibear()
  const seen: number[] = []
  data.resolveBuild = ({ side }) => side === 'attacker'
    ? { bonus: { health: 300 }, onCast: ({ attacker }) => { seen.push(attacker.health); return {} } }
    : {}
  scenario.combo = [{ key: 'AA' }, { key: 'R' }, { key: 'AA', delay: 1 }, { key: 'AA', delay: 11 }]
  expect(run().combo.reason).toBeNull()
  // 1000 and 300, then 175 more until the twelfth second.
  expect(new Set(seen)).toEqual(new Set([1300, 1475]))
  scenario.attacker.items = [{ id: 4633 }]
  expect(run().combo.reason).toBe('effect')
})

it('Sion adds the declared health of Soul Furnace, and says when nothing was declared', () => {
  const { scenario, data, run } = sion()
  let health = 0
  data.resolveBuild = ({ side }) => side === 'attacker'
    ? { onCast: ({ attacker }) => { health = attacker.health; return {} } }
    : {}
  const none = 'Health stored by Soul Furnace: 0, not declared'
  expect(run('AA').combo.assumptions).toContain(none)
  expect(health).toBe(1000)
  scenario.attacker.conditions = { soulHealth: 1000 }
  expect(run('AA').combo.assumptions).not.toContain(none)
  expect(health).toBe(2000)
  scenario.attacker.items = [{ id: 2501 }]
  expect(run('AA').combo.reason).toBe('effect')
  scenario.attacker.items = []
  scenario.attacker.conditions = { soulHealth: 1.5 }
  expect(run('AA').combo.reason).toBe('stacks')
  scenario.attacker.conditions = {}
  scenario.combo = [{ key: 'AA', conditions: { soulHealth: 500 } }]
  expect(run().combo.reason).toBe('stacks')
})
