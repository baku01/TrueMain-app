import { getActiveLocale, tr } from '#common/utils/i18n'
import type { ChampionStaticData } from '#shared/types/static-data'
import type { ActionKey, ComboStep, DamageAttacker, DamageLine, DamageSplit, DamageType, FightResult, RotationResult, TargetResult } from '~/utils/damage/types'
import { comboForms, formAbility } from './forms'
import { reasonText } from './reasons'
import type { Catalogue } from './scenario'

export const typeColors: Record<DamageType, string> = {
  physical: 'var(--color-stat-ad)', magic: 'var(--color-stat-ap)', true: 'var(--color-stat-true)',
}
const damageTypes = Object.keys(typeColors) as DamageType[]

function number(value: number | null | undefined, digits: number, signDisplay: 'auto' | 'exceptZero' = 'auto') {
  if (value == null || !Number.isFinite(value)) return '—'
  return new Intl.NumberFormat(getActiveLocale(), { maximumFractionDigits: digits, signDisplay }).format(value)
}

// Damage, mana and health are whole numbers. Percentages and DPS keep one decimal.
export const whole = (value?: number | null) => number(value, 0)
export const tenth = (value?: number | null) => number(value, 1)
export const seconds = (value?: number | null) => number(value, 2)
export const signed = (value: number | null | undefined, digits: number) => number(value, digits, 'exceptZero')
export const percent = (fraction?: number | null) =>
  fraction == null || !Number.isFinite(fraction) ? '—' : number(fraction * 100, 1) + '%'

/** Only the types that deal something: a column of zeros says nothing. */
export function typeParts(split: DamageSplit | null) {
  return split ? damageTypes.filter(type => Math.round(split[type]) > 0).map(type => ({ type, value: split[type] })) : []
}

/** What a line cannot say, or says only partly. Empty when its number stands on its own. */
export function explanation(line: DamageLine, catalogue: Catalogue) {
  if (line.reason) {
    const text = reasonText(line.reason, catalogue)
    return line.state === 'unsupported' ? tr('dc.unsupported') + ' · ' + text : text
  }
  if (line.coverage === 'impact') return tr('dc.impactOnly')
  return line.state === 'estimated' ? '' : tr('dc.' + line.state)
}

/** A total cut at the kill says so beside the number, not only among the assumptions. */
export function killText(line: DamageLine, catalogue: Catalogue) {
  const code = line.assumptions.find(item => item.startsWith('killStep:'))
  return code ? reasonText(code, catalogue) : ''
}

/** Health lost, only where it is not simply the damage. */
export function lostText(line: DamageLine) {
  if (line.total == null || line.healthLost == null || Math.round(line.total) === Math.round(line.healthLost)) return ''
  return tr('dc.healthLost', { value: whole(line.healthLost) })
}

const allLines = (result: TargetResult) => [...result.lines, result.combo, result.fight]

/** The one reason every line was refused for, when there is one. */
export function commonReason(result: TargetResult, catalogue: Catalogue) {
  const code = result.combo.reason
  return code && allLines(result).every(line => line.reason === code && line.state === 'unsupported')
    ? reasonText(code, catalogue)
    : ''
}

export function resultState(result: TargetResult) {
  const rows = allLines(result).filter(row => row.state !== 'unlearned')
  const supported = rows.filter(row => row.state !== 'unsupported')
  if (!supported.length) return 'unsupported'
  return supported.length === rows.length && rows.every(row => row.coverage !== 'impact') ? 'estimated' : 'partial'
}

/** Champion targets carry no health of their own: the combo's percentage gives it back. */
export function maxHealth({ target, combo }: TargetResult) {
  return target.health ?? (combo.healthLost && combo.healthLostPercent ? combo.healthLost / combo.healthLostPercent : null)
}

export function timeToKillText(fight: FightResult, catalogue: Catalogue) {
  if (fight.timeToKill != null) return seconds(fight.timeToKill) + ' s'
  if (fight.reason === 'horizon') return tr('dc.survives', { seconds: seconds(fight.duration) })
  return explanation(fight, catalogue) || tr('dc.noTime')
}

export interface ActionSource {
  catalogue: Catalogue
  attacker?: DamageAttacker
  statics?: ChampionStaticData | null
  /** Summoner spell ids, D then F. */
  spells?: number[]
}

/** The name and picture a player knows an action by. */
export function action(key: ActionKey, { catalogue, statics, spells, attacker }: ActionSource, itemId?: number, form?: string) {
  if (key === 'item') {
    const item = itemId ? catalogue.items[itemId] : undefined
    return { short: '', name: item?.name || '#' + itemId, iconUrl: item?.iconUrl ?? '', attack: false }
  }
  if (key === 'AA') return { short: '', name: tr('dc.AA'), iconUrl: '', attack: true }
  if (key === 'D' || key === 'F') {
    const spell = catalogue.spells[spells?.[key === 'D' ? 0 : 1] ?? 0]
    return { short: key, name: spell?.name || key, iconUrl: spell?.iconUrl ?? '', attack: false }
  }
  const ability = formAbility(key, statics, attacker, form)
  return { short: key, name: ability?.name || (key === 'P' ? tr('dc.passive') : key), iconUrl: ability?.iconUrl ?? '', attack: false }
}

export function comboActions(combo: ComboStep[], source: ActionSource) {
  const forms = comboForms(combo, source.attacker)
  return combo.map((step, i) => ({ ...action(step.key, source, step.itemId, forms[i]), form: forms[i] }))
}

// Actives the engine does not read that still raise damage, item.json 16.24.1:
// Corrupting Potion, Elixir of Sorcery, Elixir of Wrath and Actualizer.
const unreadBoosts = new Set([2033, 2139, 2140, 2522])

/**
 * Buttons that could add damage and are in neither list of the order, whether the
 * engine cannot play them or the player took them out.
 */
export function leftOut({ rows, plan }: RotationResult, spells: number[] = []) {
  const used = [...plan.opening ?? [], ...plan.priority]
  return rows.filter((row) => {
    if (used.some(other => other.key === row.key && other.itemId === row.itemId)) return false
    // Of the summoner spells only Ignite (14) damages a champion.
    if (row.key === 'D' || row.key === 'F') return spells[row.key === 'D' ? 0 : 1] === 14
    // Of the unread actives only those that raise damage are missed. One marked inactive is not.
    if (row.key === 'item') return !row.reason || row.reason === 'activeMix' || row.reason === 'activeStart'
      || (row.reason === 'effect' && unreadBoosts.has(row.itemId!))
    return row.reason !== 'idle' && row.reason !== 'unlearned'
  })
}

/** Read beside the damage per second: what it does not include. Empty when nothing is missing. */
export function leftOutText(rotation: RotationResult, source: ActionSource) {
  if (rotation.state === 'unsupported') return ''
  const names = leftOut(rotation, source.spells).map((row) => {
    const { short, name } = action(row.key, source, row.itemId)
    return 'QWER'.includes(row.key) && name !== short ? short + ' (' + name + ')' : name
  })
  if (names.length) return tr('dc.without', { buttons: names.join(', ') })
  return rotation.assumptions.includes('rotationPartial') ? tr('dc.usesLeftOut') : ''
}
