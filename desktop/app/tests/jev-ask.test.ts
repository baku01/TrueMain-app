import type { JevAnswer, JevQuestion, JevReply } from '~/utils/jev'
import type { Request } from '~/utils/jev-read'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BACKOFF_MS, MAX_WAIT_MS, RETRIES, answeredBy, askBatches, backoffOf, failureOf, keyFailure, mergeAsked, outcomeOf, retryAfterOf, retryable } from '~/utils/jev-ask'

const model = vi.hoisted(() => ({ name: 'jev-test' }))
vi.mock('~/utils/jev', () => ({ askJev: vi.fn(), JEV_MODEL: 'jev-test', jevModel: () => model.name, LOCAL_MODEL: 'openjev-local', LOCAL_BATCH: 24, jevReady: (status: { set: boolean, ready?: boolean }) => status.ready ?? status.set }))

const score: JevAnswer = { type: 'score', score: 2, confidence: 1, probabilities: {} }
const question: JevQuestion = { type: 'score', instructions: 'q', criteria: ['a', 'b', 'c'] }
const part = (...names: string[]): Request => ({ state: { part: names.join() }, questions: Object.fromEntries(names.map(name => [name, question])) })
/** Jev as a fake: every question answered, but the batches holding `failing` refused with `error`. */
const reply = (answers: Record<string, JevAnswer>, fields: Partial<JevReply> = {}): JevReply => ({ model: 'jev-test', answers, usage: null, dropped: [], ...fields })
const jev = (failing: string[] = [], error: unknown = 'Jev answered 500 Internal Server Error: boom') =>
  vi.fn(async (_state: unknown, questions: Record<string, JevQuestion>) => {
    if (Object.keys(questions).some(name => failing.includes(name))) throw error
    return reply(Object.fromEntries(Object.keys(questions).map(name => [name, score])))
  })
const wait = vi.fn(async () => {})
/** Jev failing `times` times with `error`, then answering. */
const failingFirst = (times: number, error: unknown) => {
  let calls = 0
  return vi.fn(async () => {
    if (calls++ < times) throw error
    return reply({ a: score })
  })
}

describe('failureOf', () => {
  it('tells a missing key, a refused one, too many requests and another status apart, from the shell\'s message or the fetch error', () => {
    expect(failureOf('no Jev API key is set')).toMatchObject({ kind: 'noKey' })
    // The local model chosen but not downloaded (`LocalError::NotInstalled`): Settings, like a missing key.
    expect(failureOf('the local Jev model is not downloaded')).toMatchObject({ kind: 'noKey', retryable: false })
    // A local load or read failure keeps the shell's words for the alert.
    expect(failureOf('local Jev failed: model load failed: GLiClass uni-encoder requires scorer_type=mlp')).toMatchObject({ kind: 'other', message: 'local Jev failed: model load failed: GLiClass uni-encoder requires scorer_type=mlp' })
    expect(failureOf('Jev answered 401 Unauthorized: bad key')).toMatchObject({ kind: 'badKey', status: 401 })
    expect(failureOf(Object.assign(new Error('Forbidden'), { statusCode: 403 }))).toMatchObject({ kind: 'badKey', status: 403 })
    expect(failureOf('Jev answered 429 Too Many Requests: slow down')).toMatchObject({ kind: 'rateLimited', status: 429 })
    expect(failureOf('Jev answered 502 Bad Gateway: ')).toMatchObject({ kind: 'http', status: 502 })
    expect(failureOf('Jev unreachable: error sending request')).toMatchObject({ kind: 'unreachable', status: null })
    // The local model past its time limit: its own words, retried on the next click.
    expect(failureOf(new Error('local Jev timed out'))).toMatchObject({ kind: 'slow', retryable: true })
    // A request the local model refuses as it is (too long, malformed): a 400, not asked again.
    expect(failureOf({ status: 400, message: 'local Jev refused the request: part of the state was dropped' })).toMatchObject({ kind: 'http', status: 400, retryable: false })
    expect(failureOf(new Error('our champion is not known yet'))).toMatchObject({ kind: 'other' })
    // The shell's own error object, when it passes the status on (`jev.rs`).
    expect(failureOf({ status: 529, retryAfter: '2', message: 'Jev answered 529: overloaded' })).toMatchObject({ kind: 'http', status: 529, message: 'Jev answered 529: overloaded' })
    // A request the shell refused before sending it (`checked_body`): no retry-after, never asked again.
    expect(failureOf({ status: 413, retryAfter: null, message: 'Jev request refused: 401 questions, 400 at most' })).toMatchObject({ kind: 'http', status: 413, retryable: false })
    expect(retryAfterOf({ status: 429, retryAfter: null, message: 'Jev answered 429 Too Many Requests: slow down' })).toBeNull()
  })

  it('offers no retry for a request Jev refused as malformed or too large', () => {
    for (const status of [400, 413, 415, 422]) expect(retryable(failureOf(`Jev answered ${status} Bad: `))).toBe(false)
    for (const status of [429, 500, 529]) expect(retryable(failureOf(`Jev answered ${status} Busy: `))).toBe(true)
    expect(retryable(failureOf('Jev answered 401 Unauthorized: '))).toBe(false)
    expect(retryable(failureOf('Jev unreachable: error sending request'))).toBe(true)
    expect(retryable(null)).toBe(true)
  })

  it('reads Jev\'s retry-after from the shell\'s object, the proxy\'s headers or the message, in seconds or as a date', () => {
    expect(retryAfterOf({ status: 429, retryAfter: 3 })).toBe(3000)
    expect(retryAfterOf({ statusCode: 429, response: { headers: { get: (name: string) => (name === 'retry-after' ? '1.5' : null) } } })).toBe(1500)
    expect(retryAfterOf('Jev answered 429 Too Many Requests (retry-after: 2): slow down')).toBe(2000)
    expect(retryAfterOf({ retryAfter: 'Thu, 01 Jan 1970 00:00:05 GMT' }, 1000)).toBe(4000)
    expect(retryAfterOf('Jev answered 429 Too Many Requests: slow down')).toBeNull()
  })

  it('offers no retry for a key to fix', () => {
    expect(keyFailure(failureOf('no Jev API key is set'))).toBe(true)
    expect(keyFailure(failureOf('Jev answered 401 Unauthorized: '))).toBe(true)
    expect(keyFailure(failureOf('Jev answered 500 Internal Server Error: '))).toBe(false)
    expect(keyFailure(null)).toBe(false)
  })
})

describe('askBatches', () => {
  it('keeps what came back when a batch fails, and tells how much did', async () => {
    const asked = await askBatches([part('a', 'b'), part('c')], { ask: jev(['c']), wait })
    expect(Object.keys(asked.answers)).toEqual(['a', 'b'])
    expect(asked.coverage).toEqual({ asked: 3, answered: 2 })
    expect(asked.failure).toMatchObject({ kind: 'http', status: 500 })
    expect(outcomeOf(asked)).toMatchObject({ partial: { asked: 3, answered: 2 } })
  })

  it('asks again only the batches that failed, the others served by the memo', async () => {
    const memo = new Map<string, JevReply>()
    const parts = [part('a'), part('b')]
    await askBatches(parts, { ask: jev(['b']), wait, memo })
    const again = jev()
    const asked = await askBatches(parts, { ask: again, wait, memo })
    expect(again).toHaveBeenCalledTimes(1)
    expect(Object.keys(again.mock.calls[0]![1])).toEqual(['b'])
    expect(asked.coverage).toEqual({ asked: 2, answered: 2 })
    expect(outcomeOf(asked)).toEqual({ failure: null, partial: null })
  })

  it('asks again on too many requests or an overloaded Jev, backing off 1 s, 2 s, 4 s with jitter, and fails past the retries', async () => {
    const pause = vi.fn(async () => {})
    const twice = failingFirst(2, 'Jev answered 529 Site Overloaded: ')
    expect((await askBatches([part('a')], { ask: twice, wait: pause, random: () => 0.5 })).coverage.answered).toBe(1)
    expect(pause.mock.calls.map(([ms]) => ms)).toEqual([BACKOFF_MS, 2 * BACKOFF_MS])

    pause.mockClear()
    const always = jev(['a'], 'Jev answered 429 Too Many Requests: slow down')
    const asked = await askBatches([part('a')], { ask: always, wait: pause, random: () => 0.5 })
    expect(always).toHaveBeenCalledTimes(RETRIES + 1)
    expect(pause.mock.calls.map(([ms]) => ms)).toEqual([1000, 2000, 4000])
    expect(outcomeOf(asked)).toMatchObject({ failure: { kind: 'rateLimited', retryable: true }, partial: null })
  })

  it('jitters each pause by up to 30 %, and waits what Jev\'s retry-after says — failing at once when it asks too long', () => {
    expect(backoffOf('Jev answered 429: ', 1, () => 0)).toBe(700)
    expect(backoffOf('Jev answered 429: ', 3, () => 1)).toBe(5200)
    expect(backoffOf({ status: 429, retryAfter: 5 }, 1)).toBe(5000)
    expect(backoffOf({ status: 429, retryAfter: MAX_WAIT_MS / 1000 + 1 }, 1)).toBeNull()
  })

  it('does not wait on a failure asking again cannot change: a key, a malformed or too large request', async () => {
    for (const error of ['Jev answered 401 Unauthorized: ', 'Jev answered 400 Bad Request: ', 'Jev answered 413 Payload Too Large: ', 'Jev answered 422 Unprocessable Entity: ']) {
      const pause = vi.fn(async () => {})
      const refused = jev(['a'], error)
      await askBatches([part('a')], { ask: refused, wait: pause })
      expect(refused).toHaveBeenCalledTimes(1)
      expect(pause).not.toHaveBeenCalled()
    }
    const asked = await askBatches([part('a')], { ask: jev(['a'], 'Jev answered 422 Unprocessable Entity: '), wait })
    expect(outcomeOf(asked).failure).toMatchObject({ kind: 'http', status: 422, retryable: false })
  })

  it('asks once more after a failure on the way: a server error, a timeout, no connection', async () => {
    for (const error of ['Jev answered 500 Internal Server Error: ', 'Jev answered 408 Request Timeout: ', 'Jev unreachable: error sending request']) {
      const refused = jev(['a'], error)
      await askBatches([part('a')], { ask: refused, wait })
      expect(refused, error).toHaveBeenCalledTimes(2)
    }
    expect((await askBatches([part('a')], { ask: failingFirst(1, 'Jev answered 502 Bad Gateway: '), wait })).coverage.answered).toBe(1)
  })

  it('never asks the local model again by itself after a failure', async () => {
    model.name = 'openjev-local'
    const refused = jev(['a'], 'Jev answered 500 Internal Server Error: ')
    await askBatches([part('a')], { ask: refused, wait })
    model.name = 'jev-test'
    expect(refused).toHaveBeenCalledTimes(1)
  })

  it('counts an answer Jev dropped as not come back, and asks its batch again next time', async () => {
    const memo = new Map<string, JevReply>()
    const short = vi.fn(async () => reply({ a: score }, { dropped: ['b'] }))
    const asked = await askBatches([part('a', 'b')], { ask: short, wait, memo })
    expect(asked.coverage).toEqual({ asked: 2, answered: 1 })
    expect(outcomeOf(asked).partial).toEqual({ asked: 2, answered: 1 })
    expect(memo.size).toBe(0)
  })

  it('tells which version answered: one kept under, several not kept, the pinned one when nothing was asked', async () => {
    const asked = await askBatches([part('a')], { ask: jev(), wait })
    expect(asked.models).toEqual(['jev-test'])
    expect(answeredBy(asked, 'jev-pinned')).toBe('jev-test')
    const other = await askBatches([part('b')], { ask: vi.fn(async () => reply({ b: score }, { model: 'jev-9' })), wait })
    expect(answeredBy(mergeAsked(asked, other), 'jev-pinned')).toBeNull()
    expect(answeredBy(await askBatches([], { wait }), 'jev-pinned')).toBe('jev-pinned')
  })

  it('counts nothing to ask as a whole answer, and merges several asks', async () => {
    const none = await askBatches([], { ask: jev(), wait })
    expect(outcomeOf(none)).toEqual({ failure: null, partial: null })
    const merged = mergeAsked(none, await askBatches([part('a')], { ask: jev(['a']), wait }), await askBatches([part('b')], { ask: jev(), wait }))
    expect(merged.coverage).toEqual({ asked: 2, answered: 1 })
    expect(Object.keys(merged.answers)).toEqual(['b'])
    expect(merged.failure).toMatchObject({ kind: 'http' })
  })
})

describe('askBatches on this computer', () => {
  beforeEach(() => { model.name = 'openjev-local' })
  afterEach(() => { model.name = 'jev-test' })

  /** Jev as a fake that answers a batch only when told to. */
  const held = () => {
    const sent: string[] = []
    const release: (() => void)[] = []
    const ask = vi.fn((_state: unknown, questions: Record<string, JevQuestion>) => new Promise<JevReply>((resolve) => {
      sent.push(Object.keys(questions).join())
      release.push(() => resolve(reply(Object.fromEntries(Object.keys(questions).map(name => [name, score])))))
    }))
    return { sent, release, ask }
  }

  it('sends one batch at a time, in order, across the asks made together', async () => {
    const { sent, release, ask } = held()
    const first = askBatches([part('a'), part('b')], { ask })
    const second = askBatches([part('c')], { ask })
    for (const count of [1, 2, 3]) {
      await vi.waitFor(() => expect(sent).toHaveLength(count))
      release[count - 1]!()
    }
    expect(Object.keys((await first).answers)).toEqual(['a', 'b'])
    expect(Object.keys((await second).answers)).toEqual(['c'])
    expect(sent).toEqual(['a', 'b', 'c'])
  })

  it('keeps the batches around a middle one that failed, and asks only that one again', async () => {
    const memo = new Map<string, JevReply>()
    const parts = [part('a'), part('b'), part('c')]
    const steps: [number, number][] = []
    const local = { count: (total: number, done: number) => steps.push([total, done]), turn: <T>(_questions: number, work: () => Promise<T>) => work() }
    const asked = await askBatches(parts, { ask: jev(['b'], new Error('local Jev timed out')), wait, memo, local })
    expect(Object.keys(asked.answers)).toEqual(['a', 'c'])
    expect(asked.coverage).toEqual({ asked: 3, answered: 2 })
    expect(asked.failure).toMatchObject({ kind: 'slow', retryable: true })
    expect(steps).toEqual([[3, 0], [0, 1], [0, 1], [0, 1]])
    const again = jev()
    const second = await askBatches(parts, { ask: again, wait, memo })
    expect(again).toHaveBeenCalledTimes(1)
    expect(Object.keys(again.mock.calls[0]![1])).toEqual(['b'])
    expect(Object.keys(second.answers)).toEqual(['a', 'b', 'c'])
  })

  it('sends none of the batches left once the ask is cancelled', async () => {
    const controller = new AbortController()
    const ask = vi.fn(async () => {
      controller.abort()
      return reply({ a: score })
    })
    const asked = await askBatches([part('a'), part('b'), part('c')], { ask, signal: controller.signal })
    expect(ask).toHaveBeenCalledTimes(1)
    expect(asked.coverage).toEqual({ asked: 3, answered: 1 })
  })

  it('leaves TypeSafe\'s batches sent at once', async () => {
    model.name = 'jev-test'
    const { release, ask } = held()
    const asked = askBatches([part('a'), part('b')], { ask })
    expect(ask).toHaveBeenCalledTimes(2)
    release.forEach(answer => answer())
    expect((await asked).coverage).toEqual({ asked: 2, answered: 2 })
  })
})
