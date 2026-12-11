import type { ChampionMatchups } from '#shared/types/champions/matchups'
import type { TeamRow } from '~/types/draft'
import type { DraftState } from '~/types/lcu'
import type { EnemyCounter } from '~/utils/draft-counters'
import { enemyCounters } from '~/utils/draft-counters'
import { activeProvider } from '~/utils/sources'
import { keepIfSame } from '~/utils/stable'

/**
 * Each enemy's counters on the lane it holds, keyed by the enemy's champion id:
 * its matchups read from every source as one (`activeProvider`, averaged
 * without counting a game twice) once per champion, lane and bracket and
 * kept for the session, and the counters re-read from them as champions are
 * picked and banned. An enemy with no lane yet has none.
 */
/** How often, and how long apart (growing), an enemy's matchups are asked again when no source answered. */
const RETRIES = 3
const RETRY_MS = 4000

export function useEnemyCounters(
  draft: Ref<DraftState>,
  enemyRows: Ref<TeamRow[]>,
  eloBracket: Ref<string | null>,
) {
  /** By `enemy-lane-bracket`; null once asked and not answered. */
  const answers = useState<Record<string, ChampionMatchups | null>>('draft-enemy-matchups', () => ({}))

  const asked = computed(() => enemyRows.value.flatMap(row =>
    row.championId !== null && row.lane
      ? [{ championId: row.championId, key: `${row.championId}-${row.lane}-${eloBracket.value ?? ''}`, lane: row.lane }]
      : []))

  /**
   * One enemy's matchups, asked again a few times when neither source
   * answered — five enemies read at once in champion select, a source slow or
   * refusing one of them, which then never showed its counters that session.
   */
  function request(championId: number, key: string, lane: string, attempt = 0) {
    const query = { position: lane, eloBracket: eloBracket.value ?? undefined }
    void activeProvider().matchups(championId, query).catch(() => null)
      .then((answer) => {
        if (answer?.matchups.length) answers.value = { ...answers.value, [key]: answer }
        else if (attempt < RETRIES) setTimeout(() => request(championId, key, lane, attempt + 1), RETRY_MS * (attempt + 1))
      })
  }

  watch(asked, (current) => {
    for (const { championId, key, lane } of current) {
      if (key in answers.value) continue
      answers.value = { ...answers.value, [key]: null }
      request(championId, key, lane)
    }
  }, { immediate: true })

  // The draft is replaced on every client push, the timer's included: the set and the counters
  // keep their previous value while they read the same, so the counters are not re-ranked, nor
  // the enemy column re-rendered, every second (`keepIfSame`).
  const unavailable = computed<Set<number>>(previous => keepIfSame(previous, new Set([
    ...draft.value.allyChampions,
    ...draft.value.enemyChampions,
    ...draft.value.allyBans,
    ...draft.value.enemyBans,
    ...draft.value.myTeam.flatMap(slot => (slot.championId && slot.locked ? [slot.championId] : [])),
  ])))

  return computed<Map<number, EnemyCounter[]>>(previous => keepIfSame(previous, new Map(asked.value.flatMap(({ championId, key }) => {
    const answer = answers.value[key]
    return answer ? [[championId, enemyCounters(answer.matchups, unavailable.value)] as const] : []
  }))))
}
