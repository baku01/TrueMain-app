import type { ActionKey, CombatStats, DamageData, DamageScenario } from '~/utils/damage'
import { calculateDamage } from '~/utils/damage'

// Minimal independent game-file fragments. No network, no expected totals from the engine.
export const num = (mNumber: number) => ({ __type: 'NumberCalculationPart', mNumber })
export const named = (mDataValue: string) => ({ __type: 'NamedDataValueCalculationPart', mDataValue })
export const stat = (mCoefficient: number, mStat = 0, mStatFormula = 0) =>
  ({ __type: 'StatByCoefficientCalculationPart', mCoefficient, mStat, mStatFormula })
export const calc = (...mFormulaParts: unknown[]) => ({ __type: 'GameCalculation', mFormulaParts })
export const modified = (mModifiedGameCalculation: string, mMultiplier: unknown) =>
  ({ __type: 'GameCalculationModified', mModifiedGameCalculation, mMultiplier })
const parts = (...mSubparts: unknown[]) => ({ __type: 'SumOfSubPartsCalculationPart', mSubparts })
const product = (mPart1: unknown, mPart2: unknown) => ({ __type: 'ProductOfSubPartsCalculationPart', mPart1, mPart2 })
/** 1 + ratio x critical chance x (critical damage - 1), the multiplier of several files. */
export const critBonus = (ratio: number) => parts(num(1), product(stat(ratio, 8), parts(stat(1, 9), num(-1))))
/** A Pick a Card calculation. Critical chance scales the whole hit. */
export const card = (name: string, ap: number) => {
  const terms = [named(`${name}Base`), stat(1, 2), stat(ap)]
  return calc(...terms, {
    __type: 'StatBySubPartCalculationPart', mStat: 8, mSubpart: product(named(`${name}CritMultiplier`), parts(...terms)),
  })
}
export const linear = (base: number, ap: number, ad = 0, bonus = 0) =>
  calc(num(base), stat(ap), stat(ad, 2), stat(bonus, 2, 2))

export function spell(mScriptName: string, mSpellCalculations: Record<string, unknown>, values: Record<string, number | number[]> = {}) {
  return {
    mScriptName,
    mSpell: {
      mSpellCalculations,
      DataValues: Object.entries(values).map(([name, data]) => ({
        name, values: [0, ...(typeof data === 'number' ? [data] : data)],
      })),
    },
  }
}

/** One champion file whose record follows the mutable stats, under the 16.24 field names. */
export function champion(stats: Record<string, number>, spells: unknown[] = [], extra: Record<string, unknown> = {}) {
  const at = (name: string) => ({ get baseValue() { return stats[name] } })
  const root = {
    baseHPModifiable: at('hp'), hpPerLevelModifiable: at('hpperlevel'),
    baseArmorModifiable: at('armor'), armorPerLevelModifiable: at('armorperlevel'),
    baseMR: at('spellblock'), mrPerLevel: at('spellblockperlevel'),
    baseDamageModifiable: at('attackdamage'), damagePerLevelModifiable: at('attackdamageperlevel'),
    attackSpeedModifiable: at('attackspeed'),
    // Jhin's record leaves this field out: delete the stat to do the same.
    get attackSpeedPerLevelModifiable() {
      return stats.attackspeedperlevel == null ? undefined : at('attackspeedperlevel')
    },
    attackSpeedRatioModifiable: at('attackspeedratio'), baseMoveSpeedModifiable: at('movespeed'),
    critDamageMultiplier: stats.critdamage,
    primaryAbilityResource: { 'arType': 0, '{726ee5cd}': at('mp'), '{6216bf7b}': at('mpperlevel') },
  }
  const bin: Record<string, unknown> = Object.fromEntries(spells.map((value, i) => [i, value]))
  // Copying `root` would freeze the field that can disappear.
  bin['Characters/Test/CharacterRecords/Root'] = Object.assign(root, extra)
  // Data Dragon really lists zero AD growth. The engine must not read it.
  return { stats: { attackdamageperlevel: 0 }, bin }
}

export function setup(championId: number, spells: unknown[] = [], bonus: Partial<CombatStats> = { abilityPower: 100 }) {
  const stats = {
    hp: 1000, hpperlevel: 0, armor: 0, armorperlevel: 0, spellblock: 0, spellblockperlevel: 0,
    attackdamage: 100, attackdamageperlevel: 0, attackspeed: 1, attackspeedperlevel: 0,
    attackspeedratio: 1, crit: 0, critperlevel: 0, critdamage: 2,
  }
  const patch = '16.24.1'
  const data: DamageData = {
    patch,
    champions: { [championId]: champion(stats, spells) },
    resolveBuild: ({ side }) => side === 'attacker' ? { bonus } : {},
  }
  const scenario: DamageScenario = {
    patch, crit: 'never', duration: 6,
    attacker: {
      championId, level: 11, ranks: { Q: 1, W: 1, E: 1, R: 1 }, items: [], runes: [], spells: [],
    },
    targets: [{ kind: 'dummy', health: 3000, armor: 0, magicResist: 0 }],
    combo: [{ key: 'AA' }],
  }
  function run(...keys: ActionKey[]) {
    const combo = keys.length ? keys.map(key => ({ key })) : scenario.combo
    const result = calculateDamage({ ...scenario, combo }, data).targets[0]!
    return { ...result, line: (key: ActionKey) => result.lines.find(row => row.key === key)! }
  }
  return { scenario, stats, data, run }
}
