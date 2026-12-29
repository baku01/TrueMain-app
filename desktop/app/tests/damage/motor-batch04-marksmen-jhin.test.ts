import { describe, expect, it } from 'vitest'
import { createResolveBuild } from '~/utils/damage/build'
import type { ComboStep, Conditions } from '~/utils/damage/types'
import { item, RUNE_TREE } from '../kit-fixtures'
import { calc, named, setup, spell, stat } from './motor-fixtures'

// Values are the 16.24 ones, ranks 1 to 5. 100 base AD that does not grow, 3000 health dummy
// without resists. Jhin keeps 0.625 attack speed, grown 3% per level by his passive.
const scaled = (mDataValue: string, mStat = 0, mStatFormula = 0) =>
  ({ __type: 'StatByNamedDataValueCalculationPart', mStat, mStatFormula, mDataValue })
const perLevel = (mLevel: number, mBonusPerLevelAtAndAfter: number) =>
  ({ __type: 'Breakpoint', mLevel, mBonusPerLevelAtAndAfter })
const jump = (mLevel: number) => ({ __type: 'Breakpoint', mLevel, mAdditionalBonusAtThisLevel: 0.05 })
const step = (key: ComboStep['key'], delay = 0, conditions: Conditions = {}): ComboStep => ({ key, delay, conditions })

function trapSpell() {
  const made = spell('JhinE', { TotalDamage: calc(named('BaseDamage'), stat(1.2, 2), stat(1)) },
    { BaseDamage: [20, 80, 140, 200, 260], TrapDetonationTime: 2 })
  return { ...made, mSpell: { ...made.mSpell, cooldownTime: [2, 2, 2, 2, 2, 2] } }
}

const scripts = [
  spell('JhinPassive', {
    TotalADPercent: calc(
      {
        __type: 'ByCharLevelBreakpointsCalculationPart', mLevel1Value: 0.04, mInitialBonusPerLevel: 0.01,
        mBreakpoints: [perLevel(10, 0.02), perLevel(12, 0.04)],
      },
      stat(0.35, 8), stat(0.3, 4, 2),
    ),
    FourthShotExecutePercent: calc({
      __type: 'ByCharLevelBreakpointsCalculationPart', mLevel1Value: 0.15, mBreakpoints: [jump(6), jump(11)],
    }),
  }, {
    MaxAmmo: 4, ReloadTime: 2.5, OutOfCombatTimeBeforeReload: 8, CritReductionPercent: 0.25,
    BaseAttackSpeed: 0.625, PercentAttackSpeedPerLevel: 0.03,
  }),
  spell('JhinQ', { TotalDamage: calc(named('BaseDamage'), scaled('ADRatio', 2), stat(0.6)) },
    { BaseDamage: [44, 69, 94, 119, 144], ADRatio: [0.44, 0.515, 0.59, 0.665, 0.74], PercentAmpOnKill: 0.35, NumberOfBounces: 3 }),
  spell('JhinW', { TotalDamage: calc(named('BaseDamage'), stat(0.5, 2)) }, { BaseDamage: [70, 105, 140, 175, 210] }),
  trapSpell(),
  spell('JhinR', { DamageCalc: calc(named('Damage'), scaled('ADRatio', 2)) },
    { Damage: [64, 128, 192], ADRatio: 0.25, FourthShotMultiplier: 2, PercentMissingAmp: 3, MInimumDelayBetweenShots: 1 }),
]

function jhin(level = 11, bonus: Parameters<typeof setup>[2] = {}) {
  const made = setup(202, scripts, bonus)
  made.stats.attackspeed = 0.625
  made.stats.attackspeedratio = 0
  delete (made.stats as Record<string, number>).attackspeedperlevel
  made.scenario.attacker.level = level
  // Level 1 has one point to spend.
  if (level === 1) made.scenario.attacker.ranks = { Q: 1, W: 0, E: 0, R: 0 }
  const line = (key: ComboStep['key']) => made.run().line(key).total
  function play(...combo: ComboStep[]) {
    made.scenario.combo = combo
    return made.run().combo
  }
  return { ...made, line, play }
}

describe('Jhin passive', () => {
  it('turns level, critical chance and bonus attack speed into attack damage', () => {
    // Level 1: 100 x 1.04. Level 11: 100 x 1.16, the growth of attack speed left out.
    expect(jhin(1).line('AA')).toBeCloseTo(104, 2)
    expect(jhin().line('AA')).toBeCloseTo(116, 3)
    // 60% critical chance adds 0.21, half a base attack speed of items another 0.15.
    expect(jhin(11, { critChance: 0.6, attackSpeed: 0.3125 }).line('AA')).toBeCloseTo(152, 3)
  })

  it('reads 196 attack damage at level 18 with his own record and no items', () => {
    // 61 + 4.4 a level: 99.61 x 1.16 at level 11, 135.8 x 1.44 at level 18, 78.38 x 1.09 at level 6.
    for (const [level, total] of [[6, 85.434], [11, 115.548], [18, 195.552]] as const) {
      const made = jhin(level)
      made.stats.attackdamage = 61
      made.stats.attackdamageperlevel = 4.4
      expect(made.line('AA')).toBeCloseTo(total, 2)
    }
  })

  it('reads the critical chance of Yun Tal', () => {
    // (99.61 + 55) x (1.16 + 0.35 x 0.25). The flurry it starts would raise the fixed attack speed.
    const made = jhin(11, { attackDamage: 55 })
    made.stats.attackdamage = 61
    made.stats.attackdamageperlevel = 4.4
    const shop = { 3032: item(3032, { description: '<stats></stats><passive>Effect</passive>' }) }
    const given = made.data.resolveBuild!
    const rules = createResolveBuild(made.data.patch, shop, RUNE_TREE, made.data.champions, 'en')
    made.data.resolveBuild = request => request.side === 'attacker'
      ? { ...rules(request), bonus: given(request).bonus }
      : rules(request)
    made.scenario.attacker.items = [{ id: 3032, stacks: 25 }]
    made.scenario.attacker.conditions = { melee: false }
    expect(made.line('AA')).toBeCloseTo(192.876, 2)
  })

  it('says what it assumed about the attack speed of levels, and how much hangs on it', () => {
    // 0.3 x 0.03 x growth: 8.775 at level 11, 17 at level 18.
    const said = jhin().play(step('Q')).assumptions.join(' ')
    expect(said).toContain('does not count for the passive')
    expect(said).toContain('higher by 7.9% of its value before the passive at level 11')
    expect(said).toContain('15.3% at level 18')
    expect(jhin(1).play(step('Q')).assumptions.join(' ')).not.toContain('passive')
  })

  it('crits for three quarters of the usual', () => {
    const made = jhin(1, { critChance: 1 })
    made.scenario.crit = 'always'
    // 100 x (1.04 + 0.35) = 139, and 2 x 0.75 = 1.5 times that.
    expect(made.line('AA')).toBeCloseTo(208.5, 2)
  })

  it('fires the fourth bullet as a critical strike with a quarter of the missing health', () => {
    // 3 x 116, then 1.5 x 116 and 25% of the 348 already missing.
    expect(jhin().play(step('AA'), step('AA'), step('AA'), step('AA')).total).toBeCloseTo(609, 1)
    const made = jhin()
    made.scenario.attacker.conditions = { shot: 4 }
    expect(made.line('AA')).toBeCloseTo(174, 2)
    // Level 1 reads 15%.
    expect(jhin(1).play(step('AA'), step('AA'), step('AA'), step('AA')).total).toBeCloseTo(514.8, 1)
  })

  it('cannot attack while reloading, and asks which bullet comes first', () => {
    const five = Array.from({ length: 5 }, () => step('AA'))
    expect(jhin().play(...five)).toMatchObject({ total: null, reason: 'timing' })
    expect(jhin().play(step('AA'), step('AA', 9))).toMatchObject({ total: null, reason: 'timing' })
  })
})

describe('Jhin abilities', () => {
  it('adds a share of Q for each enemy it killed on the way', () => {
    // 44 + 0.44 x 116 = 95.04.
    expect(jhin().line('Q')).toBeCloseTo(95.04, 2)
    expect(jhin().play(step('Q', 0, { qKills: 2 })).total).toBeCloseTo(161.568, 2)
    // Level 1 with 100 AP: 44 + 0.44 x 104 + 60.
    expect(jhin(1, { abilityPower: 100 }).line('Q')).toBeCloseTo(149.76, 2)
  })

  it('reads attack damage in W and in the traps, two seconds apart', () => {
    // 70 + 0.5 x 116, and 20 + 1.2 x 116 = 159.2 for each trap.
    expect(jhin().line('W')).toBeCloseTo(128, 2)
    expect(jhin().line('E')).toBeCloseTo(159.2, 2)
    expect(jhin().play(step('E'), step('E'))).toMatchObject({ total: null, reason: 'timing' })
    expect(jhin().play(step('E'), step('E', 2)).total).toBeCloseTo(318.4, 2)
    expect(jhin().play(step('E'), step('E', 2), step('E', 2))).toMatchObject({ total: null, reason: 'timing' })
  })

  it('grows R with missing health and doubles the fourth shot', () => {
    // 64 + 0.25 x 116 = 93.
    expect(jhin().line('R')).toBeCloseTo(93, 2)
    expect(jhin().play(step('R', 0, { rShot: 4 })).total).toBeCloseTo(186, 2)
    // The second shot adds 3 x 93 / 3000 of itself.
    expect(jhin().play(step('R'), step('R', 1)).total).toBeCloseTo(194.649, 2)
    expect(jhin().play(step('R'), step('R'))).toMatchObject({ total: null, reason: 'timing' })
    expect(jhin(11, { critDamage: 0.3 }).play(step('R', 0, { rShot: 4 }))).toMatchObject({ total: null, reason: 'effect' })
  })
})
