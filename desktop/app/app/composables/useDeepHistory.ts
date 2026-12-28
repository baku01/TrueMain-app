import type { PlayerGame } from '~/types/record'
import { shallowRef } from 'vue'
import type { BlitzHistorySource } from '~/utils/deep-history'
import type { MatchAnswer, RiotTimeline } from '~/utils/blitz/player'
import { HISTORY_DEEP_CEILING, type usePlayerRecord } from '~/composables/usePlayerRecord'
import { blitzGet } from '~/utils/blitz/client'
import { readHistoryGames } from '~/utils/blitz/history'
import { homeRegionOf, readPlayerAccount, readPlayerMatchIds, regionOfPlatform, splitRiotId } from '~/utils/blitz/player'
import { idsToRead, mapLimit, mergeHistory, readHistoryGame } from '~/utils/deep-history'
import { historyStore } from '~/utils/history-store'

/** Matches read from Blitz at once, where the page reads them itself (`npm run dev`); the shell paces its own. */
const CONCURRENCY = 4

/** Match ids read per step: the page recomputes as each step lands. */
const STEP = 8

/** Games read from Blitz between two saves to this machine. */
const SAVE_EVERY = 24

/** Steps in a row that read no game before Blitz is left for the session: its answers are failing (offline, down), not a few old games. */
const MISSES_BEFORE_STOP = 2

/**
 * The account's reading this session — how Blitz is read for it, its match
 * list, the ids that failed — kept across the page's visits like the games
 * themselves (`useState`), so coming back to the page goes on where it was.
 */
interface HistorySession {
  riotId: string
  generation: number
  loaded: boolean
  done: boolean
  source: BlitzHistorySource | null
  ids: string[] | null
  failed: Set<string>
  misses: number
  sinceSave: number
  puuid: string | null
}
const session = shallowRef<HistorySession | null>(null)

/**
 * Dashboard Insights reads the player's history beyond the games available
 * in the profile's match list. The client keeps only its latest
 * twenty games or so — past them its pages answer the same games again — so
 * once its pages end the reading goes on with the player's games on Blitz,
 * which lists about their hundred latest (no Riot key: `utils/blitz/player`),
 * each converted into the client's own shape, the timeline's marks included
 * (`gameOf`, `withMarks`). Everything read is saved on this machine per
 * account (`utils/history-store`), so the next session starts from it and the
 * history grows past both windows over time.
 *
 * One game is one game whichever read it (`mergeHistory`): the client's read
 * first, then Blitz's, then the saved one; newest first, at most
 * `HISTORY_DEEP_CEILING`. The dashboard's
 * own match history reads the record as before (`usePlayerRecord`); only a
 * page calling this reads further.
 */
export function useDeepHistory(own: ReturnType<typeof usePlayerRecord>) {
  const { state } = useLcuState()
  // Both lists are replaced whole, never edited in place: held raw (`markRaw`) where they are set, no proxy over hundreds of games.
  const saved = useState<PlayerGame[]>('deep-history-saved', () => [])
  const fetched = useState<PlayerGame[]>('deep-history-blitz', () => [])
  const games = computed(() => {
    if (own.status.value !== 'ready') return []
    if (!session.value || !active(session.value)) return own.games.value
    return mergeHistory([own.games.value, fetched.value, saved.value], HISTORY_DEEP_CEILING)
  })

  let running: number | null = null
  let disposed = false
  if (getCurrentScope()) onScopeDispose(() => (disposed = true))

  function active(current: HistorySession) {
    return !disposed && current === session.value && current.generation === own.generation.value
      && state.value.connected && state.value.riotId === current.riotId
  }

  async function adopt(current: HistorySession) {
    const stored = await historyStore().load(current.riotId)
    if (!active(current)) return
    let games = stored.games
    if (import.meta.dev && !games.length && !insideTauri()) games = await useDevScenarios().savedHistory()
    if (!active(current)) return
    saved.value = markRaw(games)
    current.puuid = stored.puuid
    current.loaded = true
  }

  /** How the player's games are read on Blitz: their region (the record's platform, else the one their games are on) and their puuid. */
  async function blitzSource(current: HistorySession): Promise<BlitzHistorySource | null> {
    if (!insideTauri()) return import.meta.dev ? useDevScenarios().blitzHistory() : null
    const parts = splitRiotId(current.riotId)
    if (!parts) return null
    const platform = own.record.value?.platformId
    const region = (platform ? regionOfPlatform(platform) : null) ?? await homeRegionOf(parts.gameName, parts.tagLine)
    if (!region || !active(current)) return null
    const puuid = current.puuid ?? (await readPlayerAccount(region, parts.gameName, parts.tagLine))?.puuid
    if (!puuid || !active(current)) return null
    return {
      puuid,
      matchIds: () => readPlayerMatchIds(region, parts.gameName, parts.tagLine),
      // Read and reduced by the shell: the page gets each game, never the match and timeline it came from.
      games: ids => readHistoryGames(puuid, ids),
      // Not `readMatch` nor `readTimeline`: their session caches would keep a hundred heavy answers for a page that reads each once and keeps the game it makes.
      match: id => blitzGet<MatchAnswer>('lol', `lol/match/${id}`),
      timeline: id => blitzGet<RiotTimeline>('lol', `lol/timeline/${id}`),
    }
  }

  async function persist(current: HistorySession) {
    if (!active(current)) return
    current.sinceSave = 0
    await historyStore().save(current.riotId, games.value, current.puuid)
  }

  /** One step on Blitz: false when there is nothing left to read there. */
  async function blitzStep(current: HistorySession): Promise<boolean> {
    const source = current.source ?? await blitzSource(current).catch(() => null)
    if (!source || !active(current)) return false
    current.source = source
    current.puuid = source.puuid
    if (!current.ids) {
      const ids = await source.matchIds().catch(() => null)
      if (!ids || !active(current)) return false
      current.ids = ids
    }
    const todo = idsToRead(current.ids, games.value, HISTORY_DEEP_CEILING, current.failed)
    if (!todo.length) return false
    const step = todo.slice(0, STEP)
    const read = source.games ? await source.games(step) : await mapLimit(step, CONCURRENCY, id => readHistoryGame(source, id))
    if (!active(current)) return false
    step.forEach((id, index) => {
      if (!read[index]) current.failed.add(id)
    })
    const landed = read.filter((game): game is PlayerGame => game !== null)
    fetched.value = markRaw([...fetched.value, ...landed])
    current.misses = landed.length ? 0 : current.misses + 1
    if (current.misses >= MISSES_BEFORE_STOP) {
      // Blitz stopped answering: what it gave stays, the rest waits for the next session.
      return false
    }
    current.sinceSave += landed.length
    if (current.sinceSave >= SAVE_EVERY) void persist(current)
    return true
  }

  /** Read on — the client's pages, then Blitz — until the history ends, the tab closes, or the account changes. */
  async function run() {
    const riotId = state.value.riotId
    const generation = own.generation.value
    // A refreshed record can start while the previous generation is still waiting for Blitz.
    if (!riotId || !state.value.connected || own.status.value !== 'ready' || own.loadingOlder.value || running === generation) return
    if (session.value?.generation !== generation || session.value.riotId !== riotId) {
      fetched.value = []
      saved.value = []
      session.value = { riotId, generation, loaded: false, done: false, source: null, ids: null, failed: new Set(), misses: 0, sinceSave: 0, puuid: null }
    }
    const current = session.value
    running = generation
    try {
      if (!current.loaded) await adopt(current)
      while (active(current) && !current.done && !own.loadingOlder.value) {
        if (own.canReadOlder(HISTORY_DEEP_CEILING)) {
          await own.loadOlder(HISTORY_DEEP_CEILING)
          continue
        }
        if (!(await blitzStep(current))) {
          if (active(current)) {
            current.done = true
            await persist(current)
          }
          return
        }
      }
    }
    finally {
      if (running === generation) running = null
    }
  }

  watch([own.generation, own.status, own.loadingOlder, () => state.value.riotId], () => void run(), { immediate: true })

  return { games }
}
