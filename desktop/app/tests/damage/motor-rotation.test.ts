import { describe, expect, it } from 'vitest'
import type { ActionKey, Ranks, RotationPlan } from '~/utils/damage'
import { damageReason, rotationOptions, suggestedRotation } from '~/utils/damage'
import { actionStats } from '~/utils/damage/action-stats'
import { castings } from '~/utils/damage/champions/casting'
import { prepare } from '~/utils/damage/prepare'
import { combat } from '~/utils/damage/timeline'
import { calc, champion, named, setup, spell, stat } from './motor-fixtures'

// Every number below is the 16.24 champion file's (CharacterRecords/Root and the
// ability records). The expected values were worked out by hand from them.
const byName = (mDataValue: string, mStat = 0) => ({ __type: 'StatByNamedDataValueCalculationPart', mDataValue, mStat })
type Spell = ReturnType<typeof spell>

/** Per rank, from rank 1. The file's cooldown list also has a rank 0. */
function timed(value: Spell, { cooldown, mana, ...rest }: { cooldown?: number[], mana?: number[], spellCastTime?: number, flags?: number }) {
  Object.assign(value.mSpell, rest, {
    ...(cooldown && { Cooldown: { values: [cooldown[0], ...cooldown] } }), ...(mana && { manaValues: { values: mana } }),
  })
  return value
}

interface Kit {
  id: number
  level: number
  ranks: Ranks
  stats: Record<string, number>
  /** Base and growth of mana, then of its regeneration per second. */
  mana?: [number, number, number, number]
  attack: Record<string, number>
  names: string[]
  spells: Spell[]
}

function play({ id, level, ranks, stats, mana, attack, names, spells }: Kit, duration: number, plan?: RotationPlan) {
  const input = setup(id, spells, {})
  Object.assign(input.stats, stats)
  input.data.champions[id] = champion(input.stats, spells, {
    spellNames: names.map(name => `${name}Ability/${name}`), basicAttack: attack,
    primaryAbilityResource: mana
      ? { 'arType': 0, '{726ee5cd}': mana[0], '{6216bf7b}': mana[1], '{c4ab3550}': mana[2], '{3a509002}': mana[3] }
      : {},
  })
  Object.assign(input.scenario, { duration, rotation: plan })
  Object.assign(input.scenario.attacker, { level, ranks })
  const rotation = () => input.run().rotation!
  const times = (key: ActionKey) => rotation().casts.filter(cast => cast.key === key).map(cast => cast.time)
  return { ...input, rotation, times }
}

function close(actual: number[], expected: number[]) {
  expect(actual).toHaveLength(expected.length)
  for (const [i, time] of expected.entries()) expect(actual[i]).toBeCloseTo(time, 3)
}

const ezreal: Kit = {
  id: 81, level: 9, ranks: { Q: 5, W: 0, E: 0, R: 0 },
  stats: { attackdamage: 60, attackdamageperlevel: 3.75, attackspeed: 0.625, attackspeedperlevel: 2.5, attackspeedratio: 0.625 },
  mana: [375, 70, 1.7, 0.2],
  attack: { mAttackDelayCastOffsetPercent: -0.11161347478628159 },
  names: ['EzrealQ', 'EzrealW', 'EzrealE', 'EzrealR'],
  spells: [
    timed(spell('EzrealQ', { Damage: calc(named('BaseDamage'), byName('BaseDamageADRatio', 2), byName('BaseDamageAPRatio')) }, {
      BaseDamage: [20, 45, 70, 95, 120], BaseDamageADRatio: Array(5).fill(1.3), BaseDamageAPRatio: Array(5).fill(0.4),
      CDRefund: Array(5).fill(1.5),
    }), { cooldown: [5.5, 5.25, 5, 4.75, 4.5], mana: [28, 31, 34, 37, 40], spellCastTime: 0.25 }),
    spell('EzrealPassive', {}, { AttackSpeedPerStack: 0.1, StackDuration: 6, MaxStacks: 5 }),
  ],
}
const weave: RotationPlan = { priority: [{ key: 'Q' }, { key: 'AA' }] }
// growth(9) = 8 x (0.7025 + 0.0175 x 8) = 6.74, so 60 + 3.75 x 6.74 AD.
const ad = 85.275
const mysticShot = 120 + 1.3 * ad

describe('Ezreal', () => {
  it('uses Q four times in 12 s, each hit giving 1.5 s back', () => {
    const { rotation, times } = play(ezreal, 12, weave)
    const { total, dps, casts, mana, rows, reason } = rotation()
    // 4.5 - 1.5 s after each release, then 0.25 s of cast. An attack already
    // winding up ends first: it holds the third use to 6.360 and the fourth to 9.708.
    close(times('Q'), [0, 3.25, 6.61, 9.958])
    // Rising Spell Force: (0.7303125 + 0.0625 per stack) attacks per second.
    close(times('AA').slice(0, 4), [0.238, 1.499, 2.760, 4.022])
    expect(casts).toHaveLength(4 + 11)
    expect(casts[0]).toEqual({ key: 'Q', step: 0, start: -0.25, time: 0, cost: 40 })
    expect(total).toBeCloseTo(4 * mysticShot + 11 * ad)
    expect(dps).toBeCloseTo((4 * mysticShot + 11 * ad) / 12)
    expect(reason).toBe('horizon')
    expect(rows.map(({ key, casts, reason }) => [key, casts, reason])).toEqual([
      ['Q', 4, null], ['W', 0, 'unlearned'], ['E', 0, 'unlearned'], ['R', 0, 'unlearned'], ['AA', 11, null],
    ])
    expect(rows[0]).toMatchObject({ cooldown: 4.5, castTime: 0.25, cost: 40 })
    // 375 + 70 x 6.74 = 846.8, minus 160, plus 12 s at 1.7 + 0.2 x 6.74 a second.
    expect(mana!.start).toBeCloseTo(846.8)
    expect(mana!.spent).toBe(160)
    expect(mana!.end).toBeCloseTo(846.8 - 160 + 12 * 3.048)
  })

  it('runs out of mana midway and keeps attacking until Q can be paid', () => {
    const { scenario, rotation, times } = play(ezreal, 12, weave)
    scenario.attacker.mana = 90
    const { total, mana, assumptions } = rotation()
    // The third Q needs 90 + 3.048 t = 120, so 9.843 s. The attack under way ends at 9.905.
    close(times('Q'), [0, 3.25, 10.155])
    expect(times('AA')).toHaveLength(10)
    expect(total).toBeCloseTo(3 * mysticShot + 10 * ad)
    expect(mana!.end).toBeCloseTo(90 + 12 * 3.048 - 120)
    expect(assumptions).toContain('outOfMana')
  })

  it('waits for each button of the opening', () => {
    const { rotation, times } = play(ezreal, 6, { opening: [{ key: 'Q' }, { key: 'Q' }], priority: [{ key: 'AA' }] })
    close(times('Q'), [0, 3.25])
    expect(rotation().casts.slice(0, 3).map(cast => cast.key)).toEqual(['Q', 'Q', 'AA'])
  })

  it('matches the attack-only figure when the plan has only attacks', () => {
    const { run } = play(ezreal, 12, { priority: [{ key: 'AA' }] })
    const { fight, rotation } = run()
    expect(fight.events.length).toBeGreaterThan(5)
    expect(rotation!.events).toEqual(fight.events)
    expect(rotation!.dps).toBe(fight.dps)
  })

  it('lists every usable item of the build with the reason it stays out', () => {
    const { scenario, data } = play(ezreal, 6)
    const { attacker } = scenario
    // Infinity Edge has nothing to press.
    attacker.items = [{ id: 3074 }, { id: 3748 }, { id: 3157 }, { id: 3152, active: false }, { id: 3146 }, { id: 3031 }]
    data.resolveBuild = ({ side }) => side === 'attacker' ? { bonusMana: 0, cooldowns: { items: { 3074: 10 } } } : {}
    const items = () => rotationOptions(attacker, data).filter(row => row.key === 'item').map(row => [row.itemId, row.reason])
    expect(items()).toEqual([
      [3074, null], [3748, 'activeStart'], [3157, 'idle'], [3152, 'activeOff'], [3146, 'activeMix'],
    ])
    for (const code of ['activeStart', 'activeOff', 'activeMix']) expect(damageReason(code, 'pt-BR')).not.toBe(code)
    // A build the engine refuses still shows its buttons.
    data.resolveBuild = () => ({ reason: 'build' })
    expect(items()).toEqual([3074, 3748, 3157, 3152, 3146].map(id => [id, 'build']))
  })
})

describe('attack speed from an ability', () => {
  it('speeds Miss Fortune up for the 4 s of W and gives 2 s back on the first Love Tap', () => {
    const kit: Kit = {
      id: 21, level: 9, ranks: { Q: 0, W: 5, E: 0, R: 0 },
      stats: { attackdamage: 55, attackdamageperlevel: 2.4, attackspeed: 0.656, attackspeedperlevel: 3, attackspeedratio: 0.656 },
      mana: [300, 40, 1.6, 0.16],
      attack: { mAttackDelayCastOffsetPercent: -0.15199336409568787 },
      names: ['MissFortuneRicochetShot', 'MissFortuneViciousStrikes', 'MissFortuneScattershot', 'MissFortuneBulletTime'],
      spells: [
        spell('MissFortunePassive', { TotalDamage: calc({
          __type: 'StatBySubPartCalculationPart', mStat: 2, mSubpart: {
            __type: 'ByCharLevelBreakpointsCalculationPart', mLevel1Value: 0.5,
            mBreakpoints: [4, 7, 9, 11, 13].map(mLevel => ({ mLevel, mAdditionalBonusAtThisLevel: 0.1 })),
          },
        }) }),
        timed(spell('MissFortuneViciousStrikes', {}, {
          ActiveAS: [0.4, 0.55, 0.7, 0.85, 1], ActiveDuration: Array(5).fill(4), LoveTapBaseRefund: Array(5).fill(2),
        }), { cooldown: Array(5).fill(12), mana: Array(5).fill(45), flags: 4, spellCastTime: 0 }),
      ],
    }
    const { run, rotation, times } = play(kit, 12, { priority: [{ key: 'W' }, { key: 'AA' }] })
    // Ready at 12 - 2 s.
    close(times('W'), [0, 10])
    // 0.656 x (1 + 0.03 x 6.74) = 0.7886432 attacks a second, 1.4446432 during W.
    // The attack begun at 4.153 s, after W ended, has the slow windup again.
    close(times('AA'), [
      0.102, 0.795, 1.487, 2.179, 2.871, 3.564, 4.341, 5.609, 6.877, 8.145, 9.413, 10.681, 11.373,
    ])
    // 55 + 2.4 x 6.74 AD, and Love Tap once for 80% of it.
    expect(rotation().total).toBeCloseTo((13 + 0.8) * 71.176)
    expect(run().fight.events.filter(event => event.source === 'AA')).toHaveLength(10)
    expect(rotation().mana!.spent).toBe(90)
  })

  it('speeds Tristana up for the 7 s of Q, though her unreviewed kit refuses the rotation', () => {
    const kit: Kit = {
      id: 18, level: 9, ranks: { Q: 5, W: 0, E: 0, R: 0 },
      stats: { attackdamage: 60, attackdamageperlevel: 3.4, attackspeed: 0.656, attackspeedperlevel: 1.5, attackspeedratio: 0.694 },
      mana: [300, 32, 1.44, 0.09],
      attack: { mAttackDelayCastOffsetPercent: -0.15199999511241913 },
      names: ['TristanaQ', 'TristanaW', 'TristanaE', 'TristanaR'],
      spells: [timed(spell('TristanaQ', {}, { AttackSpeedMod: [0.4, 0.6, 0.8, 1, 1.2], BuffDuration: Array(5).fill(7) }),
        { cooldown: [20, 19, 18, 17, 16], mana: [15, 20, 25, 30, 35], flags: 4 })],
    }
    const { scenario, data, run } = play(kit, 12)
    const input = prepare(scenario, scenario.targets[0]!, data)
    const line = combat(input, 'fight', 12, () => {})
    line.act({ key: 'Q' }, 0, 0, wait => wait)
    const speed = (time: number) =>
      actionStats(input, line.counters, time, { key: 'AA' }, 1, {}, 'interval').stats.attackSpeed
    // 0.656 + 0.694 x 0.015 x 6.74, plus 0.694 x 1.2 during Q.
    expect(speed(0)).toBeCloseTo(0.7261634 + 0.8328)
    expect(speed(6.999)).toBeCloseTo(0.7261634 + 0.8328)
    expect(speed(7)).toBeCloseTo(0.7261634)

    expect(castings[18]).toBeUndefined()
    const { rotation, fight, combo } = run()
    expect(rotation).toMatchObject({ state: 'unsupported', reason: 'rotationKit', total: null, dps: null, casts: [] })
    expect(rotation!.rows.find(row => row.key === 'Q')?.reason).toBe('rotationKit')
    expect(fight.dps).toBeGreaterThan(0)
    expect(combo.total).toBeCloseTo(60 + 3.4 * 6.74)
    expect(suggestedRotation(scenario.attacker, data).priority).toEqual([])
  })
})

describe('finishers', () => {
  const garen: Kit = {
    id: 86, level: 6, ranks: { Q: 1, W: 1, E: 1, R: 1 },
    stats: { attackdamage: 69, attackdamageperlevel: 4.5, attackspeed: 0.625, attackspeedperlevel: 3.65, attackspeedratio: 0.625 },
    attack: { mAttackDelayCastOffsetPercent: -0.12, mAttackDelayCastOffsetPercentAttackSpeedRatio: 0.5 },
    names: ['GarenQ', 'GarenW', 'GarenE', 'GarenR'],
    spells: [
      timed(spell('GarenQ', { TotalDamage: calc(named('BaseDamage'), stat(1.5, 2)) }, { BaseDamage: 30 }),
        { cooldown: [8], flags: 4, spellCastTime: 0.5217499732971191 }),
      timed(spell('GarenE', {}), { cooldown: [9], flags: 4 }),
      timed(spell('GarenR', {}, { BaseDamage: 125, ExecuteDamage: 0.25 }), { cooldown: [120], spellCastTime: 0.435 }),
    ],
  }

  it('holds Garen R until the target is below 40% of its health', () => {
    const { scenario, rotation, times } = play(garen, 12, { priority: [{ key: 'R', healthBelow: 0.4 }, { key: 'AA' }] })
    scenario.targets[0]!.health = 1000
    // growth(6) = 3.95: 86.775 AD and 0.625 x (1 + 0.0365 x 3.95) = 0.715109375 attacks a second.
    // The sixth attack leaves 479.35, the seventh 392.575. R then hits 0.435 s later.
    const beat = 1 / 0.715109375
    close(times('R'), [6 * beat + 0.435])
    const { events, timeToKill } = rotation()
    expect(events.find(event => event.key === 'R')?.damage).toBeCloseTo(125 + 0.25 * 607.425)
    // R does not touch the attack timer. 115.719 health is two more attacks, the ninth kills.
    expect(timeToKill).toBeCloseTo(8 * beat)

    scenario.rotation = { priority: [{ key: 'R' }, { key: 'AA' }] }
    expect(rotation().events[0]).toMatchObject({ key: 'R', time: 0, damage: 125 })
    scenario.rotation = { priority: [{ key: 'R', healthBelow: 40 }] }
    expect(rotation().reason).toBe('combo')
  })

  it('suggests the longest cooldown first and the finisher with its threshold', () => {
    const { scenario, data } = play(garen, 12)
    expect(suggestedRotation(scenario.attacker, data)).toEqual({
      priority: [{ key: 'E' }, { key: 'Q' }, { key: 'R', healthBelow: 0.4 }, { key: 'AA' }],
    })
  })
})

describe('unknown mana regeneration', () => {
  const lux: Kit = {
    id: 99, level: 11, ranks: { Q: 3, W: 1, E: 5, R: 2 },
    stats: { attackdamage: 54, attackdamageperlevel: 3.3, attackspeed: 0.669, attackspeedperlevel: 3, attackspeedratio: 0.625 },
    mana: [440, 23.5, 1.8, 0.16],
    attack: { mAttackDelayCastOffsetPercent: -0.14374999701976776 },
    names: ['LuxLightBinding', 'LuxPrismaticWave', 'LuxLightStrikeKugel', 'LuxR'],
    spells: [
      timed(spell('LuxLightBinding', { TotalDamageTT: calc(named('BaseDamage'), byName('APRatio')) },
        { BaseDamage: [80, 120, 160, 200, 240], APRatio: Array(5).fill(0.75), RootDuration: Array(5).fill(2) }),
      { mana: Array(5).fill(50), spellCastTime: 0.25 }),
      timed(spell('LuxLightStrikeKugel', { TotalDamageTT: calc(named('BaseDamage'), stat(0.8)) },
        { BaseDamage: [65, 115, 165, 215, 265], SlowLingerDuration: Array(5).fill(1) }),
      { cooldown: [10, 9.5, 9, 8.5, 8], mana: [70, 80, 90, 100, 110], spellCastTime: 0.25 }),
      timed(spell('LuxR', { TotalDamage: calc(named('Damage'), stat(1.2)) }, { Damage: [300, 400, 500] }),
        { cooldown: [60, 50, 40], mana: [100, 100, 100], spellCastTime: 1.375, flags: 4194308 }),
      spell('LuxIlluminationPassive', { TotalDamage: calc({
        __type: 'ByCharLevelFormulaCalculationPart', values: Array.from({ length: 31 }, (_, i) => 20 + 10 * i),
      }, byName('APRatio')) }, { DebuffDuration: 6, APRatio: 0.35 }),
    ],
  }
  const manaflow = (duration: number) => {
    const input = play(lux, duration)
    input.scenario.attacker.runes = [{ id: 8226 }]
    input.scenario.targets[0]!.health = 100_000
    // What the build answers for this rune: the pool is known, the regeneration is not.
    input.data.resolveBuild = ({ side }) => side === 'attacker' ? { bonusMana: 0 } : {}
    return input.rotation()
  }

  it('calculates while no button lacks mana, and says the regeneration was left out', () => {
    const { total, mana, assumptions, plan } = manaflow(6)
    expect(plan.priority.map(row => row.key)).toEqual(['R', 'Q', 'E', 'AA'])
    // R 400, Q 160 and E 265 once each, with attacks and Illumination on top.
    expect(total).toBeGreaterThan(825)
    // 440 + 23.5 x 8.775, minus 100, 50 and 110. Nothing comes back.
    expect(mana!.start).toBeCloseTo(646.2125)
    expect(mana!.end).toBeCloseTo(386.2125)
    expect(assumptions).toContain('regenUnknown')
  })

  it('refuses once a button lacks mana, as what follows depends on it', () => {
    // E alone, every 8 s, costs more than the whole pool in 60 s.
    expect(manaflow(60)).toMatchObject({ reason: 'manaRegen', total: null, dps: null })
  })
})
