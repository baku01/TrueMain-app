import { expect, it } from 'vitest'
import { trial } from './batch-cases'
import { calc, modified, named, num, spell, stat } from './motor-fixtures'

// Values and calculation shapes of the 16.24 files. Level 11, 100 base + 20 bonus AD,
// 100 AP, 3000 HP target without resistances. `trial` lists Q W E R AA.
const scaled = (mDataValue: string, mStat = 0, mStatFormula = 0) =>
  ({ __type: 'StatByNamedDataValueCalculationPart', mStat, mStatFormula, mDataValue })
const flat = (value: number) => [value, value, value, value, value]
const perLevel = (step: number) =>
  ({ __type: 'ByCharLevelFormulaCalculationPart', values: Array.from({ length: 31 }, (_, level) => step * level) })

const jax = () => [
  spell('JaxPassive', {
    AttackSpeedPerStack: calc({
      __type: 'ByCharLevelBreakpointsCalculationPart', mLevel1Value: 0.05,
      mBreakpoints: [4, 7, 10, 13, 16, 19].map(mLevel => ({ mLevel, mAdditionalBonusAtThisLevel: 0.015 })),
    }),
  }, { BuffDuration: 2.5, MaxStacks: 8 }),
  spell('JaxQ', { TotalDamage: calc(named('Damage'), stat(1, 2, 2)) }, { Damage: [65, 105, 145, 185, 225] }),
  spell('JaxW', { TotalDamage: calc(named('Damage'), stat(0.6)) }, { Damage: [50, 85, 120, 155, 190] }),
  spell('JaxE', { TotalDamage: calc(named('BaseDamage'), scaled('APRatio', 0, 2)) }, {
    BaseDamage: [40, 70, 100, 130, 160], APRatio: flat(0.7), PercentHealthDamage: flat(4),
    PercentIncreasedPerDodge: flat(0.2), MaxDodgesForDamageIncrease: flat(5), DodgeDuration: flat(2),
  }),
  spell('JaxR', {
    OnHitDamage: calc(named('PassiveBaseDamage'), stat(0.6)),
    SwingDamageTotal: calc(named('SwingDamageBase'), stat(1, 0, 2)),
  }, { PassiveBaseDamage: [75, 130, 185], SwingDamageBase: [100, 175, 250], Duration: flat(8), PassiveFallOffTime: flat(2.5) }),
]

const leesin = () => [
  spell('LeeSinQOne', {
    InitialDamage: calc(named('Q1BaseDamage'), scaled('Q1ADRatio', 2, 2)),
    RecastDamage: calc(named('Q2BaseDamage'), scaled('Q2ADRatio', 2, 2)),
  }, {
    Q1BaseDamage: [60, 90, 120, 150, 180], Q2BaseDamage: [60, 90, 120, 150, 180],
    Q1ADRatio: flat(0.9), Q2ADRatio: flat(0.9), Q2MaxMissingHealthMod: flat(1), ReactivateTime: flat(3),
  }),
  spell('LeeSinEOne', { InitialDamage: calc(named('E1Damage'), stat(0.9, 2)) }, { E1Damage: [35, 60, 85, 110, 135] }),
  spell('LeeSinR', { Damage: calc(named('BaseDamage'), stat(2, 2, 2)) }, { BaseDamage: [150, 350, 550] }),
]

const vi = () => [
  spell('ViQ', {
    TotalDamage: calc(named('MinDamage'), scaled('ADRatio', 2, 2)),
    MaxDamageTooltip: modified('TotalDamage', named('MaxDamageMult')),
  }, { MinDamage: [40, 60, 80, 100, 120], ADRatio: flat(0.6), MaxDamageMult: flat(2.5) }),
  spell('ViW', {
    TotalDamageTooltip: { ...calc(named('MaxHealthDamage'), scaled('ADCoefficient', 2, 2)), mMultiplier: num(0.01) },
  }, {
    ADCoefficient: flat(0.035), MaxHealthDamage: [4, 5, 6, 7, 8], AttackSpeed: [30, 35, 40, 45, 50],
    SharedBuffsDuration: flat(4), ShredAmount: flat(20), MarkerBuffDuration: flat(4), StacksBeforeEffect: flat(2),
  }),
  spell('ViE', {
    'TotalDamageTooltip': calc(named('BaseDamage'), scaled('ADRatio', 2), stat(1)),
    '{36ebd3cf}': calc(stat(1, 9), num(-1)),
  }, { BaseDamage: [10, 35, 60, 85, 110], ADRatio: flat(1.1) }),
  spell('ViR', { Damage: calc(named('RBaseDamage'), scaled('RBonusADRatio', 2, 2)) },
    { RBaseDamage: [150, 250, 350], RBonusADRatio: flat(0.9) }),
]

const renekton = () => [
  spell('RenektonCleave', {
    BasicDamage: calc(named('BaseDamage'), scaled('BaseADRatio', 2, 2)),
    EmpDamage: calc(named('EmpoweredBaseDamage'), scaled('EmpoweredADRatio', 2, 2)),
  }, { BaseDamage: [60, 90, 120, 150, 180], BaseADRatio: flat(1), EmpoweredBaseDamage: [90, 135, 180, 225, 270], EmpoweredADRatio: flat(1.4) }),
  spell('RenektonPreExecute', {
    HitDamage: calc(named('BaseDamagePerHit'), scaled('TotalADPerHit', 2)),
    BasicTotalDamage: modified('HitDamage', num(2)),
    EmpTotalDamage: modified('HitDamage', num(3)),
  }, { BaseDamagePerHit: [5, 20, 35, 50, 65], TotalADPerHit: flat(0.75) }),
  spell('RenektonSliceAndDice', {
    BasicDamage: calc(named('BaseDamage'), scaled('BaseADRatio', 2, 2)),
    EmpDamage: calc(named('EnragedBaseDamage'), scaled('EnragedADRatio', 2, 2)),
  }, {
    BaseDamage: [40, 70, 100, 130, 160], BaseADRatio: flat(0.9), EnragedBaseDamage: [70, 115, 160, 205, 250],
    EnragedADRatio: flat(1.35), EnragedArmorShred: [25, 27.5, 30, 32.5, 35], ShredTimer: flat(4), DiceTimer: flat(4),
  }),
  spell('RenektonReignOfTheTyrant', {
    TotalDamagePerSecond: calc(named('AuraDamagePerSecond'), stat(0.1), stat(0.1, 2, 2)),
  }, { AuraDamagePerSecond: [60, 150, 240], HealthGain: [300, 500, 700], BuffDuration: flat(15), TickRate: flat(0.5) }),
]

const sett = () => [
  spell('SettPassive', { RightPunchBonus: calc(perLevel(5), stat(0.55, 2, 2)) }),
  spell('SettQ', { MaxHealthDamageCalc: calc(named('EnemyMaxHealthDamage'), scaled('MaxHealthTADRatio', 2)) }, {
    BaseDamage: [10, 20, 30, 40, 50], EnemyMaxHealthDamage: flat(0.01),
    MaxHealthTADRatio: [0.0001, 0.00015, 0.0002, 0.00025, 0.0003], Duration: flat(4),
  }),
  spell('SettW', {
    DamageCalc: calc(named('BaseDamage')),
    DamageConversion: calc(named('DamageConversionBase'), stat(0.0025, 2, 2)),
    MaxGrit: calc(scaled('StoredHealth', 12)),
  }, { BaseDamage: [80, 100, 120, 140, 160], DamageConversionBase: flat(0.25), StoredHealth: flat(0.5) }),
  spell('SettE', { DamageCalc: calc(named('BaseDamage'), stat(0.6, 2)) }, { BaseDamage: [50, 70, 90, 110, 130] }),
  spell('SettR', {
    DamageCalc: calc(named('BaseDamage'), stat(1.2, 2, 2)),
    MaxHealthDamageCalc: calc(named('MaxHealthDamage')),
  }, { BaseDamage: [200, 300, 400], MaxHealthDamage: [0.4, 0.5, 0.6] }),
]

it('Jax: abilities, the third attack and Empower at two ranks', () => {
  const { check, scenario, run } = trial(24, jax())
  // Q 65 + 20. E 40 + 70 + 4% of 3000 = 230. W alone is the attack with 50 + 60 magic.
  check(65 + 20, 120 + 110, 230, 100 + 100, 120)
  // Grandmaster-at-Arms passive: the third attack adds 75 + 60.
  expect(run('AA', 'AA', 'AA').combo.total).toBeCloseTo(360 + 135)
  // While R lasts, every second attack.
  expect(run('R', 'AA', 'AA', 'AA', 'AA').combo.total).toBeCloseTo(200 + 480 + 2 * 135)
  // Empower is spent by the next attack or by Leap Strike, once.
  expect(run('W', 'Q', 'AA').combo.total).toBeCloseTo(85 + 110 + 120)
  scenario.attacker.conditions = { dodges: 5 }
  expect(run('E').combo.total).toBeCloseTo(460)
  scenario.attacker.conditions = {}
  scenario.attacker.ranks = { Q: 5, W: 1, E: 1, R: 2 }
  expect(run('Q').combo.total).toBeCloseTo(225 + 20)
  expect(run('AA', 'AA', 'AA').combo.total).toBeCloseTo(360 + 190)
  scenario.attacker.level = 16
  scenario.attacker.ranks = { Q: 1, W: 5, E: 5, R: 1 }
  // In a combo W only arms the attack. The button's own line carries both.
  expect(run().line('W').total).toBeCloseTo(120 + 250)
  expect(run('W', 'AA').combo.total).toBeCloseTo(120 + 250)
  expect(run('E').combo.total).toBeCloseTo(160 + 70 + 120)
})

it('Lee Sin: Resonating Strike reads the health left by Sonic Wave', () => {
  const { check, scenario, run } = trial(64, leesin())
  // Q 60 + 0.9 x 20. E 35 + 0.9 x 120. R 150 + 2 x 20.
  check(78, 0, 143, 190, 120)
  expect(run('Q', 'Q').combo.total).toBeCloseTo(78 + 78 * (1 + 78 / 3000))
  // The second press of E only slows.
  expect(run('E', 'E').combo.total).toBeCloseTo(143)
  scenario.targets[0]!.currentHealth = 1500
  expect(run('Q', 'Q').combo.total).toBeCloseTo(78 + 78 * (1 + 1578 / 3000))
  scenario.attacker.level = 16
  scenario.attacker.ranks = { Q: 5, W: 1, E: 5, R: 2 }
  expect(run('Q').combo.total).toBeCloseTo(198)
  expect(run('E').combo.total).toBeCloseTo(135 + 108)
  expect(run('R').combo.total).toBeCloseTo(350 + 40)
})

it('Vi: Denting Blows on the third hit breaks armor for what follows', () => {
  const { check, scenario, run } = trial(254, vi())
  // Q 40 + 0.6 x 20. E 10 + 1.1 x 120 + 100. R 150 + 0.9 x 20.
  check(52, 0, 242, 168, 120)
  // W (4 + 0.035 x 20)% of 3000 = 141.
  expect(run('AA', 'AA', 'AA').combo.total).toBeCloseTo(360 + 141)
  expect(run('Q', 'AA', 'AA').combo.total).toBeCloseTo(52 + 240 + 141)
  scenario.targets[0]!.armor = 100
  // Two attacks and the proc against 100 armor, the fourth attack against 80.
  expect(run('AA', 'AA', 'AA', 'AA').combo.total).toBeCloseTo((360 + 141) / 2 + 120 * 100 / 180)
  scenario.targets[0]!.armor = 0
  scenario.attacker.conditions = { charged: true }
  expect(run('Q').combo.total).toBeCloseTo(130)
  scenario.attacker.ranks = { Q: 5, W: 5, E: 1, R: 2 }
  scenario.attacker.level = 16
  expect(run('Q').combo.total).toBeCloseTo((120 + 12) * 2.5)
  expect(run('AA', 'AA', 'AA').combo.total).toBeCloseTo(360 + 261)
  expect(run('R').combo.total).toBeCloseTo(268)
})

it('Vi: the critical part of Relentless Force is attack damage', () => {
  const { scenario, run } = trial(254, vi(), 0.5)
  scenario.crit = 'average'
  // 242 + 50% x (200% - 100%) x 120.
  expect(run('E').combo.total).toBeCloseTo(302)
})

it('Renekton: Fury is stated, Dice breaks armor and Dominus ticks', () => {
  const { check, scenario, run } = trial(58, renekton())
  // Q 60 + 20. W two strikes of 5 + 0.75 x 120. E 40 + 0.9 x 20. R 30 ticks of (60 + 10 + 2) / 2.
  check(80, 190, 58, 30 * 36, 120)
  expect(run('R').combo.events.map(e => e.time).slice(0, 2)).toEqual([0.5, 1])
  scenario.attacker.conditions = { empowered: true }
  expect(run('Q').combo.total).toBeCloseTo(90 + 28)
  expect(run('W').combo.total).toBeCloseTo(285)
  // The first dash never spends Fury, so the two empowered casts are Dice and one Q.
  expect(run('E', 'E', 'Q').combo.total).toBeCloseTo(58 + 97 + 118)
  expect(run('Q', 'Q', 'Q').combo.reason).toBe('stacks')
  scenario.targets[0]!.shield = 100
  expect(run('W').combo.reason).toBe('effect')
  scenario.targets[0]!.shield = 0
  scenario.targets[0]!.armor = 100
  // After Dice the armor is 75.
  expect(run('E', 'E', 'AA').combo.total).toBeCloseTo((58 + 97) / 2 + 120 * 100 / 175)
  scenario.targets[0]!.armor = 0
  scenario.attacker.conditions = {}
  scenario.attacker.ranks = { Q: 5, W: 5, E: 1, R: 2 }
  scenario.attacker.level = 16
  expect(run('Q').combo.total).toBeCloseTo(200)
  expect(run('W').combo.total).toBeCloseTo(2 * (65 + 90))
  expect(run('R').combo.total).toBeCloseTo(30 * (150 + 12) / 2)
})

it('Sett: punches alternate, Knuckle Down adds to two and Haymaker spends Grit', () => {
  const { check, scenario, run } = trial(875, sett())
  // Q 10 + (1% + 0.01% x 120) of 3000 = 76 on top of an attack. E 50 + 0.6 x 120. R 200 + 1.2 x 20.
  check(196, 80, 122, 224, 120)
  // Right punch at level 11: 55 + 0.55 x 20.
  expect(run('AA', 'AA').combo.total).toBeCloseTo(240 + 66)
  expect(run('Q', 'AA', 'AA', 'AA').combo.total).toBeCloseTo(196 + 262 + 120)
  // Grit up to half of his 1000 health. 25% + 0.25% x 20 = 30% of it.
  scenario.attacker.conditions = { grit: 400 }
  expect(run('W').combo.byType?.true).toBeCloseTo(80 + 120)
  scenario.attacker.conditions = { grit: 400, center: false }
  expect(run('W').combo.byType?.physical).toBeCloseTo(200)
  scenario.attacker.conditions = { grit: 600 }
  expect(run('W').combo.reason).toBe('stacks')
  scenario.attacker.conditions = {}
  scenario.attacker.ranks = { Q: 5, W: 5, E: 5, R: 2 }
  scenario.attacker.level = 18
  // Knuckle Down only arms in a combo, so its own line is read.
  expect(run().line('Q').total).toBeCloseTo(120 + 50 + (0.01 + 0.0003 * 120) * 3000)
  expect(run('AA', 'AA').combo.total).toBeCloseTo(240 + 90 + 11)
  expect(run('W').combo.total).toBeCloseTo(160)
  expect(run('E').combo.total).toBeCloseTo(130 + 72)
  expect(run('R').combo.total).toBeCloseTo(300 + 24)
})

it('Sett: critical strikes, Grit spent once and no sustained attacks', () => {
  const { scenario, run } = trial(875, sett(), 0.5)
  scenario.crit = 'always'
  // The punch crits, Knuckle Down's 76 and the right punch's 66 do not.
  expect(run('Q', 'AA', 'AA').combo.total).toBeCloseTo((240 + 76) + (240 + 66 + 76))
  expect(run().fight.reason).toBe('rightPunch')
  scenario.attacker.conditions = { grit: 400 }
  expect(run('W', 'W').combo.reason).toBe('stacks')
  scenario.combo = [{ key: 'W' }, { key: 'W', conditions: { grit: 0 } }]
  expect(run().combo.total).toBeCloseTo(200 + 80)
})

it('marks how the game tags hits that leave an attack or a mixed ability', () => {
  const cases = [
    [254, vi(), ['E', 'AA', 'AA'], ['E:both', 'AA:,proc']],
    [58, renekton(), ['W'], ['W:both,basic']],
    [24, jax(), ['AA', 'AA', 'AA', 'W', 'AA'], ['AA:,proc', 'AA:,ability']],
    [875, sett(), ['AA', 'AA'], ['AA:,proc']],
  ] as const
  for (const [id, scripts, combo, expected] of cases) {
    const { data, run } = trial(id, [...scripts])
    const seen = new Set<string>()
    data.resolveBuild = ({ side }) => side === 'attacker'
      ? {
          bonus: { attackDamage: 20 },
          onCast: (cast, hits) => {
            seen.add(`${cast.key}:${hits.map(hit => hit.tag).join()}`)
            return {}
          },
        }
      : {}
    run(...combo)
    for (const tags of expected) expect([...seen], String(id)).toContain(tags)
  }
})

it('Sett: The Show Stopper adds the grabbed target bonus health', () => {
  const { scenario, data, run } = trial(875, sett())
  scenario.targets[0]!.items = [{ id: 1 }]
  data.resolveBuild = ({ side }) => side === 'attacker' ? { bonus: { attackDamage: 20 } } : { bonus: { health: 1000 } }
  // 224 + 40% of 1000.
  expect(run('R').combo.total).toBeCloseTo(624)
  scenario.attacker.ranks = { Q: 1, W: 1, E: 1, R: 2 }
  expect(run('R').combo.total).toBeCloseTo(324 + 500)
})
