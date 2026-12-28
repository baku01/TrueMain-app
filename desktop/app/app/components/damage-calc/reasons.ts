import { getActiveLocale, tr } from '#common/utils/i18n'
import { damageReason } from '~/utils/damage'
import { unwatched } from '~/utils/damage/wiki'
import type { Catalogue } from './scenario'

const lists = {
  changedItem: 'items', changedRune: 'runes', changedSpell: 'spells',
  wikiItem: 'items', wikiRune: 'runes', wikiSpell: 'spells', wikiChampion: 'champions',
} as const

/** `damageReason`, naming what a `changedX:id` or `wikiX:id` code points at. */
export function reasonText(code: string, catalogue: Catalogue) {
  const [kind = '', id] = code.split(':')
  if (!id || !Object.hasOwn(lists, kind)) return damageReason(code, getActiveLocale())
  const list = lists[kind as keyof typeof lists]
  const name = list === 'champions'
    ? catalogue.champions.find(champion => champion.championId === Number(id))?.name
    : catalogue[list][Number(id)]?.name
  if (!kind.startsWith('wiki')) return tr('dc.' + kind, { name: name || '#' + id })
  return name ? tr('dc.wikiValue', { name, patch: unwatched.patch }) : damageReason(code, getActiveLocale())
}
