import type { DraftRecommendation } from '~/types/draft'
import type { DraftState } from '~/types/lcu'
import type { CounterRow } from '~/utils/counters'
import { counterRisk, laneOdds, medianRisk, unknownOpponent } from '~/utils/draft-risk'
import { useDraftReads } from '~/composables/useSubjectMatchups'
import { keepIfSame } from '~/utils/stable'
import { readCounters } from '~/utils/sources/counters'

/** Reads asked again after a failure, the first a second later, the next two. */
const RETRIES = 2
const RETRY_MS = 1_000

/**
 * Each candidate's counter-pick risk (`utils/draft-risk`), by champion, on the
 * 0–1 scale — none while the lane opponent is known. A candidate's matchups
 * are read of the counters' source (`readCounters`: the picked one when it
 * scores matchups, else Blitz, then lolalytics) once per champion and lane and
 * kept for the session, and only while the risk counts: `enabled` off (Jev
 * ranks the picks) or the lane opponent in, nothing is asked. A failed read is
 * asked again a couple of times, further apart each time; a candidate whose
 * matchups never came is given the median risk of the ones that did — not
 * none, which would rank the one unread pick as the safest blind.
 */
export function useDraftRisk(draft: Ref<DraftState>, recommendation: Ref<DraftRecommendation | null>, enabled: Ref<boolean>) {
  const { laneEntries } = useTierList()
  const answers = useState<Record<string, CounterRow[]>>('draft-risk-matchups', () => ({}))
  const batch = new Map<string, CounterRow[]>()
  let flush: ReturnType<typeof setTimeout> | undefined

  const unknown = computed(() => {
    const answer = recommendation.value
    const opponent = answer?.laneOpponentChampionId ?? null
    const lane = answer?.enemyLanes.find(entry => entry.championId === opponent)
    return unknownOpponent(draft.value.enemyChampions.length, opponent === null ? null : { confidence: answer!.laneOpponentConfidence, pinned: lane?.pinned ?? false })
  })

  const position = computed(() => draft.value.myPosition)
  const asked = computed(() => (enabled.value && unknown.value > 0 && position.value
    ? (recommendation.value?.candidates ?? []).map(candidate => ({ championId: candidate.championId, lane: position.value!, key: `${candidate.championId}-${position.value}` }))
    : []))

  // A burst of answers should re-rank the list only once. Cache only actual
  // measurements, so an empty answer still inherits the median.
  useDraftReads(asked, async ({ championId, key, lane }) => {
    if (answers.value[key]?.length || batch.has(key)) return () => {}
    const { rows } = await readCounters(championId, lane)
    if (!rows.length) return null
    return () => {
      batch.set(key, rows)
      flush ??= setTimeout(() => {
        answers.value = { ...answers.value, ...Object.fromEntries(batch) }
        batch.clear()
        flush = undefined
      }, 50)
    }
  }, RETRIES, RETRY_MS)
  onScopeDispose(() => clearTimeout(flush))

  /** Who the lane may still bring: neither side's picks nor the bans. */
  const odds = computed<Map<number, number>>(previous => keepIfSame(previous, laneOdds(laneEntries(position.value), new Set([
    ...draft.value.allyChampions,
    ...draft.value.enemyChampions,
    ...draft.value.allyBans,
    ...draft.value.enemyBans,
    ...draft.value.myTeam.flatMap(slot => (slot.championId && slot.locked ? [slot.championId] : [])),
  ]))))

  // A new opponent distribution or confidence changes all scores. Another
  // candidate's answer changes only its own score and the fallback median.
  const riskOf = computed(() => {
    const chances = odds.value
    const factor = unknown.value
    const scores = new Map<string, number>()
    return (key: string, championId: number, rows: CounterRow[]) => {
      const cached = scores.get(key)
      if (cached !== undefined) return cached
      const risk = counterRisk(championId, chances, rows, factor)
      scores.set(key, risk)
      return risk
    }
  })

  return computed(() => {
    const known = new Map<number, number>(asked.value.flatMap(({ championId, key }) => {
      const rows = answers.value[key]
      return rows?.length ? [[championId, riskOf.value(key, championId, rows)]] : []
    }))
    if (!known.size) return known
    const median = medianRisk([...known.values()])
    return new Map<number, number>(asked.value.map(({ championId }) => [championId, known.get(championId) ?? median]))
  })
}
