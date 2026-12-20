import { computed, ref, watch } from 'vue'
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
) {
  const answers = typeof useState === 'function'
    ? useState<Record<string, ChampionMatchups | null>>('draft-subject-matchups', () => ({}))
    : ref<Record<string, ChampionMatchups | null>>({})

  const key = computed(() => (championId.value !== null && position.value
    ? `${championId.value}-${position.value}-${eloBracket.value ?? ''}`
    : null))

  function request(id: number, pos: string, requestKey: string, attempt = 0) {
    if (typeof window === 'undefined') return
    void activeProvider().matchups(id, { position: pos, eloBracket: eloBracket.value ?? undefined }).catch(() => null)
      .then((answer) => {
        if (answer?.matchups.length) answers.value = { ...answers.value, [requestKey]: answer }
        else if (attempt < RETRIES) setTimeout(() => request(id, pos, requestKey, attempt + 1), RETRY_MS * (attempt + 1))
      })
  }

  watch([championId, position, key], ([id, pos, requestKey]) => {
    if (id === null || !pos || !requestKey || requestKey in answers.value) return
    answers.value = { ...answers.value, [requestKey]: null }
    request(id, pos, requestKey)
  }, { immediate: true })

  const active = computed(() => (key.value ? answers.value[key.value] ?? null : null))
  const pending = computed(() => key.value !== null && active.value === null)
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
