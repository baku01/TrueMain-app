import { getActiveLocale, tr } from '#common/utils/i18n'
import { damageReason } from '~/utils/damage'
import { unwatched } from '~/utils/damage/wiki'
import { declareText } from './declare'
import type { Catalogue } from './scenario'

const lists = {
  changedItem: 'items', changedRune: 'runes', changedSpell: 'spells',
  wikiItem: 'items', wikiRune: 'runes', wikiSpell: 'spells', wikiChampion: 'champions',
} as const

/** `damageReason`, naming what a `changedX:id` or `wikiX:id` code points at, and the screen's own codes. */
export function reasonText(code: string, catalogue: Catalogue) {
  if (code === 'masterwork') return tr('dc.masterwork')
  const asked = declareText(code)
  if (asked) return asked
  const [kind = '', id] = code.split(':')
  if (!id || !Object.hasOwn(lists, kind)) return damageReason(code, getActiveLocale())
  const list = lists[kind as keyof typeof lists]
  const name = list === 'champions'
    ? catalogue.champions.find(champion => champion.championId === Number(id))?.name
    : catalogue[list][Number(id)]?.name
  if (!kind.startsWith('wiki')) return tr('dc.' + kind, { name: name || '#' + id })
  return name ? tr('dc.wikiValue', { name, patch: unwatched.patch }) : damageReason(code, getActiveLocale())
}
