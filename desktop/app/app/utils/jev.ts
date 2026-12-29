/**
 * Jev, TypeSafe's System One model (`POST /v1/systemone`): a state and named
 * questions in, a typed answer per question out — for a `choice`, the option
 * it picks, its confidence and the probability of every option. Inside Tauri
 * the call and the API key stay in the shell (`src-tauri/src/jev.rs`); in
 * `npm run dev` the key is kept for the browser session and the call goes
 * through the dev server's `/__jev` proxy.
 *
 * The player may choose the Local mode instead, free and without a key: no
 * question is asked there. Champion picks are ordered by the source's
 * statistics alone, and Teacher, run inside the app (`crates/jev-local`),
 * orders the build's purchases. The shell holds the choice (`jev_local.rs`).
 * In `npm run dev` there is no shell, so no Local mode.
 */

import { readonly, ref } from 'vue'

export type JevProvider = 'typesafe' | 'local'

export interface JevKeyStatus {
  set: boolean
  /** The key's last four characters. */
  hint: string | null
  /** An older shell may omit the provider. That cannot authorize a paid call. */
  provider?: JevProvider
  /** What the Local mode holds: Teacher. */
  local?: JevLocalStatus
  /** Whether an ask can go out: a key for TypeSafe; always in the Local mode. */
  ready?: boolean
}

export interface JevLocalStatus {
  generation: number
  teacherInstalled?: boolean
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

/** Who answered last time the status was read: every ask reads it first (`jevReady`), so the cache keys follow a switch at once. */
const provider = ref<JevProvider | null>(null)

/** Who answers, as last read: the texts that speak of what an ask costs follow it (`jevText`). */
export const jevProvider = readonly(provider)

/** A text that differs in the Local mode, in that version (`<key>Local`) when it is the chosen one. */
export const jevText = <K extends string>(key: K): K | `${K}Local` => (provider.value === 'local' ? `${key}Local` as const : key)

/** How long one native ask of the Local mode may take. */
export const LOCAL_TIMEOUT_MS = 120_000

/** Whether a call can go out, the provider noted for `jevText`. */
export const jevReady = (status: JevKeyStatus) => status.ready ?? status.set

function noted(status: JevKeyStatus): JevKeyStatus {
  if (status.provider) provider.value = status.provider
  return status
}

async function invoke<T>(command: string, args: Record<string, unknown> = {}): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core')
  return await invoke<T>(command, args)
}

export async function jevKeyStatus(): Promise<JevKeyStatus> {
  if (insideTauri()) return noted(await invoke<JevKeyStatus>('jev_key_status'))
  const key = globalThis.sessionStorage?.getItem(DEV_KEY) ?? null
  return noted({ set: !!key, hint: key ? key.slice(-4) : null, provider: 'typesafe', ready: !!key })
}

/** Choose who answers. Only the shell has the Local mode. */
export async function setJevProvider(next: JevProvider): Promise<JevKeyStatus> {
  if (!insideTauri()) throw new Error('the local Jev model runs in the desktop app only')
  return noted(await invoke<JevKeyStatus>('jev_set_provider', { kind: next }))
}

/** Delete the downloaded Teacher. */
export async function removeJevLocal(): Promise<JevLocalStatus> {
  if (!insideTauri()) throw new Error('the local Jev model runs in the desktop app only')
  return await invoke<JevLocalStatus>('jev_local_remove')
}

/** Save the key, or forget it with null. */
export async function setJevKey(key: string | null): Promise<JevKeyStatus> {
  if (insideTauri()) return noted(await invoke<JevKeyStatus>('jev_set_key', { key }))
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

export interface LocalCall { signal: AbortSignal, generation: number }

/** One deadline and cancellation id per native ask, including its queue time. */
export async function localInvoke<T>(command: string, args: Record<string, unknown>, call: LocalCall): Promise<T> {
  const { signal, generation } = call
  if (signal.aborted) throw new Error('local Jev ask cancelled')
  const requestId = crypto.getRandomValues(new Uint32Array(4)).join('-')
  let timer: ReturnType<typeof setTimeout> | undefined
  let cancel: () => void
  const late = new Promise<never>((_, reject) => {
    cancel = () => {
      void invoke('jev_local_cancel', { requestId, generation }).catch(() => {})
      reject(new Error(signal.aborted ? 'local Jev ask cancelled' : 'local Jev timed out'))
    }
    signal.addEventListener('abort', cancel, { once: true })
    timer = setTimeout(cancel, LOCAL_TIMEOUT_MS)
  })
  try {
    return await Promise.race([invoke<T>(command, { ...args, requestId, generation }), late])
  }
  finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', cancel!)
  }
}

/** Ask TypeSafe every question about `state` in one call: the answers by question name, checked (`replyOf`). */
export async function askJev(state: JevState, questions: Record<string, JevQuestion>): Promise<JevReply> {
  // The Local mode sends no question anywhere (`jev.rs` refuses one too).
  if (provider.value !== 'typesafe') throw new Error('local Jev ask cancelled')
  const started = performance.now()
  const model = JEV_MODEL
  const body = { model, state, questions }
  const raw = insideTauri()
    ? await invoke<unknown>('jev_system_one', { body })
    : await $fetch<unknown>('/__jev/v1/systemone', {
        method: 'POST',
        body,
        headers: { Authorization: `Bearer ${globalThis.sessionStorage?.getItem(DEV_KEY) ?? ''}` },
      })
  const reply = replyOf(raw, questions)
  if (import.meta.dev) console.info('[jev] call answered', { ms: Math.round(performance.now() - started), model: reply.model, usage: reply.usage }, raw)
  if (reply.model !== model) console.warn(`[jev] ${reply.model} answered, not the pinned ${model}: its answers are not kept for the session`)
  if (reply.dropped.length) console.warn('[jev] answers missing or out of range, left out:', reply.dropped)
  return reply
}
