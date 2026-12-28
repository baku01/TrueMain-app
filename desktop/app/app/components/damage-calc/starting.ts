import type { DamageAttacker, DamageData, InitialEffect } from '~/utils/damage/types'
import { initialOptions } from '~/utils/damage'
import { baseStats } from '~/utils/damage/stats'
import { baseMana } from '~/utils/damage/mana'
import type { Board } from './scenario'

export type StartingOption = ReturnType<typeof initialOptions>[number]
export type Owner = StartingOption['owner']

// Query the selected build once for all its editors. Zero is a known contribution.
export function hasBuildSpeed(attacker: DamageAttacker, data?: DamageData) {
  const { championId, level } = attacker
  if (championId !== 40 && championId !== 86) return false
  const numbers = data?.champions[championId]
  if (!numbers || !data?.resolveBuild) return false
  try {
    const base = baseStats(numbers, level)
    const conditions = { ...attacker.conditions }
    if (attacker.items.some(item => item.id === 3004) && conditions.baseMana == null)
      conditions.baseMana = baseMana(numbers, level)
    const effects = data.resolveBuild({
      side: 'attacker', championId, level, base, patch: data.patch, build: { ...attacker, conditions },
    })
    if (effects.reason) return false
    if (championId === 86) return Number.isFinite(effects.itemAttackSpeed)
    return Number.isFinite(effects.moveSpeedFlat) && Number.isFinite(effects.moveSpeedPercent)
  }
  catch {
    return false
  }
}

// Existing v1 scenarios can specify a global default instead of a preset.
const oldDefaults: Record<string, string> = {
  feastStacks: 'feastStacks', nasusStacks: 'nasusStacks', vayne: 'silverStacks', fuse: 'shortFuse',
  deck: 'deckStacks', splinters: 'splinters', souls: 'souls',
}
export function legacyKey(key: string) {
  return oldDefaults[key]
}

export function hasLegacyDefault(attacker: DamageAttacker, option: StartingOption) {
  const key = legacyKey(option.key)
  return !!key && attacker.conditions?.[key] !== undefined
}

export function startingOptions(attacker: DamageAttacker, owner: Owner) {
  return initialOptions(attacker.championId).filter(option => option.owner === owner)
}

export function optionName(option: StartingOption, locale: string) {
  return locale.startsWith('pt') ? option.pt : option.en
}

// These counters distinguish a declared zero from unknown stacks in older saves.
export function explicitZero(key: string) {
  return key === 'nasusStacks' || key === 'feastStacks'
}

export function updateEffect(
  list: InitialEffect[] | undefined, option: StartingOption, stacks: number, remaining?: number,
) {
  const next = (list ?? []).filter(effect => effect.key !== option.key)
  if (stacks || explicitZero(option.key)) {
    const effect: InitialEffect = { key: option.key, stacks }
    if (option.seconds !== undefined) effect.remaining = remaining ?? 0
    next.push(effect)
  }
  return next.length ? next : undefined
}

function invalidEffects(attacker: DamageAttacker, owner: Owner, list: unknown) {
  if (list === undefined) return
  const options = startingOptions(attacker, owner)
  if (!Array.isArray(list) || list.length > options.length) return 'invalidEffect'
  const seen = new Set<string>()
  for (const effect of list) {
    if (!effect || typeof effect !== 'object' || Array.isArray(effect)
      || Object.keys(effect).some(k => !['key', 'stacks', 'remaining'].includes(k))) return 'invalidEffect'
    const { key, stacks, remaining } = effect
    const option = options.find(o => o.key === key)
    if (!option || seen.has(key) || hasLegacyDefault(attacker, option)) return 'invalidEffect'
    seen.add(key)
    const { max, seconds } = option
    if (!Number.isInteger(stacks) || stacks < (seconds === undefined ? 0 : 1) || stacks > max) return 'invalidStacks'
    if (seconds === undefined) {
      if (remaining !== undefined) return 'invalidTime'
    }
    else if (!Number.isFinite(remaining) || remaining <= 0 || remaining > seconds) {
      return 'invalidTime'
    }
  }
}

export function startingError({ a, b, targets }: Board) {
  for (const trial of [a, b]) {
    const mana = trial?.attacker.mana
    if (mana !== undefined && (!Number.isFinite(mana) || mana < 0)) return 'invalidMana'
  }
  const own = invalidEffects(a.attacker, 'attacker', a.attacker.initial)
    ?? (b && invalidEffects(b.attacker, 'attacker', b.attacker.initial))
  if (own) return own
  for (const target of targets) {
    if (!b && target.marksB !== undefined) return 'invalidEffect'
    const marks = invalidEffects(a.attacker, 'target', target.marks)
      ?? (b && invalidEffects(b.attacker, 'target', target.marksB))
    if (marks) return marks
  }
}
