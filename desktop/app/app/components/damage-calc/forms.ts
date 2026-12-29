import { tr } from '#common/utils/i18n'
import type { ChampionStaticData } from '#shared/types/static-data'
import type { ComboStep, DamageAttacker } from '~/utils/damage/types'

export const formNames: Partial<Record<number, readonly [string, string]>> = {
  60: ['human', 'spider'],
  76: ['human', 'cougar'],
  126: ['cannon', 'hammer'],
  150: ['mini', 'mega'],
}

export function startingForm(attacker?: DamageAttacker) {
  if (!attacker) return
  const form = attacker.conditions?.form
  return typeof form === 'string' && formNames[attacker.championId]?.includes(form) ? form : undefined
}

export function switchesOnR(id: number) {
  return !!formNames[id] && id !== 150
}

export function canTransform(key: string) {
  return key === 'Q' || key === 'W' || key === 'R'
}

/** Form of each button followed by the form ready for the next button. */
export function comboForms(combo: ComboStep[], attacker?: DamageAttacker) {
  if (!attacker) return []
  const names = formNames[attacker.championId]
  if (!names) return []
  let current = startingForm(attacker)
  const forms = combo.map(({ key, conditions }) => {
    const stated = conditions?.form
    if (!current && typeof stated === 'string' && names.includes(stated)) current = stated
    if (current === 'mini' && stated === 'mega' && canTransform(key)) current = 'mega'
    const button = current
    if (current && key === 'R' && switchesOnR(attacker.championId))
      current = current === names[0] ? names[1] : names[0]
    return button
  })
  return [...forms, current]
}

/** Data Dragon lists both names but supplies the icon of the first form only. */
export function formAbility(
  key: string, statics?: ChampionStaticData | null, attacker?: DamageAttacker, form = startingForm(attacker),
) {
  const spell = statics?.championSpells[key]
  if (!attacker || !form || key === 'P') return spell
  const names = formNames[attacker.championId]
  if (!names) return spell
  const label = tr('dc.option.' + form)
  if (key === 'R' && switchesOnR(attacker.championId)) {
    const next = names[0] === form ? names[1] : names[0]
    return { name: label + ' → ' + tr('dc.option.' + next), iconUrl: '' }
  }
  const second = form === 'cannon' || form === 'cougar' || form === 'spider' || form === 'mega'
  const versions = spell?.name.split('/').map(name => name.trim())
  const name = versions?.length === 2 ? versions[second ? 1 : 0] : spell?.name
  return { name: label + ' · ' + (name || key), iconUrl: second && key !== 'R' ? '' : spell?.iconUrl ?? '' }
}
