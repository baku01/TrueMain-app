/**
 * Jev, TypeSafe's System One model (`POST /v1/systemone`): a state and named
 * questions in, a typed answer per question out — for a `choice`, the option
 * it picks, its confidence and the probability of every option. Inside Tauri
 * the call and the API key stay in the shell (`src-tauri/src/jev.rs`); in
 * `npm run dev` the key is kept for the browser session and the call goes
 * through the dev server's `/__jev` proxy.
 */

export interface JevKeyStatus {
  set: boolean
  /** The key's last four characters. */
  hint: string | null
}

/**
 * A question's instructions: a sentence, or — TypeSafe's "structured
 * instructions" (docs.typesafe.ai/primitives/advanced) — an object holding the
 * question under `question` and the one subject it is about beside it (an
 * item, a candidate), so the state keeps only what every question shares.
 */
export type JevInstructions = string | { question: string, [subject: string]: unknown }

export interface JevChoiceQuestion {
  type: 'choice'
  instructions: JevInstructions
  /** Each option's label to what it means. */
  criteria: Record<string, string>
}

/** A yes/no question (TypeSafe's "noul"): answered with the probability of yes. */
export interface JevNoulQuestion {
  type: 'noul'
  instructions: JevInstructions
  criteria?: { true: string, false: string }
}

/**
 * A position on an ordered scale (TypeSafe's "score"): `criteria` the levels,
 * low to high, each describing a situation rather than a degree — the model
 * sees neither a level's number nor its neighbours.
 */
export interface JevScoreQuestion {
  type: 'score'
  instructions: JevInstructions
  criteria: string[]
}

export type JevQuestion = JevChoiceQuestion | JevNoulQuestion | JevScoreQuestion

export interface JevChoiceAnswer {
  type: 'choice'
  choice: string
  confidence: number
  probabilities: Record<string, number>
}

export interface JevNoulAnswer {
  type: 'noul'
  /** The probability of yes, 0–1. */
  noul: number
}

export interface JevScoreAnswer {
  type: 'score'
  /** The levels' numbers weighed by their probabilities: 0 … levels − 1. */
  score: number
  confidence: number
  probabilities: Record<string, number>
  /** Each level's number to its criterion, as Jev sent it back: how many levels the score runs over. */
  legend?: Record<string, string>
  /** How many levels the question had (`legend`'s, else its criteria's), set when the reply is checked (`replyOf`). */
  levels?: number
}

export type JevAnswer = JevChoiceAnswer | JevNoulAnswer | JevScoreAnswer

/**
 * What the request is about. TypeSafe advises an object for most requests, each
 * part under a descriptive name, and nothing the questions do not need.
 */
export type JevState = string | Record<string, unknown>

/** What a reply carries beside its answers: the exact version that answered and what the call cost. */
export interface JevReply {
  /** The version that answered; the one asked for when Jev did not say. */
  model: string
  answers: Record<string, JevAnswer>
  usage: { input_tokens: number, output_tokens: number } | null
  /** The questions whose answer was missing or out of range, left out of `answers`. */
  dropped: string[]
}

/**
 * The version every call asks for, pinned: TypeSafe moves `jev-latest` to each
 * new version, and the thresholds and the usual team (`jev-needs`' `USUAL`)
 * were tuned on what it answered — a new version is chosen here, then measured.
 */
export const JEV_MODEL = 'jev-1.14.0'
const DEV_KEY = 'truemain-jev-key'

async function invoke<T>(command: string, args: Record<string, unknown> = {}): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core')
  return await invoke<T>(command, args)
}

export async function jevKeyStatus(): Promise<JevKeyStatus> {
  if (insideTauri()) return await invoke<JevKeyStatus>('jev_key_status')
  const key = globalThis.sessionStorage?.getItem(DEV_KEY) ?? null
  return { set: !!key, hint: key ? key.slice(-4) : null }
}

/** Save the key, or forget it with null. */
export async function setJevKey(key: string | null): Promise<JevKeyStatus> {
  if (insideTauri()) return await invoke<JevKeyStatus>('jev_set_key', { key })
  if (key?.trim()) globalThis.sessionStorage?.setItem(DEV_KEY, key.trim())
  else globalThis.sessionStorage?.removeItem(DEV_KEY)
  return jevKeyStatus()
}

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
const within = (value: unknown, low: number, high: number) => finite(value) && value >= low - 1e-9 && value <= high + 1e-9

/** An answer as its question allows it, or null: a NaN or an out-of-range score must not reach a total. */
function checked(answer: unknown, question: JevQuestion): JevAnswer | null {
  if (!answer || typeof answer !== 'object') return null
  const given = answer as Record<string, unknown>
  if (question.type === 'noul') return within(given.noul, 0, 1) ? { type: 'noul', noul: given.noul as number } : null
  if (!within(given.confidence, 0, 1)) return null
  const probabilities = (given.probabilities && typeof given.probabilities === 'object' ? given.probabilities : {}) as Record<string, number>
  if (question.type === 'choice') {
    return typeof given.choice === 'string' && given.choice in question.criteria
      ? { type: 'choice', choice: given.choice, confidence: given.confidence as number, probabilities }
      : null
  }
  const legend = given.legend && typeof given.legend === 'object' ? given.legend as Record<string, string> : undefined
  const levels = (legend && Object.keys(legend).length) || question.criteria.length
  if (levels < 2 || !within(given.score, 0, levels - 1)) return null
  return { type: 'score', score: given.score as number, confidence: given.confidence as number, probabilities, ...(legend ? { legend } : {}), levels }
}

/** Jev's reply checked against what was asked: its answers there, each in range, the rest dropped and named. */
export function replyOf(raw: unknown, questions: Record<string, JevQuestion>): JevReply {
  const body = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  if (!body.answers || typeof body.answers !== 'object') throw new Error('Jev answered without answers')
  const given = body.answers as Record<string, unknown>
  const answers: Record<string, JevAnswer> = {}
  const dropped: string[] = []
  for (const [name, question] of Object.entries(questions)) {
    const answer = checked(given[name], question)
    if (answer) answers[name] = answer
    else dropped.push(name)
  }
  const usage = body.usage as JevReply['usage'] | undefined
  return {
    model: typeof body.model === 'string' && body.model ? body.model : JEV_MODEL,
    answers,
    usage: usage && finite(usage.input_tokens) && finite(usage.output_tokens) ? usage : null,
    dropped,
  }
}

/** Ask every question about `state` in one call: the answers by question name, checked (`replyOf`). */
export async function askJev(state: JevState, questions: Record<string, JevQuestion>): Promise<JevReply> {
  const started = performance.now()
  const body = { model: JEV_MODEL, state, questions }
  const raw = insideTauri()
    ? await invoke<unknown>('jev_system_one', { body })
    : await $fetch<unknown>('/__jev/v1/systemone', {
        method: 'POST',
        body,
        headers: { Authorization: `Bearer ${globalThis.sessionStorage?.getItem(DEV_KEY) ?? ''}` },
      })
  const reply = replyOf(raw, questions)
  if (import.meta.dev) console.info('[jev] call answered', { ms: Math.round(performance.now() - started), model: reply.model, usage: reply.usage }, raw)
  if (reply.model !== JEV_MODEL) console.warn(`[jev] ${reply.model} answered, not the pinned ${JEV_MODEL}: its answers are not kept for the session`)
  if (reply.dropped.length) console.warn('[jev] answers missing or out of range, left out:', reply.dropped)
  return reply
}
