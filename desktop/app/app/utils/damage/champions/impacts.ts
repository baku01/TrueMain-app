import type { Cast, Rule } from './rule'
import { getActiveLocale } from '#common/utils/i18n'
import { refuse } from '../errors'
import { hit } from './rule'

/** All destructive effects and damage use the patch data. Only notes depend on locale. */
export function premise(c: Cast, en: string, pt: string) {
  c.note(getActiveLocale().startsWith('pt') ? pt : en)
}

export const physical = (script: string, name = 'TotalDamage'): Rule => c => [hit('physical', c.spell(script, name))]

export function isolated(rule: Rule, reason = 'timing'): Rule {
  return (c) => {
    if (!c.isolated) refuse(reason)
    return rule(c)
  }
}

export function noCrit(c: Cast) {
  if (c.crit === 'always' || (c.crit === 'average' && c.stats.critChance > 0)) refuse('effect')
}

/** These tooltip calculations explicitly multiply chance by the bonus crit multiplier. */
export function critScale(c: Cast, coefficient: number) {
  return 1 + coefficient * c.stats.critChance * (c.stats.critDamage - 1)
}
