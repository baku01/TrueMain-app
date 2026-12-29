import type { BuildContext, DamageRune } from '../types'
import { getActiveLocale } from '#common/utils/i18n'
import { refuse } from '../errors'

export function missingRune(en: string, pt: string): never {
  refuse(getActiveLocale().startsWith('pt') ? pt : en)
}

export function ranged(conditions: { melee?: unknown }) {
  if (typeof conditions.melee !== 'boolean') refuse('form')
  return !conditions.melee
}

export function graspHealth(melee: unknown) {
  if (typeof melee !== 'boolean') refuse('form')
  return melee ? 5 : 2
}

export function stacks(value: number | undefined, max = Number.MAX_SAFE_INTEGER) {
  if (value == null || !Number.isSafeInteger(value) || value < 0 || value > max) refuse('stacks')
  return value
}

export function enabled(value: boolean | undefined) {
  if (typeof value !== 'boolean') refuse('passive')
  return value
}

export const findRune = (owner: BuildContext, id: number): DamageRune | undefined => owner.build.runes.find(rune => rune.id === id)

/** Item, rune and summoner damage: proc damage, which grants and counts as no attack or ability. */
export const procSource = (source: string) => /^\d+$/.test(source) || source === 'D' || source === 'F'
