import type { JevAnswer } from '~/utils/jev'
import type { ChampionRead, ItemRead, Request } from '~/utils/jev-read'
import type { FactSet } from '~/utils/jev-read-items'
import { jevModel } from '~/utils/jev'

/** A short, stable hash (FNV-1a) of what a request sent: two boards that read the same texts share it. */
export function hashOf(text: string): string {
  let hash = 0x811C9DC5
  for (let index = 0; index < text.length; index++) hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193)
  return `${(hash >>> 0).toString(36)}${text.length.toString(36)}`
}

/**
 * What was read this session, by Jev's version, patch and subject: a fact
 * does not change within either. A key's `model` is the pinned version when
 * looking up and the one that answered when keeping (`answeredBy`), so an
 * answer from another version is never served for the pinned one.
 */
const championReads = new Map<string, ChampionRead>()
const itemFacts = new Map<string, Partial<ItemRead>>()
const itemFits = new Map<string, number>()
const itemReads = new Map<string, ItemRead>()
const laneReads = new Map<string, Record<string, JevAnswer>>()

export const championReadKey = (patch: string, id: number, model = jevModel()) => `${model}:${patch}:${id}`
/** The item questions' version: a read asked before the class itemization was sent with them (1), or with every item in the state (2), is not reused. */
const ITEM_QUESTIONS = 3
export const itemReadKey = (patch: string, championId: number, position: string, itemId: number, model = jevModel()) => `${model}:${patch}:${championId}:${position}:${itemId}:${ITEM_QUESTIONS}`
/** An item's facts of one set: the same for every champion. */
export const itemFactsKey = (patch: string, itemId: number, set: FactSet, model = jevModel()) => `${model}:${patch}:${itemId}:${set}`
/** An item's fit on our champion: its own, the question's version with it. */
export const itemFitKey = itemReadKey
/** The lane choices, by what was sent of them (`hashOf` the request): the same options against the same opponent are not asked again. */
export const laneReadKey = (patch: string, championId: number, position: string, opponentId: number | null, request: Request, model = jevModel()) =>
  `${model}:${patch}:${championId}:${position}:${opponentId ?? '-'}:${hashOf(JSON.stringify(request))}`

export const knownChampionRead = (key: string) => championReads.get(key)
export const knownItemFacts = (key: string) => itemFacts.get(key)
export const knownItemFit = (key: string) => itemFits.get(key)
export const knownItemRead = (key: string) => itemReads.get(key)
export const knownLaneRead = (key: string) => laneReads.get(key)
export const keepChampionRead = (key: string, read: ChampionRead) => void championReads.set(key, read)
export const keepItemFacts = (key: string, read: Partial<ItemRead>) => void itemFacts.set(key, read)
export const keepItemFit = (key: string, fit: number) => void itemFits.set(key, fit)
export const keepItemRead = (key: string, read: ItemRead) => void itemReads.set(key, read)
export const keepLaneRead = (key: string, answers: Record<string, JevAnswer>) => void laneReads.set(key, answers)
