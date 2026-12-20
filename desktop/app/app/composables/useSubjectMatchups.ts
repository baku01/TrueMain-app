import { computed, ref, watch } from 'vue'
import type { Ref } from 'vue'
import type { ChampionMatchups } from '#shared/types/champions/matchups'
import { COUNTER_MIN_GAMES } from '~/utils/draft-counters'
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

/**
 * Reads cached matchups (`activeProvider().matchups`) for the currently inspected
 * or selected champion in Draft and splits them into reliable `winsAgainst`
 * (> 50% WR) and `counters` (< 50% WR), flagging champions already picked on the enemy side.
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

  const winsAgainst = computed<SubjectMatchupItem[]>(() => {
    const list = active.value?.matchups ?? []
    return list
      .filter(row => row.games >= COUNTER_MIN_GAMES && row.winRate > 0.5)
      .sort((a, b) => {
        const aEnemy = enemySet.value.has(a.opponentChampionId) ? 1 : 0
        const bEnemy = enemySet.value.has(b.opponentChampionId) ? 1 : 0
        return bEnemy - aEnemy || b.winRateLowerBound - a.winRateLowerBound || b.games - a.games
      })
      .slice(0, 5)
      .map(row => ({
        championId: row.opponentChampionId,
        winRate: row.winRate,
        games: row.games,
        inEnemyTeam: enemySet.value.has(row.opponentChampionId),
      }))
  })

  const counters = computed<SubjectMatchupItem[]>(() => {
    const list = active.value?.matchups ?? []
    return list
      .filter(row => row.games >= COUNTER_MIN_GAMES && row.winRate < 0.5)
      .sort((a, b) => {
        const aEnemy = enemySet.value.has(a.opponentChampionId) ? 1 : 0
        const bEnemy = enemySet.value.has(b.opponentChampionId) ? 1 : 0
        return bEnemy - aEnemy || a.winRateUpperBound - b.winRateUpperBound || b.games - a.games
      })
      .slice(0, 5)
      .map(row => ({
        championId: row.opponentChampionId,
        winRate: row.winRate,
        games: row.games,
        inEnemyTeam: enemySet.value.has(row.opponentChampionId),
      }))
  })

  return { winsAgainst, counters, pending }
}
