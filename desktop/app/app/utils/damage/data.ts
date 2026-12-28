import type { Prints } from './fingerprint'
import type { ChampionNumbers, LoadDamageData, PatchReview } from './types'
import { communityDragonPrefix } from '~/utils/static-data'
import { itemPrints, runePrints, spellPrints } from './fingerprint'
import { manifest, matching, reviewChampion } from './review'
import { cached, patchRoot, read, readRoster } from './sources'

const bins = new Map<string, Promise<Omit<ChampionNumbers, 'stats'>>>()
const reviews = new Map<string, Promise<ReadonlySet<number>>>()

/** Only the ids survive: the item file alone is 16 MB once parsed. */
function verified<T>(url: string, print: (file: T) => Prints, known: Prints) {
  return cached(reviews, url, async () => matching(print(await read<T>(url)), known)).catch(() => null)
}

async function readReview(version: string): Promise<PatchReview> {
  const client = `${communityDragonPrefix(version)}/v1`
  const [items, runes, spells] = await Promise.all([
    verified(`${patchRoot(version)}/game/items.cdtb.bin.json`, itemPrints, manifest.items),
    verified(`${client}/perks.json`, runePrints, manifest.runes),
    verified(`${client}/summoner-spells.json`, spellPrints, manifest.spells),
  ])
  return { rules: manifest.patch, items, runes, spells }
}

/** Static patch assets only. Neither scenarios nor player data leave the calculator. */
export const loadDamageData: LoadDamageData = async (patch, championIds, resolveBuild) => {
  const champions: Record<number, ChampionNumbers> = {}
  if (!/^\d+\.\d+(?:\.\d+)?$/.test(patch)) return { patch, champions, resolveBuild }
  const version = patch.split('.').length === 2 ? `${patch}.1` : patch
  const review = readReview(version)
  const roster = await readRoster(version).catch(() => null)

  const requested = new Set(championIds)
  const root = patchRoot(version)
  await Promise.all(Object.values(roster ?? {}).filter(entry => requested.has(Number(entry.key))).map(async (entry) => {
    const alias = entry.id.toLowerCase()
    if (!/^[a-z0-9]+$/.test(alias)) return
    const id = Number(entry.key)
    const url = `${root}/game/data/characters/${alias}/${alias}.bin.json`
    const file = await cached(bins, url, async () => {
      const bin = await read<Record<string, unknown>>(url)
      return { bin, ...reviewChampion(id, bin) }
    }).catch(() => undefined)
    champions[id] = { stats: entry.stats, bin: undefined, ...file }
  }))
  return { patch, champions, resolveBuild, review: await review }
}
