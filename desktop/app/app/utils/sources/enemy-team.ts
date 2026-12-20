import { lolalyticsLane, readLolalyticsBuild } from '~/utils/sources/lolalytics'

/**
 * How each candidate on our lane fares against an enemy on another lane
 * (`build-full`'s `enemy` table on lolalytics): one read per enemy (already
 * cached for the session and shared with build views), returning `delta2`
 * flipped to our candidate's side — observed minus expected win rate over
 * both champions' own rates.
 */

/** Minimum cross-lane games before an enemy-team pair is counted (`product-matchups.md` noise guard). */
const MIN_CROSS_LANE_GAMES = 80

const tables = new Map<string, Promise<Map<number, { delta: number, games: number }> | null>>()
const MAX_TABLES = 60

export function readEnemyMatchups(
  enemyId: number,
  enemyPosition: string,
  ourPosition: string,
  eloBracket: string | null,
): Promise<Map<number, { delta: number, games: number }> | null> {
  const key = `${enemyId}:${enemyPosition}:${ourPosition}:${eloBracket ?? 'ALL'}`
  const cached = tables.get(key)
  if (cached) return cached
  if (tables.size >= MAX_TABLES) tables.clear()
  const read = readLolalyticsBuild(enemyId, enemyPosition, eloBracket ?? undefined)
    .then((build) => {
      const rows = build?.enemy?.[lolalyticsLane(ourPosition)]
      if (!rows?.length) return null
      const map = new Map<number, { delta: number, games: number }>()
      for (const [candidateId, , , delta2, , games] of rows) {
        if (!(games >= MIN_CROSS_LANE_GAMES) || !Number.isFinite(delta2)) continue
        // `delta2` is from the enemy's perspective against `candidateId` in percentage points; flip for our pick.
        map.set(candidateId, { delta: -delta2 / 100, games })
      }
      return map.size ? map : null
    })
    .catch(() => {
      tables.delete(key)
      return null
    })
  tables.set(key, read)
  return read
}
