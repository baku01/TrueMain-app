import { expect, it } from 'vitest'
import { createResolveBuild } from '~/utils/damage/build'
import { item, RUNE_TREE } from '../kit-fixtures'
import { calc, modified, named, num, setup, spell, stat } from './motor-fixtures'

const all = (value: number) => Array<number>(5).fill(value)
const byName = (mDataValue: string, mStat = 0, mStatFormula = 0) =>
  ({ __type: 'StatByNamedDataValueCalculationPart', mStat, mDataValue, mStatFormula })
const interp = (mStartValue: number, mEndValue: number) =>
  ({ __type: 'ByCharLevelInterpolationCalculationPart', mStartValue, mEndValue })
const bySub = (mStat: number, mSubpart: unknown) => ({ __type: 'StatBySubPartCalculationPart', mStat, mSubpart })
const sum = (...mSubparts: unknown[]) => ({ __type: 'SumOfSubPartsCalculationPart', mSubparts })
/** A step up of the same size at levels 6, 11 and 16. */
const steps = (mLevel1Value: number, step: number) => ({
  __type: 'ByCharLevelBreakpointsCalculationPart', mLevel1Value,
  mBreakpoints: [6, 11, 16].map(mLevel => ({ mLevel, mAdditionalBonusAtThisLevel: step })),
})
/** A spell with effect amounts, given as their one-based index and five ranks. */
function withEffect(base: ReturnType<typeof spell>, index: number, values: number[]) {
  const mEffectAmount = Array.from({ length: index }, (_, i) => i === index - 1 ? { value: [0, ...values] } : null)
  return { ...base, mSpell: { ...base.mSpell, mEffectAmount } }
}

// Every champion: 100 base + 50 bonus AD, level 11, 3000 HP dummy, no resists.
const jarvan = () => setup(59, [
  spell('JarvanIVMartialCadence', { TooltipCooldown: calc(steps(6, -1)) },
    { TooltipCurrentHealthDamage: all(0.08), MinimumCadenceDamage: all(20) }),
  withEffect(spell('JarvanIVDragonStrike', { TotalDamage: calc(named('BaseDamage'), stat(1.45, 2, 2)) },
    { BaseDamage: [90, 130, 170, 210, 250], BaseARShred: [0.1, 0.14, 0.18, 0.22, 0.26] }), 3, all(3)),
  withEffect(spell('JarvanIVDemacianStandard', {
    TotalDamage: calc({ __type: 'EffectValueCalculationPart', mEffectIndex: 2 }, byName('APRatio')),
  }, {
    APRatio: all(0.8), BaseAuraAS: [0.2, 0.225, 0.25, 0.275, 0.3], Effect4Amount: all(8),
    PermanentAttackSpeed: [0.2, 0.225, 0.25, 0.275, 0.3],
  }), 2, [80, 120, 160, 200, 240]),
  spell('JarvanIVCataclysm', { DamageCalc: calc(named('BaseDamage'), stat(1.8, 2, 2)) },
    { BaseDamage: [200, 325, 450, 575, 700] }),
], { abilityPower: 100, attackDamage: 50 })

it('Jarvan IV takes current health with his first attack, then waits', () => {
  const { scenario, run } = jarvan()
  // 150 + 8% of 3000.
  expect(run('AA').combo.total).toBeCloseTo(390)
  expect(run('AA', 'AA').combo.total).toBeCloseTo(540)
  // Level 11 waits 4 s. The second time, 8% of 2610.
  scenario.combo = [{ key: 'AA' }, { key: 'AA', delay: 3.9 }]
  expect(run().combo.total).toBeCloseTo(540)
  scenario.combo = [{ key: 'AA' }, { key: 'AA', delay: 4 }]
  expect(run().combo.total).toBeCloseTo(390 + 150 + 208.8)
  scenario.attacker.level = 16
  scenario.combo = [{ key: 'AA' }, { key: 'AA', delay: 3 }]
  expect(run().combo.total).toBeCloseTo(390 + 150 + 208.8)
})

it('Jarvan IV breaks armor after Q, and his standard and arena hit once', () => {
  const { scenario, run } = jarvan()
  // Q = 90 + 1.45 x 50. E = 80 + 0.8 x 100. R = 200 + 1.8 x 50.
  expect(run('Q').combo.total).toBeCloseTo(162.5)
  expect(run('E').combo.total).toBeCloseTo(160)
  expect(run('R').combo.total).toBeCloseTo(290)
  scenario.targets[0]!.armor = 100
  // Half of Q, then 90 armor left: the attack and 8% of the 2918.75 remaining.
  expect(run('Q', 'AA').combo.total).toBeCloseTo(81.25 + (150 + 233.5) / 1.9)
  scenario.targets[0]!.armor = 0
  scenario.attacker.ranks.Q = 5
  expect(run('Q').combo.total).toBeCloseTo(322.5)
})

const xin = () => setup(5, [
  spell('XinZhaoP', { TotalDamage: calc(bySub(2, steps(0.15, 0.15)), bySub(0, steps(0.05, 0.05))) }),
  spell('XinZhaoQ', { BonusDamage: calc(named('BaseDamage'), byName('BADRatio', 2, 2)) },
    { BaseDamage: [15, 30, 45, 60, 75], BADRatio: all(0.45) }),
  spell('XinZhaoW', {
    SlashDamage: calc(named('SlashBaseDamage'), stat(0.3, 2)),
    ThrustDamage: {
      ...calc(named('ThrustBaseDamage'), stat(0.9, 2), stat(0.65)),
      mMultiplier: sum(num(1), byName('CritChanceAmp', 8)),
    },
  }, {
    SlashBaseDamage: [30, 40, 50, 60, 70], ThrustBaseDamage: [50, 85, 120, 155, 190], CritChanceAmp: all(0.333),
    HitNum: all(4), DelayTime: all(0.05),
  }),
  spell('XinZhaoE', { ChargeDamage: calc(named('BaseDamage'), byName('APRatio')) }, {
    BaseDamage: [50, 75, 100, 125, 150], APRatio: all(1.2), ASMod: [0.38, 0.46, 0.54, 0.62, 0.7],
    ASDuration: all(5), APToASRatio: all(0.001), PermanentASToASRatio: all(4),
  }),
  spell('XinZhaoR', { TotalDamage: calc(named('BaseDamage'), stat(1, 2, 2), stat(1.1)) },
    { BaseDamage: [75, 175, 275, 375, 475], PercentCurrentHealthDamage: all(0.15) }),
], { abilityPower: 100, attackDamage: 50 })

// 45% of 150 AD and 15% of 100 AP at level 11.
const third = 82.5

it('Xin Zhao deals Determination on every third attack or strike', () => {
  const { scenario, run } = xin()
  expect(run('AA', 'AA', 'AA').combo.total).toBeCloseTo(450 + third)
  // W = slashes of 30 + 45, thrust of 50 + 135 + 65: two stacks.
  expect(run('W').combo.total).toBeCloseTo(325)
  scenario.attacker.conditions = { stacks: 1 }
  expect(run('W').combo.total).toBeCloseTo(325 + third)
  scenario.attacker.conditions = { stacks: 2 }
  expect(run('AA').combo.total).toBeCloseTo(150 + third)
  scenario.attacker.level = 16
  expect(run('AA').combo.total).toBeCloseTo(150 + 110)
})

it('Xin Zhao adds to three attacks with Q and takes current health with R', () => {
  const { scenario, run } = xin()
  // Q = 15 + 0.45 x 50 on each attack. E = 50 + 120. R = 75 + 50 + 110 + 15% of 3000.
  expect(run('Q', 'AA', 'AA', 'AA').combo.total).toBeCloseTo(3 * 187.5 + third)
  expect(run().line('Q').total).toBeCloseTo(187.5)
  expect(run('E').combo.total).toBeCloseTo(170)
  expect(run('R').combo.total).toBeCloseTo(685)
  // R waits for the thrust, and reads the 2675 left.
  expect(run('W', 'R').combo.total).toBeCloseTo(325 + 235 + 401.25)
  scenario.combo = [{ key: 'W' }, { key: 'R', delay: 0.5 }]
  expect(run().combo.reason).toBe('timing')
  scenario.combo = [{ key: 'W' }, { key: 'R', delay: 0.6 }]
  expect(run().combo.total).toBeCloseTo(325 + 235 + 401.25)
  scenario.attacker.ranks.Q = 5
  expect(run().line('Q').total).toBeCloseTo(150 + 97.5)
})

it('Xin Zhao takes Plated Steelcaps on the Q bonus as on the attack', () => {
  const { data, scenario, stats, run } = xin()
  // 149.33 attack damage, 60 of it bonus. Q5 adds 75 + 0.45 x 60. Then 25 armor and 10% less.
  stats.attackdamage = 89.33
  const shop = { 3047: item(3047, { description: '<stats>25 Armor</stats><passive>Effect</passive>' }) }
  const dressed = createResolveBuild(data.patch, shop, RUNE_TREE, data.champions, 'en')
  data.resolveBuild = request => request.side === 'attacker' ? { bonus: { attackDamage: 60 } } : dressed(request)
  scenario.targets[0]!.items = [{ id: 3047 }]
  scenario.attacker.conditions = { melee: true }
  scenario.attacker.ranks.Q = 5
  expect(run().line('Q').total).toBeCloseTo((149.33 + 102) * 0.9 / 1.25)
})

const warwick = () => setup(19, [
  spell('WarwickP', { OnHitDamage: calc(interp(6, 55), byName('ADRatio', 2, 2), byName('APRatio')) },
    { ADRatio: all(0.15), APRatio: all(0.1) }),
  spell('WarwickQ', { BaseBiteDamage: calc(byName('ADRatio', 2), stat(1)) },
    { ADRatio: all(1.2), TargetPercentHPDamage: [6, 7, 8, 9, 10] }),
  spell('WarwickW', {}, {
    PassiveASBonus: [70, 80, 90, 100, 110], PassiveASDuration: all(1.25), Duration: all(8),
  }),
  spell('WarwickR', { DamageCumulative: calc(named('RBaseDamage'), stat(1.67, 2, 2)) },
    { RBaseDamage: [175, 350, 525, 700, 875], RDuration: all(1.5) }),
], { abilityPower: 100, attackDamage: 50 })

// Level 11: 6 + 49 x 10/17, plus 0.15 x 50 and 0.1 x 100.
const hunger = 52.3235

it('Warwick adds Eternal Hunger to attacks, the bite and three parts of R', () => {
  const { scenario, run } = warwick()
  expect(run('AA').combo.total).toBeCloseTo(150 + hunger)
  expect(run('AA').combo.byType?.magic).toBeCloseTo(hunger)
  // Q = 1.2 x 150 + 100 + 6% of 3000. R = 175 + 83.5.
  expect(run('Q').combo.total).toBeCloseTo(460 + hunger)
  expect(run('R').combo.total).toBeCloseTo(258.5 + 3 * hunger)
  // The attack waits for the 1.5 s of R.
  expect(run('R', 'AA').combo.total).toBeCloseTo(258.5 + 3 * hunger + 150 + hunger)
  scenario.combo = [{ key: 'R' }, { key: 'AA', delay: 1.4 }]
  expect(run().combo.reason).toBe('timing')
  scenario.attacker.level = 18
  scenario.attacker.ranks.R = 3
  // 525 + 83.5, and 55 + 17.5 on hit.
  expect(run('R').combo.total).toBeCloseTo(608.5 + 3 * 72.5)
})

const pantheon = () => setup(80, [
  spell('PantheonQ', {
    TapDamageCalc: calc(named('TapDamage'), stat(1.15, 2, 2)),
    HoldDamageCalc: calc(named('HoldDamage'), stat(1.15, 2, 2), stat(0.5)),
    ExecuteDamageCalcModified: calc(sum(named('HoldDamage'), named('HoldExecuteDamage')), stat(2.3, 2, 2)),
    EmpoweredDamageCalc: calc(interp(20, 240), stat(1.15, 2, 2)),
  }, {
    TapDamage: [70, 100, 130, 160, 190], HoldDamage: [70, 100, 130, 160, 190],
    HoldExecuteDamage: [85, 130, 175, 220, 265], CritHealthThreshold: all(0.2), TapCooldownRefund: all(0.6),
  }),
  spell('PantheonW', {
    MaxHealthDamageCalc: calc(named('MaxHealthDamage'), stat(0.00004, 12, 2), byName('MaxHealthPer100AP')),
    '{1b016817}': calc(bySub(2, interp(0.4, 0.55))),
    EmpoweredDamageMultCalcModified: modified('{1b016817}', num(3)),
  }, {
    MaxHealthDamage: [0.06, 0.065, 0.07, 0.075, 0.08], MaxHealthPer100AP: all(0.00015),
    EmpoweredNumHits: all(3), BuffDuration: all(4),
  }),
  spell('PantheonE', {
    DamageCalc: calc(stat(1, 2)), ShieldDamageCalc: calc(named('ShieldBaseDamage'), stat(1.5, 2, 2)),
  }, { ShieldBaseDamage: [55, 105, 155, 205, 255], ShieldDuration: all(1.5), AttacksPerSecond: all(4) }),
  spell('PantheonR', {
    DamageCalc: calc(named('BaseDamage'), byName('APRatio')),
    MinDamage: modified('DamageCalc', named('EdgeDamageReduction')),
  }, {
    BaseDamage: [300, 500, 700], APRatio: all(1), EdgeDamageReduction: all(0.5),
    ArmorPenetration: [0.1, 0.2, 0.3],
  }),
], { attackDamage: 50 })

// Level 11: 20 + 220 x 10/17, plus 1.15 x 50.
const empowered = 206.912

it('Pantheon arms Mortal Will with five actions', () => {
  const { scenario, run } = pantheon()
  // Q = 70 + 57.5. W = 6% of 3000. E = 150 + 130. R = spear 127.5 + 300.
  expect(run('Q').combo.total).toBeCloseTo(127.5)
  expect(run('W').combo.total).toBeCloseTo(180)
  expect(run('E').combo.total).toBeCloseTo(280)
  expect(run('R').combo.total).toBeCloseTo(427.5)
  scenario.combo = [{ key: 'R', conditions: { center: false } }]
  expect(run().combo.total).toBeCloseTo(277.5)
  scenario.combo = [{ key: 'R' }, { key: 'Q', delay: 4.25 }]
  expect(run().combo.total).toBeCloseTo(427.5 + 127.5 + empowered)
  scenario.attacker.conditions = { stacks: 4 }
  expect(run('Q', 'Q').combo.total).toBeCloseTo(255 + empowered)
  // Armed W: the next attack strikes three times, 3 x (40% to 55% of AD).
  scenario.attacker.conditions = { stacks: 5 }
  expect(run('W', 'AA').combo.total).toBeCloseTo(180 + 219.706)
  // Five casts after the armed one, four or five stacks are held.
  expect(run('Q', 'Q', 'Q', 'Q', 'Q', 'Q').combo.reason).toBe('stacks')
})

it('Pantheon hits harder below a fifth of health', () => {
  const { scenario, run } = pantheon()
  scenario.targets[0]!.health = 150
  // 127.5 leaves 15%: the second Q deals 155 + 2.3 x 50.
  expect(run('Q', 'Q').combo.total).toBeCloseTo(127.5 + 270)
  scenario.targets[0]!.health = 3000
  scenario.attacker.ranks.Q = 5
  expect(run('Q').combo.total).toBeCloseTo(247.5)
})
