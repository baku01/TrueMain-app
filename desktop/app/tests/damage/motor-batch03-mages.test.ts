import { expect, it } from 'vitest'
import { crimsonPact, vladimir as vladimirKit } from '~/utils/damage/champions/batch03-mages'
import type { CombatStats } from '~/utils/damage'
import type { Impact } from '~/utils/damage/impact-types'
import { calc, champion, modified, named, num, setup, spell, stat } from './motor-fixtures'

// Level 11, rank one, 100 AP, 1000 HP, target of 3000 HP without resists, unless a test says otherwise.
const all = (value: number) => Array<number>(5).fill(value)
const ratio = (base: string, ap: number, ...more: unknown[]) => calc(named(base), stat(ap), ...more)
const byName = (mStat: number, mDataValue: string, mStatFormula = 0) =>
  ({ __type: 'StatByNamedDataValueCalculationPart', mStat, mDataValue, mStatFormula })

const anivia = () => setup(34, [
  spell('FlashFrost', {
    TotalPassthroughDamage: ratio('PassthroughBaseDamage', 0.25), TotalExplosionDamage: ratio('ExplosionBaseDamage', 0.45),
  }, { PassthroughBaseDamage: [50, 70, 90, 110, 130], ExplosionBaseDamage: [60, 95, 130, 165, 200], SlowDuration: all(3) }),
  spell('Frostbite', { TotalDamage: ratio('BaseDamage', 0.55), EmpoweredDamage: modified('TotalDamage', num(2)) },
    { BaseDamage: [55, 80, 105, 130, 155] }),
  spell('GlacialStorm', {
    TotalDamagePerSecond: ratio('DamagePerSecond', 0.125),
    EmpoweredDamagePerSecondTooltipOnly: modified('TotalDamagePerSecond', num(3)),
  }, { DamagePerSecond: [30, 45, 60], TickRate: all(0.5), ChillDuration: all(1) }),
])

it('Anivia lands both halves of Q and doubles E on an iced target', () => {
  const { scenario, run } = anivia()
  const { line, combo } = run('Q', 'E')
  // Q = (50 + 25) + (60 + 45). E = 55 + 55, doubled after Q.
  expect(line('Q').total).toBeCloseTo(180)
  expect(line('E').total).toBeCloseTo(110)
  expect(combo.total).toBeCloseTo(180 + 220)
  scenario.targets[0]!.marks = [{ key: 'iced', stacks: 1, remaining: 3 }]
  expect(run('E').line('E').total).toBeCloseTo(220)
  scenario.attacker.level = 16
  scenario.attacker.ranks = { Q: 5, W: 3, E: 5, R: 3 }
  // Q = (130 + 25) + (200 + 45). E = (155 + 55) x 2.
  expect(run('Q').line('Q').total).toBeCloseTo(400)
  expect(run('E').line('E').total).toBeCloseTo(420)
})

it('Anivia counts only a full-size storm, and the chill it leaves', () => {
  const { scenario, run } = anivia()
  expect(run('R').line('R').reason).toBe('variant')
  scenario.attacker.conditions = { fullyFormed: true, ticks: 4 }
  // Per tick (30 + 12.5) x 3 x 0.5 = 63.75.
  expect(run('R').line('R').total).toBeCloseTo(255)
  // The last tick lands at 1.5 s: iced for certain until 2.5 s, maybe until 4.5 s.
  scenario.combo = [{ key: 'R' }, { key: 'E', delay: 2 }]
  expect(run().combo.total).toBeCloseTo(255 + 220)
  scenario.combo = [{ key: 'R' }, { key: 'E', delay: 3 }]
  expect(run().combo.reason).toBe('timing')
  scenario.combo = [{ key: 'R' }, { key: 'E', delay: 5 }]
  expect(run().combo.total).toBeCloseTo(255 + 110)
  // The third rank of R opens at level 16.
  scenario.attacker.level = 16
  scenario.attacker.ranks.R = 3
  // (60 + 12.5) x 3 x 0.5 = 108.75.
  expect(run('R').line('R').total).toBeCloseTo(435)
})

const cassiopeia = () => setup(69, [
  spell('CassiopeiaQ', { TooltipTotalDamage: ratio('BaseDamage', 0.75) },
    { BaseDamage: [65, 100, 135, 170, 205], PoisonDuration: all(3), NumDamageTicks: all(7) }),
  spell('CassiopeiaW', { DamagePerSecond: ratio('BaseDamage', 0.1) },
    { BaseDamage: [20, 25, 30, 35, 40], CloudDuration: all(5), PoisonDuration: all(1) }),
  spell('CassiopeiaE', {
    BasicDamage: calc({ __type: 'ByCharLevelBreakpointsCalculationPart', mLevel1Value: 50, mInitialBonusPerLevel: 4.1176 }, stat(0.2)),
    BonusPoisonedDamage: ratio('BonusDamage', 0.45),
  }, { BonusDamage: [20, 45, 70, 95, 120] }),
  spell('CassiopeiaR', { RDamage: ratio('RBaseDamage', 0.75) }, { RBaseDamage: [125, 225, 325] }),
])

it('Cassiopeia feeds Twin Fang on her own poison', () => {
  const { scenario, run } = cassiopeia()
  const { line, combo } = run('Q', 'E')
  // Q = 65 + 75 over seven ticks. E = (50 + 41.176) + 20, and 20 + 45 on poison.
  expect(line('Q').total).toBeCloseTo(140)
  expect(line('E').total).toBeCloseTo(111.176)
  expect(combo.total).toBeCloseTo(140 + 176.176)
  // The fangs wait for the blast.
  expect(combo.events.find(event => event.source === 'E')!.time).toBeCloseTo(0.4)
  expect(run('R').line('R').total).toBeCloseTo(200)
  scenario.combo = [{ key: 'Q' }, { key: 'E', delay: 3.5 }]
  expect(run().combo.reason).toBe('timing')
  scenario.combo = [{ key: 'Q' }, { key: 'E', delay: 5 }]
  expect(run().combo.total).toBeCloseTo(251.176)
  scenario.attacker.level = 16
  scenario.attacker.ranks.E = 5
  scenario.targets[0]!.marks = [{ key: 'poisoned', stacks: 1, remaining: 3 }]
  // (50 + 61.764) + 20 + 120 + 45.
  expect(run('E').line('E').total).toBeCloseTo(296.764)
})

it('Cassiopeia takes only the stated ticks of Miasma', () => {
  const { scenario, run } = cassiopeia()
  expect(run('W').line('W').reason).toBe('stacks')
  scenario.attacker.conditions = { ticks: 19 }
  // (20 + 10) / 4 = 7.5 per tick.
  expect(run('W').line('W').total).toBeCloseTo(142.5)
  scenario.attacker.ranks.W = 5
  scenario.attacker.conditions = { ticks: 4 }
  expect(run('W').line('W').total).toBeCloseTo((40 + 10) / 4 * 4)
})

const malzahar = () => setup(90, [
  spell('MalzaharQ', { TotalDamageTooltip: ratio('BaseDamage', 0.55) },
    { BaseDamage: [70, 105, 140, 175, 210], DelayPostCast: all(0.4) }),
  spell('MalzaharW', {
    VoidlingBonusDamageTooltip: calc(named('VoidlingBaseDamage'), {
      __type: 'ByCharLevelInterpolationCalculationPart', mStartValue: 5, mEndValue: 64.5, mScaleByStatProgressionMultiplier: true,
    }, byName(2, 'ADRatio', 2), byName(0, 'APRatio')),
  }, { VoidlingBaseDamage: [12, 14, 16, 18, 20], ADRatio: all(0.4), APRatio: all(0.2) }),
  spell('MalzaharE', { TotalDamage: ratio('BaseDamage', 0.8) },
    { BaseDamage: [80, 115, 150, 185, 220], Duration: all(4), SecondsPerTick: all(0.25) }),
  spell('MalzaharR', {
    TotalDamageTooltip: ratio('BeamDamage', 0.8),
    ZoneDamageTooltip: {
      __type: 'GameCalculation', mFormulaParts: [named('MaxHealthDamage'), byName(0, 'MaxHealthRatio')], mMultiplier: num(0.05),
    },
  }, {
    BeamDamage: [125, 200, 275], BeamDamageTicks: all(10), SuppressDuration: all(2.5), PoolDuration: all(5),
    MaxHealthDamage: [2, 3, 4], MaxHealthRatio: all(0.005),
  }),
], { abilityPower: 100, attackDamage: 20 })

it('Malzahar refreshes the visions with Q and refuses what the files do not time', () => {
  const { scenario, run } = malzahar()
  const { line, combo } = run('E', 'Q')
  // E = 80 + 80 over 16 ticks of 10. One lands before Q at 0.4 s, which starts 16 new ones.
  expect(line('E').total).toBeCloseTo(160)
  expect(line('Q').total).toBeCloseTo(125)
  expect(combo.total).toBeCloseTo(170 + 125)
  // R: 125 + 80 by the beam, (2 + 0.5) x 5% of 3000 by the zone.
  expect(line('R').total).toBeCloseTo(205 + 375)
  expect(run('E', 'R').combo.reason).toBe('timing')
  scenario.attacker.level = 16
  scenario.attacker.ranks = { Q: 1, W: 1, E: 5, R: 3 }
  expect(run('E').line('E').total).toBeCloseTo(300)
  expect(run('R').line('R').total).toBeCloseTo(355 + 675)
})

it('Malzahar deals the stated Voidling attacks on the stat growth curve', () => {
  const { scenario, run } = malzahar()
  scenario.attacker.conditions = { voidlingHits: 3 }
  // Level 11: 12 + (5 + 3.5 x 8.775) + 0.4 x 20 + 0.2 x 100 = 75.7125 per attack.
  expect(run('W').line('W').total).toBeCloseTo(3 * 75.7125)
  scenario.attacker.level = 6
  // Level 6: 12 + (5 + 3.5 x 3.95) + 8 + 20 = 58.825.
  expect(run('W').line('W').total).toBeCloseTo(3 * 58.825)
  expect(run('W').combo.reason).toBe('timing')
})

// Crimson Pact is on: 100 AP and 300 bonus HP become 110 AP and 1460 HP.
const vladimir = () => setup(8, [
  spell('VladimirBloodGorged', {}, { HPforAP: 30, APRatioBonusHP: 1.6 }),
  spell('VladimirQ', {
    BaseDamageTooltip: ratio('BaseDamage', 0.6), EmpoweredDamageTooltip: modified('BaseDamageTooltip', num(1.85)),
  }, { BaseDamage: [80, 100, 120, 140, 160] }),
  spell('VladimirSanguinePool', { TotalDamage: calc(named('BaseDamage'), stat(0.15, 12, 2)) },
    { BaseDamage: [80, 135, 190, 245, 300] }),
  spell('VladimirE', {
    MinDamageTooltip: ratio('BaseDamage', 0.35, stat(0.015, 12)), MaxDamageTooltip: ratio('BaseMaxDamage', 0.8, stat(0.06, 12)),
  }, { BaseDamage: [30, 45, 60, 75, 90], BaseMaxDamage: [60, 90, 120, 150, 180], TimetoRampMaxDamage: all(1) }),
  spell('VladimirHemoplague', { Damage: ratio('BaseDamage', 0.7) },
    { BaseDamage: [150, 250, 350], DamageAmp: all(10), Duration: all(4) }),
], { abilityPower: 100, health: 300 })

it('Vladimir scales on the pact and on the stated charge and rush', () => {
  const { scenario, run } = vladimir()
  scenario.attacker.conditions = { charged: true }
  const { line } = run('Q', 'W', 'E')
  // Q = 80 + 66. W = 80 + 15% of 460. E = 60 + 6% of 1460 + 88.
  expect(line('Q').total).toBeCloseTo(146)
  expect(line('W').total).toBeCloseTo(149)
  expect(line('E').total).toBeCloseTo(235.6)
  scenario.attacker.conditions = { charged: false, crimsonRush: true }
  expect(run('E').line('E').total).toBeCloseTo(30 + 21.9 + 38.5)
  expect(run('Q').line('Q').total).toBeCloseTo(146 * 1.85)
  scenario.attacker.level = 16
  scenario.attacker.ranks.Q = 5
  scenario.attacker.conditions = {}
  expect(run('Q').line('Q').total).toBeCloseTo(226)
  expect(run('E').line('E').reason).toBe('variant')
})

it('Vladimir amplifies what follows Hemoplague, its own burst included', () => {
  const { scenario, run } = vladimir()
  const { line, combo } = run('R', 'Q')
  // R = (150 + 77) x 1.1. Q inside the window = 146 x 1.1.
  expect(line('R').total).toBeCloseTo(249.7)
  expect(combo.total).toBeCloseTo(249.7 + 160.6)
  // Past the four seconds Q is back to 146, and against 100 magic resist both halve.
  scenario.combo = [{ key: 'R' }, { key: 'Q', delay: 5 }]
  expect(run().combo.total).toBeCloseTo(249.7 + 146)
  scenario.targets = [{ kind: 'dummy', health: 3000, armor: 0, magicResist: 100 }]
  expect(run('R').line('R').total).toBeCloseTo(124.85)
  const counters = { plagueAmp: 0.1, plagueUntil: 4 }
  const raised = (type: string, source: string, time: number) =>
    vladimirKit.onImpact!({ type, source, time, counters } as unknown as Impact)?.multiplier
  expect(raised('physical', '3153', 1)).toBeCloseTo(1.1)
  expect(raised('true', 'R', 1)).toBeUndefined()
  expect(raised('magic', 'Q', 4)).toBeUndefined()
  expect(raised('magic', 'R', 4)).toBeCloseTo(1.1)
})

it('Crimson Pact converts each side once, Magical Opus included', () => {
  const numbers = champion({}, [spell('VladimirBloodGorged', {}, { HPforAP: 30, APRatioBonusHP: 1.6 })])
  const pact = (abilityPower: number, items: { id: number }[]) => {
    const stats = { health: 1300, abilityPower } as CombatStats
    crimsonPact(stats, { health: 1000 } as CombatStats, numbers, items)
    return [stats.abilityPower, stats.health]
  }
  expect(pact(100, [])).toEqual([110, 1460])
  // 130 AP with Deathcap: 10 x 1.3 from health, and health from 130 + 3.
  const [power, health] = pact(130, [{ id: 3089 }])
  expect(power).toBeCloseTo(143)
  expect(health).toBeCloseTo(1512.8)
  expect(() => pact(100, [{ id: 4633 }])).toThrow()
})

// Level 14, 180 AP, abilities at 3: the numbers of the review.
type Trial = ReturnType<typeof setup>
function late({ scenario, data }: Trial, health = 0) {
  scenario.attacker.level = 14
  scenario.attacker.ranks = { Q: 3, W: 3, E: 3, R: 2 }
  data.resolveBuild = ({ side }) => side === 'attacker' ? { bonus: { abilityPower: 180, health } } : {}
}

it('Anivia and Cassiopeia lose a stated mark once it runs out', () => {
  const ice = anivia()
  late(ice)
  ice.scenario.combo = [{ key: 'E' }, { key: 'E', delay: 4 }]
  expect(ice.run().combo.total).toBeCloseTo(204 + 204)
  ice.scenario.targets[0]!.marks = [{ key: 'iced', stacks: 1, remaining: 3 }]
  expect(ice.run().combo.total).toBeCloseTo(408 + 204)

  const venom = cassiopeia()
  late(venom)
  // E = 50 + 13 x 4.1176 + 36, and 70 + 81 on poison.
  venom.scenario.combo = [{ key: 'E' }, { key: 'E', delay: 0.75 }, { key: 'E', delay: 3.25 }]
  expect(venom.run().combo.total).toBeCloseTo(3 * 139.529, 2)
  venom.scenario.targets[0]!.marks = [{ key: 'poisoned', stacks: 1, remaining: 3 }]
  expect(venom.run().combo.total).toBeCloseTo(3 * 139.529 + 2 * 151, 2)
})

it('Cassiopeia on a stated poison does not wait for the blast', () => {
  const { scenario, run } = cassiopeia()
  scenario.targets[0]!.marks = [{ key: 'poisoned', stacks: 1, remaining: 1 }]
  const { combo } = run('Q', 'E')
  expect(combo.total).toBeCloseTo(140 + 176.176)
  expect(combo.events.find(event => event.source === 'E')!.time).toBe(0)
})

it('Vladimir spends Crimson Rush on one Q', () => {
  const subject = vladimir()
  late(subject, 300)
  const { scenario, run } = subject
  // The pact gives 190 AP. Q = 120 + 114, and 1.85 times that.
  scenario.attacker.conditions = { crimsonRush: true }
  expect(run('Q').line('Q').total).toBeCloseTo(432.9)
  expect(run('Q', 'Q').combo.total).toBeCloseTo(432.9 + 234)
  const warning = /^After two casts/
  expect(run('Q', 'Q', 'Q').combo.assumptions.some(note => warning.test(note))).toBe(false)
  expect(run('Q', 'Q', 'Q', 'Q').combo.assumptions.some(note => warning.test(note))).toBe(true)
  // A second rush is stated on its own step.
  scenario.combo = [{ key: 'Q' }, { key: 'Q' }, { key: 'Q' }, { key: 'Q', conditions: { crimsonRush: true } }]
  expect(run().combo.total).toBeCloseTo(2 * 432.9 + 2 * 234)
})

it('Vladimir plays Q, charged E and R in a row, each after the channel before it', () => {
  const { scenario, run } = vladimir()
  scenario.attacker.conditions = { charged: true }
  const { combo } = run('Q', 'E', 'R')
  // E lands at 1 s, before the plague. R = 227 x 1.1 bursts 4 s after its own cast.
  expect(combo.total).toBeCloseTo(146 + 235.6 + 249.7)
  expect(combo.events.map(event => [event.source, event.time])).toEqual([['Q', 0], ['E', 1], ['R', 5]])
  expect(combo.assumptions).toContain('channelWait')
  expect(run('Q', 'R').combo.assumptions).not.toContain('channelWait')
  // A later delay counts from the end of the wait, here inside the plague.
  scenario.combo = [{ key: 'E' }, { key: 'R' }, { key: 'Q', delay: 2 }]
  expect(run().combo.total).toBeCloseTo(235.6 + 249.7 + 160.6)
  expect(run().combo.events.find(event => event.source === 'Q')?.time).toBe(3)
  scenario.combo = [{ key: 'Q' }, { key: 'E' }, { key: 'R', delay: 0.5 }]
  expect(run().combo).toMatchObject({ total: null, reason: 'timing' })
})

it('Vladimir charges E for a second before the full hit', () => {
  const { scenario, run } = vladimir()
  scenario.attacker.conditions = { charged: true }
  expect(run('E').combo.events[0]!.time).toBeCloseTo(1)
  scenario.combo = [{ key: 'E' }, { key: 'Q', delay: 0.5 }]
  expect(run().combo.reason).toBe('timing')
  scenario.combo = [{ key: 'E' }, { key: 'Q', delay: 1 }]
  expect(run().combo.total).toBeCloseTo(235.6 + 146)
  // Released at once it hits at once.
  scenario.attacker.conditions = { charged: false }
  expect(run('E').combo.events[0]!.time).toBe(0)
})
