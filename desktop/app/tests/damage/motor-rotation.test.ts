import { describe, expect, it } from 'vitest'
import type { ActionKey, Ranks, RotationPlan } from '~/utils/damage'
import { damageReason, rotationOptions, suggestedRotation } from '~/utils/damage'
import { castings } from '~/utils/damage/champions/casting'
import { unwatched } from '~/utils/damage/wiki'
import { calc, champion, modified, named, num, setup, spell, stat } from './motor-fixtures'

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
    // Switched off, Titanic Hydra is the user's choice and not damage the engine misses.
    attacker.items = [{ id: 3748, active: false }]
    expect(items()).toEqual([[3748, 'activeOff']])
    attacker.items = [{ id: 3074 }, { id: 3748 }, { id: 3157 }, { id: 3152, active: false }, { id: 3146 }]
    for (const code of ['activeStart', 'activeOff', 'activeMix']) expect(damageReason(code, 'pt-BR')).not.toBe(code)
    // A build the engine refuses still shows its buttons.
    data.resolveBuild = () => ({ reason: 'build' })
    expect(items()).toEqual([3074, 3748, 3157, 3152, 3146].map(id => [id, 'build']))
  })
})

describe('uses left out', () => {
  const ahri: Kit = {
    // Below level 6 no unread R brings the warning by itself.
    id: 103, level: 5, ranks: { Q: 0, W: 3, E: 0, R: 0 },
    stats: { attackdamage: 53, attackdamageperlevel: 3, attackspeed: 0.668, attackspeedperlevel: 2.2, attackspeedratio: 0.625 },
    mana: [418, 25, 1.6, 0.16],
    attack: { mAttackDelayCastOffsetPercent: -0.1 },
    names: ['AhriQ', 'AhriW', 'AhriE', 'AhriR'],
    spells: [timed(spell('AhriW', {
      SingleFireDamage: calc(named('BaseDamage'), byName('APRatio')),
      MultiFireDamage: modified('SingleFireDamage', named('RepeatDamageMod')),
    }, { BaseDamage: [40, 60, 80, 100, 120], APRatio: Array(5).fill(0.4), RepeatDamageMod: Array(5).fill(0.4) }),
    { cooldown: [9, 8, 7, 6, 5], mana: Array(5).fill(30), flags: 4, spellCastTime: 0.25 })],
  }

  it('warns about the second Ahri W in the suggested order and in an edited one', () => {
    const edited: RotationPlan = { priority: [{ key: 'AA' }, { key: 'W', uses: 1 }] }
    for (const plan of [undefined, edited]) {
      const { rotation, times } = play(ahri, 12, plan)
      expect(times('W')).toHaveLength(1)
      expect(rotation().assumptions).toContain('rotationPartial')
    }
    // Its 7 s are not over, so nothing was left out.
    expect(play(ahri, 6, edited).rotation().assumptions).not.toContain('rotationPartial')
  })

  it('does not warn about a limit the player set on a button that can repeat', () => {
    const { rotation, times } = play(ezreal, 12, { priority: [{ key: 'Q', uses: 1 }, { key: 'AA' }] })
    expect(times('Q')).toEqual([0])
    expect(rotation().total).toBeGreaterThan(0)
    expect(rotation().assumptions).not.toContain('rotationPartial')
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

  it('refuses a champion whose kit was not read for rotations, and still counts the attacks', () => {
    const kit: Kit = {
      id: 15, level: 9, ranks: { Q: 5, W: 0, E: 0, R: 0 },
      stats: { attackdamage: 58, attackdamageperlevel: 2.8, attackspeed: 0.625, attackspeedperlevel: 2, attackspeedratio: 0.625 },
      attack: {}, names: ['SivirQ', 'SivirW', 'SivirE', 'SivirR'], spells: [],
    }
    const { scenario, data, run } = play(kit, 12)
    expect(castings[15]).toBeUndefined()
    const { rotation, fight, combo } = run()
    expect(rotation).toMatchObject({ state: 'unsupported', reason: 'rotationKit', total: null, dps: null, casts: [] })
    expect(rotation!.rows.find(row => row.key === 'Q')?.reason).toBe('rotationKit')
    expect(fight.dps).toBeGreaterThan(0)
    expect(combo.total).toBeCloseTo(58 + 2.8 * 6.74)
    expect(suggestedRotation(scenario.attacker, data).priority).toEqual([])
  })
})

describe('Tristana', () => {
  const tristana: Kit = {
    id: 18, level: 9, ranks: { Q: 3, W: 0, E: 5, R: 1 },
    stats: { attackdamage: 60, attackdamageperlevel: 3.4, attackspeed: 0.656, attackspeedperlevel: 1.5, attackspeedratio: 0.694 },
    mana: [300, 32, 1.44, 0.09],
    attack: { mAttackDelayCastOffsetPercent: -0.15199999511241913 },
    names: ['TristanaQ', 'TristanaW', 'TristanaE', 'TristanaR'],
    spells: [
      timed(spell('TristanaQ', {}, { AttackSpeedMod: [0.4, 0.6, 0.8, 1, 1.2], BuffDuration: Array(5).fill(7) }),
        { cooldown: [20, 19, 18, 17, 16], mana: [15, 20, 25, 30, 35], flags: 4 }),
      timed(spell('TristanaE', { ActiveDamage: calc(named('ActiveBaseDamage'), byName('APRatio')) }, {
        ActiveBaseDamage: [60, 85, 110, 135, 160], APRatio: Array(5).fill(0.5), ActiveMaxStacks: Array(5).fill(4),
        ActiveDuration: Array(5).fill(4), ActivePerStackAmp: Array(5).fill(0.25),
      }), { cooldown: [16, 15.5, 15, 14.5, 14], mana: [50, 55, 60, 65, 70] }),
      timed(spell('TristanaR', { DamageCalc: calc(named('BaseDamage'), byName('APRatio')) }, {
        BaseDamage: [225, 275, 325], APRatio: Array(3).fill(1), KnockbackDistance: [600, 800, 1000],
      }), { cooldown: Array(3).fill(100), mana: Array(3).fill(100), spellCastTime: 0.25 }),
    ],
  }
  // 60 + 3.4 x 6.74 AD. 0.656 + 0.694 x 0.015 x 6.74 = 0.7261634 attacks a second, 1.2813634 during Q.
  const attack = 82.916
  const bombs = (events: { source: string, time: number, damage: number }[]) =>
    events.filter(event => event.source === 'E').map(({ time, damage }) => [Number(time.toFixed(3)), damage])

  it('explodes E on its fourth stack, R among them, with the attack speed of Q', () => {
    const plan: RotationPlan = { priority: [{ key: 'Q' }, { key: 'E' }, { key: 'AA' }, { key: 'R' }] }
    const { rotation, times } = play(tristana, 12, plan)
    const { events, total, mana, rows, assumptions } = rotation()
    // Windups of 0.148 / 1.2813634 = 0.1155 s, which E shares. Q ends at 7 s: the
    // attack after the one at 6.359 s comes a whole interval later, with the slow windup.
    close(times('Q'), [0])
    close(times('E'), [0.231])
    close(times('AA'), [
      0.116, 0.896, 1.676, 2.457, 3.237, 4.018, 4.798, 5.578, 6.359, 7.228, 8.605, 9.982, 11.359,
    ])
    close(times('R'), [0.481])
    // R and three attacks after E: 160 x (1 + 4 x 25%).
    expect(bombs(events)).toEqual([[2.457, 320]])
    expect(total).toBeCloseTo(13 * attack + 225 + 320)
    // 300 + 32 x 6.74 at the start. 25 + 70 + 100 spent.
    expect(mana!.start).toBeCloseTo(515.68)
    expect(mana!.spent).toBe(195)
    expect(rows.find(row => row.key === 'E')).toMatchObject({ cooldown: 14, castTime: expect.closeTo(0.148 / 0.7261634, 6) })
    // W is not learned, so nothing was left out.
    expect(assumptions).not.toContain('rotationPartial')
  })

  it('lets E expire at 4 s with the stacks it has, and loses it past the window', () => {
    const kit = { ...tristana, ranks: { Q: 0, W: 0, E: 5, R: 0 } }
    const plan: RotationPlan = { priority: [{ key: 'E' }, { key: 'AA' }] }
    // Attacks at 0.204, 1.581 and 2.958 s: 160 x 1.75. The one at 4.335 s comes too late.
    const five = play(kit, 5, plan).rotation()
    expect(bombs(five.events)).toEqual([[4, 280]])
    expect(five.total).toBeCloseTo(4 * attack + 280)
    const three = play(kit, 3, plan).rotation()
    expect(bombs(three.events)).toEqual([])
    expect(three.total).toBeCloseTo(3 * attack)
  })

  it('brings an explosion that would fall after the window back into it', () => {
    // Cast at 0.231 s it would expire at 4.231 s. The fourth attack after it lands at 3.237 s.
    const { events, total } = play(tristana, 4, { priority: [{ key: 'Q' }, { key: 'E' }, { key: 'AA' }] }).rotation()
    expect(bombs(events)).toEqual([[3.237, 320]])
    expect(total).toBeCloseTo(5 * attack + 320)
  })

  it('says that W, whose landing depends on the distance, stays out', () => {
    const { rotation } = play({ ...tristana, ranks: { Q: 1, W: 1, E: 5, R: 1 } }, 6)
    expect(rotation().rows.find(row => row.key === 'W')?.reason).toBe('rotation')
    expect(rotation().assumptions).toContain('rotationPartial')
    expect(rotation().plan.priority.map(row => row.key)).toEqual(['Q', 'R', 'E', 'AA'])
  })
})

const garen: Kit = {
  id: 86, level: 6, ranks: { Q: 1, W: 1, E: 1, R: 1 },
  stats: { attackdamage: 69, attackdamageperlevel: 4.5, attackspeed: 0.625, attackspeedperlevel: 3.65, attackspeedratio: 0.625 },
  attack: { mAttackDelayCastOffsetPercent: -0.12, mAttackDelayCastOffsetPercentAttackSpeedRatio: 0.5 },
  names: ['GarenQ', 'GarenW', 'GarenE', 'GarenR'],
  spells: [
    timed(spell('GarenQ', { TotalDamage: calc(named('BaseDamage'), stat(1.5, 2)) }, { BaseDamage: [30, 60, 90, 120, 150] }),
      { cooldown: Array(5).fill(8), flags: 4, spellCastTime: 0.5217499732971191 }),
    timed(spell('GarenE', { TotalDamage: calc(named('BaseDamagePerTick'), byName('ADRatioPerTick', 2)) }, {
      NumTicks: Array(5).fill(7), ASPerTick: Array(5).fill(0.25), BaseDamagePerTick: [4, 7, 10, 13, 16],
      ADRatioPerTick: [0.4, 0.43, 0.46, 0.49, 0.52], ShredDuration: Array(5).fill(6), StacksToShred: Array(5).fill(6),
      Duration: Array(5).fill(3), ShredAmount: Array(5).fill(0.25), NearestEnemyBonus: Array(5).fill(0.25),
    }), { cooldown: [9, 8.25, 7.5, 6.75, 6], flags: 4 }),
    timed(spell('GarenR', {}, { BaseDamage: [125, 200, 275], ExecuteDamage: [0.25, 0.3, 0.35] }),
      { cooldown: [120, 100, 80], spellCastTime: 0.435 }),
  ],
}

describe('finishers', () => {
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

describe('cooldowns that start after the effect', () => {
  // growth(11) = 8.775: 69 + 4.5 x 8.775 = 108.4875 AD.
  const attack = 108.4875
  const strike = 90 + 1.5 * attack
  // 7 spins and one more for 32% growth, a quarter more on the nearest target.
  const spin = 1.25 * (16 + 0.52 * attack)

  it.each([
    // The spin that ends at 12 s is outside the window.
    [12, [0, 8.354], [0, 9], 5, 15, 200.471],
    [20, [0, 8.354, 16.607], [0, 9, 18], 10, 21, 187.196],
    [30, [0, 8.354, 16.607, 24.86], [0, 9, 18, 27], 14, 31, 177.859],
  ])('brings Garen E back 9 s after its start in a window of %d s', (duration, q, e, attacks, spins, dps) => {
    const kit = { ...garen, level: 11, ranks: { Q: 3, W: 1, E: 5, R: 2 } }
    const { scenario, rotation, times } = play(kit, duration)
    scenario.targets[0]!.health = 100_000
    close(times('Q'), q)
    close(times('E'), e)
    expect(times('AA')).toHaveLength(attacks)
    expect(times('R')).toEqual([])
    expect(rotation().total).toBeCloseTo(q.length * strike + attacks * attack + spins * spin)
    expect(rotation().dps).toBeCloseTo(dps, 2)
  })

  const chogath: Kit = {
    id: 31, level: 11, ranks: { Q: 5, W: 0, E: 5, R: 0 },
    stats: { attackdamage: 69, attackdamageperlevel: 4.2, attackspeed: 0.658, attackspeedperlevel: 1.44, attackspeedratio: 0.625 },
    mana: [270, 60, 1.44, 0.09],
    attack: { mAttackDelayCastOffsetPercent: -0.081 },
    names: ['Rupture', 'FeralScream', 'VorpalSpikes', 'Feast'],
    spells: [
      timed(spell('Rupture', { TotalDamageTooltip: calc(named('BaseDamage'), stat(1)) }, { BaseDamage: [80, 135, 190, 245, 300] }),
        { cooldown: Array(5).fill(6), mana: Array(5).fill(50) }),
      timed(spell('VorpalSpikes', {
        FlatDamageCalc: calc(named('BaseDamage'), byName('APRatio')),
        MaxHealthPercentCalc: { ...calc(named('PercentHealthDamage'), {
          __type: 'BuffCounterByNamedDataValueCalculationPart', mBuffName: '{8682fc00}', mDataValue: 'FeastStackMultiplier',
        }), mMultiplier: num(0.01) },
      }, {
        BaseDamage: [30, 50, 70, 90, 110], APRatio: Array(5).fill(0.3), PercentHealthDamage: [2.5, 2.85, 3.2, 3.55, 3.9],
        FeastStackMultiplier: Array(5).fill(0.5), MaximumAttacks: Array(5).fill(3), BuffDuration: Array(5).fill(6),
      }), { cooldown: [8, 7, 6, 5, 4], mana: Array(5).fill(30), flags: 4, spellCastTime: 0.3812499940395355 }),
    ],
  }

  it('leaves out Rupture when it erupts after the window', () => {
    const { data, rotation, times } = play(chogath, 6, weave)
    data.resolveBuild = ({ side }) => side === 'attacker' ? { bonus: { abilityHaste: 20 } } : {}
    const { total, dps, events } = rotation()
    // 6 s at 20 haste is 5 s. The second one is released at 5.5 s and erupts at 6.125 s.
    close(times('Q'), [0, 5.5])
    expect(events.filter(event => event.key === 'Q').map(event => event.time)).toEqual([0.625])
    // 300 and five attacks of 69 + 4.2 x 8.775. Counting the late one gives 188.2 a second.
    expect(total).toBeCloseTo(300 + 5 * 105.855)
    expect(dps).toBeCloseTo(138.2125)
  })

  it('counts Vorpal Spikes from its third attack, or from its end without one', () => {
    const { scenario, rotation, times } = play(chogath, 12, { priority: [{ key: 'E' }, { key: 'AA' }] })
    scenario.attacker.conditions = { feastStacks: 0 }
    // Attacks at 0.297, 1.654 and 3.011 s spend it. The 4 s end at 7.011 s, during a windup that ends at 7.082 s.
    close(times('E'), [0, 7.082])
    close(times('AA'), [0.297, 1.654, 3.011, 4.368, 5.725, 7.082, 7.379, 8.736, 10.093, 11.4495])
    expect(rotation().events.filter(event => event.source === 'E')).toHaveLength(6)
    // Nothing spends it: 6 s of effect, then 4 s.
    scenario.rotation = { priority: [{ key: 'E' }] }
    close(times('E'), [0, 10])
  })

  it('declares a start for every button that can be used', () => {
    for (const [id, kit] of Object.entries(castings)) for (const [key, button] of Object.entries(kit)) {
      if (!button || button === 'idle') continue
      expect(['cast', 'hit', 'channel', 'spent', 'unknown'], id + key).toContain(button.starts)
      if (button.starts === 'hit') expect(button.attack, id + key).toBe(true)
    }
    expect(Object.keys(unwatched.rotations)).toEqual(Object.keys(castings))
  })

  it('names the values without a file on the rotation alone in a newer patch', () => {
    const { scenario, data, run } = play(ezreal, 6, weave)
    const codes = () => {
      const { rotation, fight, combo } = run()
      expect(rotation!.total).toBeGreaterThan(0)
      return [rotation!, fight, combo].map(line => line.assumptions.includes('wikiChampion:81'))
    }
    expect(codes()).toEqual([false, false, false])
    scenario.patch = data.patch = '16.25.1'
    data.review = { rules: '16.24', items: new Set(), runes: new Set(), spells: new Set() }
    expect(codes()).toEqual([true, false, false])
  })
})
