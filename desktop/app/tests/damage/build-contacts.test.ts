import { describe, expect, it } from 'vitest'
import { createResolveBuild } from '~/utils/damage/build'
import type { ComboStep, CombatStats, DamageBuild } from '~/utils/damage/types'
import { item, RUNE_TREE } from '../kit-fixtures'
import { calc, modified, named, num, setup, spell, stat } from './motor-fixtures'

// How the attacks and empowered buttons of later kits count for items and runes.

const row = (id: number, stats: string) => item(id, { description: `<stats>${stats}</stats><passive>Effect</passive>` })
const items = {
  2501: row(2501, '40 Attack Damage<br>550 Health'),
  3032: row(3032, '50 Attack Damage<br>45% Attack Speed'),
  3071: row(3071, '40 Attack Damage'),
  3124: row(3124, '30 Attack Damage<br>30 Ability Power<br>25% Attack Speed'),
  3144: row(3144, '20% Attack Speed'),
  6675: row(6675, '40% Attack Speed'),
}
const five = (value: number) => Array<number>(5).fill(value)
const total = (mDataValue: string) =>
  ({ __type: 'StatByNamedDataValueCalculationPart', mStat: 2, mStatFormula: 0, mDataValue })
const step = (key: ComboStep['key'], delay = 0, conditions: ComboStep['conditions'] = {}): ComboStep =>
  ({ key, delay, conditions })
const rage = [{ id: 3124, stacks: 4 }]

function play(championId: number, scripts: unknown[], build: Partial<DamageBuild>) {
  const made = setup(championId, scripts)
  const { scenario, data } = made
  data.resolveBuild = createResolveBuild(data.patch, items, RUNE_TREE, data.champions, 'en')
  scenario.attacker = { ...scenario.attacker, conditions: { melee: true, adaptive: 'physical' }, ...build }
  function line(...combo: ComboStep[]) {
    scenario.combo = combo
    return made.run().combo
  }
  return { ...made, line }
}

const kalista = () => [
  spell('KalistaExpungeWrapper', {
    NormalDamage: calc(named('BaseDamage'), total('BaseADRatio')),
    AdditionalDamage: calc(named('AdditionalBaseDamage'), total('AdditionalADRatio')),
  }, {
    BaseDamage: [5, 15, 25, 35, 45], BaseADRatio: five(0.7), MaxSpears: five(254),
    AdditionalBaseDamage: [7, 14, 21, 28, 35], AdditionalADRatio: [0.2, 0.275, 0.35, 0.425, 0.5],
  }),
]

it('lodges one more spear with the Phantom Hit', () => {
  const { stats, scenario, line } = play(429, kalista(), { items: rage, conditions: { melee: false } })
  // 143.68 attack damage, 30 of it from the item.
  stats.attackdamage = 113.68
  scenario.attacker.ranks.E = 5
  const result = line(step('AA'), step('AA'), step('AA'), step('E'))
  // E5 on four spears: 145.576 for the first and 106.84 for each of the other three.
  const rend = result.events!.filter(event => event.step === 3).reduce((sum, event) => sum + event.damage, 0)
  expect(rend).toBeCloseTo(466.096, 2)
})

const draven = () => [
  spell('DravenSpinning', { TotalDamage: calc(named('BaseDamage')) }, { BaseDamage: [40, 45, 50, 55, 60] }),
]
const camille = () => [
  spell('CamilleQ', {
    BonusDamage: calc(num(20)), EmpoweredBonusDamage: calc(num(40)), DamageConversionPercentage: calc(num(0.5)),
  }, { QTotalRecastTime: five(3.5), QRampUpTime: five(1.5) }),
]

describe('a button that is the empowered attack', () => {
  it('counts for the Phantom Hit of Guinsoo', () => {
    const { line } = play(119, draven(), { items: rage, conditions: { melee: false } })
    const result = line(step('AA'), step('Q', 0.5), step('AA', 0.5, { spinningAxe: false }))
    expect(result.events!.filter(event => event.source === '3124').map(event => event.time)).toEqual([0, 0.5, 1, 1.15])
  })

  it.each([[119, draven()], [164, camille()]])('leaves Yun Tal and Navori unread on champion %d', (id, scripts) => {
    for (const worn of [{ id: 3032, stacks: 0 }, { id: 6675 }]) {
      const { line } = play(id, scripts, { items: [worn] })
      expect(line(step('Q'), step('AA', 0.5, { spinningAxe: false })).reason).toBe('effect')
    }
  })
})

const warwick = () => [
  spell('WarwickP', { OnHitDamage: calc(num(20)) }),
  spell('WarwickQ', { BaseBiteDamage: calc(num(100)) }, { TargetPercentHPDamage: [6, 7, 8, 9, 10] }),
  spell('WarwickW', {}, {
    PassiveASBonus: [70, 80, 90, 100, 110], PassiveASDuration: five(1.25), Duration: five(8),
  }),
  spell('WarwickR', { DamageCumulative: calc(named('RBaseDamage')) },
    { RBaseDamage: [175, 350, 525, 700, 875], RDuration: five(1.5) }),
]

describe('Warwick', () => {
  it('applies on-attack effects with Q', () => {
    const conditions = { melee: true, adaptive: 'physical', sameTarget: true }
    const { line } = play(19, warwick(), { runes: [{ id: 8008, stacks: 6 }], conditions })
    expect(line(step('Q')).events!.filter(event => event.source === '8008')).toHaveLength(1)
    // Yun Tal counts it as an attack too, so nothing is left unread.
    const yunTal = play(19, warwick(), { items: [{ id: 3032, stacks: 0 }] })
    expect(yunTal.line(step('Q'), step('AA', 0.5)).reason).toBeNull()
  })

  it('leaves the strikes of R unread', () => {
    const { line } = play(19, warwick(), { items: [{ id: 3032, stacks: 0 }] })
    expect(line(step('R'), step('AA', 2)).reason).toBe('effect')
  })
})

it('refuses the Phantom Hit where the repeat would move a count of the kit', () => {
  const { scenario, line } = play(80, [], { items: rage })
  // The ultimate gives armor penetration from a file value this fixture does not carry.
  scenario.attacker.ranks.R = 0
  expect(line(step('AA'), step('AA', 0.5), step('AA', 0.5)).reason).toBe('effect')
})

const pantheon = () => [
  spell('PantheonW', {
    MaxHealthDamageCalc: calc(named('MaxHealthDamage')),
    '{1b016817}': calc({
      __type: 'StatBySubPartCalculationPart', mStat: 2,
      mSubpart: { __type: 'ByCharLevelInterpolationCalculationPart', mStartValue: 0.4, mEndValue: 0.55 },
    }),
    EmpoweredDamageMultCalcModified: modified('{1b016817}', num(3)),
  }, { MaxHealthDamage: five(0.06), EmpoweredNumHits: five(3), BuffDuration: five(4) }),
]

it('gives Black Cleaver one stack for each strike of the armed attack of Pantheon', () => {
  const { stats, scenario, line } = play(80, pantheon(), {
    items: [{ id: 3071 }], conditions: { melee: true, stacks: 5 },
  })
  // 152.95 attack damage. No ultimate, so no armor penetration.
  stats.attackdamage = 112.95
  scenario.attacker.ranks.R = 0
  scenario.targets[0]!.armor = 100
  const result = line(step('W'), step('AA'), step('AA'))
  const at = (index: number) =>
    result.events!.filter(event => event.step === index).reduce((sum, event) => sum + event.damage, 0)
  // W leaves one stack. The three strikes of 74.676 meet 88, 82 and 76 armor, the next attack 70.
  expect(at(1)).toBeCloseTo(123.18, 1)
  expect(at(2)).toBeCloseTo(89.97, 1)
})

const base: CombatStats = {
  health: 1000, armor: 30, magicResist: 40, attackDamage: 100, abilityPower: 0,
  attackSpeed: 0.625, abilityHaste: 0, critChance: 0, critDamage: 2,
  armorPen: 0, armorPenPercent: 0, magicPen: 0, magicPenPercent: 0,
  bonusArmorPenPercent: 0, bonusMagicPenPercent: 0,
}

// The file gives these champions no ratio of their own to measure bonus speed in.
function equip(championId: number, build: Partial<DamageBuild>) {
  const roster = { [championId]: { stats: { attackspeedratio: 0 } } }
  return createResolveBuild('16.24.1', items, RUNE_TREE, roster, 'en')({
    patch: '16.24.1', level: 11, base, side: 'attacker', championId,
    build: { items: [], spells: [], runes: [], ...build },
  })
}

it.each([
  {
    id: 120, key: 'E' as const,
    script: spell('HecarimRamp', { MinDamage: calc(num(30)), MaxDamage: calc(num(60)) }, { Duration: 4 }),
  },
  {
    id: 48, key: 'Q' as const,
    script: spell('TrundleTrollSmash', { TotalDamage: calc(num(10), stat(1.15, 2)) },
      { BonusAD: 20, SapDebuffDuration: 5, PrepDuration: 7 }),
  },
])('counts $id $key as an attack alone, and only the following attack in a combo', ({ id, key, script }) => {
  const made = play(id, [script], { runes: [{ id: 8008, stacks: 6 }] })
  Object.assign(made.stats, { movespeed: 345 })
  // Lethal Tempo at full stacks adds its bolt to every attack.
  const bolts = (events: { source: string, step: number }[]) =>
    events.filter(event => event.source === '8008').map(event => event.step)
  expect(bolts(made.run().line(key).events)).toEqual([0])
  expect(bolts(made.line(step(key), step('AA')).events)).toEqual([1])
})

it('measures the bonus attack speed of Jhin, and of no one else, against his base', () => {
  const build = { items: [{ id: 3144 }] }
  expect(equip(202, build).bonus?.attackSpeed).toBeCloseTo(0.125)
  expect(equip(25, build).reason).toBe('stats')
})

it.each([2, 23, 29, 48, 56, 92, 120, 202, 266])('refuses a wounded Overlord on champion %d, who gains attack damage', (id) => {
  const wounded = { items: [{ id: 2501 }], conditions: { attackerHealthFraction: 0.3 } }
  expect(equip(id, wounded).reason).toBe('effect')
})
