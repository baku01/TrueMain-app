import type { ChampionDirectoryResponse } from '#shared/types/champion-directory'
import type { ChampionSummaryResponse } from '#shared/types/champions'
import type { ChampionBuildResponse } from '~/types/build'
import { keepBounded } from '~/utils/bounded'
import { SOURCE_ELO_BRACKET } from '~/utils/data-source'
import { combineRows } from '~/utils/sources/combined-rows'

/**
 * The champions list (`GET /champions/directory`) from a source's rows: one
 * per champion and lane, filtered, sorted and paged here the way TrueMain's
 * API does it. Each row on the page carries its lane's most played build
 * (`topBuild`), read for that page only, a few at a time. The page never
 * waits on them past `BUILDS_DEADLINE_MS`: a source that answers a build in
 * seconds (op.gg) would otherwise hold the whole list behind fifty reads. The
 * builds still out keep going and are kept, so the next visit has them.
 */
type SortKey = 'pickRate' | 'winRate' | 'banRate' | 'games' | 'tier'

const SORTS: Record<SortKey, (row: ChampionSummaryResponse) => number> = {
  pickRate: row => row.pickRate,
  winRate: row => row.winRate,
  banRate: row => row.banRate ?? 0,
  games: row => row.games,
  tier: row => row.tierScore,
}

const BUILDS_AT_ONCE = 10
const BUILDS_DEADLINE_MS = 2_500

/** Minimum share of a champion's games to appear in the all-lanes view vs a single-lane view. */
export const MIN_ALL_LANE_SHARE = 0.08
export const MIN_SINGLE_LANE_SHARE = 0.02

/** Major.minor patch segment (`16.23.1` -> `16.23`), or null when absent/invalid. */
export function normalizePatch(value: unknown): string | null {
  return typeof value === 'string' && /^\d+\.\d+/.test(value) ? value.split('.').slice(0, 2).join('.') : null
}

/**
 * Keep only sources whose rows match the requested patch when one was explicitly
 * picked — sources that ignore `patch` (Blitz, op.gg) must not blend live-patch
 * numbers into an older patch. Where none has it, the first's patch stands:
 * answers of two patches are never blended.
 */
export function filterAnswersByPatch(answers: ChampionSummaryResponse[][], requestedPatch: string | null): ChampionSummaryResponse[][] {
  if (!requestedPatch) return answers
  const answered = answers.filter(rows => rows.length > 0)
  const on = (patch: string | null) => answered.filter(rows => normalizePatch(rows[0]?.patchVersion) === patch)
  const matching = on(requestedPatch)
  return matching.length ? matching : on(normalizePatch(answered[0]?.[0]?.patchVersion))
}

/**
 * The shared row visibility filter for BOTH `/champions/tierlist` and
 * `/champions/directory`, so the two pages never diverge on which champion/lane
 * rows appear or on their figures.
 */
export function visibleDirectoryRows(rows: ChampionSummaryResponse[], position: string | null): ChampionSummaryResponse[] {
  return rows.filter(row => (position === null
    ? row.lanePlayRate >= MIN_ALL_LANE_SHARE
    : row.position === position && row.lanePlayRate >= MIN_SINGLE_LANE_SHARE))
}

const pooledRowsCache = new Map<string, { rows: Promise<ChampionSummaryResponse[]>, until: number }>()

/** How long a list read without one of its sources stands: a source late by a second must not be left out of the whole session. */
export const PARTIAL_ROWS_MS = 60_000

/**
 * Pool and cache directory/tier-list rows once per `(patch, eloBracket)` across
 * the whole roster (never pre-filtered by lane or championId) so `/tierlist`,
 * `/champions`, and `/champions/:id` always read identical figures.
 * An answer missing one of its `sources` is read again after
 * `PARTIAL_ROWS_MS`; the ones that came back keep theirs, and cost nothing.
 */
export function readPooledDirectoryRows(
  query: Record<string, unknown>,
  load: (baseQuery: Record<string, unknown>) => Promise<ChampionSummaryResponse[][]>,
  sources = 1,
): Promise<ChampionSummaryResponse[]> {
  const patch = normalizePatch(query.patch)
  const eloBracket = typeof query.eloBracket === 'string' && query.eloBracket ? query.eloBracket.toUpperCase() : SOURCE_ELO_BRACKET
  const key = `${patch ?? 'live'}:${eloBracket}`
  const cached = pooledRowsCache.get(key)
  if (cached && Date.now() < cached.until) return cached.rows
  const baseQuery: Record<string, unknown> = { eloBracket, ...(patch ? { patch } : {}) }
  const forget = () => {
    if (pooledRowsCache.get(key) === entry) pooledRowsCache.delete(key)
  }
  const rows = load(baseQuery).then((answered) => {
    const combined = combineRows(filterAnswersByPatch(answered, patch ?? normalizePatch(answered.find(list => list.length)?.[0]?.patchVersion)))
    if (!combined.length) forget()
    else if (answered.length < sources) entry.until = Date.now() + PARTIAL_ROWS_MS
    return combined
  })
  const entry = { rows, until: Number.POSITIVE_INFINITY }
  rows.catch(forget)
  keepBounded(pooledRowsCache, key, entry)
  return rows
}

export async function pageDirectory(
  rows: ChampionSummaryResponse[],
  query: Record<string, unknown>,
  readBuild: (championId: number, position: string) => Promise<ChampionBuildResponse>,
): Promise<ChampionDirectoryResponse> {
  const position = typeof query.position === 'string' && query.position ? query.position : null
  const championId = Number(query.championId) || null
  const all = rows.filter(row => (position === null || row.position === position) && (championId === null || row.championId === championId))
  const sort: SortKey = typeof query.sort === 'string' && query.sort in SORTS ? query.sort as SortKey : 'pickRate'
  const direction = query.order === 'asc' ? 1 : -1
  all.sort((a, b) => direction * (SORTS[sort](a) - SORTS[sort](b)) || b.games - a.games)

  const pageSize = Math.max(1, Number(query.pageSize) || 50)
  const page = Math.max(1, Math.floor(Number(query.page) || 1))
  const shown = all.slice((page - 1) * pageSize, page * pageSize).map(row => ({ ...row }))

  const fill = async () => {
    for (let start = 0; start < shown.length; start += BUILDS_AT_ONCE) {
      await Promise.all(shown.slice(start, start + BUILDS_AT_ONCE).map(async (row) => {
        try {
          const build = (await readBuild(row.championId, row.position)).builds[0]
          if (!build) return
          row.topBuild = {
            firstItemId: build.firstItemId,
            primaryKeystoneId: build.primaryKeystoneId,
            secondaryStyleId: build.core.runePage?.secondaryStyleId ?? 0,
            itemPath: build.core.itemPath?.itemIds ?? [],
          }
        }
        catch {
          // A row whose build did not come keeps its numbers; the build cells stay empty.
        }
      }))
    }
  }
  await Promise.race([fill(), new Promise(resolve => setTimeout(resolve, BUILDS_DEADLINE_MS))])

  return { rows: shown, page, pageSize, total: all.length, patchVersion: shown[0]?.patchVersion ?? '' }
}
