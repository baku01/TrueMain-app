import type { ChampionNumbers, CombatStats } from './types'
import { resolveCalculation } from '../ability-data'
import { growth } from './champion-stats'
import { numeric, refuse } from './errors'

type Node = Record<string, unknown>
const node = (x: unknown): Node => x && typeof x === 'object' && !Array.isArray(x) ? x as Node : refuse('formula')
const array = (x: unknown): unknown[] => Array.isArray(x) ? x : refuse('formula')
const key = (x: unknown) => typeof x === 'string' && x.length ? x : refuse('formula')

const scripts = new WeakMap<object, Map<string, Node | null>>()

function spellIndex(bin: ChampionNumbers['bin']) {
  if (!bin) refuse('data')
  let index = scripts.get(bin)
  if (!index) {
    index = new Map()
    for (const value of Object.values(bin)) {
      if (!value || typeof value !== 'object' || !('mScriptName' in value) || !('mSpell' in value)) continue
      if (typeof value.mScriptName !== 'string' || !value.mSpell) continue
      const id = value.mScriptName.toLowerCase()
      index.set(id, index.has(id) ? null : node(value.mSpell))
    }
    scripts.set(bin, index)
  }
  return index
}

export function hasSpell(numbers: ChampionNumbers, name: string) {
  return !!numbers.bin && spellIndex(numbers.bin).has(name.toLowerCase())
}

function spellOf(bin: ChampionNumbers['bin'], name: string): Node {
  const match = spellIndex(bin).get(name.toLowerCase())
  if (match === null) refuse('ambiguous')
  return match ?? refuse('data')
}

function valuesOf(spell: Node, rank: number) {
  const values = new Map<string, number[]>()
  const seen = new Set<string>()
  const ambiguous = new Set<string>()
  function register(name: string, data: unknown) {
    const id = name.toLowerCase()
    if (seen.has(id)) ambiguous.add(id)
    seen.add(id)
    if (Array.isArray(data) && Number.isFinite(data[rank])) values.set(id, data)
  }
  for (const entry of [...array(spell.DataValues ?? []), ...array(spell.mDataValues ?? [])]) {
    const row = node(entry)
    register(key(row.name ?? row.mName), row.values ?? row.mValues)
  }
  for (const [i, entry] of array(spell.mEffectAmount ?? []).entries()) {
    if (!entry) continue
    register(`Effect${i + 1}Amount`, node(entry).value)
  }
  function unique(name: string) {
    const id = name.toLowerCase()
    if (ambiguous.has(id)) refuse('ambiguous')
    return id
  }
  return { values, unique }
}

export interface FormulaInput {
  numbers: ChampionNumbers
  level: number
  bonusMana?: () => number
  maxMana?: () => number
  /** Units per second after the caps. Only a passive applied with the build knows it. */
  bonusMoveSpeed?: () => number
  stats: CombatStats
  base: CombatStats
}

/**
 * For values read outside the file's own calculations. The rule that joins them
 * lives in our code, so it only holds while every calculation of the spell does.
 */
function looseSpell({ bin, changes }: ChampionNumbers, script: string) {
  if (changes?.some(id => id.startsWith(`${script.toLowerCase()}/`))) refuse('changed')
  return spellOf(bin, script)
}

/** The spell's own fields, such as its cooldown and cost. */
export function spellRecord(numbers: ChampionNumbers, script: string): Readonly<Node> {
  return looseSpell(numbers, script)
}

export function spellField(numbers: ChampionNumbers, script: string, name: 'cooldownTime', rank: number) {
  return numeric(array(looseSpell(numbers, script)[name])[rank])
}

export function optionalValue(numbers: ChampionNumbers, script: string, name: string, rank: number) {
  const { values, unique } = valuesOf(looseSpell(numbers, script), rank)
  return values.get(unique(name))?.[rank]
}

export function valueAt(numbers: ChampionNumbers, script: string, name: string, rank: number) {
  const { values, unique } = valuesOf(looseSpell(numbers, script), rank)
  return numeric(values.get(unique(name))?.[rank])
}

function statOf(input: FormulaInput, id: number, formula: number) {
  if (id === 7 && formula === 2 && input.bonusMoveSpeed) return numeric(input.bonusMoveSpeed())
  const fields: Record<number, keyof CombatStats> = {
    0: 'abilityPower', 1: 'armor', 2: 'attackDamage', 6: 'magicResist', 8: 'critChance', 9: 'critDamage',
    12: 'health',
  }
  const field = fields[id]
  if (!field || ![0, 1, 2].includes(formula)) refuse('formula')
  const total = numeric(input.stats[field])
  const base = numeric(input.base[field])
  return formula === 2 ? total - base : formula === 1 ? base : total
}

const interpolation = new Set([
  '__type', 'mStartValue', 'mEndValue', 'mScaleByStatProgressionMultiplier', 'mUseChangeFormulaInsteadOfRange',
])

/** Keep the real intermediate levels. Tooltip ranges discard the internal breakpoints. */
export function levelValue(part: Node, level: number) {
  if (part.__type === 'ByCharLevelFormulaCalculationPart') {
    return numeric(array(part.values ?? part.mValues)[level])
  }
  if (part.__type === 'ByCharLevelInterpolationCalculationPart') {
    // An unknown flag may bend the curve, as the progression one does.
    if (part.mUseChangeFormulaInsteadOfRange || Object.keys(part).some(name => part[name] !== false && !interpolation.has(name)))
      refuse('formula')
    const start = numeric(part.mStartValue)
    // The curve of the champion's own stats, which also gives 17 at level 18.
    const progress = part.mScaleByStatProgressionMultiplier ? growth(level) : level - 1
    return start + (numeric(part.mEndValue) - start) * progress / 17
  }
  if (part.__type !== 'ByCharLevelBreakpointsCalculationPart') refuse('formula')
  // MordekaiserQ.QDamage omits the zero starting value before its first increase at level 10.
  let value = Object.hasOwn(part, 'mLevel1Value') ? numeric(part.mLevel1Value) : 0
  let increment = numeric(part.mInitialBonusPerLevel ?? 0)
  const points = array(part.mBreakpoints ?? []).map(node)
  for (let i = 2; i <= level; i++) {
    const point = points.find(entry => entry.mLevel === i)
    if (point) {
      value += numeric(point.mAdditionalBonusAtThisLevel ?? 0)
      increment = numeric(point.mBonusPerLevelAtAndAfter ?? (point.mAdditionalBonusAtThisLevel == null ? 0 : increment))
    }
    value += increment
  }
  return value
}

/** Use the tooltip resolver for verified linear terms. Never inherit its approximate
 * clamp, multiplier, rank fallback or cross-spell lookup for combat. */
export function calculateSpell(input: FormulaInput, script: string, name: string, rank: number, stacks?: number): number {
  if (!Number.isInteger(rank) || rank < 1 || rank > 6) refuse('rank')
  const spell = spellOf(input.numbers.bin, script)
  const { values, unique } = valuesOf(spell, rank)
  const calculations = node(spell.mSpellCalculations)
  const { reviewed } = input.numbers
  function calculation(id: string) {
    const matches = Object.keys(calculations).filter(k => k.toLowerCase() === id.toLowerCase())
    if (matches.length > 1) refuse('ambiguous')
    const found = matches[0] ?? refuse('formula')
    if (reviewed && !reviewed.has(`${script}/${found}`.toLowerCase())) refuse('changed')
    return calculations[found]
  }
  function evaluate(value: unknown, depth: number): number {
    if (depth > 12) refuse('formula')
    const part = node(value)
    const next = (sub: unknown) => evaluate(sub, depth + 1)
    const sum = (sub: unknown) => {
      const terms = array(sub)
      if (!terms.length) refuse('formula')
      return terms.reduce<number>((total, term) => total + next(term), 0)
    }
    switch (part.__type) {
      case 'GameCalculation':
        return sum(part.mFormulaParts) * (part.mMultiplier == null ? 1 : next(part.mMultiplier))
      case 'GameCalculationModified':
        return next(calculation(key(part.mModifiedGameCalculation))) * next(part.mMultiplier)
      case 'NumberCalculationPart':
        return numeric(part.mNumber)
      case 'ProductOfSubPartsCalculationPart':
        return next(part.mPart1) * next(part.mPart2)
      case 'SumOfSubPartsCalculationPart':
        return sum(part.mSubparts)
      case 'ByCharLevelFormulaCalculationPart':
      case 'ByCharLevelBreakpointsCalculationPart':
      case 'ByCharLevelInterpolationCalculationPart':
        return levelValue(part, input.level)
      case 'AbilityResourceByCoefficientCalculationPart':
        if ((part.mStatFormula ?? 0) === 0 && input.maxMana) return numeric(part.mCoefficient) * input.maxMana()
        if (part.mStatFormula !== 2 || !input.bonusMana) refuse('stats')
        return numeric(part.mCoefficient) * input.bonusMana()
      case 'BuffCounterByNamedDataValueCalculationPart':
        return numeric(stacks, 'stacks') * numeric(values.get(unique(key(part.mDataValue)))?.[rank])
      case 'BuffCounterByCoefficientCalculationPart':
        return numeric(stacks, 'stacks') * numeric(part.mCoefficient)
      case 'StatBySubPartCalculationPart':
        return next(part.mSubpart) * statOf(input, numeric(part.mStat ?? 0), numeric(part.mStatFormula ?? 0))
      case 'StatByCoefficientCalculationPart':
      case 'StatByNamedDataValueCalculationPart':
      case 'NamedDataValueCalculationPart':
      case 'EffectValueCalculationPart': {
        if (part.__type === 'StatByCoefficientCalculationPart') numeric(part.mCoefficient)
        else if (part.__type === 'EffectValueCalculationPart') unique(`Effect${numeric(part.mEffectIndex)}Amount`)
        else unique(key(part.mDataValue))
        const figure = resolveCalculation({ mFormulaParts: [part] }, values, {}, rank)
        if (!figure || figure.byLevel) refuse('formula')
        let amount = numeric(figure.base[rank - 1])
        for (const term of figure.scalings) {
          amount += numeric(term.coefficient[rank - 1]) * statOf(input, term.stat, term.formula)
        }
        return amount
      }
      default: return refuse('formula')
    }
  }
  return numeric(evaluate(calculation(name), 0))
}
