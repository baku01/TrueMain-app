import type { ChampionMatchups } from '#shared/types/champions/matchups'
import type { TeamRow } from '~/types/draft'
import type { DraftState } from '~/types/lcu'
import type { EnemyCounter } from '~/utils/draft-counters'
import { enemyCounters } from '~/utils/draft-counters'
import { readDraftMatchups, useDraftReads } from '~/composables/useSubjectMatchups'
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
  /** By `enemy-lane-bracket`. */
  const answers = useState<Record<string, ChampionMatchups>>('draft-enemy-matchups', () => ({}))

  const asked = computed(() => enemyRows.value.flatMap(row =>
    row.championId !== null && row.lane
      ? [{ championId: row.championId, key: `${row.championId}-${row.lane}-${eloBracket.value ?? ''}`, lane: row.lane, eloBracket: eloBracket.value ?? undefined }]
      : []))

  useDraftReads(asked, async ({ championId, key, lane, eloBracket }) => {
    if (answers.value[key]) return () => {}
    const answer = await readDraftMatchups(key, championId, lane, eloBracket)
    if (!answer?.matchups.length) return null
    return () => { answers.value[key] = answer }
  }, RETRIES, RETRY_MS)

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
