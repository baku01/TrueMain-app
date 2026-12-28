import { expect, it } from 'vitest'
import { calc, critBonus, linear, modified, named, num, setup, spell } from './motor-fixtures'

// Level 11, 100 AP, 100 base + 20 bonus AD, 3000 HP, no resists, rank one.
// Each list is Q W E R AA. A string asserts a refusal, not a zero.
function trial(id: number, scripts: unknown[], critChance = 0) {
  const subject = setup(id, scripts, { abilityPower: 100, attackDamage: 20, critChance })
  const check = (...expected: (number | string)[]) => {
    const { line } = subject.run()
    for (const [i, key] of (['Q', 'W', 'E', 'R', 'AA'] as const).entries()) {
      const value = expected[i]
      if (typeof value === 'number') expect(line(key).total, key).toBeCloseTo(value)
      else expect(line(key)).toMatchObject({ total: null, reason: value })
    }
  }
  return { ...subject, check }
}

it('Leona: only allies consume Sunlight, W explodes after three seconds', () => {
  const { check, run } = trial(89, [
    spell('LeonaShieldOfDaybreak', { TotalDamageTooltip: linear(10, 0.3) }),
    spell('LeonaSolarBarrier', { TotalDamageTooltip: linear(55, 0.4) }, { ArmorMRDuration: 3 }),
    spell('LeonaZenithBlade', { TotalDamageTooltip: linear(50, 0.4) }),
    spell('LeonaSolarFlare', { ExplosionCalculatedDamage: linear(150, 0.8) }),
  ])
  check(120 + 10 + 30, 55 + 40, 50 + 40, 150 + 80, 120)
  const { combo } = run('W', 'Q')
  expect(combo.events.map(e => [e.key, e.source, e.type, e.time])).toEqual([
    ['Q', 'Q', 'physical', 0], ['Q', 'Q', 'magic', 0], ['W', 'W', 'magic', 3],
  ])
  expect(combo.byType).toEqual({ physical: 120, magic: 40 + 95, true: 0 })
  expect(run().line('P').total).toBe(0)
})

it('Malphite: no guessed passive armor', () => {
  trial(54, [spell('SeismicShard', { QDamageCalc: linear(70, 0.6) }), spell('UFSlash', { TotalDamage: linear(200, 0.9) })])
    .check(70 + 60, 'variant', 'variant', 200 + 90, 120)
})

it('Blitzcrank: Power Fist doubles total AD, no missing shock modeled as zero', () => {
  const { check, run, scenario } = trial(53, [
    spell('RocketGrab', { TotalDamage: linear(110, 1.2) }), spell('PowerFist', { TotalDamage: linear(0, 0.25, 2) }),
    spell('StaticField', { ActiveDamage: linear(275, 1) }),
  ])
  check(110 + 120, 0, 'passive', 275 + 100, 'passive')
  // The shield R destroys is not taken from the line.
  scenario.targets[0]!.shield = 100
  expect(run().line('R').reason).toBe('effect')
  scenario.targets[0]!.shield = 0
  scenario.attacker.ranks.R = 0
  check(230, 0, 2 * 120 + 25, 'unlearned', 120)
})

it('Nautilus: stagger, shield bonus and extra wave penalty', () => {
  const { run, scenario, check } = trial(111, [
    spell('NautilusPassive', { BonusDamage: calc({ __type: 'ByCharLevelFormulaCalculationPart',
      values: [8, 14, 20, 26, 32, 38, 44, 50, 56, 62, 68, 74] }) }, { PerTargetCD: 6 }),
    spell('NautilusAnchorDrag', { QDamageCalc: linear(85, 0.9) }),
    spell('NautilusPiercingGaze', { DotDamageCalc: linear(30, 0.4) }),
    spell('NautilusSplashZone', { DamageCalc: linear(55, 0.5) }, { ExtraWavePenalty: 0.5 }),
    spell('NautilusGrandLine', { PrimaryTargetDamage: linear(150, 0.8) }),
  ])
  check(85 + 90, 30 + 40, 55 + 50, 150 + 80, 120 + 74)
  scenario.attacker.conditions = { waves: 3 }
  expect(run('E').combo.total).toBe(105 * (1 + 0.5 + 0.5))
  scenario.combo = [{ key: 'AA' }, { key: 'AA' }, { key: 'AA', delay: 6 }]
  expect(run().combo.total).toBe(3 * 120 + 2 * 74)
})

it('Amumu: a one-second W sample on a fresh target', () => {
  const { check, run } = trial(32, [
    spell('AmumuP', {}, { DebuffDuration: 3, DamageAmp: 0.1 }),
    spell('BandageToss', { TotalDamage: linear(70, 0.85) }),
    spell('AuraofDespair', {
      '{c8e45bc3}': { ...calc(named('BaseDamage')), mMultiplier: num(0.5) },
      'TotalHealthDamage': linear(1, 0.005), '{8a96509c}': modified('TotalHealthDamage', num(0.005)),
    }, { BaseDamage: 10 }),
    spell('Tantrum', { TantrumDamage: linear(65, 0.5) }),
    spell('CurseoftheSadMummy', { RCalculatedDamage: linear(200, 0.8) }),
  ])
  check(70 + 85, 10 + 3000 * 0.015, 65 + 50, 200 + 80, 120)
  expect(run('Q', 'E', 'R').combo.total).toBeCloseTo(155 + 115 + 280)
  expect(run('AA', 'Q').combo.reason).toBe('passive')
})

it('Soraka: a single field can hit twice', () => {
  const { check, run, scenario } = trial(16, [
    spell('SorakaQ', { TotalDamage: linear(85, 0.35) }),
    spell('SorakaE', { TotalDamage: linear(70, 0.4) }, { RootDelay: 1.5 }),
  ])
  check(85 + 35, 0, 2 * (70 + 40), 0, 120)
  scenario.attacker.conditions = { stays: false }
  expect(run('E').combo.total).toBe(110)
})

it('Sona: basic chord and Staccato use different level breakpoints', () => {
  const chord = (scale: number) => ({
    __type: 'ByCharLevelBreakpointsCalculationPart', mLevel1Value: 20 * scale, mInitialBonusPerLevel: 10 * scale,
    mBreakpoints: [{ mLevel: 9, mBonusPerLevelAtAndAfter: 15 * scale }],
  })
  const { check, run } = trial(37, [
    spell('SonaPassive', { PowerChordDamage: calc(chord(1), num(20)) }, { PowerChordPassiveCountMax: 3 }),
    spell('SonaQ', { TotalDamage: linear(50, 0.4), TotalOnHitDamage: linear(10, 0.1),
      TotalStaccatoDamage: calc(chord(1.5), num(30)) }, { OnHitDuration: 5 }),
    spell('SonaR', { TotalDamage: linear(150, 0.5) }),
  ])
  check(50 + 40, 0, 0, 150 + 50, 120)
  // Level 11 chord = 20+7*10+3*15+20. Hymn adds 20 separately.
  expect(run('Q', 'W', 'E', 'AA').combo.total).toBe(90 + 120 + 20 + 155)
  expect(run('W', 'E', 'Q', 'AA').combo.total).toBe(90 + 120 + 20 + 155 * 1.5)
})

it('Nami: only three attacks gain E', () => {
  const { check, run } = trial(267, [
    spell('NamiQ', { TotalDamageTT: linear(90, 0.5) }), spell('NamiW', { TotalDamage: linear(60, 0.5) }),
    spell('NamiE', { TotalDamage: linear(20, 0.2) }, { HitCount: 3, BuffDuration: 6 }),
    spell('NamiR', { TotalDamage: linear(150, 0.6) }),
  ])
  check(90 + 50, 60 + 50, 20 + 20, 150 + 60, 120)
  expect(run('E', 'AA', 'AA', 'AA', 'AA').combo.total).toBe(4 * 120 + 3 * 40)
  // Champions take the full bonus from area abilities too, and each one spends a charge.
  expect(run('Q', 'E', 'R').combo.total).toBe(140 + 210 + 40)
  expect(run('E', 'Q', 'W', 'R', 'AA').combo.total).toBe(180 + 150 + 250 + 120)
})

it('Janna: refuse unknown movement bonus, distinguish both Q endpoints', () => {
  const { check, run, scenario } = trial(40, [
    spell('HowlingGale', { MinimumDamage: linear(55, 0.5), MaxDamage: linear(85, 0.8) }),
  ])
  check(55 + 50, 'stats', 0, 0, 'stats')
  scenario.attacker.conditions = { charged: true }
  expect(run('Q').combo.total).toBe(105 + 3 * (10 + 10))
})

it('Seraphine: refuse intermediate scaling and the third cast', () => {
  const { check, run, scenario } = trial(147, [
    spell('SeraphineQ', { ExplosionDamage: linear(60, 0.4), TotalEmpoweredDamage: modified('ExplosionDamage', num(1.75)) },
      { ExecuteThreshold: 0.25 }),
    spell('SeraphineE', { FinalDamage: linear(70, 0.5) }), spell('SeraphineR', { R1TotalDamage: linear(150, 0.4) }),
  ])
  check(60 + 40, 0, 70 + 50, 150 + 40, 120)
  expect(run('W', 'E', 'E').combo.reason).toBe('passive')
  scenario.targets[0]!.currentHealth = 1500
  expect(run('Q').combo.total).toBeNull()
  scenario.targets[0]!.currentHealth = 600
  expect(run('Q').combo.total).toBe(100 * 1.75)
})

it('Veigar: full and low HP endpoints, stacks gained in the combo', () => {
  const { scenario, run, check } = trial(45, [
    spell('VeigarBalefulStrike', { TotalDamage: linear(80, 0.5) }),
    spell('VeigarDarkMatter', { TotalDamage: linear(85, 0.7) }, { ImpactDelay: 1.2 }),
    spell('VeigarR', { MinDamage: linear(175, 0.65), MaxDamage: modified('MinDamage', num(2)) }),
  ])
  check(80 + 50, 85 + 70, 0, 175 + 65, 120)
  // The stack of Q adds 1 AP to W.
  expect(run('Q', 'W').combo.total).toBeCloseTo(130 + 155.7)
  scenario.targets[0]!.currentHealth = 300
  expect(run('R').combo.total).toBe(240 * 2)
})

it('Neeko: two repeat blooms, third native attack gains W', () => {
  const { check, run } = trial(518, [
    spell('NeekoQ', { ExplosionDamage: linear(60, 0.6), SecondDamage: linear(35, 0.25) }, { RepeatDelay: 0.75 }),
    spell('NeekoW', { PassiveBonusDamageCalc: linear(30, 0.6, 0, 0.3) }),
    spell('NeekoE', { BaseDamage: linear(80, 0.65) }), spell('NeekoR', { TotalDamage: linear(150, 1.2) }),
  ])
  check(60 + 60 + 2 * (35 + 25), 0, 80 + 65, 150 + 120, 120)
  const { combo } = run('AA', 'AA', 'AA')
  expect(combo.total).toBe(360 + 30 + 60 + 6)
  expect(combo.events.at(-1)).toMatchObject({ step: 2, type: 'magic', source: 'W', damage: 96 })
})

it('Xerath: center modifier and artillery ramp', () => {
  const { check, run, scenario } = trial(101, [
    spell('XerathArcanopulseChargeUp', { TooltipTotalDamage: linear(70, 0.9) }),
    spell('XerathArcaneBarrage2', { TotalDamage: linear(50, 0.65), SweetSpotTotalDamage: modified('TotalDamage', num(1.667)) }),
    spell('XerathMageSpear', { TooltipTotalDamage: linear(70, 0.45) }),
    spell('XerathLocusOfPower2', { TooltipTotalDamage: linear(170, 0.45), RampDamageCalc: linear(20, 0.05) },
      { NumberOfShots: 4, Duration: 10 }),
  ])
  check(70 + 90, 50 + 65, 70 + 45, 170 + 45, 120)
  scenario.attacker.conditions = { center: true }
  expect(run('W').combo.total).toBeCloseTo(115 * 1.667)
  expect(run('R', 'R', 'R').combo.total).toBe(3 * 215 + (0 + 1 + 2) * 25)
  expect(run('R', 'R', 'R', 'R', 'R').combo.total).toBeNull()
})

it('Orianna: first target, passive stacks cap at two', () => {
  const { check, run } = trial(61, [
    spell('OriannaP', { TotalDamage: calc({ __type: 'ByCharLevelInterpolationCalculationPart', mStartValue: 10, mEndValue: 50 },
      num(15)), StackDamage: modified('TotalDamage', num(0.15)) }, { StackCount: 2, StackDuration: 4 }),
    spell('OrianaIzunaCommand', { TotalDamage: linear(60, 0.6) }), spell('OrianaDissonanceCommand', { TotalDamage: linear(70, 0.85) }),
    spell('OrianaRedactCommand', { TotalDamageTooltip: linear(60, 0.3) }), spell('OrianaDetonateCommand', { TotalDamage: linear(225, 1.1) }),
  ])
  const p = 10 + 40 * 10 / 17 + 15
  check(60 + 60, 70 + 85, 60 + 30, 225 + 110, 120 + p)
  expect(run('AA', 'AA', 'AA', 'AA').combo.total).toBeCloseTo(480 + p * (1 + 1.15 + 1.3 + 1.3))
})

it('Lucian: one extra bullet per priming and full R', () => {
  const { check, run } = trial(236, [
    spell('LucianPassive', { TotalDamage: linear(0, 0, 0.55) }, { PassiveDuration: 3.5 }),
    spell('LucianQ', { TotalDamage: linear(90, 0, 0, 1) }), spell('LucianW', { TotalDamage: linear(75, 0.9) }),
    spell('LucianR', { DamagePerBullet: linear(15, 0.15, 0.25) }, { Duration: 3, NumShots: 22, CritValueMod: 1 }),
  ])
  check(90 + 20, 75 + 90, 0, 22 * (15 + 30 + 15), 120)
  expect(run('E', 'AA', 'AA').combo.total).toBe(240 + 120 * 0.55)
})

it('Varus: Blight consumes capped stacks once', () => {
  const { check, run, scenario } = trial(110, [
    spell('VarusQ', { '{b3ef3984}': linear(50, 0, 0, 0.8), TotalDamageMax: modified('{b3ef3984}', num(1.7)) },
      { MaxChannelAmp: 0.7 }),
    spell('VarusW', { OnHitDamage: linear(4, 0.3, 0, 0.2), PercentHPPerStack: linear(0.025, 0.00014) },
      { DebuffDuration: 6, MaxStacks: 3 }),
    spell('VarusE', { TotalDamage: linear(60, 0, 0, 0.9) }), spell('VarusR', { TotalDamage: linear(150, 1) }, { PassiveStacksAdded: 3, TimeBetweenStackAddition: 0.5 }),
  ])
  check(50 + 16, 4 + 30 + 4, 60 + 18, 150 + 100, 120 + 38)
  scenario.attacker.conditions = { charged: true }
  // Per stack = 3000*(.025+.014) = 117. Max charge adds 70%.
  expect(run('AA', 'AA', 'AA', 'AA', 'Q', 'E').combo.total).toBeCloseTo(4 * 158 + (66 + 3 * 117) * 1.7 + 78)
})

it('Tristana: a charge that grows with each hit, with 25% crit chance', () => {
  const { check, run, scenario } = trial(18, [
    spell('TristanaW', { LandingDamage: linear(70, 0.5, 0, 1) }),
    spell('TristanaE', { ActiveDamage: { ...linear(60, 0.5, 0, 0.8), mMultiplier: critBonus(0.4) } }, { ActiveDuration: 4, ActiveMaxStacks: 4, ActivePerStackAmp: 0.25 }),
    spell('TristanaR', { DamageCalc: linear(225, 1, 0, 0.7) }, { KnockbackDistance: 600 }),
  ], 0.25)
  check(0, 70 + 20 + 50, (60 + 16 + 50) * 1.1, 225 + 14 + 100, 120)
  expect(run().line('E').events[0]?.time).toBe(4)
  // 126 x 1.1 = 138.6, and 25% of it per attack or ability. It still explodes at 4 s.
  const charge = (combo: ReturnType<typeof run>['combo']) => combo.events.find(event => event.source === 'E')
  expect(run('E', 'AA').combo.total).toBeCloseTo(120 + 138.6 * 1.25)
  expect(charge(run('E', 'W', 'AA').combo)).toMatchObject({ time: 4, step: 0, damage: expect.closeTo(138.6 * 1.5, 6) })
  // The fourth stack sets it off right behind the attack that gave it.
  const { events, total } = run('E', 'AA', 'AA', 'AA', 'AA', 'AA').combo
  expect(events.map(event => event.source)).toEqual(['AA', 'AA', 'AA', 'AA', 'E', 'AA'])
  expect(total).toBeCloseTo(5 * 120 + 138.6 * 2)
  // From R it waits for the knockback, 600 units at 1500 a second, or for its own 4 s.
  scenario.combo = [{ key: 'E' }, { key: 'AA' }, { key: 'AA' }, { key: 'AA' }, { key: 'R', delay: 1 }]
  expect(charge(run().combo)).toMatchObject({ time: 1.4, damage: expect.closeTo(277.2, 6) })
  scenario.combo[4]!.delay = 3.75
  expect(charge(run().combo)?.time).toBe(4)
  // Two charges at once cannot happen with its cooldown.
  expect(run('E', 'AA', 'E').combo.reason).toBe('timing')
  expect(run('E', 'AA', 'AA', 'AA', 'AA', 'E').combo.total).toBeCloseTo(480 + 138.6 * 3)
})

it('Jinx: primary target R reads the current missing HP', () => {
  const { check, run, scenario } = trial(222, [
    spell('JinxQ', { RocketDamage: linear(0, 0, 1.1) },
      { MinigunAttackSpeedMax: 30, MinigunAttackSpeedDuration: 2.5, MinigunAttackSpeedStacks: 3, RocketASPDPenalty: 0.1 }),
    spell('JinxW', { TotalDamage: linear(10, 0, 1.4) }),
    spell('JinxE', { TotalDamage: linear(90, 1) }),
    spell('JinxR', { DamageFloor: linear(20, 0, 0, 0.12), DamageMax: linear(200, 0, 0, 1.2) }, { PercentDamage: 25 }),
  ])
  check(1.1 * 120, 10 + 168, 90 + 100, 20 + 2.4, 120)
  scenario.attacker.conditions = { maxRange: true }
  expect(run('W', 'R').combo.total).toBeCloseTo(178 + 200 + 24 + 178 * 0.25)
})

it('Caitlyn: first target and expected R chance scaling, no inferred Headshot', () => {
  const { check, run } = trial(51, [
    spell('CaitlynQ', { InitialDamage: linear(50, 0, 1.25) }), spell('CaitlynE', { NetDamage: linear(80, 0.8) }),
    spell('CaitlynR', { RTotalDamage: { ...linear(300, 0, 0, 1), mMultiplier: critBonus(0.3) } }),
  ], 0.5)
  check(50 + 150, 0, 80 + 80, (300 + 20) * 1.15, 120)
  expect(run('W', 'AA').combo.reason).toBe('passive')
})

it('Sivir: no bounce partner and both boomerang passes', () => {
  trial(15, [spell('SivirQ', { TotalDamage: { ...linear(60, 0.6, 0, 0.7), mMultiplier: critBonus(0.4) } })], 0.25)
    .check(2 * (60 + 14 + 60) * (1 + 0.4 * 0.25), 0, 0, 0, 120)
})
