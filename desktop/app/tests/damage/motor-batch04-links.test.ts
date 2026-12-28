import { expect, it } from 'vitest'
import type { ActionKey, CombatStats, StatChange } from '~/utils/damage/types'
import { prepare } from '~/utils/damage/prepare'
import { simulate } from '~/utils/damage/timeline'
import { calc, named, num, setup, spell, stat } from './motor-fixtures'

// What the shared files do for these champions: attack damage and speed that come and go, passives,
// reactivations and controls. Level 11 unless stated, where a stat has grown 8.775 times.

type Input = ReturnType<typeof setup>

/** Permanent stats, and what items and runes add at each step of the fight. */
function wear({ data }: Input, bonus: Partial<CombatStats>, late?: (step: number) => StatChange | undefined) {
  data.resolveBuild = ({ side }) => side === 'attacker'
    ? { bonus, ...(late && { statsAt: ({ step }) => late(step) }) }
    : {}
}

/** Attack speed at each step, before items and runes of the fight. */
function speeds({ data, scenario }: Input, keys: ActionKey[], bonus: Partial<CombatStats> = {}) {
  const seen: number[] = []
  data.resolveBuild = ({ side }) => side === 'attacker'
    ? {
        bonus,
        statsAt: ({ phase, attacker }) => {
          if (phase === 'action') seen.push(attacker.attackSpeed)
          return undefined
        },
      }
    : {}
  const line = simulate(prepare(scenario, scenario.targets[0]!, data), 'combo', keys.map(key => ({ key })))
  expect(line.reason).toBeNull()
  return seen
}

it('adds the attack damage of Twitch R for its six seconds', () => {
  const input = setup(29, [
    spell('TwitchDeadlyVenomMarker', {}, { Duration: 6, MaxStacks: 6 }),
    spell('TwitchExpunge', {
      PhysicalDamagePerStack: calc(named('Base'), stat(0.35, 2, 2)), MagicDamagePerStack: calc(stat(0.35)),
    }, { BaseDamage: [20, 30, 40, 50, 60], Base: [15, 20, 25, 30, 35] }),
    spell('TwitchFullAutomatic', {}, { BonusAD: [30, 45, 60], Duration: [6, 6, 6] }),
  ])
  const { scenario, run } = input
  wear(input, { attackDamage: 40, abilityPower: 30 })
  Object.assign(scenario.attacker, { level: 16, ranks: { Q: 1, W: 1, E: 5, R: 3 } })
  scenario.targets[0]!.marks = [{ key: 'venom', stacks: 6, remaining: 6 }]
  // 60 + 6 x (35 + 0.35 x 40), then with 60 more bonus attack damage.
  expect(run('E').combo.byType?.physical).toBeCloseTo(354)
  expect(run('R', 'E').combo.byType?.physical).toBeCloseTo(480)
  scenario.combo = [{ key: 'R' }, { key: 'E', delay: 6 }]
  expect(run().combo.byType?.physical).toBeCloseTo(354)
})

it('fixes the attack damage of Riven R at the cast', () => {
  const input = setup(92, [
    spell('RivenPassive', { TotalDamage: calc(num(10)) }, { Charges: 3 }),
    spell('RivenFengShuiEngine', { MinDamage: calc(num(100)) }, { PercentBonusAD: 0.2, Duration: 15 }),
  ])
  const gain = { bonus: { attackDamage: 50 } }
  // 20% of 150. The 50 gained afterwards are not multiplied. The blade adds 10.
  wear(input, { attackDamage: 50 }, step => step ? gain : undefined)
  expect(input.run('R', 'AA').combo.total).toBeCloseTo(150 + 30 + 50 + 10)
  // Gained before the cast they are: 20% of 200.
  wear(input, { attackDamage: 50 }, () => gain)
  expect(input.run('R', 'AA').combo.total).toBeCloseTo(150 + 40 + 50 + 10)
})

it('multiplies all the attack damage with Aatrox R, a full Conqueror included', () => {
  const input = setup(266, [
    spell('AatroxPassive', { PCooldown: calc(num(15)) }, { PChargeRate: 2 }),
    spell('AatroxR', {}, { RTotalADAmp: [0.2, 0.3, 0.4], RDuration: [10, 10, 10] }),
  ])
  const { scenario, stats, run } = input
  Object.assign(stats, { attackdamage: 60, attackdamageperlevel: 5 })
  scenario.attacker.ranks.R = 2
  // 103.875 + 60, and 12 stacks of 3.0941 force at 0.6 attack damage each.
  wear(input, { attackDamage: 60 }, () => ({ bonus: { attackDamage: 22.278 } }))
  expect(run('AA').combo.total).toBeCloseTo(186.153)
  expect(run('R', 'AA').combo.total).toBeCloseTo(186.153 * 1.3)
  scenario.combo = [{ key: 'R' }, { key: 'AA', delay: 10 }]
  expect(run().combo.total).toBeCloseTo(186.153)
})

/** 100 attack damage that does not grow and x1.16 from the passive. 0.625 attack speed, 3% more per level. */
function jhin() {
  const input = setup(202, [
    spell('JhinPassive', {
      TotalADPercent: calc(
        { __type: 'ByCharLevelBreakpointsCalculationPart', mLevel1Value: 0.16 }, stat(0.35, 8), stat(0.3, 4, 2),
      ),
      FourthShotExecutePercent: calc(num(0.25)),
    }, {
      MaxAmmo: 4, ReloadTime: 2.5, OutOfCombatTimeBeforeReload: 8, CritReductionPercent: 0.25,
      BaseAttackSpeed: 0.625, PercentAttackSpeedPerLevel: 0.03,
    }),
  ])
  Object.assign(input.stats, { attackspeed: 0.625, attackspeedratio: 0 })
  delete (input.stats as Record<string, number>).attackspeedperlevel
  Object.assign(input.data.champions[202]!.bin!['Characters/Test/CharacterRecords/Root']!, {
    basicAttack: { mAttackTotalTime: 1.6, mAttackCastTime: 0.25 },
  })
  wear(input, {})
  return input
}

it('reads the critical chance and attack damage of the fight in Jhin\'s passive', () => {
  const input = jhin()
  const { scenario, run } = input
  scenario.attacker.conditions = { shot: 1 }
  expect(run('AA').combo.total).toBeCloseTo(116)
  // 120 x (1.16 + 0.35 x 0.2).
  wear(input, {}, () => ({ bonus: { attackDamage: 20, critChance: 0.2 } }))
  expect(run('AA').combo.total).toBeCloseTo(147.6)
  // His ratio of zero leaves no way to count attack speed gained in the fight.
  wear(input, {}, () => ({ attackSpeedRatio: 0.5 }))
  expect(run('AA').combo.reason).toBe('stats')
})

it('reloads after every fourth shot of Jhin in a line of attacks', () => {
  const { scenario, run } = jhin()
  const over = (duration: number) => {
    scenario.duration = duration
    return run().fight
  }
  // 0.78953 attacks a second: a shot every 1.26658 s, the fourth at 3.79972 s. Three of 116, then
  // 1.5 x 116 and a quarter of the 348 missing.
  expect(over(6)).toMatchObject({ reason: 'horizon', timeToKill: null })
  expect(over(6).total).toBeCloseTo(609)
  expect(over(6).dps).toBeCloseTo(101.5)
  expect(over(6).assumptions).toEqual(expect.arrayContaining([
    'The first attack is the first of the four shots',
    'After the fourth shot he reloads for 2.5 s, then winds up the next attack',
  ]))
  // 2.5 s of reload and 0.19790 s of windup: the fifth lands at 6.49763 s.
  expect(over(6.49).total).toBeCloseTo(609)
  expect(over(6.5).total).toBeCloseTo(725)
  // The eighth, at 10.29735 s, reads the 957 missing.
  expect(over(12).total).toBeCloseTo(957 + 174 + 239.25)
  // Only the fourth shot left: it finds full health, and the reload comes first.
  scenario.attacker.conditions = { shot: 4 }
  expect(over(2.69).total).toBeCloseTo(174)
  expect(over(2.7).total).toBeCloseTo(290)
})

it('counts Jhin\'s attacks up to the kill when a later fourth shot has no health to read', () => {
  const { scenario, run } = jhin()
  scenario.targets[0]!.health = 500
  scenario.duration = 12
  const { fight } = run()
  expect(fight).toMatchObject({ reason: 'untilKill', dps: null })
  expect(fight.timeToKill).toBeCloseTo(3.79972, 4)
  expect(fight.total).toBeCloseTo(522)
})

it('gives Xin Zhao E a quarter of his other attack speed', () => {
  const input = setup(5, [
    spell('XinZhaoE', { ChargeDamage: calc(num(50)) }, {
      ASMod: [0.38, 0.46, 0.54, 0.62, 0.7], ASDuration: Array<number>(5).fill(5),
      APToASRatio: Array<number>(5).fill(0.001), PermanentASToASRatio: Array<number>(5).fill(4),
    }),
  ])
  Object.assign(input.stats, { attackspeed: 0.645, attackspeedratio: 0.645, attackspeedperlevel: 3.5 })
  input.scenario.attacker.ranks.E = 5
  const [before, after] = speeds(input, ['E', 'AA'], { attackSpeed: 0.645 * 0.3 })
  // 30.7125% from levels and 30% from items, then 70% and a quarter of both.
  expect(before).toBeCloseTo(0.645 * 1.607125, 5)
  expect(after).toBeCloseTo(0.645 * (1.607125 + 0.7 + 0.607125 / 4), 5)
})

it('keeps the permanent attack speed of Jarvan IV E and Kog\'Maw Q', () => {
  const jarvan = setup(59, [
    spell('JarvanIVMartialCadence', { TooltipCooldown: calc(num(4)) },
      { TooltipCurrentHealthDamage: 0.08, MinimumCadenceDamage: 20 }),
    spell('JarvanIVDemacianStandard', {}, { PermanentAttackSpeed: [0.2, 0.225, 0.25, 0.275, 0.3] }),
  ])
  const kogmaw = setup(96, [spell('KogMawQ', {}, { AttackSpeed: [0.05, 0.1, 0.15, 0.2, 0.25] })])
  for (const [input, key, bonus] of [
    [jarvan, 'E', [0, 0.2, 0.3]], [kogmaw, 'Q', [0, 0.05, 0.25]],
  ] as const) {
    for (const [i, rank] of [0, 1, 5].entries()) {
      input.scenario.attacker.ranks[key] = rank
      expect(speeds(input, ['AA'])[0], key + rank).toBeCloseTo(1 + bonus[i]!)
    }
  }
})

it('pierces armor with Pantheon R from the moment it is learned', () => {
  const { scenario, run } = setup(80, [
    spell('PantheonQ', { TapDamageCalc: calc(num(100)) }, { CritHealthThreshold: 0.2 }),
    spell('PantheonR', {}, { ArmorPenetration: [0.1, 0.2, 0.3] }),
  ])
  scenario.targets[0]!.armor = 100
  for (const [rank, left] of [[0, 100], [1, 90], [2, 80]] as const) {
    scenario.attacker.ranks.R = rank
    expect(run('Q').combo.total, String(rank)).toBeCloseTo(10000 / (100 + left))
  }
})

it('drops the arena of Jarvan IV with a second press, without another hit', () => {
  const { scenario, run } = setup(59, [
    spell('JarvanIVDemacianStandard', {}, { PermanentAttackSpeed: 0.2 }),
    spell('JarvanIVCataclysm', { DamageCalc: calc(num(200)) }, { WallDuration: 3.5 }),
  ])
  scenario.combo = [{ key: 'R' }, { key: 'R', delay: 3 }]
  expect(run().combo.total).toBeCloseTo(200)
  scenario.combo = [{ key: 'R' }, { key: 'R', delay: 3.5 }]
  expect(run().combo.total).toBeCloseTo(400)
})

it.each([
  [164, 'stun', 0.75, spell('CamilleE', { TotalDamage: calc(num(60)) }, { ASBuff: 0.4, ASDuration: 5, KnockupDuration: 0.75 })],
  [119, 'airborne', 0.5, spell('DravenDoubleShot', { TotalDamage: calc(num(75)) }, { KnockbackDuration: 0.5 })],
  [5, 'slow', 0.5, spell('XinZhaoE', { ChargeDamage: calc(num(50)) }, {
    ASMod: 0.38, ASDuration: 5, APToASRatio: 0.001, PermanentASToASRatio: 4, SlowDuration: 0.5,
  })],
] as const)('starts the control of E of champion %i when it hits', (id, kind, end, script) => {
  expect(setup(id, [script]).run('E').combo.events[0]?.control).toEqual({ kind, start: 0, end })
})
