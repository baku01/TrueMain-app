import type { ChampionNumbers } from './types'
import { communityDragonPrefix, DDRAGON } from '~/utils/static-data'

/** One request per launch, repeated only after a failure. */
export function cached<T>(cache: Map<string, Promise<T>>, key: string, read: () => Promise<T>) {
  const previous = cache.get(key)
  if (previous) return previous
  const next = read().catch((error: unknown) => {
    cache.delete(key)
    throw error
  })
  cache.set(key, next)
  return next
}

/** Community Dragon lets a file live a year in the browser cache, but hotfixes rewrite its patch folders. */
export async function read<T>(url: string): Promise<T> {
  return await $fetch<T>(url, { cache: 'no-cache', timeout: 30000 })
}

export function patchRoot(version: string) {
  return communityDragonPrefix(version).split('/plugins/')[0]!
}

export type Roster = Record<string, { id: string, key: string, stats: ChampionNumbers['stats'] }>
const rosters = new Map<string, Promise<Roster>>()

export function readRoster(version: string) {
  return cached(rosters, version, async () =>
    (await read<{ data: Roster }>(`${DDRAGON}/${version}/data/en_US/champion.json`)).data)
}
