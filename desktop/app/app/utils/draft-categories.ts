/**
 * The four categories of a pick suggestion (`utils/draft-weights`), each read
 * 0–1, 0.5 when nothing is known of it, the way Blitz reads them: a win rate
 * pulled toward an even one by its games, then placed on one band for every
 * category — 40% reads 0, 60% reads 1 (`RATE_BAND`) —, so a point of win rate
 * moves each category as far and the weights alone say what counts more;
 * comfort as the mean of how familiar the champion is (mastery, games, how
 * recently) and how the player wins on it against what the lane expects.
 *
 * The meta category is TrueMain's reading, after LoLTheory's: the champion's
 * win rate with its players' experience taken out (`utils/draft-experience`)
 * on the shared band where Blitz reads its tier (an untiered champion, D
 * there, reads even here).
 */

const clamp01 = (value: number) => Math.min(Math.max(value, 0), 1)
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)

/** Unknown is even. */
export const NEUTRAL = 0.5
/**
 * Games that pull a win-rate delta halfway back to zero (`delta × n / (n + k)`),
 * for every matchup, strength and synergy delta the draft reads: the k the API's
 * back-test settled on (`Tools/DraftEvaluation`, k = 400 — decisions,
 * product-matchups), one constant so the source's order and the weighted one shrink alike.
 */
export const DELTA_SHRINK_GAMES = 400

/**
 * What a delta keeps when the source gives its rate but not the games behind
 * it (Tencent's tier list): half, what `DELTA_SHRINK_GAMES` games keep — the
 * prior's own weight, no more. A rate of unknown sample is neither taken
 * whole, as if it rested on every game, nor dropped; inventing a count for it
 * would show that count as a fact.
 */
export const UNKNOWN_SAMPLE_KEEP = 0.5

/** A win-rate delta pulled toward zero by how few games it rests on; null games is a sample of unknown size (`UNKNOWN_SAMPLE_KEEP`), 0 none at all. */
export const shrinkDelta = (delta: number, games: number | null) =>
  games === null ? delta * UNKNOWN_SAMPLE_KEEP : games > 0 ? delta * (games / (games + DELTA_SHRINK_GAMES)) : 0

/** 0 at `low`, 1 at `high`, linear between. */
const band = (value: number, low: number, high: number) => (value <= low ? 0 : value >= high ? 1 : (value - low) / (high - low))

/** A win rate pulled toward an even one by how few games it rests on; none at all is even. */
export function shrunkRate(rate: number, games: number): number {
  if (!finite(rate) || !(games > 0)) return NEUTRAL
  return NEUTRAL + shrinkDelta(clamp01(rate) - NEUTRAL, games)
}

/**
 * How far from an even 50% a win rate reads 0 or 1, for every category: ten
 * points. One band, so the weights alone set what a point is worth — a point
 * moves any category by 0.05. The meta category once had its own, Blitz's
 * tier spread (46.3% D to 52.5% S): a point there moved it 0.16, three times
 * the counter's, so under Balanced the meta outweighed the counter per point
 * whatever the sliders said, and every champion past 52.5% read the same.
 * Ten points is wide enough that no lane rate (Emerald+, 16.22: 43% to 56%) nor
 * a shrunk matchup or synergy delta reaches either end.
 */
export const RATE_BAND = 0.1

/** A win rate on the shared band: 40% 0, 50% 0.5, 60% 1 (`RATE_BAND`). */
export const rateScore = (rate: number) => band(rate, NEUTRAL - RATE_BAND, NEUTRAL + RATE_BAND)


/**
 * The meta category: the lane win rate on the shared band (`rateScore`),
 * pulled toward even by its games — a source that counts none (Tencent) by
 * `UNKNOWN_SAMPLE_KEEP`. An untiered champion reads even, as every unmeasured
 * category does: its games there are too few to list, and a row of ten games
 * would be pulled to even anyway — reading it as D (Blitz's way) would make
 * zero games worse than ten.
 */
export function metaScore(rate: number | null, games: number | null): number {
  if (!finite(rate)) return NEUTRAL
  return rateScore(NEUTRAL + shrinkDelta(clamp01(rate) - NEUTRAL, games !== null && games > 0 ? games : null))
}

export interface ComfortInput {
  /** Mastery points on the champion, when known. */
  points?: number | null
  /** Mastery level, read when there are no points. */
  level?: number | null
  /** Games on the champion among those read, and the wins of them. */
  games?: number | null
  wins?: number | null
  /** Epoch ms of the last game on it. */
  lastPlayedAt?: number | null
  /** What a game on it is expected to win: its lane win rate. */
  expectedWinRate?: number | null
  now?: number
}

const DAY_MS = 86_400_000

/** The mean of what is known, each part with its weight. */
const weighted = (parts: { score: number, weight: number }[]) => {
  const weight = parts.reduce((sum, part) => sum + part.weight, 0)
  return weight ? parts.reduce((sum, part) => sum + clamp01(part.score) * part.weight, 0) / weight : null
}

/**
 * How familiar the champion is to the player, 0–1, null when nothing is
 * known: mastery points on a log scale up to 100,000 (or the level up to 10),
 * games up to twenty on the same scale, and how recently — halved every 90
 * days — weighed 45%, 40% and 15%.
 */
export function familiarity(input: ComfortInput): number | null {
  const parts: { score: number, weight: number }[] = []
  if (finite(input.points) && input.points >= 0) parts.push({ score: Math.log1p(input.points) / Math.log1p(100_000), weight: 0.45 })
  else if (finite(input.level) && input.level > 0) parts.push({ score: band(input.level, 0, 10), weight: 0.45 })
  if (finite(input.games) && input.games >= 0) parts.push({ score: Math.log1p(input.games) / Math.log1p(20), weight: 0.4 })
  if (finite(input.lastPlayedAt) && input.lastPlayedAt > 0) {
    const days = Math.max((input.now ?? Date.now()) - input.lastPlayedAt, 0) / DAY_MS
    parts.push({ score: 2 ** (-days / 90), weight: 0.15 })
  }
  return weighted(parts)
}

/**
 * How the player wins on the champion against what the lane expects, 0–1,
 * null without a game: the wins pulled toward the expected rate by twenty
 * games, five points under it 0, five over it 1 — half the shared band
 * (`RATE_BAND`), since the comfort category is the mean of this and
 * familiarity: a point still moves the category 0.05, as it moves the others.
 */
export function winsOverExpected(input: ComfortInput): number | null {
  const games = input.games
  if (!finite(games) || games <= 0) return null
  const wins = Math.min(Math.max(input.wins ?? 0, 0), games)
  const expected = finite(input.expectedWinRate) ? clamp01(input.expectedWinRate) : NEUTRAL
  return band((wins + 20 * expected) / (games + 20) - expected, -RATE_BAND / 2, RATE_BAND / 2)
}

/** The comfort category: familiarity and performance, the mean of the ones known; null when neither is. */
export function comfortScore(input: ComfortInput): number | null {
  return weighted([familiarity(input), winsOverExpected(input)].filter(finite).map(score => ({ score, weight: 1 })))
}
