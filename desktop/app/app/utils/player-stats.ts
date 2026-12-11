import type { MatchAnswer, Participant } from '~/utils/blitz/player'

/**
 * A player's play in detail, over their recent games (Riot's match data, read
 * from Blitz): what the scoreboard shows — kills, CS, vision — and what only
 * the game's own measures (`challenges`) carry — the share of the team's
 * damage, CS at ten minutes, solo kills, plates, objectives, skillshots. Per
 * game unless named a share; remakes left out.
 *
 * A figure alone says nothing of whether it is good: each is set against the
 * player's lane opponents in the same games — the same elo, the same role,
 * the same game length — and read over the games won and the games lost. The
 * edge compares the two over the very same games: the ones a lane opponent
 * was found in, and measured on both sides.
 */
export interface StatLine {
  key: string
  /** The figure over every game, and over the wins and the losses alone; null where never measured. */
  all: number | null
  wins: number | null
  losses: number | null
  /** The same figure for the lane opponents of those games; null where none was found. */
  opponents: number | null
  /**
   * The player against the opponents over the same games, as a log ratio
   * (`edgeOf`), whichever way better reads: +0.18 is 20% better, −0.18 the
   * opposite, symmetric; capped at ±1 (2.7 times).
   */
  edge: number | null
  /** How the figure reads: a count per game, a share, per minute, seconds. */
  unit: 'count' | 'share' | 'perMinute' | 'number'
}

export interface StatGroup {
  key: string
  lines: StatLine[]
  /** The group's lines' edges together: how the player does in it against their opponents. */
  edge: number | null
}

/** Figures where less is better. */
export const LOWER_IS_BETTER = new Set(['deaths', 'timeDead', 'damageTakenShare'])

export interface DetailedStats {
  games: number
  wins: number
  groups: StatGroup[]
  /** Multi-kills over the games, counted. */
  multiKills: { double: number, triple: number, quadra: number, penta: number }
}

interface Game { me: Participant, team: Participant[], minutes: number, win: boolean }

type Measure = (game: Game) => number | null | undefined
/** A figure over a set of games read as one ratio of sums, not a mean of per-game ratios (KDA). */
type Pooled = (games: Game[]) => number | null

const challenge = (key: string): Measure => game => game.me.challenges?.[key]
const perMinute = (pick: (p: Participant) => number | undefined): Measure => game => ((pick(game.me) ?? 0) / game.minutes)
const share = (pick: (p: Participant) => number | undefined): Measure => (game) => {
  const team = game.team.reduce((sum, p) => sum + (pick(p) ?? 0), 0)
  return team > 0 ? (pick(game.me) ?? 0) / team : null
}

/**
 * KDA over the games as one: (Σ kills + Σ assists) / max(1, Σ deaths). A mean
 * of each game's ratio reads a 10/0 game as 10 and a 2/4 one as 0.5 — 5.25 —
 * where the twelve takedowns for four deaths are 3: a deathless game, divided
 * by 1, outweighs everything else.
 */
const kdaOf: Pooled = (games) => {
  if (!games.length) return null
  const sum = (pick: (p: Participant) => number) => games.reduce((total, game) => total + pick(game.me), 0)
  return (sum(p => p.kills) + sum(p => p.assists)) / Math.max(1, sum(p => p.deaths))
}

const GROUPS: { key: string, lines: { key: string, unit: StatLine['unit'], measure: Measure, pooled?: Pooled }[] }[] = [
  { key: 'combat', lines: [
    { key: 'kda', unit: 'number', measure: game => (game.me.kills + game.me.assists) / Math.max(1, game.me.deaths), pooled: kdaOf },
    { key: 'killParticipation', unit: 'share', measure: challenge('killParticipation') },
    { key: 'damagePerMinute', unit: 'perMinute', measure: perMinute(p => p.totalDamageDealtToChampions) },
    { key: 'damageShare', unit: 'share', measure: share(p => p.totalDamageDealtToChampions) },
    { key: 'soloKills', unit: 'count', measure: challenge('soloKills') },
    { key: 'skillshotsHit', unit: 'count', measure: challenge('skillshotsHit') },
    { key: 'skillshotsDodged', unit: 'count', measure: challenge('skillshotsDodged') },
  ] },
  { key: 'laning', lines: [
    { key: 'csPerMinute', unit: 'perMinute', measure: perMinute(p => (p.totalMinionsKilled ?? 0) + (p.neutralMinionsKilled ?? 0)) },
    { key: 'csAt10', unit: 'count', measure: challenge('laneMinionsFirst10Minutes') },
    { key: 'maxCsLead', unit: 'count', measure: challenge('maxCsAdvantageOnLaneOpponent') },
    { key: 'goldPerMinute', unit: 'perMinute', measure: perMinute(p => p.goldEarned) },
    { key: 'firstBlood', unit: 'share', measure: game => (game.me.firstBloodKill || game.me.firstBloodAssist ? 1 : 0) },
    { key: 'teamTurretPlates', unit: 'count', measure: challenge('turretPlatesTaken') },
  ] },
  { key: 'vision', lines: [
    { key: 'visionPerMinute', unit: 'perMinute', measure: perMinute(p => p.visionScore) },
    { key: 'wardsPlaced', unit: 'count', measure: game => game.me.wardsPlaced },
    { key: 'wardsKilled', unit: 'count', measure: game => game.me.wardsKilled },
    { key: 'controlWards', unit: 'count', measure: game => game.me.visionWardsBoughtInGame },
  ] },
  { key: 'objectives', lines: [
    { key: 'dragons', unit: 'count', measure: challenge('dragonTakedowns') },
    { key: 'barons', unit: 'count', measure: challenge('baronTakedowns') },
    { key: 'heralds', unit: 'count', measure: challenge('riftHeraldTakedowns') },
    { key: 'turrets', unit: 'count', measure: challenge('turretTakedowns') },
    { key: 'objectiveDamage', unit: 'perMinute', measure: perMinute(p => p.damageDealtToObjectives) },
  ] },
  { key: 'survival', lines: [
    { key: 'deaths', unit: 'count', measure: game => game.me.deaths },
    { key: 'timeDead', unit: 'share', measure: game => (game.me.totalTimeSpentDead ?? 0) / (game.minutes * 60) },
    { key: 'damageTakenShare', unit: 'share', measure: challenge('damageTakenOnTeamPercentage') },
    { key: 'ccTime', unit: 'count', measure: game => game.me.timeCCingOthers },
  ] },
]

const known = (value: number | null | undefined): value is number => typeof value === 'number' && Number.isFinite(value)

const average = (values: (number | null | undefined)[]) => {
  const measured = values.filter(known)
  return measured.length ? measured.reduce((sum, value) => sum + value, 0) / measured.length : null
}

/**
 * What is added to both sides of the ratio, by how the figure reads: half an
 * event a game for counts (0.4 solo kills against 0.2 is not "twice as good"
 * over a handful of games — ln(0.9 / 0.7), +25%), five points for shares, none
 * for rates per minute and KDA, which are never near zero.
 */
const EDGE_OFFSET: Record<StatLine['unit'], number> = { count: 0.5, share: 0.05, perMinute: 0, number: 0 }

/**
 * How much better the player's figure is than the opponents', as a log ratio
 * capped at ±1: ln((player + ε) / (opponents + ε)), turned round where less is
 * better, ε by the figure's unit (`EDGE_OFFSET`). Symmetric — 2 against 1 is
 * as far up as 1 against 2 is down, where (player − opponents) / opponents
 * read +100% and −50% — and additive, so a group's mean edge is the log of its
 * figures' geometric mean ratio. Null when a side is unknown or not positive.
 */
export function edgeOf(key: string, mine: number | null, theirs: number | null, unit: StatLine['unit'] = 'number'): number | null {
  if (mine === null || theirs === null) return null
  const offset = EDGE_OFFSET[unit]
  if (!(mine + offset > 0) || !(theirs + offset > 0)) return null
  const raw = Math.log((mine + offset) / (theirs + offset))
  return Math.max(-1, Math.min(1, LOWER_IS_BETTER.has(key) ? -raw : raw))
}

export function detailedStats(answers: MatchAnswer[], puuid: string): DetailedStats | null {
  const games: Game[] = []
  /** Each game a lane opponent was found in, the player's side and the opponent's measured as the player is: their own team as their team. */
  const paired: { mine: Game, theirs: Game }[] = []
  for (const answer of answers) {
    const info = answer.info
    const me = info?.participants.find(p => p.puuid === puuid)
    if (!info || !me || info.gameDuration < 300) continue
    const minutes = info.gameDuration / 60
    const mine = { me, team: info.participants.filter(p => p.teamId === me.teamId), minutes, win: me.win }
    games.push(mine)
    const rival = me.teamPosition ? info.participants.find(p => p.teamId !== me.teamId && p.teamPosition === me.teamPosition) : undefined
    if (rival) paired.push({ mine, theirs: { me: rival, team: info.participants.filter(p => p.teamId === rival.teamId), minutes, win: rival.win } })
  }
  if (!games.length) return null
  const wins = games.filter(game => game.win)
  const losses = games.filter(game => !game.win)
  return {
    games: games.length,
    wins: wins.length,
    groups: GROUPS.map((group) => {
      const lines = group.lines.map((line) => {
        const over = (list: Game[]) => (line.pooled ? line.pooled(list) : average(list.map(line.measure)))
        // The edge's two sides over the same games: those with an opponent, the figure measured on both.
        const both = paired.filter(pair => known(line.measure(pair.mine)) && known(line.measure(pair.theirs)))
        const rivals = over(both.map(pair => pair.theirs))
        return {
          key: line.key,
          unit: line.unit,
          all: over(games),
          wins: over(wins),
          losses: over(losses),
          opponents: rivals,
          edge: edgeOf(line.key, over(both.map(pair => pair.mine)), rivals, line.unit),
        }
      }).filter(line => line.all !== null)
      return { key: group.key, lines, edge: average(lines.map(line => line.edge)) }
    }).filter(group => group.lines.length > 0),
    multiKills: {
      double: games.reduce((sum, game) => sum + (game.me.doubleKills ?? 0), 0),
      triple: games.reduce((sum, game) => sum + (game.me.tripleKills ?? 0), 0),
      quadra: games.reduce((sum, game) => sum + (game.me.quadraKills ?? 0), 0),
      penta: games.reduce((sum, game) => sum + (game.me.pentaKills ?? 0), 0),
    },
  }
}
