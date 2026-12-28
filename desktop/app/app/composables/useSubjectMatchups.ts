import { computed, onScopeDispose, ref, watch } from 'vue'
import type { Ref } from 'vue'
import type { ChampionMatchupEntry, ChampionMatchups } from '#shared/types/champions/matchups'
import { wilson } from '~/utils/blitz/stats'
import { COUNTER_MIN_GAMES, COUNTER_MIN_SHARE } from '~/utils/draft-counters'
import { activeProvider } from '~/utils/sources'

export interface SubjectMatchupItem {
  championId: number
  /** Win rate of the inspected champion against `championId` (0..1). */
  winRate: number
  games: number
  inEnemyTeam: boolean
}

const RETRIES = 2
const RETRY_MS = 3500

/** Only successful reads belong in the session cache. Keep retries and exhausted
 * keys local to the current selection, so leaving and returning can try again. */
export function useDraftReads<T extends { key: string }>(
  asked: Ref<T[]>,
  read: (entry: T) => Promise<(() => void) | null>,
  retries: number,
  delay: number,
) {
  const jobs = new Map<string, () => void>()
  const pending = ref(new Set<string>())

  function start(entry: T) {
    const { key } = entry
    let timer: ReturnType<typeof setTimeout> | undefined
    let cancelled = false
    jobs.set(key, () => {
      cancelled = true
      clearTimeout(timer)
      pending.value.delete(key)
    })
    pending.value.add(key)
    async function attempt(index: number) {
      const publish = await read(entry).catch(() => null)
      if (cancelled) return
      if (!publish && index < retries) {
        timer = setTimeout(() => void attempt(index + 1), delay * (index + 1))
        return
      }
      publish?.()
      pending.value.delete(key)
    }
    void attempt(0)
  }

  watch(asked, (current) => {
    if (typeof window === 'undefined') return
    const keys = new Set(current.map(entry => entry.key))
    for (const [key, cancel] of jobs) {
      if (keys.has(key)) continue
      cancel()
      jobs.delete(key)
    }
    for (const entry of current) {
      if (!jobs.has(entry.key)) start(entry)
    }
  }, { immediate: true })
  onScopeDispose(() => jobs.forEach(cancel => cancel()))
  return pending
}

// The inspector and the selected build can ask for the same matchup at once.
// Share only the transport: each caller still owns its retries and cleanup.
const inFlight = new Map<string, Promise<ChampionMatchups>>()

export function readDraftMatchups(key: string, championId: number, position: string, eloBracket?: string) {
  const pending = inFlight.get(key)
  if (pending) return pending
  const request = activeProvider().matchups(championId, { position, eloBracket }).finally(() => inFlight.delete(key))
  inFlight.set(key, request)
  return request
}

function boundsOf(row: ChampionMatchupEntry): [number, number] {
  if (row.winRateLowerBound > 0 || row.winRateUpperBound < 1) return [row.winRateLowerBound, row.winRateUpperBound]
  return wilson(Math.round(row.winRate * row.games), row.games)
}

/**
 * Reads cached matchups (`activeProvider().matchups`) for the currently inspected
 * champion in Draft, enforcing both a 0.5% share floor (`COUNTER_MIN_SHARE`) and
 * 95% Wilson confidence separation from 50% (`product-matchups.md` #1087) so
 * off-role 50–200 game noise cannot appear as a counter or favorable matchup.
 */
export function useSubjectMatchups(
  championId: Ref<number | null>,
  position: Ref<string | null>,
  eloBracket: Ref<string | null> = ref(null),
  enemyIds: Ref<number[]> = ref([]),
  enabled: Ref<boolean> = ref(true),
) {
  const answers = typeof useState === 'function'
    ? useState<Record<string, ChampionMatchups>>('draft-subject-matchups', () => ({}))
    : ref<Record<string, ChampionMatchups>>({})

  const key = computed(() => (enabled.value && championId.value !== null && position.value
    ? `${championId.value}-${position.value}-${eloBracket.value ?? ''}`
    : null))

  const asked = computed(() => key.value && championId.value !== null && position.value
    ? [{ key: key.value, id: championId.value, position: position.value, eloBracket: eloBracket.value ?? undefined }]
    : [])
  const reading = useDraftReads(asked, async ({ id, key, position, eloBracket }) => {
    if (answers.value[key]) return () => {}
    const answer = await readDraftMatchups(key, id, position, eloBracket)
    if (!answer?.matchups.length) return null
    return () => { answers.value[key] = answer }
  }, RETRIES, RETRY_MS)

  const active = computed(() => (key.value ? answers.value[key.value] ?? null : null))
  const pending = computed(() => !!key.value && !active.value && reading.value.has(key.value))
  const enemySet = computed(() => new Set(enemyIds.value))

  const reliableRows = computed(() => {
    const list = active.value?.matchups ?? []
    const total = list.reduce((sum, row) => sum + Math.max(row.games, 0), 0)
    const floor = Math.max(total >= 5000 ? 100 : COUNTER_MIN_GAMES, Math.round(total * COUNTER_MIN_SHARE))
    return list
      .filter(row => row.games >= floor)
      .map((row) => {
        const [low, high] = boundsOf(row)
        return { row, low, high }
      })
  })

  const winsAgainst = computed<SubjectMatchupItem[]>(() => reliableRows.value
    .filter(({ row }) => row.winRate > 0.505)
    .sort((a, b) => {
      const aEnemy = enemySet.value.has(a.row.opponentChampionId) ? 1 : 0
      const bEnemy = enemySet.value.has(b.row.opponentChampionId) ? 1 : 0
      return bEnemy - aEnemy || b.low - a.low || b.row.games - a.row.games
    })
    .slice(0, 5)
    .map(({ row }) => ({
      championId: row.opponentChampionId,
      winRate: row.winRate,
      games: row.games,
      inEnemyTeam: enemySet.value.has(row.opponentChampionId),
    })))

  const counters = computed<SubjectMatchupItem[]>(() => reliableRows.value
    .filter(({ row }) => row.winRate < 0.495)
    .sort((a, b) => {
      const aEnemy = enemySet.value.has(a.row.opponentChampionId) ? 1 : 0
      const bEnemy = enemySet.value.has(b.row.opponentChampionId) ? 1 : 0
      return bEnemy - aEnemy || a.high - b.high || b.row.games - a.row.games
    })
    .slice(0, 5)
    .map(({ row }) => ({
      championId: row.opponentChampionId,
      winRate: row.winRate,
      games: row.games,
      inEnemyTeam: enemySet.value.has(row.opponentChampionId),
    })))

  return { winsAgainst, counters, pending }
}
