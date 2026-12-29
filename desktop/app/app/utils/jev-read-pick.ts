import type { JevAnswer, JevQuestion } from '~/utils/jev'
import type { ChampionText, Request } from '~/utils/jev-read'
import { JEV_MODEL } from '~/utils/jev'
import { about, championOf, kitOf, scoreOf } from '~/utils/jev-read'

/**
 * What Jev reads of the champions we could pick (`useJevPick`), as
 * `utils/jev-read` reads the build: each candidate against the lane opponent,
 * with our team and against the enemy team — each of the three split into one
 * Score per dimension (TypeSafe: "keep each Score question to one dimension",
 * docs.typesafe.ai/primitives/score), combined here with the weights below.
 */

/** What Jev read of a champion we could pick, each 0 (bad) to 1 (good); null where the draft gave nothing to judge against. */
export interface PickRead {
  lane: number | null
  team: number | null
  enemy: number | null
  confidence: number
}

export type PickPart = 'lane' | 'team' | 'enemy'

/** One dimension of a part: its question about `candidate` (`about`), its levels low (bad for us) to high, its weight in the part. */
interface Dimension { weight: number, ask: string, levels: string[] }

/**
 * The parts' dimensions. One question each held them all ("its crowd
 * control, burst or range beats this champion"; "a frontline, engage, the
 * other damage type, or the range it misses"): a candidate high on one and
 * low on another could not be placed, and the answer spread.
 *
 * Each part weighs as much in the pick as before (`PICK_WEIGHTS`); inside
 * it, its dimensions weigh as measured 2026-12-11 by
 * `tools/jev-calibrate.mjs` (picks phase): jev-1.14.0 read 40 boards of patch
 * 16.24.1 (an opponent, one to four allies and enemies, four candidates of
 * the lane, each drawn by its Emerald+ games) both split and as the single
 * question each part was. The split answers came back at a mean confidence
 * of 0.34, the single questions at 0.10. The weights are halfway from equal
 * to the weighting whose mean correlates best with the single answer over
 * the 160 candidates (lane 0.40 / 0.05 / 0.55, r 0.86; team 0.30 / 0.35 /
 * 0.15 / 0.20, r 0.78; enemy 0.05 / 0.50 / 0.25 / 0.20, r 0.80): that answer
 * was the old judgment, read at a confidence near 0.1, and does not carry a
 * dimension down to nothing — the poke a lane is spaced by, the crowd control
 * a team throws, which it mostly did not weigh. Equal weights correlated
 * 0.74, 0.75 and 0.73; these 0.84, 0.77 and 0.78.
 */
export const PICK_DIMENSIONS: { [P in PickPart]: Record<string, Dimension> } = {
  lane: {
    trades: {
      weight: 0.35,
      ask: 'Who wins the short trades in lane between `candidate` and laneOpponent?',
      levels: [
        'laneOpponent wins them: its kit punishes this champion whenever they exchange',
        'Even: neither kit has the edge when they exchange',
        'This champion wins them: its kit punishes laneOpponent whenever they exchange',
      ],
    },
    spacing: {
      weight: 0.2,
      ask: 'Who controls the distance in lane between `candidate` and laneOpponent?',
      levels: [
        'laneOpponent controls it: it out-ranges or pokes this champion off the wave',
        'Neither: their ranges match, or the longer one is easily closed',
        'This champion controls it: it out-ranges or pokes laneOpponent off the wave',
      ],
    },
    allIn: {
      weight: 0.45,
      ask: 'Who wins an all-in in lane between `candidate` and laneOpponent?',
      levels: [
        'laneOpponent wins it: it kills this champion, which cannot escape',
        'Neither kills the other reliably: the one losing it gets away',
        'This champion wins it: it kills laneOpponent, which cannot escape',
      ],
    },
  },
  team: {
    frontline: {
      weight: 0.25,
      ask: 'How much does `candidate` add to ourTeam\'s frontline?',
      levels: [
        'Nothing ourTeam needs: ourTeam already has a frontline, or this champion cannot stand in front',
        'Some: it can stand in front for a while, beside a frontline ourTeam already has',
        'The frontline ourTeam lacks: it stands in front and soaks damage where no ally does',
      ],
    },
    engage: {
      weight: 0.3,
      ask: 'How much does `candidate` add to ourTeam\'s engage?',
      levels: [
        'Nothing ourTeam needs: ourTeam already starts fights, or this champion cannot',
        'Some: it can start a fight, beside allies who already do',
        'The engage ourTeam lacks: it starts fights with hard crowd control where no ally does',
      ],
    },
    damage: {
      weight: 0.2,
      ask: 'How much does `candidate` balance ourTeam\'s damage types?',
      levels: [
        'Not at all: it deals the damage type ourTeam already deals most of',
        'Somewhat: it mixes damage types, or ourTeam is already balanced',
        'It brings the damage type ourTeam lacks: magic damage to a physical team, physical damage to a magic one',
      ],
    },
    range: {
      weight: 0.25,
      ask: 'How much does `candidate` add to ourTeam\'s range?',
      levels: [
        'Nothing ourTeam needs: ourTeam already has range, or this champion fights up close',
        'Some: it can damage from a distance, beside allies who already do',
        'The range ourTeam lacks: it damages from afar where ourTeam fights up close',
      ],
    },
  },
  enemy: {
    crowdControl: {
      weight: 0.15,
      ask: 'How does `candidate` fare against enemyTeam\'s crowd control?',
      levels: [
        'enemyTeam\'s crowd control locks it down: it has no way to avoid or escape it',
        'It can be caught, but has a way out: a dash, a shield or the range to stay away',
        'enemyTeam\'s crowd control barely threatens it: enemyTeam has little, or this champion slips or ignores it',
      ],
    },
    burst: {
      weight: 0.35,
      ask: 'How does `candidate` fare against enemyTeam\'s burst?',
      levels: [
        'enemyTeam\'s burst kills it before it can act',
        'It survives enemyTeam\'s burst only when it plays carefully',
        'enemyTeam\'s burst does not threaten it: it is durable or safe, or enemyTeam has little burst',
      ],
    },
    range: {
      weight: 0.25,
      ask: 'How does `candidate` fare against enemyTeam\'s range?',
      levels: [
        'enemyTeam out-ranges it: their poke keeps it from ever reaching them',
        'Range decides little between them',
        'It reaches or out-ranges enemyTeam\'s carries',
      ],
    },
    punish: {
      weight: 0.25,
      ask: 'How much does `candidate` punish what enemyTeam relies on?',
      levels: [
        'Not at all: its kit does nothing against how enemyTeam wants to win',
        'Partly: it contests some of what enemyTeam relies on',
        'Its kit punishes what enemyTeam relies on: it dives immobile carries, outlasts poke, or turns their engage',
      ],
    },
  },
}

export const PICK_PARTS = Object.keys(PICK_DIMENSIONS) as PickPart[]

/** A dimension's question name: one per candidate, part and dimension. */
export const pickQuestion = (id: number, part: PickPart, dimension: string) => `p${id}_${part}_${dimension}`

/**
 * The champions we could pick as one request a part: against the lane
 * opponent, with our team, against the enemy team — each a Score per
 * dimension (`PICK_DIMENSIONS`), asked only where the draft has someone to
 * judge against. A part's state holds only what its questions read (the lane
 * opponent, our team or the enemy team), each candidate its own questions
 * (`about`): a question about Ahri reads neither Syndra nor Orianna beside
 * her. Short kits: they are read once a question.
 */
export function pickRequests(input: {
  position: string
  opponent: ChampionText | null
  allies: ChampionText[]
  enemies: ChampionText[]
  candidates: ChampionText[]
}): Request[] {
  const states: Record<PickPart, Record<string, unknown> | null> = {
    lane: input.opponent ? { ourRole: input.position, laneOpponent: { name: input.opponent.name, ...kitOf(input.opponent) } } : null,
    team: input.allies.length ? { ourRole: input.position, ourTeam: Object.fromEntries(input.allies.map(ally => [ally.name, kitOf(ally)])) } : null,
    enemy: input.enemies.length ? { ourRole: input.position, enemyTeam: Object.fromEntries(input.enemies.map(enemy => [enemy.name, kitOf(enemy)])) } : null,
  }
  if (!input.candidates.length) return []
  return PICK_PARTS.flatMap((part) => {
    const state = states[part]
    if (!state) return []
    const questions: Record<string, JevQuestion> = {}
    for (const candidate of input.candidates) {
      for (const [name, dimension] of Object.entries(PICK_DIMENSIONS[part])) {
        questions[pickQuestion(candidate.id, part, name)] = { type: 'score', instructions: about(dimension.ask, { candidate: championOf(candidate) }), criteria: dimension.levels }
      }
    }
    return [{ state, questions }]
  })
}

/**
 * A candidate's read: each part its dimensions' weighted mean (`PICK_DIMENSIONS`)
 * over those that came back — a dimension missing gives its weight to the
 * others of its part —, null for a part none of which did; the confidence
 * averaged over every answer.
 */
export function readPick(id: number, answers: Record<string, JevAnswer>): PickRead | null {
  const confidences: number[] = []
  const partOf = (part: PickPart): number | null => {
    let sum = 0
    let weight = 0
    for (const [name, dimension] of Object.entries(PICK_DIMENSIONS[part])) {
      const read = scoreOf(answers[pickQuestion(id, part, name)])
      if (!read) continue
      sum += dimension.weight * read.value
      weight += dimension.weight
      confidences.push(read.confidence)
    }
    return weight > 0 ? sum / weight : null
  }
  const read = { lane: partOf('lane'), team: partOf('team'), enemy: partOf('enemy') }
  if (!confidences.length) return null
  return { ...read, confidence: confidences.reduce((sum, value) => sum + value, 0) / confidences.length }
}

/** What a pick is read against: our lane, its opponent, our locked allies, the enemies — nothing the source's scores move. */
export interface PickBoard { position: string, opponentId: number | null, allies: number[], enemyIds: number[] }

/** A board as a key: the same champions in another order are the same board. */
export const pickBoardKey = (board: PickBoard) =>
  [board.position, board.opponentId ?? '-', [...board.allies].sort((a, b) => a - b).join(','), [...board.enemyIds].sort((a, b) => a - b).join(',')].join('|')

/** Whether the board gives Jev anything to judge a pick against (`pickRequests` asks nothing else): a first pick does not. */
export const judgeable = (board: PickBoard) => board.opponentId !== null || board.allies.length > 0 || board.enemyIds.length > 0

/** What was read of each candidate this session, by Jev's version, patch, board and candidate: a candidate already read is not asked again. */
const pickReads = new Map<string, PickRead>()

/** `model`: the pinned version looking up, the one that answered keeping (`answeredBy`). */
export const pickReadKey = (patch: string, board: PickBoard, id: number, model = JEV_MODEL) => `${model}:${patch}:${pickBoardKey(board)}:${id}`
export const knownPickRead = (key: string) => pickReads.get(key)
export const keepPickRead = (key: string, read: PickRead) => void pickReads.set(key, read)
