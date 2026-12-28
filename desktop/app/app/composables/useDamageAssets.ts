import type {
  ChampionStaticData,
  RuneTreeResponse,
  StaticItemData,
  StaticSummonerSpellData,
} from '#shared/types/static-data'
import type { Ref } from 'vue'
import type { ChampionDetailResponse, ItemListResponse, SummonerListResponse } from '~/utils/static-data'
import { ddragonLocale, getActiveLocale } from '#common/utils/i18n'
import { retryStaticRead } from '~/composables/useChampionStatics'
import {
  communityDragonPrefix, DDRAGON, fetchRuneTree, toChampionStatic, toItemsMap, toSummonersMap,
} from '~/utils/static-data'

type Items = Record<number, StaticItemData>

async function readItems(version: string, language: string): Promise<Items> {
  const file = await $fetch<ItemListResponse>(`${DDRAGON}/${version}/data/${language}/item.json`, { retry: 0, timeout: 10000 })
  const map = toItemsMap(file, version)
  if (!Object.keys(map).length) throw new Error('Empty item list')
  // Preserve the distinction between a missing price and a free item.
  for (const [id, item] of Object.entries(file.data)) {
    if (item.gold?.total == null) Object.assign(map[Number(id)]!, { priceMissing: true })
  }
  return map
}

async function readSpells(version: string, language: string) {
  const url = `${DDRAGON}/${version}/data/${language}/summoner.json`
  const map = toSummonersMap(await $fetch<SummonerListResponse>(url, { retry: 0, timeout: 10000 }), version)
  if (!Object.keys(map).length) throw new Error('Empty summoner spell list')
  return map
}

// The shared reader falls back to `latest` when a patch folder is missing.
// The calculator refuses that: one tab, one patch.
async function readRunes(version: string) {
  let timeout: ReturnType<typeof setTimeout> | undefined
  const deadline = new Promise<never>((_, reject) => {
    timeout = setTimeout(() => reject(new Error('Rune tree timed out')), 15000)
  })
  const tree = await Promise.race([fetchRuneTree(version), deadline]).finally(() => clearTimeout(timeout))
  const latest = communityDragonPrefix(null)
  if (!tree.styles.length || Object.values(tree.perks).some(perk => perk.iconUrl.startsWith(latest))) {
    throw new Error('No rune tree for this patch')
  }
  return tree
}

/**
 * The calculator's own catalogue, pinned to the patch it calculates with.
 * `useStaticData` always reads the newest one, which may not be it.
 */
export function useDamageAssets(patch: Readonly<Ref<string>>) {
  const roster = useChampionStatics()
  const items = shallowRef<Items>({})
  const english = shallowRef<Items>({})
  const summoners = shallowRef<Record<number, StaticSummonerSpellData>>({})
  const runeTree = shallowRef<RuneTreeResponse | null>(null)
  const champions = shallowRef<Record<number, ChampionStaticData>>({})
  const pending = ref(true)
  const unavailable = ref(false)
  const revision = ref(0)
  let loaded = ''

  watch([patch, revision], async ([version], _, invalidate) => {
    let stale = false
    invalidate(() => { stale = true })
    if (version !== loaded) {
      loaded = version
      items.value = {}
      english.value = {}
      summoners.value = {}
      runeTree.value = null
      champions.value = {}
    }
    unavailable.value = false
    pending.value = true
    if (!version) return
    const locale = getActiveLocale()
    // Each map is published as it arrives: a slow rune tree never holds up the shop.
    async function fill<T>(missing: boolean, read: () => Promise<T>, publish: (value: T) => void) {
      if (!missing) return
      try {
        const value = await retryStaticRead(read)
        if (!stale) publish(value)
      }
      catch {
        if (!stale) unavailable.value = true
      }
    }
    await Promise.all([
      fill(!Object.keys(items.value).length, () => readItems(version, ddragonLocale(locale)), value => (items.value = value)),
      // The effect parser reads en_US stat labels. The editor keeps the player's language.
      fill(locale !== 'en' && !Object.keys(english.value).length, () => readItems(version, 'en_US'), value => (english.value = value)),
      fill(!Object.keys(summoners.value).length, () => readSpells(version, ddragonLocale(locale)), value => (summoners.value = value)),
      fill(!runeTree.value, () => readRunes(version), value => (runeTree.value = value)),
    ])
    if (!stale) pending.value = false
  }, { immediate: true })

  function retry() {
    if (roster.failed.value) void roster.retryChampions()
    if (unavailable.value) revision.value++
  }

  const reading = new Set<string>()
  async function loadChampion(championId: number) {
    const version = patch.value
    const alias = roster.aliasOf(championId)
    const request = version + ':' + championId
    if (!version || !alias || champions.value[championId] || reading.has(request)) return
    reading.add(request)
    try {
      const url = `${DDRAGON}/${version}/data/${ddragonLocale(getActiveLocale())}/champion/${alias}.json`
      const detail = await retryStaticRead(() => $fetch<ChampionDetailResponse>(url, { retry: 0, timeout: 10000 }))
      if (patch.value === version) {
        champions.value = { ...champions.value, [championId]: toChampionStatic(detail, alias, roster.nameOf(championId), version) }
      }
    }
    catch {
      // A champion newer than the patch in use has no file there. Its buttons keep their letters.
    }
    finally {
      reading.delete(request)
    }
  }

  return {
    items, summoners, runeTree, pending, unavailable, retry, loadChampion,
    engineItems: computed(() => getActiveLocale() === 'en' ? items.value : english.value),
    championStatic: (championId: number): ChampionStaticData | null => champions.value[championId] ?? null,
  }
}
