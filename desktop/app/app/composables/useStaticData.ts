import { retryStaticRead } from '~/composables/useChampionStatics'
import { ddragonLocale, getActiveLocale } from '#common/utils/i18n'
import type {
  ChampionStaticData,
  RuneTreeResponse,
  StaticItemData,
  StaticSummonerSpellData,
} from '#shared/types/static-data'
import type { ChampionDetailResponse, ItemListResponse, SummonerListResponse } from '~/utils/static-data'
import { DDRAGON, fetchRuneTree, toChampionStatic, toItemsMap, toSummonersMap } from '~/utils/static-data'

/** Keep the measured skill grid readable while its icons load or a spell is missing. */
export function skillGridChampion(data: ChampionStaticData | null): ChampionStaticData {
  if (!data) return { championName: null, championIconUrl: null, partype: '', championSpells: {} }
  const spells = Object.entries(data.championSpells).filter(([, spell]) => spell.iconUrl)
  return { ...data, championSpells: Object.fromEntries(spells) }
}

const details = new Map<string, Promise<void>>()

/**
 * Items, summoner spells, the rune tree and champion spells, in the shapes the
 * site's static endpoints return — what the twinned tooltip and core-view
 * components take as props. Fetched once per patch and held for the session;
 * a champion's spells the first time it is asked for.
 *
 * `pending` flags mirror the site's: while a map is in flight its icons show a
 * loading box, and once it settles a still-missing icon is final.
 */
export function useStaticData() {
  const { patch, aliasOf, nameOf, loaded: rosterLoaded, failed: rosterFailed, retryChampions, load: loadRoster } = useChampionStatics()

  const items = useState<Record<number, StaticItemData>>('static-items', () => ({}))
  const summoners = useState<Record<number, StaticSummonerSpellData>>('static-summoners', () => ({}))
  const runeTree = useState<RuneTreeResponse | null>('static-rune-tree', () => null)
  const champions = useState<Record<number, ChampionStaticData>>('static-champions', () => ({}))
  const loadedFor = useState<string>('static-patch', () => '')
  const loading = useState<boolean>('static-pending', () => true)
  const pending = computed(() => loading.value && (!!patch.value || !rosterFailed.value))

  const failed = useState('static-failed', () => false)
  const rosterPending = computed(() => !rosterLoaded.value && !rosterFailed.value)
  const summonersPending = computed(() => pending.value && !Object.keys(summoners.value).length)
  const unavailable = computed(() => rosterFailed.value || (failed.value && !pending.value))

  async function load(version: string, retry = false) {
    if (!version || (loadedFor.value === version && (!retry || pending.value))) return
    if (loadedFor.value !== version) {
      items.value = {}
      summoners.value = {}
      runeTree.value = null
      champions.value = {}
    }
    loadedFor.value = version
    loading.value = true
    failed.value = false
    const base = `${DDRAGON}/${version}/data/${ddragonLocale(getActiveLocale())}`
    // Publish each map as soon as it arrives. A slow rune tree must never hold up the shop.
    async function resource<T extends object>(read: () => Promise<T>, publish: (value: T) => void) {
      try {
        const value = await retryStaticRead(read)
        if (patch.value === version) publish(markRaw(value))
      }
      catch {
        if (patch.value === version) failed.value = true
      }
    }
    await Promise.all([
      !Object.keys(items.value).length && resource(async () => {
        const data = await $fetch<ItemListResponse>(`${base}/item.json`, { retry: 0, timeout: 10000 })
        const map = toItemsMap(data, version)
        if (!Object.keys(map).length) throw new Error('Empty item list')
        // Preserve the distinction between a missing price and a free item.
        for (const [id, item] of Object.entries(data.data)) {
          if (item.gold?.total == null) Object.assign(map[Number(id)]!, { priceMissing: true })
        }
        return map
      }, value => (items.value = value)),
      !Object.keys(summoners.value).length && resource(async () => {
        const data = await $fetch<SummonerListResponse>(`${base}/summoner.json`, { retry: 0, timeout: 10000 })
        const map = toSummonersMap(data, version)
        if (!Object.keys(map).length) throw new Error('Empty summoner spell list')
        return map
      }, value => (summoners.value = value)),
      !runeTree.value && resource(async () => {
        // Community Dragon's two underlying reads have no deadline of their own.
        let timeout: ReturnType<typeof setTimeout> | undefined
        const deadline = new Promise<never>((_, reject) => {
          timeout = setTimeout(() => reject(new Error('Rune tree timed out')), 15000)
        })
        const tree = await Promise.race([fetchRuneTree(version), deadline]).finally(() => clearTimeout(timeout))
        if (!tree.styles.length) throw new Error('Empty rune tree')
        return tree
      }, value => (runeTree.value = value)),
    ])
    if (patch.value === version) loading.value = false
  }

  watch(patch, version => void load(version), { immediate: true })

  function retry() {
    if (rosterFailed.value) void retryChampions()
    if (failed.value) void load(patch.value, true)
  }

  /** One champion's Q/W/E/R, shared by the build and the game board. */
  async function loadChampion(championId: number) {
    if (!aliasOf(championId)) await loadRoster()
    const version = patch.value
    const alias = aliasOf(championId)
    if (!version || !alias || champions.value[championId]) return
    const url = `${DDRAGON}/${version}/data/${ddragonLocale(getActiveLocale())}/champion/${alias}.json`
    const existing = details.get(url)
    if (existing) return existing
    const request = retryStaticRead(() => $fetch<ChampionDetailResponse>(url, { retry: 0, timeout: 10000 }))
      .then((detail) => {
        if (patch.value !== version) return
        champions.value = { ...champions.value, [championId]: markRaw(toChampionStatic(detail, alias, nameOf(championId), version)) }
      })
      .catch(() => {}) // The skill order falls back to its Q/W/E labels.
      .finally(() => details.delete(url))
    details.set(url, request)
    return request
  }

  const championStatic = (championId: number): ChampionStaticData | null => champions.value[championId] ?? null

  return { items, summoners, runeTree, pending, rosterPending, summonersPending, unavailable, retry, loadChampion, championStatic }
}
