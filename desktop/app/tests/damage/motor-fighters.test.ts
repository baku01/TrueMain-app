import { expect, it } from 'vitest'
import { calc, linear, modified, named, num, setup, spell, stat } from './motor-fixtures'

it('Garen evaluates missing health after the shield and the Q attack', () => {
  const { scenario, run } = setup(86, [
    spell('GarenQ', { TotalDamage: linear(30, 0, 1.5) }),
    spell('GarenR', {}, { BaseDamage: 125, ExecuteDamage: 0.25 }),
  ])
  Object.assign(scenario.targets[0]!, { currentHealth: 2500, shield: 80 })
  // Q=30+150=180, loses 100 HP after shield. R=125+.25*(500+100) true.
  const { line, combo } = run('Q', 'W', 'R')
  expect(combo.byType).toEqual({ physical: 180, magic: 0, true: 275 })
  expect(combo.healthLost).toBe(375)
  expect(combo.healthLostPercent).toBe(0.15)
  expect(line('R').total).toBe(250)
  expect(line('W').state).toBe('noDamage')
  scenario.crit = 'always'
  expect(run('Q').combo.total).toBeNull()
})

it('Garen shreds armor only after six hits and channels until the last spin', () => {
  const { scenario, run, stats } = setup(86, [
    spell('GarenE', { TotalDamage: linear(4, 0, 0.4), CriticalDamage: modified('TotalDamage', num(1.3)) }, {
      NumTicks: 7, ASPerTick: 0.25, Duration: 3, StacksToShred: 6,
      ShredDuration: 6, ShredAmount: 0.25, NearestEnemyBonus: 0.25,
    }),
  ])
  scenario.targets[0]!.armor = 100
  // Nearest: (4+40)*1.25=55 per spin. Six at 100 armor, seventh at 75.
  const normal = 6 * 55 / 2 + 55 / 1.75
  expect(run('E').combo.total).toBeCloseTo(normal)
  // Without a delay the attack waits for the last spin. A stated delay inside the spin stays refused.
  expect(run('E', 'AA').combo.total).toBeCloseTo(normal + 100 / 1.75)
  scenario.combo = [{ key: 'E' }, { key: 'AA', delay: 3 }]
  expect(run().combo.total).toBeCloseTo(normal + 100 / 1.75)
  expect(run().combo.assumptions).not.toContain('channelWait')
  scenario.combo = [{ key: 'E' }, { key: 'AA', delay: 2.9 }]
  expect(run().combo.reason).toBe('timing')
  scenario.crit = 'always'
  expect(run('E').combo.total).toBeCloseTo(normal * 1.3)
  // Level 18 at 2% growth adds 34%, one additional spin.
  stats.attackspeedperlevel = 2
  scenario.attacker.level = 18
  expect(run('E').combo.events).toHaveLength(8)
})

it('Garen waits for the whole spin before R when no delay is stated', () => {
  const { scenario, run } = setup(86, [
    spell('GarenE', { TotalDamage: linear(4, 0, 0.4), CriticalDamage: modified('TotalDamage', num(1.3)) }, {
      NumTicks: 7, ASPerTick: 0.25, Duration: 3, StacksToShred: 6,
      ShredDuration: 6, ShredAmount: 0.25, NearestEnemyBonus: 0.25,
    }),
    spell('GarenR', {}, { BaseDamage: 125, ExecuteDamage: 0.25 }),
  ])
  // E = 7 x 55 = 385. R = 125 + 25% of the 385 already missing.
  const { combo } = run('E', 'R')
  expect(combo.total).toBeCloseTo(385 + 125 + 385 / 4)
  expect(combo.events.at(-1)).toMatchObject({ source: 'R', time: 3 })
  expect(combo.assumptions).toContain('channelWait')
  // The wait moves the clock of every later step.
  scenario.combo = [{ key: 'AA', delay: 0.5 }, { key: 'E' }, { key: 'R' }, { key: 'AA', delay: 1 }]
  expect(run().combo.events.filter(event => event.source !== 'E').map(event => event.time)).toEqual([0.5, 3.5, 4.5])
  for (const delay of [0, 1, 2.9]) {
    scenario.combo = [{ key: 'E' }, { key: 'R', delay }]
    expect(run().combo).toMatchObject({ total: null, reason: 'timing' })
  }
})

const hemorrhage = spell('DariusHemoMarker', {
  BleedDamagePerStack: linear(23, 0, 0, 0.25),
  NoxianMightBonusAD: calc(num(85)),
}, { MaxStacks: 5, BleedDuration: 5, SecondsPerTick: 1.26 })

it('Darius keeps the bleed clock on refresh and drops the old ticks still to come', () => {
  const { scenario, run } = setup(122, [hemorrhage])
  scenario.attacker.ranks.E = 0
  scenario.combo = [{ key: 'AA' }, { key: 'AA', delay: 2 }]
  const refreshed = run().combo
  expect(refreshed.events.filter(e => e.source === 'P').map(e => [e.time, e.raw]))
    .toEqual([[1.25, 5.75], [2.5, 11.5], [3.75, 11.5], [5, 11.5], [6.25, 11.5]])
  expect(refreshed.total).toBeCloseTo(200 + 23 / 4 + 2 * 23)
  scenario.combo = [{ key: 'AA' }, { key: 'AA', delay: 1.25 }]
  expect(run().combo.total).toBeCloseTo(200 + 23 / 4 + 2 * 23)
  scenario.combo = [{ key: 'AA' }, { key: 'AA', delay: 5 }]
  expect(run().combo.total).toBeCloseTo(200 + 2 * 23)
})

it('Darius applies E penetration to the bleed and gains Might after the fifth stack', () => {
  const { run, scenario } = setup(122, [
    hemorrhage,
    spell('DariusAxeGrabCone', {}, { PassivePercentArmorPen: 20 }),
    spell('DariusCleave', {
      BladeDamage: calc(num(50), {
        __type: 'StatBySubPartCalculationPart', mStat: 2,
        mSubpart: { __type: 'ProductOfSubPartsCalculationPart', mPart1: named('Ratio'), mPart2: num(0.01) },
      }),
      HandleDamage: modified('BladeDamage', num(0.35)),
    }, { Ratio: 100 }),
    spell('DariusNoxianTacticsONH', { EmpoweredAttackDamage: linear(0, 0, 1.4) }),
    spell('DariusExecute', { Damage: linear(125, 0, 0, 0.75) }, { RDamagePercentPerHemoStack: 0.2 }),
  ], { attackDamage: 40 })
  scenario.targets[0]!.armor = 100
  scenario.attacker.conditions = { blade: true, bleedStacks: 3 }
  // The first hit refreshes all three initial stacks and adds a fourth.
  const bleed = 4 * (23 + 0.25 * 40)
  const { line, combo } = run('Q', 'R')
  expect(line('Q').total).toBeCloseTo((190 + bleed) / 1.8)
  expect(line('W').total).toBeCloseTo((196 + bleed) / 1.8)
  expect(line('E').state).toBe('noDamage')
  expect(line('R').total).toBeCloseTo(248 + bleed / 1.8)
  expect(line('AA').total).toBeCloseTo((140 + bleed) / 1.8)
  // R reads four stacks before adding the fifth. At level 11 Might grants 30 + 9 × 5 + 10 AD.
  const full = 5 * (23 + 0.25 * (40 + 85))
  expect(combo.total).toBeCloseTo((190 + full) / 1.8 + 279)
  expect(run('Q', 'R', 'AA').combo.total).toBeCloseTo((190 + 225 + full) / 1.8 + 279)
  scenario.combo = [{ key: 'Q' }, { key: 'R' }, { key: 'AA', delay: 5 }]
  expect(run().combo.total).toBeCloseTo((190 + full + 140 + 33) / 1.8 + 279)
  scenario.attacker.conditions = { blade: false, bleedStacks: 4 }
  expect(run('Q', 'R').combo.total).toBeCloseTo((190 * 0.35 + full) / 1.8 + 279)
  expect(run().line('Q').total).toBeCloseTo(190 * 0.35 / 1.8)
  // The handle cannot refresh the bleed or keep the initial stacks alive for R.
  scenario.combo = [{ key: 'Q', delay: 4 }, { key: 'R', delay: 1 }]
  expect(run().combo.total).toBeCloseTo((190 * 0.35 + 33) / 1.8 + 155)
  // At five initial stacks the remaining duration of Might is unknown.
  scenario.attacker.conditions = { blade: false, bleedStacks: 5 }
  const empowered = run()
  for (const key of ['AA', 'Q', 'W', 'R'] as const)
    expect(empowered.line(key)).toMatchObject({ reason: 'passive', total: null })
  expect(empowered.line('E').state).toBe('noDamage')
  expect(run('R').combo.reason).toBe('passive')
})

const fury = spell('NasusR', { DamageCalc: linear(0.03, 0.0001) },
  { BonusHealth: 300, Duration: 15, TickRate: 0.5, MaxDamageCap: 240 })

it('Nasus requires stacks and keeps them outside the critical multiplier', () => {
  const stacks = { __type: 'BuffCounterByCoefficientCalculationPart', mCoefficient: 1 }
  const { run, scenario } = setup(75, [
    spell('NasusE', { InitialDamage: linear(50, 0.6), TotalDotDamage: linear(50, 0.6) },
      { Duration: 5, ArmorShredPercent: -0.3 }),
    fury,
    spell('NasusQ', {
      TotalDamage: calc(num(30), stat(1, 2), stacks),
      CritDamage: calc({
        __type: 'ProductOfSubPartsCalculationPart', mPart1: stat(1, 9),
        mPart2: { __type: 'SumOfSubPartsCalculationPart', mSubparts: [num(30), stat(1, 2)] },
      }, stacks),
    }),
  ])
  expect(run().line('E').total).toBe(50 + 60 + 5 * (10 + 12))
  // The attack after E meets 70 armor. R deals 4% of 3000 per second with 100 AP.
  scenario.targets[0]!.armor = 100
  expect(run('E', 'AA', 'R').combo.total).toBeCloseTo(220 + 100 / 1.7 + 1800)
  scenario.targets[0]!.armor = 0
  expect(run('Q').combo.reason).toBe('stacks')
  scenario.attacker.conditions = { nasusStacks: 200 }
  // 30+100+200 normal. Crit doubles only the first 130.
  expect(run('Q', 'W').combo.total).toBe(330)
  scenario.crit = 'always'
  expect(run('Q').combo.total).toBe(460)
})

it('Nasus caps the aura per second before resistance and counts only time in range', () => {
  const { run, scenario } = setup(75, [fury])
  const aura = run('R').line('R')
  expect(aura.events).toHaveLength(30)
  expect(aura.events[0]).toMatchObject({ time: 0.5, raw: 60 })
  expect(aura.events.at(-1)).toMatchObject({ time: 15, raw: 60 })
  Object.assign(scenario.targets[0]!, { health: 8000, magicResist: 100 })
  scenario.combo = [{ key: 'R', conditions: { rSeconds: 2 } }]
  expect(run().combo.total).toBeCloseTo(4 * 120 / 2)
  expect(run().line('R').total).toBeCloseTo(30 * 120 / 2)
  scenario.attacker.conditions = { rSeconds: 16 }
  expect(run('R').combo).toMatchObject({ total: null, reason: 'stacks' })
})

it('Cho uses bonus health for Feast and reads W from the effect array', () => {
  const scream = spell('FeralScream', {
    TotalDamageTooltip: calc({ __type: 'EffectValueCalculationPart', mEffectIndex: 1 }, stat(0.7)),
  })
  Object.assign(scream.mSpell, { mEffectAmount: [{ value: [80, 80, 130] }] })
  const { scenario, run } = setup(31, [
    scream, spell('Rupture', { TotalDamageTooltip: linear(80, 1) }),
    spell('VorpalSpikes', {
      FlatDamageCalc: linear(30, 0.3),
      MaxHealthPercentCalc: { ...calc(num(2.5), {
        __type: 'BuffCounterByNamedDataValueCalculationPart', mDataValue: 'FeastStackMultiplier',
      }), mMultiplier: num(0.01) },
    }, { MaximumAttacks: 3, BuffDuration: 6, FeastStackMultiplier: 0.5 }),
    spell('Feast', { RDamage: calc(num(300), stat(0.5), stat(0.1, 12, 2)) }, { RHealthPerStack: 80 }),
  ], { health: 400, abilityPower: 100 })
  scenario.attacker.conditions = { feastStacks: 0 }
  scenario.attacker.ranks.W = 2
  // Q=80+100. W2=130+70. R=300+50+.1*400, excludes the 1000 base health.
  expect(run('Q', 'W', 'R').combo.byType).toEqual({ physical: 0, magic: 380, true: 390 })
  scenario.attacker.conditions = { feastStacks: 1 }
  expect(run('R').combo.total).toBe(300 + 50 + 0.1 * (400 + 80))
  // With one stack, E adds 30+30+3%*3000 per attack, three times.
  expect(run().line('E').total).toBeCloseTo(150)
  expect(run('E', 'AA', 'AA', 'AA', 'AA').combo.total).toBeCloseTo(400 + 3 * 150)
})

it('Nidalee keeps her spear distance and human damage after switching back', () => {
  const { scenario, run } = setup(76, [
    spell('JavelinToss', {
      HumanMinimumDamage: linear(70, 0.5), HumanMaximumDamage: modified('HumanMinimumDamage', num(3.25)),
    }),
    spell('Bushwhack', { DamagePerSecond: linear(10, 0.05) }, { DotDuration: 4 }),
    spell('PrimalSurge', {}, { BonusAS: 0.2, ASDuration: 7 }),
    spell('AspectOfTheCougar', { TotalTakedownDamage: linear(5, 0.4, 0.75) }, { TakedownDamageAmp: 1 }),
  ])
  expect(run('Q').combo.reason).toBe('form')
  // Human Q min=70+50, max=120*3.25, W=4*(10+5). E heals.
  scenario.attacker.conditions = { form: 'human', distance: 'min' }
  expect(run('Q', 'AA').combo.total).toBe(220)
  expect(run().line('W').total).toBe(60)
  expect(run().line('E').state).toBe('noDamage')
  scenario.attacker.conditions = { form: 'human', distance: 'max' }
  expect(run('Q').combo.total).toBe(390)
  scenario.attacker.conditions = { form: 'cougar', distance: 'max' }
  expect(run('Q').combo.total).toBe(120)
  // R deals nothing and restores the human spear.
  expect(run('R', 'Q').combo.total).toBe(390)
  scenario.attacker.conditions = { form: 'human', distance: 'min' }
  expect(run('Q', 'E', 'R').combo.total).toBe(120)
  expect(run('Q', 'E', 'R').combo.assumptions.some(note => note.startsWith('R only changes form'))).toBe(true)
  expect(run().line('R').state).toBe('noDamage')
  expect(run('R', 'Q').combo.total).toBe(120)
  expect(run('R', 'R', 'Q').combo.total).toBe(120)
})

it('Teemo adds one impact and four poison ticks without stacking repeated poison', () => {
  const { run, scenario } = setup(17, [
    spell('TeemoQ', { CalculatedDamage: linear(80, 0.7) }),
    spell('TeemoE', {
      ImpactCalculatedDamage: linear(9, 0.3, 0, 0.05), TickCalculatedDamage: linear(6, 0.1, 0, 0.025),
    }, { PoisonDuration: 4, TickFrequency: 1 }),
    spell('TeemoR', { TotalDamage: linear(200, 0.5) }, { DebuffDuration: 4 }),
  ], { abilityPower: 100, attackDamage: 40 })
  // AA=140. E=9+30+2 + 4*(6+10+1). Q=80+70. One trap=200+50.
  const { line, combo } = run('AA', 'AA')
  expect(line('AA').byType).toEqual({ physical: 140, magic: 109, true: 0 })
  expect(line('E').total).toBe(109)
  expect(run('AA', 'Q').combo.total).toBe(140 + 109 + 150)
  expect(line('AA').events.map(e => e.time)).toEqual([0, 0, 1, 2, 3, 4])
  expect(line('Q').total).toBe(150)
  expect(line('W').state).toBe('noDamage')
  expect(line('R').total).toBe(250)
  expect(combo.total).toBeNull()
  // E adds nothing as a step, and one mushroom is taken as stepped on.
  expect(run('Q', 'E', 'R').combo.total).toBe(150 + 250)
  expect(run('R', 'R').combo.reason).toBe('timing')
  scenario.attacker.ranks.E = 0
  expect(run('AA').combo.total).toBe(140)
})
