import type { LocalReading } from '~/utils/jev-pace'
import type { Request } from '~/utils/jev-read'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('~/utils/jev', () => ({ askJev: vi.fn(), JEV_MODEL: 'jev-test', jevModel: () => 'openjev-local', LOCAL_MODEL: 'openjev-local', LOCAL_BATCH: 4 }))

const PACE = 'truemain-jev-local-pace'
const stored = new Map<string, string>()
let clock = 0
const now = () => clock
/** A batch that takes `ms` of the clock. */
const taking = (ms: number) => vi.fn(async () => { clock += ms })

beforeEach(() => {
  // The first batch of the app's run is told apart by the module's own memory.
  vi.resetModules()
  stored.clear()
  clock = 0
  vi.stubGlobal('localStorage', { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => { stored.set(key, value) } })
})
afterEach(() => vi.unstubAllGlobals())

const part = (name: string): Request => ({ state: {}, questions: { [name]: { type: 'noul', instructions: name } } })

async function reading(signal = new AbortController().signal) {
  const { localRead } = await import('~/utils/jev-pace')
  const shown: LocalReading[] = []
  return { shown, run: localRead(signal, state => shown.push(state), now) }
}

describe('a local read', () => {
  it('leaves the batch that loaded the model out of the pace, then asks once when more than a minute is left', async () => {
    const { shown, run } = await reading()
    run.count(40, 0)
    await run.turn(4, taking(90_000))
    run.count(0, 4)
    expect(stored.has(PACE)).toBe(false)
    await run.turn(4, taking(8_000))
    run.count(0, 4)
    expect(stored.get(PACE)).toBe('2000')

    // 32 questions at 2 s each.
    const work = taking(8_000)
    const held = run.turn(4, work)
    await Promise.resolve()
    expect(work).not.toHaveBeenCalled()
    expect(shown.at(-1)).toEqual({ done: 8, asked: 40, waiting: 1 })
    run.resume()
    await held
    expect(work).toHaveBeenCalledTimes(1)
    expect(shown.at(-1)).toMatchObject({ waiting: null })

    // Agreed once: a slower batch does not ask again.
    run.count(0, 4)
    await run.turn(4, taking(400_000))
    expect(shown.filter(state => state.waiting !== null)).toHaveLength(1)
  })

  it('goes on unasked within a minute', async () => {
    stored.set(PACE, '1000')
    const { shown, run } = await reading()
    run.count(60, 0)
    const work = taking(4_000)
    await run.turn(4, work)
    expect(work).toHaveBeenCalledTimes(1)
    expect(shown.every(state => state.waiting === null)).toBe(true)
  })

  it('asks before the first batch where this computer was measured, and stopping sends none', async () => {
    stored.set(PACE, '300000')
    const controller = new AbortController()
    const { shown, run } = await reading(controller.signal)
    const { askBatches } = await import('~/utils/jev-ask')
    const ask = vi.fn()
    const asked = askBatches([part('a'), part('b')], { ask, signal: controller.signal, local: run })
    await vi.waitFor(() => expect(shown.at(-1)?.waiting).toBe(10))
    expect(ask).not.toHaveBeenCalled()
    controller.abort()
    expect((await asked).coverage).toEqual({ asked: 2, answered: 0 })
    expect(ask).not.toHaveBeenCalled()
  })

  it('ends where the first batch runs past the limit, keeps that as the pace, and asks before the next try', async () => {
    const first = await reading()
    const { askBatches, outcomeOf } = await import('~/utils/jev-ask')
    const parts = [part('a'), part('b'), part('c')]
    const late = vi.fn(async () => {
      clock += 120_000
      throw new Error('local Jev timed out')
    })
    const asked = await askBatches(parts, { ask: late, local: first.run })
    expect(late).toHaveBeenCalledTimes(1)
    expect(outcomeOf(asked)).toMatchObject({ failure: { kind: 'slow', retryable: true }, partial: null })
    expect(stored.get(PACE)).toBe('120000')

    const controller = new AbortController()
    const again = await reading(controller.signal)
    const retried = askBatches(parts, { ask: late, signal: controller.signal, local: again.run })
    await vi.waitFor(() => expect(again.shown.at(-1)?.waiting).toBe(6))
    expect(late).toHaveBeenCalledTimes(1)
    controller.abort()
    await retried
  })

  it('counts a later batch past its time limit in the pace and goes on, and no other failure', async () => {
    const { run } = await reading()
    run.count(12, 0)
    await run.turn(4, taking(1_000))
    const failing = (message: string, ms: number) => async () => {
      clock += ms
      throw new Error(message)
    }
    await expect(run.turn(4, failing('local Jev failed: model load failed', 5))).rejects.toThrow('load failed')
    expect(stored.has(PACE)).toBe(false)
    await expect(run.turn(4, failing('local Jev timed out', 120_000))).rejects.toThrow('timed out')
    expect(stored.get(PACE)).toBe('30000')
  })
})
