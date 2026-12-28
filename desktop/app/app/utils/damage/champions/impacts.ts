import type { Cast, Rule } from './rule'
import { getActiveLocale } from '#common/utils/i18n'
import { lethalTempo } from '../build/rune-keystones'
import { after } from '../clock'
import { refuse } from '../errors'
import { hit } from './rule'

/** All destructive effects and damage use the patch data. Only notes depend on locale. */
export function premise(c: Pick<Cast, 'note'>, en: string, pt: string) {
  c.note(getActiveLocale().startsWith('pt') ? pt : en)
}

/** Attack speed of the champion's own effect, read by the engine between attacks. */
export function frenzy(c: Cast, fraction: number, seconds: number) {
  c.counters.kitSpeed = fraction
  c.counters.kitSpeedUntil = after(c.time, seconds)
}

/** The bolt of Lethal Tempo reads the attack speed taken before the cast, which here is not the real one. */
export function staleSpeed(c: Cast) {
  const tempo = c.build.runes.find(({ id }) => id === 8008)
  if (tempo && (c.counters.tempo ?? tempo.stacks ?? 0) >= lethalTempo.maxStacks) refuse('timing')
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
