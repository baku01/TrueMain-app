import type { ChampionSummaryResponse, ChampionTrendResponse } from '#shared/types/champions'
import { mean } from '~/utils/sources/combined'
import { sameGames, sameScale, scaleOf } from '~/utils/sources/combined-scale'

/**
 * The tier list's, the champions list's and the trends' rows from several
 * sources, as one (`utils/sources/combined`'s rule): the rates pooled, the
 * pick and ban rates only over the sources measuring them alike.
 */

/**
 * A share no answer on the first's scale measured (`sameScale`), read from
 * the others brought onto that scale by their measured ratio (`scaleOf`) —
 * Blitz's pick rate over 0.54 — and pooled; null when none can be: a share on
 * another scale, taken as it stands, would read Blitz's 6% beside the others'
 * 11% as half as often played.
 */
function rescaled(entries: { value: number | null | undefined, games: number, ratio: number | null | undefined }[]): number | null {
  return mean(entries.flatMap(entry => (typeof entry.value === 'number' && entry.ratio ? [{ value: entry.value / entry.ratio, games: entry.games }] : [])))
}

/**
 * The sources' rows of the tier list or the champions list as one, by
 * champion and lane: the rates pooled, the games the largest source's; the
 * rest (tier, build) the first row's — the order given, most complete first.
 * The pick and ban rates are pooled over the sources measuring them alike
 * (`sameScale`); a row only another scale measured is brought onto the first's
 * (`rescaled`) — unmeasurable, the pick rate is 0, no share, and the ban rate
 * null.
 */
export function combineRows(answers: ChampionSummaryResponse[][]): ChampionSummaryResponse[] {
  const keyOf = (row: ChampionSummaryResponse) => `${row.championId}:${row.position}`
  const kept = sameGames(answers, rows => new Map(rows.map(row => [keyOf(row), row.games])))
  const sharing = new Set(sameScale(kept, rows => new Map(rows.map(row => [keyOf(row), row.pickRate]))).flat())
  const answerOf = new Map(kept.flatMap(rows => rows.map(row => [row, rows] as const)))
  const pickScale = scaleOf(kept, rows => new Map(rows.map(row => [keyOf(row), row.pickRate])))
  const banScale = scaleOf(kept, rows => new Map(rows.map(row => [keyOf(row), row.banRate ?? 0])))
  const byKey = new Map<string, ChampionSummaryResponse[]>()
  for (const row of kept.flat()) byKey.set(keyOf(row), [...(byKey.get(keyOf(row)) ?? []), row])
  return [...byKey.values()].map((rows) => {
    const counted = rows.filter(row => row.games > 0)
    const measured = counted.length ? counted : rows
    const shared = measured.filter(row => sharing.has(row))
    const first = rows[0]!
    const rate = (pick: (row: ChampionSummaryResponse) => number, over = measured) => mean(over.map(row => ({ value: pick(row), games: row.games || 1 }))) ?? pick(first)
    const onScale = (pick: (row: ChampionSummaryResponse) => number | null, scale: Map<ChampionSummaryResponse[], number | null>) =>
      rescaled(measured.map(row => ({ value: pick(row), games: row.games || 1, ratio: scale.get(answerOf.get(row)!) })))
    const games = Math.max(...rows.map(row => row.games))
    const winRate = rate(row => row.winRate)
    const banned = shared.filter(row => row.banRate !== null && row.banRate !== undefined)
    return {
      ...first,
      games,
      wins: Math.round(winRate * games),
      winRate,
      pickRate: shared.length ? rate(row => row.pickRate, shared) : onScale(row => row.pickRate, pickScale) ?? 0,
      banRate: banned.length ? rate(row => row.banRate!, banned) : onScale(row => row.banRate, banScale),
      lanePlayRate: rate(row => row.lanePlayRate),
    }
  })
}

/** The sources' trends of one lane as one, patch by patch (`poolMeasure`'s rule). */
export function combineTrends(championId: number, position: string, answers: ChampionTrendResponse[]): ChampionTrendResponse {
  const byPatch = new Map<string, ChampionTrendResponse['points']>()
  const kept = sameGames(answers, answer => new Map(answer.points.map(point => [point.patch, point.games])))
  const sharing = new Set(sameScale(kept, answer => new Map(answer.points.map(point => [point.patch, point.pickRate]))).flatMap(answer => answer.points))
  type Point = ChampionTrendResponse['points'][number]
  const answerOf = new Map(kept.flatMap(answer => answer.points.map(point => [point, answer] as const)))
  const pickScale = scaleOf(kept, answer => new Map(answer.points.map(point => [point.patch, point.pickRate])))
  const banScale = scaleOf(kept, answer => new Map(answer.points.map(point => [point.patch, point.banRate ?? 0])))
  for (const point of kept.flatMap(answer => answer.points)) byPatch.set(point.patch, [...(byPatch.get(point.patch) ?? []), point])
  const points = [...byPatch.entries()].map(([patch, points]) => {
    const counted = points.filter(point => point.games > 0)
    const measured = counted.length ? counted : points
    const shared = points.filter(point => sharing.has(point))
    const rate = (pick: (point: Point) => number, over = measured) => mean(over.map(point => ({ value: pick(point), games: point.games || 1 }))) ?? pick(points[0]!)
    // A patch only another scale measured is brought onto the first's (`rescaled`), as the rows are (`combineRows`).
    const onScale = (pick: (point: Point) => number | null, scale: Map<ChampionTrendResponse, number | null>) =>
      rescaled(points.map(point => ({ value: pick(point), games: point.games || 1, ratio: scale.get(answerOf.get(point)!) })))
    const banned = shared.filter(point => point.banRate !== null && point.banRate !== undefined)
    return {
      patch,
      winRate: rate(point => point.winRate),
      pickRate: shared.length ? rate(point => point.pickRate, shared) : onScale(point => point.pickRate, pickScale) ?? 0,
      banRate: banned.length ? rate(point => point.banRate!, banned) : onScale(point => point.banRate, banScale),
      games: Math.max(...points.map(point => point.games)),
    }
  }).sort((a, b) => a.patch.localeCompare(b.patch, undefined, { numeric: true }))
  return { championId, position, points }
}
