import type { JevQuestion } from '~/utils/jev'
import type { ChampionText, Request } from '~/utils/jev-read'
import { about, kitOf } from '~/utils/jev-read'

/** The third of Jev's three reads (`utils/jev-read`): the lane choices, against the lane opponent. */

const FIT_LEVELS = [
  'Wrong for this champion or for this lane',
  'Workable here, but not what this champion wants against this opponent',
  'Exactly what this champion wants against this lane opponent',
]

/**
 * The lane choices as one request: each rune page, spell pair and starter
 * against the lane opponent — our champion and the opponent in the state,
 * each option in its own question (`about`) — and how soon boots are needed.
 */
export function laneRequest(input: {
  champion: ChampionText
  position: string
  /** Our champion's subclass (`subclassOf`): what its lane choices are for. */
  subclass: string
  opponent: ChampionText | null
  runePages: { key: string, text: string }[]
  spells: { key: string, text: string }[]
  starters: { key: string, text: string }[]
}): Request {
  const against = input.opponent ? 'laneOpponent' : 'an unknown lane opponent'
  const questions: Record<string, JevQuestion> = {}
  for (const page of input.runePages) {
    questions[`r_${page.key}`] = { type: 'score', instructions: about(`How well does \`runePage\` suit ourChampion laning against ${against}?`, { runePage: page.text }), criteria: FIT_LEVELS }
  }
  for (const spells of input.spells) {
    questions[`s_${spells.key}`] = { type: 'score', instructions: about(`How well do \`spells\` suit ourChampion laning against ${against}?`, { spells: spells.text }), criteria: FIT_LEVELS }
  }
  for (const starter of input.starters) {
    questions[`st_${starter.key}`] = { type: 'score', instructions: about(`How well do \`starters\` suit ourChampion's first levels against ${against}?`, { starters: starter.text }), criteria: FIT_LEVELS }
  }
  questions.bootsTiming = {
    type: 'score',
    instructions: `How soon does ourChampion need boots in the lane against ${against}?`,
    criteria: [
      'It can finish its first item before boots: the lane does not punish it for moving slowly',
      'It wants boots right after its first item',
      'It needs boots before its first item: the opponent kites, pokes or out-ranges it, or the lane needs the defense now',
    ],
  }
  return {
    state: {
      ourChampion: { name: input.champion.name, role: input.position, subclass: input.subclass, ...kitOf(input.champion) },
      ...(input.opponent ? { laneOpponent: { name: input.opponent.name, ...kitOf(input.opponent) } } : {}),
    },
    questions,
  }
}
