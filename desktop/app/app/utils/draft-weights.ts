import { NEUTRAL, metaScore, rateScore, shrunkRate } from '~/utils/draft-categories'

/**
 * The pick suggestions' weights, as Blitz weighs them ("Suggestion Weights",
 * its champion select): four categories — the champion's strength in the
 * meta, how it fares against the lane opponent, how it fits the team, and the
 * player's own comfort on it — that always total 100%, and a floor on the
 * player's mastery relative to their top champion. The values are Blitz's own
 * (its renderer, node 172). The player no longer tunes them
 * (`useSuggestionWeights`): every pick is ranked under Balanced.
 *
 * Each category is read 0–1 (`utils/draft-categories`); a suggestion's total
 * is each category times its weight, summed — what the card's breakdown
 * shows. A pick made before the lane opponent is known gives up its
 * counter-pick risk (`utils/draft-risk`) from the counter category, after
 * LoLTheory.
 *
 * Blitz splits its counter category between the matchup's game and lane win
 * rates; the sources' draft answers carry the game's only, so the split is
 * not offered.
 */

export const WEIGHT_KEYS = ['meta', 'counter', 'teamFit', 'comfort'] as const
export type WeightKey = typeof WEIGHT_KEYS[number]
export type SuggestionWeights = Record<WeightKey, number>

/** Blitz's default mix ("Balanced"): its four signals weighed 0.75, 1.2, 0.4 and 1, over their sum. */
export const BALANCED: SuggestionWeights = { meta: 0.75 / 3.35, counter: 1.2 / 3.35, teamFit: 0.4 / 3.35, comfort: 1 / 3.35 }

export interface WeightSettings {
  weights: SuggestionWeights
  /** 0–100: a pick needs at least this share of the top champion's mastery level. */
  minMastery: number
}

export const DEFAULT_SETTINGS: WeightSettings = { weights: { ...BALANCED }, minMastery: 0 }

const clamp01 = (value: number) => Math.min(Math.max(value, 0), 1)
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)

/** The weights as shares of their sum; anything unusable (negative, missing, all zero) falls back to Balanced. */
export function normalized(weights: Partial<Record<WeightKey, unknown>>): SuggestionWeights {
  let values = WEIGHT_KEYS.map(key => (finite(weights[key]) ? Math.max(weights[key] as number, 0) : BALANCED[key]))
  let sum = values.reduce((total, value) => total + value, 0)
  if (sum <= 0) {
    values = WEIGHT_KEYS.map(key => BALANCED[key])
    sum = 1
  }
  return Object.fromEntries(WEIGHT_KEYS.map((key, index) => [key, values[index]! / sum])) as SuggestionWeights
}

/** A mastery floor kept to a whole percent, 0–100. */
const masteryFloor = (value: unknown) => (finite(value) ? Math.min(Math.max(Math.round(value), 0), 100) : 0)

/** Settings read back from storage: whatever it held, made usable. */
export function settingsOf(raw: unknown): WeightSettings {
  const stored = raw && typeof raw === 'object' ? raw as Partial<WeightSettings> : {}
  return { weights: normalized(stored.weights ?? {}), minMastery: masteryFloor(stored.minMastery) }
}

/**
 * Whether a champion clears the mastery floor: its mastery level at least
 * `minMastery` percent of the player's top level. Nothing to compare with (no
 * floor, no mastery read) lets every champion through.
 */
export function clearsMastery(level: number | null | undefined, topLevel: number, minMastery: number): boolean {
  const floor = masteryFloor(minMastery)
  if (!floor || !(topLevel > 0)) return true
  return Math.max(level ?? 0, 0) >= (topLevel * floor) / 100
}

// ─── The total ──────────────────────────────────────────────────────────────

/**
 * How much the lane matchup and the rest of the enemy team count in a pick's
 * matchup, in win-rate deltas: the sources' order's weights
 * (`utils/draft-scoring`), the same here so the weighted order and the
 * source's read the enemies alike. A part not measured adds nothing, so the
 * blend moves smoothly as the lane opponent's matchups come in.
 */
export const LANE_WEIGHT = 1
export const ENEMY_TEAM_WEIGHT = 0.5

export interface WeightedInput {
  /** The champion's win rate on the lane, its players' experience taken out where Blitz measured it, and its games (0 or null when the source counts none); null when it is not tiered there. */
  winRate: number | null
  games: number | null
  /** Its win rate against the lane opponent minus what its own rate and the opponent's predict (`utils/draft-scoring`), and the games. */
  matchupDelta: number
  matchupGames: number
  /**
   * What our allies add to it: the mean of their deltas, each already shrunk
   * by its games (`utils/draft-scoring`). The games, summed over other pairs,
   * are no sample size: read only as whether anything was measured (0 is not).
   */
  synergyDelta: number
  synergyGames: number
  /** Weighted mean shrunk delta against enemies outside our lane (`utils/draft-scoring`); its games, like the synergy's, only say it was measured. */
  enemyDelta?: number
  enemyGames?: number
  /**
   * A heuristic nudge for the team's damage mix (`compBalanceDelta`), in
   * win-rate points: added to the team fit but never measured — the part is
   * flagged `heuristic`, not `measured`, when it alone moves it.
   */
  compDelta?: number
  /** `comfortScore`, null when nothing is known of the player on it. */
  comfort: number | null
  /** The chance the matchup's opponent is our lane opponent (the solver's, 1 when pinned); the matchup counts that much. Absent is sure. */
  matchupConfidence?: number
  /** `counterRisk`: what a counter-pick may cost it, in win-rate points (0.01 is one), already weighed by the chance the opponent is still to come. */
  counterRisk?: number
}

/**
 * Each category 0–1, its points (the category times its weight), whether
 * anything was measured behind it — an unmeasured one reads even — and
 * whether a heuristic moved it (the team fit's damage mix). The counter
 * category is the API's lane blend, `0.5 + Lane × c × lane delta + Enemy ×
 * enemy delta` (`LANE_WEIGHT`, `ENEMY_TEAM_WEIGHT`): the matchup counts as sure
 * as its opponent is ours (`matchupConfidence`), and the blind part is the
 * counter-pick risk, which carries its (1 − c) already (`counterRisk`) —
 * weighed there, never again here. The risk comes off the category's win rate
 * before it is placed on the band, so the total is the points summed less the
 * points it takes: one point of risk is 0.05 of the category, under Balanced
 * (counter 35.8%) 1.8 points of 100.
 */
export interface WeightedScore {
  total: number
  parts: Record<WeightKey, { value: number, weight: number, points: number, measured: boolean, heuristic: boolean }>
  risk: { rate: number, points: number }
}

export function weightedScore(input: WeightedInput, settings: SuggestionWeights): WeightedScore {
  const weights = normalized(settings)
  const confidence = finite(input.matchupConfidence) ? clamp01(input.matchupConfidence) : 1
  const hasLane = input.matchupGames > 0 && confidence > 0
  const laneDelta = hasLane ? confidence * (shrunkRate(NEUTRAL + input.matchupDelta, input.matchupGames) - NEUTRAL) : 0
  const hasEnemyTeam = (input.enemyGames ?? 0) > 0 && finite(input.enemyDelta)
  // The enemy delta is already shrunk per enemy; one sum for every state of the draft, so reading the lane opponent
  // adds its delta instead of re-weighing what the rest of the team said.
  const matchup = NEUTRAL + LANE_WEIGHT * laneDelta + ENEMY_TEAM_WEIGHT * (hasEnemyTeam ? input.enemyDelta! : 0)
  const rate = finite(input.counterRisk) ? Math.max(input.counterRisk, 0) : 0
  const hasSynergy = input.synergyGames > 0 && finite(input.synergyDelta)
  const compDelta = finite(input.compDelta) ? input.compDelta : 0
  const hasComp = compDelta !== 0
  const teamDelta = (hasSynergy ? input.synergyDelta : 0) + compDelta
  const values: Record<WeightKey, number> = {
    meta: metaScore(input.winRate, input.games),
    counter: rateScore(matchup),
    // Already shrunk per ally: shrinking the mean again by the summed games would count the sample twice.
    teamFit: hasSynergy || hasComp ? rateScore(NEUTRAL + teamDelta) : NEUTRAL,
    comfort: input.comfort ?? NEUTRAL,
  }
  const measured: Record<WeightKey, boolean> = {
    meta: finite(input.winRate),
    counter: hasLane || hasEnemyTeam || rate > 0,
    // The damage-mix nudge is a rule of thumb, not a measure: it alone leaves the part unmeasured, flagged heuristic.
    teamFit: hasSynergy,
    comfort: input.comfort !== null,
  }
  const heuristic = (key: WeightKey) => key === 'teamFit' && hasComp
  const parts = Object.fromEntries(WEIGHT_KEYS.map(key => [key, { value: values[key], weight: weights[key], points: values[key] * weights[key], measured: measured[key], heuristic: heuristic(key) }])) as WeightedScore['parts']
  const risk = { rate, points: (values.counter - rateScore(matchup - rate)) * weights.counter }
  return { total: clamp01(WEIGHT_KEYS.reduce((sum, key) => sum + parts[key].points, 0) - risk.points), parts, risk }
}
