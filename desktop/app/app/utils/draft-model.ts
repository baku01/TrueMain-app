import { ENEMY_TEAM_WEIGHT, LANE_WEIGHT } from '~/utils/draft-weights'
import { NEUTRAL, shrinkDelta, shrunkRate } from '~/utils/draft-categories'

const EPSILON = 1e-4
const clampProb = (p: number) => Math.min(Math.max(p, EPSILON), 1 - EPSILON)

/** Log-odds transform `ln(p / (1 - p))` so independent draft effects combine bounded in (0, 1). */
export const logit = (p: number): number => {
  const c = clampProb(p)
  return Math.log(c / (1 - c))
}

/** Inverse logit `1 / (1 + e^-z)`. */
export const sigmoid = (z: number): number => 1 / (1 + Math.exp(-z))

/** Converts a win-rate delta around `baseline` into its local log-odds shift `logit(b + d) - logit(b)`. */
export function deltaToLogit(delta: number, baseline = NEUTRAL): number {
  if (!Number.isFinite(delta) || delta === 0) return 0
  const b = clampProb(baseline)
  return logit(b + delta) - logit(b)
}

export interface DraftProjectionInput {
  /** Champion's lane tier win rate (0..1), or null if untiered. */
  winRate: number | null
  /** Games behind the champion's tier row. */
  games: number | null
  /** LoLTheory fixed-experience win-rate adjustment on this lane (e.g. -0.015). */
  experienceShift?: number | null
  /** Solver confidence that the guessed enemy is our lane opponent (0..1). */
  laneOpponentConfidence?: number
  /** Raw unshrunk `delta2` against lane opponent, and games behind it. */
  matchupDelta?: number
  matchupGames?: number
  /** Cross-lane shrunk delta against the rest of the enemy team. */
  enemyDelta?: number
  enemyGames?: number
  /** Measured shrunk synergy delta with current allies. */
  synergyDelta?: number
  synergyGames?: number
  /** Composition/damage balance nudge + team-fit delta. */
  compDelta?: number
  teamFitDelta?: number
  teamFitGames?: number
  /** Blind-pick counter-pick downside risk (0..1 rate points). */
  counterRisk?: number
}

export interface DraftProjection {
  /** Fixed-experience, Empirical-Bayes shrunk lane baseline win rate. */
  baseWinRate: number
  /** Log-odds combined draft win probability accounting for enemy draft, ally draft, and counter risk. */
  projectedWinRate: number
  /** Overall draft win-rate lift vs fixed-experience baseline (`projectedWinRate - baseWinRate`). */
  netDraftDelta: number
  /** Shrunk & confidence-weighted impact against enemy team (lane + cross-lane). */
  enemyNetDelta: number
  /** Shrunk synergy + composition impact with ally team. */
  teamNetDelta: number
  /** Counter-pick exposure penalty when enemy draft still has open picks. */
  riskDelta: number
}

/**
 * Projects a candidate champion's win probability in the live draft by combining
 * fixed-experience lane strength with Empirical-Bayes shrunk matchup/synergy
 * deltas and blind-pick risk in log-odds (`logit`) space (`product-synergies` #922 + LoLTheory).
 */
export function projectDraftPick(input: DraftProjectionInput): DraftProjection {
  const rawBase = input.winRate !== null && Number.isFinite(input.winRate)
    ? clampProb(input.winRate + (input.experienceShift ?? 0))
    : NEUTRAL
  const baseWinRate = input.games !== null && input.games > 0
    ? shrunkRate(rawBase, input.games)
    : input.winRate !== null ? NEUTRAL + shrinkDelta(rawBase - NEUTRAL, null) : NEUTRAL

  const conf = Math.min(Math.max(input.laneOpponentConfidence ?? 1, 0), 1)
  const laneDelta = (input.matchupGames ?? 0) > 0 && conf > 0
    ? conf * shrinkDelta(input.matchupDelta ?? 0, input.matchupGames ?? 0)
    : 0
  const crossEnemyDelta = (input.enemyGames ?? 0) > 0 && Number.isFinite(input.enemyDelta)
    ? input.enemyDelta!
    : 0
  const enemyNetDelta = LANE_WEIGHT * laneDelta + ENEMY_TEAM_WEIGHT * crossEnemyDelta

  const allySynergy = (input.synergyGames ?? 0) > 0 && Number.isFinite(input.synergyDelta)
    ? input.synergyDelta!
    : 0
  const comp = (input.compDelta ?? 0) + ((input.teamFitGames ?? 0) > 0 ? (input.teamFitDelta ?? 0) * 0.5 : 0)
  const teamNetDelta = allySynergy + comp

  const riskDelta = Number.isFinite(input.counterRisk) ? Math.max(input.counterRisk!, 0) : 0

  const z = logit(baseWinRate)
    + deltaToLogit(enemyNetDelta, baseWinRate)
    + deltaToLogit(teamNetDelta, baseWinRate)
    - deltaToLogit(riskDelta, baseWinRate)

  const projectedWinRate = sigmoid(z)
  return {
    baseWinRate,
    projectedWinRate,
    netDraftDelta: projectedWinRate - baseWinRate,
    enemyNetDelta,
    teamNetDelta,
    riskDelta,
  }
}
