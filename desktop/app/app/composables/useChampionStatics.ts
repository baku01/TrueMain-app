import { ddragonLocale, getActiveLocale } from '#common/utils/i18n'
import type { Ref } from 'vue'
import { championDisplayName } from '#shared/utils/champion-name'

export interface Champion {
  id: number
  /** Riot's alias, e.g. `MonkeyKing` — the key its art is filed under. */
  alias: string
  name: string
  /** Riot's classes (`Tank`, `Mage`, `Marksman`…) and 0–10 ratings, and the basic attack's range: what the draft reads a team by. */
  tags?: string[]
  info?: { attack: number, defense: number, magic: number }
  attackRange?: number
}

/**
 * Champion identities, straight from Data Dragon.
 *
 * The site reaches these through its Nitro proxy; the desktop app has no
 * server, so it talks to Data Dragon directly. Fetched once per launch and
 * held for the session — the set only changes on a patch, and a champ select
 * is not the moment to discover a cache miss.
 */
let inFlight: Promise<void> | null = null

/** A transient failure gets one more try. Permanent failures wait for an explicit retry. */
export async function retryStaticRead<T>(read: () => Promise<T>): Promise<T> {
  try {
    return await read()
  }
  catch {
    await new Promise(resolve => setTimeout(resolve, 1000))
    return read()
  }
}

export function useChampionStatics() {
  const champions = useState<Map<number, Champion>>('ddragon-champions', () => new Map())
  const patch = useState<string>('ddragon-patch', () => '')
  const loaded = useState<boolean>('ddragon-loaded', () => false)

  const failed = useState('ddragon-failed', () => false)

  /** Every card on screen asks at mount; they share the one request in flight. */
  function load() {
    if (loaded.value || failed.value) return Promise.resolve()
    inFlight ??= fetchChampions().finally(() => (inFlight = null))
    return inFlight
  }

  function retryChampions() {
    failed.value = false
    return load()
  }

  async function fetchChampions() {
    try {
      await retryStaticRead(readRoster)
    }
    catch {
      failed.value = true
    }
  }

  async function readRoster() {
    if (!patch.value) {
      const versions = await $fetch<string[]>('https://ddragon.leagueoflegends.com/api/versions.json', { retry: 0, timeout: 10000 })
      if (!versions[0]) throw new Error('Missing Data Dragon version')
      // Items, runes and spells only need the version, not the roster.
      patch.value = versions[0]
    }
    const latest = patch.value

    const payload = await $fetch<{ data: Record<string, { key: string, id: string, name: string, tags?: string[], info?: { attack: number, defense: number, magic: number }, stats?: { attackrange?: number } }> }>(
      `https://ddragon.leagueoflegends.com/cdn/${latest}/data/${ddragonLocale(getActiveLocale())}/champion.json`,
      { retry: 0, timeout: 10000 },
    )

    const next = new Map<number, Champion>()
    for (const entry of Object.values(payload.data)) {
      next.set(Number(entry.key), { id: Number(entry.key), alias: entry.id, name: entry.name, tags: entry.tags, info: entry.info, attackRange: entry.stats?.attackrange })
    }
    if (!next.size) throw new Error('Empty champion list')
    champions.value = next
    loaded.value = true
  }

  onMounted(load)

  const aliasOf = (id: number) => champions.value.get(id)?.alias ?? null

  const nameOf = (id: number) => championDisplayName(id, champions.value.get(id))

  const portraitOf = (id: number): string | null => {
    const champion = champions.value.get(id)
    if (!champion || !patch.value) return null
    return `https://ddragon.leagueoflegends.com/cdn/${patch.value}/img/champion/${champion.alias}.png`
  }

  const profileIconOf = (id: number): string | null => {
    if (!patch.value) return null
    return `https://ddragon.leagueoflegends.com/cdn/${patch.value}/img/profileicon/${id}.png`
  }

  /**
   * The wide splash, for a band the text sits over. Filed by alias and not by
   * patch, so it needs the champion list but not the version.
   */
  const splashOf = (id: number): string | null => {
    const champion = champions.value.get(id)
    return champion ? splashOfAlias(champion.alias) : null
  }

  /** The tall "loading screen" art — the shape of a pick card. */
  const loadingOf = (id: number): string | null => {
    const champion = champions.value.get(id)
    return champion ? loadingOfAlias(champion.alias) : null
  }

  return {
    champions: champions as Ref<Map<number, Champion>>,
    patch,
    loaded,
    failed,
    retryChampions,
    load,
    aliasOf,
    nameOf,
    portraitOf,
    profileIconOf,
    splashOf,
    loadingOf,
  }
}

export const splashOfAlias = (alias: string) =>
  `https://ddragon.leagueoflegends.com/cdn/img/champion/splash/${alias}_0.jpg`

/** One skin's splash — skin `0` is the base art. */
export const splashOfSkin = (alias: string, skin: number) =>
  `https://ddragon.leagueoflegends.com/cdn/img/champion/splash/${alias}_${skin}.jpg`

export const loadingOfAlias = (alias: string) =>
  `https://ddragon.leagueoflegends.com/cdn/img/champion/loading/${alias}_0.jpg`

/**
 * The square tile (380 × 380) Riot cuts out of the splash around the face. A
 * band much wider than tall shows only a strip of a splash, and where the face
 * sits in that strip changes from one champion to the next; the tile keeps it
 * in the middle, so a strip near its top third shows it for every champion.
 */
export const tileOfAlias = (alias: string) =>
  `https://ddragon.leagueoflegends.com/cdn/img/champion/tiles/${alias}_0.jpg`

/**
 * The art behind the screens that have no champion of their own — waiting for
 * the client, the lobby. A short list of splashes that read well dimmed and
 * cropped, rotated by the day so the app does not open on the same picture
 * forever. Nothing else is derived from it.
 */
const BACKDROPS = ['Ahri', 'Ezreal', 'Kaisa', 'Yone', 'Leona', 'Jinx', 'Sylas', 'Senna']

/**
 * Where each backdrop's subject sits, as the `object-position` height that
 * keeps the face and shoulders in a short, wide band (measured on the
 * splashes): every splash puts its face somewhere else, so no one position
 * frames them all.
 */
const BACKDROP_FOCUS: Record<string, number> = { Ahri: 15, Ezreal: 16, Kaisa: 4, Yone: 0, Leona: 5, Jinx: 22, Sylas: 14, Senna: 8 }

export function backdropAlias(): string {
  const day = Math.floor(Date.now() / 86_400_000)
  return BACKDROPS[day % BACKDROPS.length] ?? 'Ahri'
}

/** The day's backdrop and the `object-position` that frames its subject. */
export function backdropFraming(): { alias: string, position: string } {
  const alias = backdropAlias()
  return { alias, position: `50% ${BACKDROP_FOCUS[alias] ?? 15}%` }
}
