import type { RankHistoryEntry } from '#shared/types/rank-history'
import type { PlayerGame, PlayerRecord } from '~/types/record'
import { readRankHistory, recordRankSnapshot } from '~/utils/lp-history'

/** A record younger than this is shown as is when the dashboard opens again. */
const FRESH_FOR_MS = 120_000

/** The client's page of history, as `player_record` and `player_history` read it. */
const HISTORY_PAGE = 20

/** How far back the match history pages. The client keeps a bounded history anyway. */
const HISTORY_CEILING = 100

/**
 * How far back a page that reads the whole history may go (the nerd
 * statistics): past the match history's ceiling, as far as the client goes —
 * about twenty games, after which `useDeepHistory` reads on from Blitz and
 * from what this machine saved — up to this many games in all.
 */
export const HISTORY_DEEP_CEILING = 300

/**
 * The logged-in player's own record — standing, profile background, latest
 * games — read from their client by the shell (`player_record`). It works for
 * any player, tracked by TrueMain or not.
 *
 * Held for the session and tied to the Riot ID it was read for, so a relog
 * never shows the previous account's games. Each read also notes the Solo/Duo
 * standing in the player's LP history on this machine (`utils/lp-history`). In
 * `npm run dev` outside Tauri the dev scenario stands in for both.
 *
 * The record is the latest page of games; `loadOlder` reads the pages before
 * it as the match history is paged back.
 */
export function usePlayerRecord() {
  const { state } = useLcuState()
  const record = useState<PlayerRecord | null>('player-record', () => null)
  const owner = useState<string | null>('player-record-owner', () => null)
  const readAt = useState<number>('player-record-read-at', () => 0)
  const status = useState<'idle' | 'pending' | 'ready' | 'error'>('player-record-status', () => 'idle')
  const rankHistory = useState<RankHistoryEntry[]>('player-rank-history', () => [])
  const older = useState<PlayerGame[]>('player-record-older', () => [])
  const hasOlder = useState<boolean>('player-record-has-older', () => false)
  // The client had no older page to give: kept apart from `hasOlder`, which
  // also stops at the match history's ceiling, so a page reading further back
  // (`loadOlder(HISTORY_DEEP_CEILING)`) can tell the two apart.
  const ended = useState<boolean>('player-record-history-ended', () => true)
  // The client's own index of the next older page. Kept apart from the number of
  // games held, which the shell trims (a game without the player's line is
  // dropped) and the dedup below shortens: counting those would re-read pages.
  const nextBegin = useState<number>('player-record-next-begin', () => HISTORY_PAGE)
  const loadingOlder = useState<boolean>('player-record-loading-older', () => false)

  async function read(): Promise<PlayerRecord | null> {
    if (insideTauri()) {
      const { invoke } = await import('@tauri-apps/api/core')
      return await trackLoad(invoke<PlayerRecord>('player_record'))
    }
    if (import.meta.dev) return useDevScenarios().record.value
    return null
  }

  /** Read again, unless a fresh record for this player is already held (`force` reads anyway). */
  async function refresh(force = false) {
    const riotId = state.value.riotId
    if (!state.value.connected || !riotId) return
    const fresh = owner.value === riotId && Date.now() - readAt.value < FRESH_FOR_MS
    if (status.value === 'pending' || (fresh && !force)) return

    if (owner.value !== riotId) record.value = null
    status.value = 'pending'
    try {
      const answer = await read()
      // The player switched accounts while this was out: read theirs instead.
      if (state.value.riotId !== riotId) {
        status.value = 'idle'
        return void refresh()
      }
      // Held raw, as the pages below: always replaced whole, never edited in place, so no proxy over every game.
      record.value = answer ? markRaw(answer) : null
      // A new game shifts every older page by one: they are read again from here.
      older.value = []
      nextBegin.value = HISTORY_PAGE
      ended.value = (answer?.games.length ?? 0) < HISTORY_PAGE - 1
      hasOlder.value = !ended.value
      rankHistory.value = noteStanding(riotId, answer)
      owner.value = riotId
      readAt.value = Date.now()
      status.value = 'ready'
    }
    catch {
      status.value = 'error'
    }
  }

  function noteStanding(riotId: string, answer: PlayerRecord | null): RankHistoryEntry[] {
    if (!insideTauri()) return import.meta.dev ? useDevScenarios().rankHistory.value : []
    const solo = answer?.ranked.find(queue => queue.queueType === 'RANKED_SOLO_5x5') ?? null
    return answer ? recordRankSnapshot(riotId, solo) : readRankHistory(riotId)
  }

  /** Every game read so far, newest first — the record, then the older pages. */
  const games = computed<PlayerGame[]>(() => {
    if (owner.value !== state.value.riotId || !record.value) return []
    const seen = new Set(record.value.games.map(game => game.gameId))
    return [...record.value.games, ...older.value.filter(game => !seen.has(game.gameId))]
  })

  /**
   * Read the next older page. One that brings no game not already held means the
   * client has no more: it keeps a bounded history and, past its end, can answer
   * with games it already gave rather than with nothing — taking that for more
   * left the history reading the same page forever.
   *
   * The match history stops at its ceiling; `ceiling` lets a page that reads
   * the whole record go further (`HISTORY_DEEP_CEILING`).
   */
  async function loadOlder(ceiling = HISTORY_CEILING) {
    const riotId = state.value.riotId
    if (loadingOlder.value || !canReadOlder(ceiling) || !riotId) return
    loadingOlder.value = true
    try {
      const begin = nextBegin.value
      const page = await readOlder(begin)
      if (state.value.riotId !== riotId) return
      const known = new Set(games.value.map(game => game.gameId))
      const fresh = page.filter(game => !known.has(game.gameId))
      older.value = markRaw([...older.value, ...fresh])
      nextBegin.value = begin + HISTORY_PAGE
      ended.value = fresh.length === 0
      hasOlder.value = !ended.value && nextBegin.value < HISTORY_CEILING
    }
    catch {
      ended.value = true
      hasOlder.value = false
    }
    finally {
      loadingOlder.value = false
    }
  }

  /** Whether an older page may still be read without passing `ceiling`. */
  function canReadOlder(ceiling = HISTORY_CEILING) {
    return !ended.value && nextBegin.value < ceiling
  }

  async function readOlder(begin: number): Promise<PlayerGame[]> {
    // In `npm run dev` a scenario may page back through a made-up history.
    if (!insideTauri()) return import.meta.dev ? useDevScenarios().olderPage(begin, HISTORY_PAGE) : []
    const { invoke } = await import('@tauri-apps/api/core')
    return await trackLoad(invoke<PlayerGame[]>('player_history', { begin }))
  }

  const current = computed(() => (owner.value === state.value.riotId ? record.value : null))
  const history = computed(() => (owner.value === state.value.riotId ? rankHistory.value : []))

  return { record: current, games, rankHistory: history, status, refresh, hasOlder, loadingOlder, loadOlder, canReadOlder }
}
