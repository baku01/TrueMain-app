import type { Ref } from 'vue'
import type { TierEntry } from '~/composables/useTierList'
import type { DraftCandidate, DraftSuggestionItem } from '~/types/draft'
import type { DraftProjection } from '~/utils/draft-model'
import type { WeightedScore } from '~/utils/draft-weights'
import { shiftOf } from '~/utils/draft-experience'
import { projectDraftPick } from '~/utils/draft-model'

/**
 * Each suggested pick's win rate in this draft (`projectDraftPick`): its lane
 * rate, shrunk by its games and the player's experience, moved by the
 * measured matchup, enemy, ally and team-fit deltas and the counter-pick risk.
 * One map for the screen, so the ranked list and the inspector say the same
 * figure for the same pick — they used to show the raw lane rate in one and
 * the projection in the other.
 */
export function useDraftProjections(
  items: Ref<DraftSuggestionItem[]>,
  position: Ref<string>,
  options: {
    entryOf: (championId: number, position: string) => TierEntry | null
    candidates: Ref<DraftCandidate[]>
    weighted: Ref<Map<number, WeightedScore> | null>
    laneOpponentConfidence: Ref<number>
  },
) {
  const shifts = useExperienceShifts()
  const byId = computed(() => new Map(options.candidates.value.map(candidate => [candidate.championId, candidate])))

  return computed(() => new Map<number, DraftProjection>(items.value.map((item) => {
    const entry = options.entryOf(item.championId, position.value)
    const candidate = byId.value.get(item.championId)
    return [item.championId, projectDraftPick({
      winRate: entry?.winRate ?? null,
      games: entry?.games ?? null,
      experienceShift: shiftOf(shifts.value, item.championId, position.value),
      laneOpponentConfidence: options.laneOpponentConfidence.value,
      matchupDelta: candidate?.matchupDelta ?? 0,
      matchupGames: candidate?.matchupGames ?? 0,
      enemyDelta: candidate?.enemyDelta ?? 0,
      enemyGames: candidate?.enemyGames ?? 0,
      synergyDelta: candidate?.synergyDelta ?? 0,
      synergyGames: candidate?.synergyGames ?? 0,
      teamFitDelta: candidate?.teamFitDelta ?? 0,
      teamFitGames: candidate?.teamFitGames ?? 0,
      counterRisk: options.weighted.value?.get(item.championId)?.risk.rate ?? 0,
    })]
  })))
}
