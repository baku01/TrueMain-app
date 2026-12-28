import { expect, it } from 'vitest'
import { trial } from './batch-cases'
import { calc, modified, named, num, spell, stat } from './motor-fixtures'

// Values and calculation shapes of the 16.24 files. Level 11, 100 base + 20 bonus AD,
// 100 AP, 3000 HP target without resistances. `trial` lists Q W E R AA.
const scaled = (mDataValue: string, mStat = 0, mStatFormula = 0) =>
  ({ __type: 'StatByNamedDataValueCalculationPart', mStat, mStatFormula, mDataValue })
const flat = (value: number) => [value, value, value, value, value]

const swordPassive = (name: 'Yasuo' | 'Yone') => spell(`${name}Passive`, {}, {
  [`${name}CritToAD`]: flat(50), CritChanceMultiplier: flat(1), CritDamageMod: flat(0.95),
  ...(name === 'Yone' && { MagicDamageSplit: flat(0.5) }),
})

const critCalc = calc(named('BaseDamage'),
  { __type: 'StatBySubPartCalculationPart', mStat: 2, mSubpart: scaled('ADRatio', 9) })

const yasuo = () => [
  swordPassive('Yasuo'),
  spell('YasuoQ1Wrapper', { TotalDamage: calc(named('BaseDamage'), scaled('ADRatio', 2)), TotalDamageCrit: critCalc },
    { BaseDamage: [20, 45, 70, 95, 120], ADRatio: flat(1) }),
  spell('YasuoE', {
    TotalDamage: calc(named('BaseDamage'), scaled('ADRatio', 2, 2), scaled('APRatio')),
    BonusDamagePerStack: modified('TotalDamage', num(0.25)),
  }, { BaseDamage: [70, 85, 100, 115, 130], ADRatio: flat(0.2), APRatio: flat(0.6), MaxStacks: flat(4), PerTargetCooldown: [10, 9, 8, 7, 6] }),
  spell('YasuoR', { Damage: calc(named('RBaseDamage'), stat(1.5, 2, 2)) }, { RBaseDamage: [200, 350, 500], RBuffDuration: flat(15) }),
]

const yone = () => [
  swordPassive('Yone'),
  spell('YoneQ', { QDamage: calc(named('BaseDamage'), scaled('ADRatio', 2)), TotalDamageCrit: critCalc },
    { BaseDamage: [25, 50, 75, 100, 125], ADRatio: flat(1.05) }),
  spell('YoneW', {}, { BaseDamage: [10, 20, 30, 40, 50], MaxHealthDamage: [0.08, 0.09, 0.1, 0.11, 0.12] }),
  spell('YoneR', { Damage: calc(named('BaseDamage'), scaled('ADRatio', 2, 2)), TooltipDamage: modified('Damage', num(0.5)) },
    { BaseDamage: [200, 400, 600], ADRatio: flat(0.8) }),
  spell('YoneE', {}, { ReturnTimer: flat(5), DeathmarkPercent: [0.25, 0.275, 0.3, 0.325, 0.35] }),
]

const irelia = () => [
  spell('IreliaPassive', {
    OnHitBonus: calc({ __type: '{b22609db}' }, stat(0.2, 2, 2)),
    SingleStackAS: calc({ __type: 'ByCharLevelInterpolationCalculationPart', mStartValue: 10, mEndValue: 25 }),
  }, { BuffDuration: 6, MaxStacks: 4, OnHitBaseDamage: 10, OnHitPerLevel: 3 }),
  spell('IreliaQ', { ChampionDamage: calc(named('BaseDamage'), stat(0.8, 2)) }, { BaseDamage: [5, 25, 45, 65, 85] }),
  spell('IreliaW', {
    MinDamageCalc: calc(named('MinDamage'), stat(0.4, 2), stat(0.5)),
    MaxDamageCalc: calc(named('MaxDamage'), stat(1.2, 2), stat(1.5)),
  }, { MinDamage: [10, 20, 30, 40, 50], MaxDamage: [30, 60, 90, 120, 150] }),
  spell('IreliaE', { TotalDamage: calc(named('BaseDamage'), scaled('APRatio')) },
    { BaseDamage: [70, 110, 150, 190, 230], APRatio: flat(1) }),
  spell('IreliaR', {
    MissileDamage: calc(named('BaseMissileDamage'), scaled('APRatio')),
    ZoneDamage: calc(named('BaseZoneDamage'), scaled('APRatio')),
  }, { BaseMissileDamage: [125, 200, 275], BaseZoneDamage: [125, 200, 275], APRatio: flat(1) }),
]

it('Yasuo: thrust, dash and Last Breath at two ranks', () => {
  const { check, scenario, run } = trial(157, yasuo())
  // Q 20 + 120. E 70 + 0.2 x 20 + 0.6 x 100 = 134. R 200 + 1.5 x 20.
  check(20 + 120, 0, 134, 230, 120)
  // Four stacks brought from other targets add 4 x 25%.
  scenario.attacker.conditions = { dashStacks: 4 }
  expect(run('E').combo.total).toBeCloseTo(268)
  // The same target cannot be dashed through twice.
  expect(run('E', 'E').combo.reason).toBe('timing')
  scenario.attacker.conditions = {}
  scenario.attacker.level = 16
  scenario.attacker.ranks = { Q: 5, W: 1, E: 5, R: 2 }
  expect(run('Q').combo.total).toBeCloseTo(120 + 120)
  expect(run('E').combo.total).toBeCloseTo(130 + 4 + 60)
  expect(run('R').combo.total).toBeCloseTo(350 + 30)
})

it('Yasuo: doubled critical chance, reduced damage and the excess as attack damage', () => {
  const { scenario, data, run } = trial(157, yasuo(), 0.25)
  // 25% becomes 50%, 200% becomes 190%.
  scenario.crit = 'average'
  expect(run('AA').combo.total).toBeCloseTo(120 * (1 + 0.5 * 0.9))
  expect(run('Q').combo.total).toBeCloseTo(140 + 0.5 * (20 + 120 * 1.9 - 140))
  scenario.crit = 'always'
  expect(run('Q').combo.total).toBeCloseTo(20 + 120 * 1.9)
  // Critical strikes after R ignore bonus armor. Without any, the usual one is right: 230 + 120 x 1.9.
  expect(run('R', 'AA').combo.total).toBeCloseTo(230 + 228)
  scenario.targets[0]!.items = [{ id: 1 }]
  data.resolveBuild = ({ side }) => side === 'attacker'
    ? { bonus: { attackDamage: 20, critChance: 0.25 } }
    : { bonus: { armor: 50 } }
  expect(run('R', 'AA').combo.reason).toBe('effect')
})

it('Yasuo: excess critical chance turns into attack damage', () => {
  // 75% becomes 150%: 100% and 50 x 0.5 = 25 AD.
  const { run } = trial(157, yasuo(), 0.75)
  expect(run('Q').combo.total).toBeCloseTo(20 + 145)
})

it('Yone: alternating swords, mixed damage and two ranks', () => {
  const { check, scenario, run } = trial(777, yone())
  // W 10 + 8% of 3000 = 250, half of each type. R (200 + 0.8 x 20) x 0.5 twice.
  // E alone stores nothing.
  check(25 + 1.05 * 120, 250, 0, 216, 120)
  expect(run('AA', 'AA').combo.byType).toEqual({ physical: 180, magic: 60, true: 0 })
  expect(run('W').combo.byType).toEqual({ physical: 125, magic: 125, true: 0 })
  scenario.attacker.ranks = { Q: 5, W: 5, E: 1, R: 2 }
  scenario.attacker.level = 16
  expect(run('Q').combo.total).toBeCloseTo(125 + 126)
  expect(run('W').combo.total).toBeCloseTo(50 + 360)
  expect(run('R').combo.total).toBeCloseTo(416)
})

it('Yone: Soul Unbound repeats the stored share on the way back', () => {
  const { scenario, run } = trial(777, yone())
  // 25% at rank 1. Steel then Azakana: 240 dealt, 60 back as true damage after 5 s.
  const back = run('E', 'AA', 'AA').combo
  expect(back.byType).toEqual({ physical: 180, magic: 60, true: 60 })
  expect(back.events.find(event => event.type === 'true')!.time).toBe(5)
  // The second E ends it early. What follows is not stored, and the Azakana Sword is next.
  expect(run('E', 'AA', 'E', 'AA').combo.byType).toEqual({ physical: 180, magic: 60, true: 30 })
  // Casting E puts the Steel Sword back in front.
  expect(run('AA', 'E', 'AA').combo.byType).toEqual({ physical: 240, magic: 0, true: 30 })
  // Q 25 + 1.05 x 120 = 151, a quarter of it.
  expect(run('E', 'Q').combo.total).toBeCloseTo(151 * 1.25)
  // Nothing after the automatic return.
  scenario.combo = [{ key: 'E' }, { key: 'AA', delay: 5 }]
  expect(run().combo.total).toBeCloseTo(120)
  // Damage a shield takes is not stored: 100 of the first 120.
  scenario.targets[0]!.shield = 100
  expect(run('E', 'AA', 'AA').combo.byType.true).toBeCloseTo(35)
  scenario.targets[0]!.shield = 0
  scenario.attacker.ranks = { Q: 1, W: 1, E: 5, R: 1 }
  scenario.attacker.level = 16
  expect(run('E', 'AA').combo.total).toBeCloseTo(120 * 1.35)
})

it('Yone: items store nothing, except Dead Man\'s Plate', () => {
  const { data, run } = trial(777, yone())
  data.resolveBuild = ({ side }) => side === 'attacker'
    ? {
        bonus: { attackDamage: 20 },
        onCast: cast => cast.key === 'AA'
          ? { hits: [{ type: 'physical', amount: 100, source: '3057' }, { type: 'physical', amount: 50, source: '3742' }] }
          : {},
      }
    : {}
  // A quarter of the 120 attack and the 50, never of the 100.
  expect(run('E', 'AA').combo.byType.true).toBeCloseTo(42.5)
})

it('Yone: a Spellblade hit on the Azakana Sword changes type and is refused', () => {
  const { scenario, data, run } = trial(777, yone())
  scenario.attacker.items = [{ id: 3057 }]
  data.resolveBuild = ({ side }) => side === 'attacker'
    ? {
        bonus: { attackDamage: 20 },
        onCast: () => ({ hits: [{ type: 'physical', amount: 100, source: '3057' }] }),
      }
    : {}
  expect(run('AA').combo.total).toBeCloseTo(220)
  expect(run('AA', 'AA').combo.reason).toBe('effect')
})

it('Irelia: Q is basic damage that also sets off ability effects', () => {
  const { scenario, data, run } = trial(39, irelia())
  const seen: unknown[] = []
  data.resolveBuild = ({ side }) => side === 'attacker'
    ? {
        bonus: { attackDamage: 20 },
        onCast: (_, hits) => {
          seen.push(...hits.map(hit => hit.tag))
          return {}
        },
      }
    : {}
  run('Q')
  expect(seen).toContain('both')
  // At full stacks the passive rides along, and it is a proc.
  scenario.attacker.conditions = { fervor: 4 }
  run('AA')
  expect(seen).toContain('proc')
})

it('Irelia: every ability at two ranks', () => {
  const { check, scenario, run } = trial(39, irelia())
  // Q 5 + 0.8 x 120. W 10 + 48 + 50. E 70 + 100. R 125 + 100.
  check(101, 108, 170, 225, 120)
  scenario.attacker.conditions = { charged: true, wall: true }
  expect(run('W').combo.total).toBeCloseTo(30 + 144 + 150)
  expect(run('R').combo.total).toBeCloseTo(450)
  scenario.attacker.conditions = {}
  scenario.attacker.level = 16
  scenario.attacker.ranks = { Q: 5, W: 1, E: 5, R: 2 }
  expect(run('Q').combo.total).toBeCloseTo(85 + 96)
  expect(run('E').combo.total).toBeCloseTo(230 + 100)
  expect(run('R').combo.total).toBeCloseTo(300)
})

it('Irelia: four Fervor stacks add magic damage on hit, by level', () => {
  const { scenario, run } = trial(39, irelia())
  // Level 11: 10 + 3 x 10 + 0.2 x 20 = 44.
  scenario.attacker.conditions = { fervor: 4 }
  expect(run('AA').combo.total).toBeCloseTo(120 + 44)
  expect(run('Q').combo.total).toBeCloseTo(101 + 44)
  scenario.attacker.level = 18
  expect(run('AA').combo.total).toBeCloseTo(120 + 65)
  // Built in the line: the fourth ability is the first one that leaves four stacks.
  scenario.attacker.level = 11
  scenario.attacker.conditions = {}
  expect(run('E', 'R', 'W', 'Q', 'AA').combo.total).toBeCloseTo(170 + 225 + 108 + 101 + 164)
  expect(run('E', 'AA').combo.total).toBeCloseTo(290)
})
