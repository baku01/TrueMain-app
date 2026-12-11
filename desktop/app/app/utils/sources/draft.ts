import type { ChampionTierListResponse } from '#shared/types/champions'
import type { DraftBanCandidate, DraftBans, DraftReason, DraftRecommendation, EnemyLane } from '~/types/draft'
import type { Provider } from '~/utils/sources'
import type { AllyTable, EnemyTable } from '~/utils/draft-scoring'
import type { LaneSolution } from '~/utils/draft-lanes'
import { laneOpponent, sharesOf, solveEnemyLanes } from '~/utils/draft-lanes'
import { byScore, scoreCandidate } from '~/utils/draft-scoring'
import { shrinkDelta } from '~/utils/draft-categories'
import { readEnemyMatchups } from '~/utils/sources/enemy-team'
import { readAllySynergies } from '~/utils/sources/synergies'

/**
 * Champion select's picks and bans from the source Settings picked, in the
 * shapes TrueMain's draft endpoints answer, so the draft screen draws them
 * unchanged. TrueMain's model is never asked; the reading is the API's model
 * on what every source can give:
 *
 * - the enemies share the five lanes (one each): the lanes the player pinned,
 *   then the placements of the rest, each as likely as the product of the
 *   lane shares the source sees them at (`utils/draft-lanes`); the lane
 *   opponent is the enemy most likely on the player's lane, and that chance
 *   is how much its matchup counts;
 * - a pick is scored by its strength on the lane, its matchup against that
 *   opponent and its synergy with the allies on the board, each shrunk by its
 *   games (`utils/draft-scoring`);
 * - a ban is a champion the player's pick (or pool) loses to most, or, with
 *   nothing to protect, the lane's most banned.
 */

/**
 * A source that counts no games (Tencent's tier list) gives a sample of
 * unknown size, null: scored at a low prior weight (`UNKNOWN_SAMPLE_KEEP`),
 * never at a count made up for it.
 */
const gamesOf = (games: number) => (games > 0 ? games : null)

const reason = (fields: Partial<DraftReason> & Pick<DraftReason, 'kind'>): DraftReason => ({
  championId: null, position: null, delta: null, games: 0, rate: null, probability: null, share: null, count: null, of: null, tentative: false, ...fields,
})

interface Entry { championId: number, position: string, games: number, winRate: number, pickRate: number, banRate: number | null }
const entriesOf = (list: ChampionTierListResponse): Entry[] => list.tiers.flatMap(group => group.entries)

/** Every enemy on its own lane, the most probable placement (`solveEnemyLanes`), each with the chance of its lane. */
export function enemyLanes(enemies: number[], pinned: Record<string, string>, rows: Entry[], previous: Record<string, string> = {}): EnemyLane[] {
  return solveEnemyLanes(enemies, pinned, sharesOf(rows), previous).lanes
}

/** The enemies on their lanes for a screen with no draft recommendation to read them from (the Jev matchup page). */
export async function enemyLanesFromSource(provider: Provider, enemies: number[]): Promise<EnemyLane[]> {
  if (!enemies.length) return []
  return enemyLanes(enemies, {}, entriesOf(await provider.tierList({})))
}

interface RecommendationRequest {
  position: string
  enemyChampions: number[]
  pinnedEnemyLanes?: Record<string, string>
  /** The lanes on screen, kept when a re-solve finds another placement just as likely. */
  previousEnemyLanes?: Record<string, string>
  allies?: Record<string, number>
  hoveredAllies?: Record<string, number>
  bans?: number[]
  candidates: number[]
  eloBracket?: string | null
}

/** Each ally on the board with its synergy table on our lane; an ally no source answered for is left out. */
async function allyTables(request: RecommendationRequest): Promise<AllyTable[]> {
  const board = [
    ...Object.entries(request.allies ?? {}).map(([lane, championId]) => ({ lane, championId, tentative: false })),
    ...Object.entries(request.hoveredAllies ?? {}).map(([lane, championId]) => ({ lane, championId, tentative: true })),
  ].filter(ally => ally.lane !== request.position)
  const tables = await Promise.all(board.map(async (ally) => {
    const rows = await readAllySynergies(ally.championId, ally.lane, request.position, request.eloBracket ?? null)
    return rows?.length ? { championId: ally.championId, tentative: ally.tentative, rows: new Map(rows.map(row => [row.allyChampionId, { delta: row.delta, games: row.games }])) } : null
  }))
  return tables.filter(table => table !== null)
}

/** Minimum off-lane probability before an enemy's cross-lane matchup table is fetched. */
const MIN_OFF_LANE_WEIGHT = 0.05

/**
 * Each enemy outside our lane with its cross-lane matchup table against candidates on our lane.
 * Weighted by `1 − P(enemy plays our lane)` so flex picks are never double-counted with the lane matchup.
 */
async function enemyTables(solution: LaneSolution, request: RecommendationRequest): Promise<EnemyTable[]> {
  const targets = solution.lanes.flatMap((lane) => {
    const odds = solution.occupancy.get(lane.championId) ?? {}
    const weight = 1 - (odds[request.position] ?? 0)
    if (weight < MIN_OFF_LANE_WEIGHT) return []
    let enemyPosition = lane.position
    if (enemyPosition === request.position) {
      const alt = Object.entries(odds)
        .filter(([pos, prob]) => pos !== request.position && prob > 0)
        .sort((a, b) => b[1] - a[1])[0]
      if (!alt) return []
      enemyPosition = alt[0]
    }
    return [{ championId: lane.championId, position: enemyPosition, weight }]
  })
  const tables = await Promise.all(targets.map(async (target) => {
    const rows = await readEnemyMatchups(target.championId, target.position, request.position, request.eloBracket ?? null)
    return rows?.size
      ? {
          championId: target.championId,
          position: target.position,
          weight: target.weight,
          rows,
        }
      : null
  }))
  return tables.filter(table => table !== null)
}

export async function draftRecommendationFromSource(provider: Provider, request: RecommendationRequest): Promise<DraftRecommendation> {
  const elo = request.eloBracket ?? undefined
  const list = await provider.tierList({ eloBracket: elo })
  const rows = entriesOf(list)
  const lane = rows.filter(row => row.position === request.position)
  const laneGames = lane.reduce((sum, row) => sum + (row.games > 0 ? row.games : 0), 0)
  const average = laneGames > 0
    ? lane.reduce((sum, row) => sum + row.winRate * (row.games > 0 ? row.games : 0), 0) / laneGames
    : lane.length ? lane.reduce((sum, row) => sum + row.winRate, 0) / lane.length : 0.5
  const share = sharesOf(rows)
  const previous = request.previousEnemyLanes ?? {}
  const solution = solveEnemyLanes(request.enemyChampions, request.pinnedEnemyLanes ?? {}, share, previous)
  const opponent = laneOpponent(solution, request.position, share, previous)

  // Nothing to rank is an empty answer, never a stand-in list: the panel then says why (no pool on the lane, #1783).
  const taken = new Set([...request.enemyChampions, ...(request.bans ?? []), ...Object.values(request.allies ?? {}), ...Object.values(request.hoveredAllies ?? {})])
  const pool = request.candidates.filter(id => !taken.has(id))
  const [versus, allies, enemies] = await Promise.all([
    pool.length && opponent ? provider.matchups(opponent.championId, { position: request.position, eloBracket: elo }).catch(() => null) : null,
    pool.length ? allyTables(request) : [] as AllyTable[],
    pool.length && solution.lanes.length ? enemyTables(solution, request) : [] as EnemyTable[],
  ])

  const patch = list.patchVersion || null
  // What the matchup expects of the opponent: its lane row, else its rate over the matchups read (the same games).
  const versusGames = versus?.matchups.reduce((sum, entry) => sum + Math.max(entry.games, 0), 0) ?? 0
  const opponentWinRate = opponent
    ? lane.find(row => row.championId === opponent.championId)?.winRate
    ?? (versusGames > 0 ? versus!.matchups.reduce((sum, entry) => sum + entry.winRate * Math.max(entry.games, 0), 0) / versusGames : null)
    : null
  const candidates = pool.map((championId) => {
    const own = lane.find(row => row.championId === championId)
    const row = versus?.matchups.find(entry => entry.opponentChampionId === championId)
    return scoreCandidate({
      championId,
      position: request.position,
      own: own ? { winRate: own.winRate, games: gamesOf(own.games) } : null,
      average,
      opponent,
      opponentWinRate,
      matchupsRead: versus !== null,
      versus: row ? { winRate: row.winRate, games: row.games } : null,
      allies,
      enemies,
      patch,
    })
  }).sort(byScore)

  return {
    position: request.position,
    patch,
    eloBracket: elo ?? 'ALL',
    enemyLanes: solution.lanes,
    laneOpponentChampionId: opponent?.championId ?? null,
    laneOpponentConfidence: opponent?.confidence ?? 0,
    candidates,
  }
}

interface BansRequest {
  position: string
  plannedPick: number | null
  pool: { championId: number, weight: number }[]
  allyChampions: number[]
  enemyChampions: number[]
  bans: number[]
  eloBracket?: string | null
}

/** How many ban suggestions the strip shows. */
const BANS = 5
/** Maximum pool champions queried when no single planned pick is hovered (balances coverage and external requests). */
const BAN_POOL_LIMIT = 5
/** Floor for opponent lane share when pick rate is unmeasured, so threats without a lane row are not zeroed out. */
const MIN_THREAT_SHARE = 0.005

export async function draftBansFromSource(provider: Provider, request: BansRequest): Promise<DraftBans> {
  const elo = request.eloBracket ?? undefined
  const targets = request.plannedPick
    ? [{ championId: request.plannedPick, weight: 1 }]
    : request.pool.filter(entry => entry.weight > 0).slice(0, BAN_POOL_LIMIT)
  const taken = new Set([...request.allyChampions, ...request.enemyChampions, ...request.bans, ...targets.map(t => t.championId)])
  const list = await provider.tierList({ position: request.position, eloBracket: elo })
  const lane = entriesOf(list).filter(row => row.position === request.position)
  const laneById = new Map(lane.map(row => [row.championId, row]))

  let candidates: DraftBanCandidate[] = []
  if (targets.length) {
    const totalWeight = targets.reduce((sum, target) => sum + target.weight, 0)
    const matchups = await Promise.all(targets.map(async target => ({
      target,
      own: laneById.get(target.championId) ?? null,
      versus: await provider.matchups(target.championId, { position: request.position, eloBracket: elo }).catch(() => null),
    })))
    const threats = new Map<number, { score: number, topContribution: number, reason: DraftReason }>()
    for (const { target, own, versus } of matchups) {
      const targetWeight = totalWeight > 0 ? target.weight / totalWeight : 1 / targets.length
      for (const row of versus?.matchups ?? []) {
        if (taken.has(row.opponentChampionId) || !(row.games > 0)) continue
        // How much worse the player's pick does into it than it does on the lane, weighted by how often the threat is picked.
        const delta = row.winRate - (own?.winRate ?? 0.5)
        const shrunkLoss = -shrinkDelta(delta, row.games)
        if (!(shrunkLoss > 0)) continue
        const share = laneById.get(row.opponentChampionId)?.pickRate ?? null
        const contribution = targetWeight * shrunkLoss * Math.max(share ?? MIN_THREAT_SHARE, MIN_THREAT_SHARE)
        const entryReason = reason({ kind: 'laneThreat', championId: target.championId, position: request.position, delta, games: row.games, share })
        const existing = threats.get(row.opponentChampionId)
        if (!existing) {
          threats.set(row.opponentChampionId, { score: contribution, topContribution: contribution, reason: entryReason })
        }
        else {
          existing.score += contribution
          if (contribution > existing.topContribution) {
            existing.topContribution = contribution
            existing.reason = entryReason
          }
        }
      }
    }
    candidates = [...threats].map(([championId, threat]) => ({ championId, score: threat.score, reasons: [threat.reason] }))
  }
  if (!candidates.length) {
    candidates = lane
      .filter(row => !taken.has(row.championId) && row.banRate !== null)
      .map(row => ({ championId: row.championId, score: row.banRate!, reasons: [reason({ kind: 'banRate', position: request.position, rate: row.banRate, games: gamesOf(row.games) ?? 0 })] }))
  }
  return {
    position: request.position,
    patch: list.patchVersion || null,
    eloBracket: elo ?? 'ALL',
    target: targets.length ? (request.plannedPick ? 'pick' : 'pool') : 'none',
    targetChampionIds: targets.map(target => target.championId),
    candidates: candidates.sort((a, b) => b.score - a.score).slice(0, BANS),
  }
}
