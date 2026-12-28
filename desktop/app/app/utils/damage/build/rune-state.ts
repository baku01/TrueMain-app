import { getActiveLocale } from '#common/utils/i18n'
import { refuse } from '../errors'

export function missingRune(en: string, pt: string): never {
  refuse(getActiveLocale().startsWith('pt') ? pt : en)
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
