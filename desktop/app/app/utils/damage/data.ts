import type { ChampionNumbers, LoadDamageData } from './types'
import { communityDragonPrefix, DDRAGON } from '~/utils/static-data'

type Roster = Record<string, { id: string, key: string, stats: ChampionNumbers['stats'] }>
const rosters = new Map<string, Promise<Roster>>()
const bins = new Map<string, Promise<Record<string, unknown>>>()

function cached<T>(cache: Map<string, Promise<T>>, key: string, read: () => Promise<T>) {
  const previous = cache.get(key)
  if (previous) return previous
  const next = read().catch((error: unknown) => {
    cache.delete(key)
    throw error
  })
  cache.set(key, next)
  return next
}

/** Static patch assets only. Neither scenarios nor player data leave the calculator. */
export const loadDamageData: LoadDamageData = async (patch, championIds, resolveBuild) => {
  const champions: Record<number, ChampionNumbers> = {}
  const result = { patch, champions, resolveBuild }
  if (!/^\d+\.\d+(?:\.\d+)?$/.test(patch)) return result
  const version = patch.split('.').length === 2 ? `${patch}.1` : patch
  const roster = await cached(rosters, version, async () => {
    const file = await $fetch<{ data: Roster }>(`${DDRAGON}/${version}/data/en_US/champion.json`)
    return file.data
  }).catch(() => null)
  if (!roster) return result

  const requested = new Set(championIds)
  const root = communityDragonPrefix(version).split('/plugins/')[0]
  await Promise.all(Object.values(roster).filter(entry => requested.has(Number(entry.key))).map(async (entry) => {
    const alias = entry.id.toLowerCase()
    if (!/^[a-z0-9]+$/.test(alias)) return
    const url = `${root}/game/data/characters/${alias}/${alias}.bin.json`
    const bin = await cached(bins, url, () => $fetch<Record<string, unknown>>(url)).catch(() => undefined)
    champions[Number(entry.key)] = { stats: entry.stats, bin }
  }))
  return result
}
