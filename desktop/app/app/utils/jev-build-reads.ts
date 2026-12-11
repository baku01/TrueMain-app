import type { RuneTreeResponse, StaticItemData, StaticSummonerSpellData } from '#shared/types/static-data'
import type { JevAnswer } from '~/utils/jev'
import type { JevSlot, Names } from '~/utils/jev-build'
import type { Subclass } from '~/utils/jev-classes'
import type { ChampionText, FitRead, ItemRead, Request } from '~/utils/jev-read'
import { batches } from '~/utils/jev-batches'
import { itemEffect, plainAbility } from '~/utils/jev-build'
import { itemizationOf } from '~/utils/jev-classes'
import { hasKit, scoreOf } from '~/utils/jev-read'
import { itemFactsKey, itemFitKey, itemReadKey, keepItemFacts, keepItemFit, keepItemRead, keepLaneRead, knownItemFacts, knownItemFit, knownItemRead, knownLaneRead, laneReadKey } from '~/utils/jev-read-cache'
import { factSetsOf, itemFactsRequest, itemFitRequest, readFacts, readFit } from '~/utils/jev-read-items'
import { laneRequest } from '~/utils/jev-read-lane'

/**
 * What the Jev build asks Jev (`useJevBuild`, its second step): the candidate
 * items and the lane choices, only what this session has not read yet — an
 * item's facts once for every champion, its fit once for ours, the lane
 * choices again only when the board or the options moved — and what it keeps
 * of the answers (`utils/jev-read-cache`). The enemy kits are the enemies'
 * own read (`useJevEnemies`), shared with the pick.
 */

/** The game's texts in English (`useJevTexts`), and the player's own items where an English one is missing. */
export interface EnglishTexts {
  items: Record<number, StaticItemData>
  summoners: Record<number, StaticSummonerSpellData>
  tree: RuneTreeResponse | null
  local: Record<number, StaticItemData>
}

export interface BuildReadScope {
  /** The patch the reads are kept under, `live` when unknown. */
  version: string
  championId: number
  position: string
  opponentId: number | null
  ours: ChampionText
  opponent: ChampionText | null
  /** Our champion's subclass (`subclassOf`): what its lane choices are for, and how it itemizes. */
  subclass: Exclude<Subclass, 'Specialist'>
  /** The items Jev may be asked about (`candidateItems`). */
  candidates: number[]
  /** The first slots (`firstSlots`): the rune pages, spell pairs and starters the lane is asked about. */
  first: JevSlot[]
  names: Names
  en: EnglishTexts
}

export function buildReads(scope: BuildReadScope) {
  const { version, championId, position, opponentId, ours, opponent, subclass, candidates, names, en } = scope
  const sets = factSetsOf(position)
  const slotOf = (name: string) => scope.first.find(slot => slot.name === name)
  const enItem = (id: number) => en.items[id]?.name ?? names.item(id)
  const itemText = (id: number) => ({ id, name: enItem(id), text: itemEffect(en.items[id] ?? en.local[id], 520) })
  const perkText = (id: number) => `${en.tree?.perks[id]?.name ?? names.perk(id)}: ${plainAbility(en.tree?.perks[id]?.shortDesc ?? en.tree?.perks[id]?.longDesc, 220)}`
  // An item's facts are the item's whoever holds it, read once for every champion; its fit is our champion's.
  const unread = candidates.filter(id => !knownItemRead(itemReadKey(version, championId, position, id)))
  const factsWanted = unread.map(id => ({ ...itemText(id), sets: sets.filter(set => !knownItemFacts(itemFactsKey(version, id, set))) }))
  const unfit = unread.filter(id => knownItemFit(itemFitKey(version, championId, position, id)) === undefined)
  const lane = laneRequest({
    champion: ours,
    position,
    subclass,
    opponent,
    runePages: (slotOf('runes')?.options ?? []).map(option => ({
      key: option.key,
      text: option.page
        ? [option.page.primaryKeystoneId, option.page.primaryPerk1Id, option.page.primaryPerk2Id, option.page.primaryPerk3Id, option.page.secondaryPerk1Id, option.page.secondaryPerk2Id].map(perkText).join(' | ')
        : option.label,
    })),
    spells: (slotOf('spells')?.options ?? []).map(option => ({ key: option.key, text: (option.spellIds ?? []).map(id => `${en.summoners[id]?.name ?? names.spell(id)}: ${plainAbility(en.summoners[id]?.description, 200)}`).join(' | ') })),
    starters: (slotOf('starter')?.options ?? []).map(option => ({ key: option.key, text: option.itemIds.map(id => `${enItem(id)}: ${itemEffect(en.items[id] ?? en.local[id], 240)}`).join(' | ') })),
  })
  // The same lane choices, read with the same texts against the same opponent, are not asked again: "Ask again" on a board that did not move pays nothing.
  const laneKey = (model?: string) => laneReadKey(version, championId, position, opponentId, lane, model)
  const laneKnown = knownLaneRead(laneKey())
  const requests: Request[] = [
    ...batches(itemFactsRequest(factsWanted)),
    ...batches(itemFitRequest(ours, position, unfit.map(itemText), itemizationOf(subclass))),
    ...(laneKnown ? [] : batches(lane)),
  ]

  /** Keeps what came back under the version that answered it (`answeredBy`): none when several did. */
  function keep(answers: Record<string, JevAnswer>, model: string | null) {
    if (!model) return
    for (const wanted of factsWanted) {
      for (const set of wanted.sets) {
        const read = readFacts(wanted.id, answers, set)
        if (read) keepItemFacts(itemFactsKey(version, wanted.id, set, model), read)
      }
    }
    for (const id of unfit) {
      const fit = readFit(id, answers)
      if (fit !== null) keepItemFit(itemFitKey(version, championId, position, id, model), fit)
    }
    // Whole, and read against the opponent's own kit: one read by its classes alone is asked again once it comes in.
    if (!laneKnown && (!opponent || hasKit(opponent)) && Object.keys(lane.questions).every(name => name in answers)) {
      keepLaneRead(laneKey(model), Object.fromEntries(Object.keys(lane.questions).map(name => [name, answers[name]!])))
    }
  }

  /** Each candidate's read, from the session's or from `answers`; one not whole is left out. A read whole is kept when `model` answered it. */
  function itemReads(answers: Record<string, JevAnswer>, model: string | null): Map<number, ItemRead> {
    return new Map(candidates.flatMap((id) => {
      const known = knownItemRead(itemReadKey(version, championId, position, id))
      if (known) return [[id, known] as [number, ItemRead]]
      const facts = sets.map(set => knownItemFacts(itemFactsKey(version, id, set)) ?? readFacts(id, answers, set))
      const kit = knownItemFit(itemFitKey(version, championId, position, id)) ?? readFit(id, answers)
      if (kit === null || facts.some(read => !read)) return []
      const read = { ...Object.assign({}, ...facts) as Omit<ItemRead, 'kit'>, kit }
      if (model) keepItemRead(itemReadKey(version, championId, position, id, model), read)
      return [[id, read] as [number, ItemRead]]
    }))
  }

  return { requests, laneKnown, keep, itemReads }
}

/** How well each rune page, spell pair and starter suits our champion in the lane (`laneRequest`), by option key. */
export function laneFits(answers: Record<string, JevAnswer>): Record<string, FitRead> {
  const fits: Record<string, FitRead> = {}
  for (const [key, answer] of Object.entries(answers)) {
    if (!/^(?:r|s|st)_o\d+$/.test(key)) continue
    const read = scoreOf(answer)
    if (read) fits[key] = { fit: read.value, confidence: read.confidence }
  }
  return fits
}
