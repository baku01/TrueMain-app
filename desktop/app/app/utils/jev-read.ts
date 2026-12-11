import type { JevAnswer, JevQuestion } from '~/utils/jev'

/**
 * What Jev reads, and only that: the meaning of texts — a champion's kit, an
 * item's effects, a rune page, a pair of spells — never a number. TypeSafe's
 * own guidance shapes every question here:
 *
 * - System One models answer "gut-check" judgments, one specific thing per
 *   question, and are not calculators: they "do not compare numeric values
 *   reliably", so win rates, games and win probability stay in code
 *   (`utils/jev-recommend`), out of every state and every question;
 * - a judgment on a scale is a Score whose levels "describe situations, not
 *   degrees", low to high; a yes/no fact is a Noul asked as a question whose
 *   yes is the high value, with what counts as yes and as no spelled out;
 * - the state is an object, each part under a descriptive name, holding only
 *   what its questions need ("accuracy falls as the state grows with content
 *   unrelated to the decision") — so the enemy kits, the items and the lane
 *   are three requests, sent together (`utils/jev-read-champions`,
 *   `utils/jev-read-items`, `utils/jev-read-lane`);
 * - a question about one subject of many (an enemy, an item, a lane choice, a
 *   candidate) carries that subject in its own structured instructions
 *   (`about`, docs.typesafe.ai/primitives/advanced), the state only what every
 *   question of the request shares: each question is read against the state
 *   and itself alone, so no question reads the other items or candidates;
 * - every question a request may need goes in that one request (speculative
 *   fan-out), and the answers are combined in code (composite scoring).
 *
 * A fact does not change within a patch nor within a version of Jev: what
 * was read is kept for the session under both (`utils/jev-read-cache`), and
 * only what is new is asked.
 */

/** A champion's passive and abilities, as Data Dragon words them. */
export interface AbilityText { key: string, name: string, description: string }

export interface ChampionText {
  id: number
  name: string
  /** Riot's classes, first the main one (`Fighter, Tank`). */
  classes: string[]
  kit: AbilityText[]
}

/**
 * Whether a champion's English kit came in (`useChampionTexts`): one read by
 * its classes alone is not asked about, and what is read beside it is not
 * kept for the session.
 */
export const hasKit = (champion: ChampionText | null | undefined): boolean => !!champion && champion.kit.length > 0

/** What Jev read of an enemy champion's kit, each 0 (none) to 1 (the most). */
export interface ChampionRead {
  cc: number
  /** How much of its hard crowd control Tenacity shortens: none of airborne, suppression, stasis, drowsy or nearsight. */
  ccReducible: number
  heal: number
  /** How much of its healing is done in fights, where Grievous Wounds reaches it, not regenerated out of them. */
  healInFight: number
  burst: number
  autos: number
  tank: number
  /** How sure Jev was over the seven, TypeSafe's measure averaged. */
  confidence: number
}

/**
 * What Jev read of an item: five facts (probability of yes), how well it suits
 * our champion (0–1), and on the support lane two more (`ALLY_FACTS`): what it
 * does for the allies a support plays for. The facts are the item's whoever
 * holds it, asked and kept apart from the fit (`itemFactsRequest`).
 */
export interface ItemRead {
  antiHeal: number
  tenacity: number
  antiBurst: number
  vsAutos: number
  vsTanks: number
  kit: number
  /** A shield, a heal or less damage taken it gives allies: a support's answer to burst. Asked on the support lane only. */
  allyBurst?: number
  /** Crowd control it removes or shortens on an ally: a support's answer to it. Asked on the support lane only. */
  allyCc?: number
}

/** How well a lane choice suits our champion against the lane opponent, 0–1, and how sure Jev was. */
export interface FitRead { fit: number, confidence: number }

export interface Request { state: Record<string, unknown>, questions: Record<string, JevQuestion> }

/**
 * A question about one subject, TypeSafe's structured instructions: the
 * question under `question`, its subject beside it under the name the
 * question refers to it by (`champion`, `item`, `candidate`) — not in the
 * state, where every other question of the request would read it too.
 */
export const about = (question: string, subject: Record<string, unknown>): { question: string, [subject: string]: unknown } => ({ question, ...subject })

/** A champion's classes and abilities as a state reads them. */
export const kitOf = (champion: ChampionText) => ({
  classes: champion.classes.join(', ') || 'unknown',
  abilities: Object.fromEntries(champion.kit.map(ability => [`${ability.key} — ${ability.name}`, ability.description])),
})

/** A champion as the subject of a question (`about`): its name with its kit. */
export const championOf = (champion: ChampionText) => ({ name: champion.name, ...kitOf(champion) })

/**
 * A Score answer on 0–1 — its expected level over the top one, as TypeSafe
 * normalises it (docs.typesafe.ai/patterns/composite-scoring) — with its
 * confidence; null when it did not come back.
 *
 * `score` is already the levels' mean weighed by their probabilities: an
 * answer spread over the levels sits toward the middle by itself, and is not
 * pulled there again by its confidence (it was, until 2026-12-11: the spread
 * counted twice). The confidence is returned apart, a filter where a decision
 * needs one (`DEVIATE.lane` in `jev-recommend`), never folded into the value.
 *
 * The levels are the answer's own (`legend`, or the question's criteria as
 * `replyOf` counted them); `levels` only for an answer that carries neither.
 */
export function scoreOf(answer: JevAnswer | undefined, levels = 3): { value: number, confidence: number } | null {
  if (!answer || answer.type !== 'score' || !Number.isFinite(answer.score) || !Number.isFinite(answer.confidence)) return null
  const count = Object.keys(answer.legend ?? {}).length || answer.levels || levels
  if (count < 2) return null
  return { value: Math.min(1, Math.max(0, answer.score / (count - 1))), confidence: answer.confidence }
}

/** A Noul answer: the probability of yes; null when it did not come back. */
export function noulOf(answer: JevAnswer | undefined): number | null {
  return answer && answer.type === 'noul' && Number.isFinite(answer.noul) ? Math.min(1, Math.max(0, answer.noul)) : null
}

/**
 * A yes from a Noul: TypeSafe's own reading of its probability — 0.7 or more
 * a yes, 0.3 or less a no, between them unsure, which a yes/no rule must not
 * take as a yes.
 */
export const NOUL_YES = 0.7
