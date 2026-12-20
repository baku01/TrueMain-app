import type { ChampionMatchupEntry } from '#shared/types/champions/matchups'
import { wilson } from '~/utils/blitz/stats'

export interface EnemyCounter {
  championId: number
  /** The counter's win rate against the enemy, 0–1. */
  winRate: number
  games: number
}

/** Absolute floor below which a matchup is noise, and minimum share of the enemy's lane sample (`product-matchups.md` #1087). */
export const COUNTER_MIN_GAMES = 40
export const COUNTER_MIN_SHARE = 0.005

const ceilingOf = (row: ChampionMatchupEntry) =>
  row.winRateUpperBound < 1 ? row.winRateUpperBound : wilson(Math.round(row.winRate * row.games), row.games)[1]

/**
 * The champions that beat an enemy on its lane, read from the enemy's own
 * matchups: ranked on the enemy's Wilson ceiling, lowest first, and gated by
 * both `COUNTER_MIN_GAMES` and `COUNTER_MIN_SHARE` (0.5% of total games) so
 * 50-game off-meta pairings cannot outrank genuine counters on popular lanes.
 */
export function enemyCounters(matchups: ChampionMatchupEntry[], unavailable: Set<number>, limit = 3): EnemyCounter[] {
  const totalGames = matchups.reduce((sum, row) => sum + Math.max(row.games, 0), 0)
  const floor = Math.max(COUNTER_MIN_GAMES, Math.round(totalGames * COUNTER_MIN_SHARE))
  return matchups
    .filter(row => row.games >= floor && row.winRate < 0.5 && !unavailable.has(row.opponentChampionId))
    .sort((a, b) => ceilingOf(a) - ceilingOf(b) || b.games - a.games)
    .slice(0, limit)
    .map(row => ({ championId: row.opponentChampionId, winRate: 1 - row.winRate, games: row.games }))
}
