import { getCurrentInstance, getCurrentScope, onScopeDispose, watch } from 'vue'
import type { JevAnswer, JevReply, JevState, JevQuestion } from '~/utils/jev'
import type { LocalRead } from '~/utils/jev-pace'
import type { Request } from '~/utils/jev-read'
import { LOCAL_MODEL, askJev, jevKeyStatus, jevModel, jevProvider } from '~/utils/jev'

/**
 * Jev's batches asked so that one failing does not lose the others: each is
 * asked on its own, what came back is kept whatever the rest did, and the
 * failure is told by kind — a missing or refused key is the player's to fix in
 * Settings, not a call to retry.
 */

export type JevFailureKind = 'noKey' | 'badKey' | 'rateLimited' | 'http' | 'unreachable' | 'slow' | 'noTexts' | 'other'

export interface JevFailure {
  kind: JevFailureKind
  /** The HTTP status Jev answered, where it answered one. */
  status: number | null
  message: string
  /**
   * Whether asking again can change anything: not for a key to fix, nor for a
   * request Jev refused as malformed or too large (400, 413, 415, 422) — the
   * same request fails the same, and each try is paid.
   */
  retryable: boolean
}

/** How many of the questions asked came back: what the page tells when only part of them did. */
export interface JevCoverage { asked: number, answered: number }

export interface Asked {
  answers: Record<string, JevAnswer>
  /** The versions that answered (`JevReply.model`): a read is kept for the session under the one version that gave it. */
  models: string[]
  /** Questions asked and questions back, those a memo (`askBatches`) served counted as back. */
  coverage: JevCoverage
  /** The first batch's failure, where one failed. */
  failure: JevFailure | null
}

/**
 * Too many requests (429) or Jev overloaded (529) are asked again up to
 * `RETRIES` more times, after 1 s, 2 s, 4 s, each ±30 % so the batches sent
 * together do not come back together — or after Jev's `retry-after` where the
 * shell passes it on, unless it asks for more than `MAX_WAIT_MS`: the page is
 * not held that long. A failure on the way (408, any other 5xx, no
 * connection, no answer in time) is asked again once: TypeSafe's SDKs retry
 * those too (docs.typesafe.ai/sdk/python/api/retries), but each of ours may
 * hold the page the shell's whole timeout. Never the local model's: its
 * failure is not a network's, and it reads for seconds.
 */
export const RETRIES = 3
export const BACKOFF_MS = 1000
export const MAX_WAIT_MS = 10_000
const BUSY = new Set([429, 529])

/** How many more times a failure is worth asking on its own. */
function retriesOf(failure: JevFailure): number {
  if (failure.status !== null && BUSY.has(failure.status)) return RETRIES
  if (jevModel() === LOCAL_MODEL) return 0
  const transient = failure.status === null ? failure.kind === 'unreachable' : failure.status === 408 || failure.status >= 500
  return transient ? 1 : 0
}

/** Refused for what was sent: asked again, it fails again. */
const REFUSED = new Set([400, 413, 415, 422])
/** The statuses of a request refused as it is, whatever asks it again (`retryable`). */
export const REFUSED_STATUSES: ReadonlySet<number> = REFUSED

/** What a failed call carries: the shell's `{ status, retryAfter, message }`, the dev proxy's fetch error, or a message. */
type Carried = { statusCode?: unknown, status?: unknown, retryAfter?: unknown, message?: unknown, response?: { headers?: { get?: (name: string) => string | null } } }
const carried = (error: unknown): Carried | null => (error && typeof error === 'object' ? error as Carried : null)

function messageOf(error: unknown): string {
  if (error instanceof Error) return error.message
  const own = carried(error)
  return typeof own?.message === 'string' ? own.message : String(error)
}

/** The HTTP status of a failed call: the shell's object or the dev proxy's fetch error carries it, the shell's message spells it (`jev.rs`). */
function statusOf(error: unknown, message: string): number | null {
  const own = carried(error)
  const status = own ? own.statusCode ?? own.status : undefined
  if (typeof status === 'number') return status
  const spelled = /Jev answered (\d{3})/.exec(message)
  return spelled ? Number(spelled[1]) : null
}

/** Jev's `retry-after` in ms — seconds or an HTTP date — where the error carries it; null else. */
export function retryAfterOf(error: unknown, now = Date.now()): number | null {
  const own = carried(error)
  const header = own?.retryAfter ?? own?.response?.headers?.get?.('retry-after') ?? /retry-after[:=]\s*([^\s;,)]+)/i.exec(messageOf(error))?.[1]
  if (header === undefined || header === null || header === '') return null
  const seconds = Number(header)
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000)
  const date = Date.parse(String(header))
  return Number.isFinite(date) ? Math.max(0, date - now) : null
}

export function failureOf(error: unknown): JevFailure {
  const message = messageOf(error)
  const status = statusOf(error, message)
  if (/local Jev ask cancelled|Teacher: cancelled|Teacher: local provider is disabled/i.test(message))
    return { kind: 'other', status, message: '', retryable: true }
  // No key for TypeSafe, or the local model chosen and not downloaded: either way, Settings.
  if (/no Jev API key|local Jev model is not downloaded/i.test(message)) return { kind: 'noKey', status, message, retryable: false }
  if (status === 401 || status === 403) return { kind: 'badKey', status, message, retryable: false }
  if (status === 429) return { kind: 'rateLimited', status, message, retryable: true }
  if (status !== null) return { kind: 'http', status, message, retryable: !REFUSED.has(status) }
  // The local model past its time limit (`localInvoke` in `jev.ts`): what it read is kept, the rest asked on the next click.
  if (/local Jev timed out/i.test(message)) return { kind: 'slow', status, message, retryable: true }
  if (/unreachable|timed? ?out|network|fetch/i.test(message)) return { kind: 'unreachable', status, message, retryable: true }
  return { kind: 'other', status, message, retryable: true }
}

/** A missing or refused key: asking again pays nothing and changes nothing until the key does. */
export const keyFailure = (failure: JevFailure | null) => failure?.kind === 'noKey' || failure?.kind === 'badKey'

/** Whether the page offers to ask again: not where the same ask would fail the same (`JevFailure.retryable`). */
export const retryable = (failure: JevFailure | null) => !failure || failure.retryable !== false

/**
 * An ask whose English texts did not all load (`useJevTexts`): Jev reads
 * English alone, so what it could not read whole is not asked — or, read
 * beside a kit that is missing, not kept for the session.
 */
export const textsFailure = (what: string): JevFailure => ({ kind: 'noTexts', status: null, message: `English texts missing: ${what}`, retryable: true })

type Ask = (state: JevState, questions: Record<string, JevQuestion>) => Promise<JevReply>

/** The price shown at the click is binding, even while the status read is queued. */
export async function jevStatusForClick(signal: AbortSignal) {
  const shown = jevProvider.value
  const status = await jevKeyStatus().catch(() => null)
  if (signal.aborted || (shown && status && shown !== status.provider)) throw new Error('local Jev ask cancelled')
  return status?.provider ? status : null
}

/** Keep answers across changes of the board, but stop local work when
 * leaving the page or switching Jev off in the draft. */
export function useJevLifetime() {
  let controller = new AbortController()
  if (getCurrentScope()) onScopeDispose(() => controller.abort())
  if (getCurrentInstance()) {
    watch(useState<boolean>('draft-with-jev'), (enabled) => {
      if (enabled) return
      controller.abort()
      controller = new AbortController()
    }, { flush: 'sync' })
  }
  return () => controller.signal
}

export interface AskOptions {
  ask?: Ask
  signal?: AbortSignal
  wait?: (ms: number) => Promise<void>
  /** 0–1, for the backoff's jitter. */
  random?: () => number
  /**
   * The batches that came back whole of an ask that did not wholly answer, by
   * their content: the next ask takes them from here, and pays only for those
   * that failed. Its owner clears it once an ask answers in full.
   */
  memo?: Map<string, JevReply>
  /**
   * A local read (`utils/jev-pace`): told the questions of this ask as it starts
   * (`asked`), then those of each batch as it settles (`done`), a memo's
   * included; each batch sent to the model goes through its `turn`.
   */
  local?: LocalRead
}

const pause = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))

/** The pause before try `attempt` (1 the first retry): Jev's `retry-after`, else the backoff with its jitter; null past the limit. */
export function backoffOf(error: unknown, attempt: number, random: () => number = Math.random): number | null {
  const after = retryAfterOf(error)
  if (after !== null) return after <= MAX_WAIT_MS ? after : null
  return Math.round(BACKOFF_MS * 2 ** (attempt - 1) * (0.7 + 0.6 * random()))
}

/** One batch, asked again as far as its failure is worth it (`retriesOf`). */
async function askOne(part: Request, ask: Ask, wait: (ms: number) => Promise<void>, random: () => number) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await ask(part.state, part.questions)
    }
    catch (error) {
      const delay = attempt <= retriesOf(failureOf(error)) ? backoffOf(error, attempt, random) : null
      if (delay === null) throw error
      await wait(delay)
    }
  }
}

/**
 * The local model reads one batch at a time and a batch's time limit counts its
 * wait in the queue (`localInvoke`): each is sent once the one before it
 * settled, whichever ask it belongs to, so each has the whole limit.
 */
let localLine: Promise<unknown> = Promise.resolve()
function inLine<T>(work: () => Promise<T>): Promise<T> {
  const turn = localLine.then(work)
  localLine = turn.catch(() => {})
  return turn
}

/**
 * Every batch asked, each settled on its own (`Promise.allSettled`): the answers
 * that came back, merged, and how many did. TypeSafe's are sent at once, the
 * local model's one after the other (`inLine`).
 */
export async function askBatches(parts: Request[], options: AskOptions = {}): Promise<Asked> {
  const { ask = askJev, wait = pause, random = Math.random, memo, signal, local } = options
  const model = jevModel()
  const sizeOf = (part: Request) => Object.keys(part.questions).length
  const send: Ask = (state, questions) => {
    if (signal?.aborted) throw new Error('local Jev ask cancelled')
    return ask(state, questions)
  }
  local?.count(parts.reduce((sum, part) => sum + sizeOf(part), 0), 0)
  const settled = await Promise.allSettled(parts.map(async (part) => {
    // Keyed by the model too: after a switch, a batch the other one answered is not served for this one.
    const key = memo ? `${model}|${JSON.stringify(part)}` : ''
    const one = () => askOne(part, send, wait, random)
    try {
      const known = memo?.get(key)
      if (known) return known
      const reply = await (model === LOCAL_MODEL ? inLine(() => (local ? local.turn(sizeOf(part), one) : one())) : one())
      // A batch with answers dropped is asked again whole next time, not served from here.
      if (!reply.dropped.length) memo?.set(key, reply)
      return reply
    }
    finally {
      local?.count(0, sizeOf(part))
    }
  }))
  const answers: Record<string, JevAnswer> = {}
  const models = new Set<string>()
  const coverage: JevCoverage = { asked: 0, answered: 0 }
  let failure: JevFailure | null = null
  settled.forEach((result, index) => {
    const names = Object.keys(parts[index]!.questions)
    coverage.asked += names.length
    if (result.status === 'fulfilled') {
      Object.assign(answers, result.value.answers)
      models.add(result.value.model)
      // An answer missing or out of range (`replyOf`) did not come back.
      coverage.answered += names.filter(name => name in result.value.answers).length
    }
    else failure ??= failureOf(result.reason)
  })
  return { answers, models: [...models], coverage, failure }
}

/** Several asks as one: their answers merged, their questions counted together, the first failure told. */
export const mergeAsked = (...all: Asked[]): Asked => ({
  answers: Object.assign({}, ...all.map(one => one.answers)),
  models: [...new Set(all.flatMap(one => one.models))],
  coverage: all.reduce((sum, one) => ({ asked: sum.asked + one.coverage.asked, answered: sum.answered + one.coverage.answered }), { asked: 0, answered: 0 }),
  failure: all.find(one => one.failure)?.failure ?? null,
})

/**
 * What an ask leaves: its first failure, and — where only part of the
 * questions came back — that coverage, the answer standing on the rest.
 * A failure without a coverage is total: nothing came back of what was asked.
 */
export function outcomeOf(asked: Asked): { failure: JevFailure | null, partial: JevCoverage | null } {
  const { coverage, failure } = asked
  if (coverage.asked && !coverage.answered) return { failure: failure ?? failureOf('Jev did not answer'), partial: null }
  return { failure, partial: coverage.answered < coverage.asked ? coverage : null }
}

/**
 * The version an ask's reads are kept under (`JevReply.model`): the one that
 * answered when one did — the pinned one when nothing was asked — and null
 * when several did, whose answers are then used once and not kept.
 */
export function answeredBy(asked: Asked, pinned: string): string | null {
  if (!asked.models.length) return pinned
  return asked.models.length === 1 ? asked.models[0]! : null
}
