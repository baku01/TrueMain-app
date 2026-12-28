import { effectScope } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LOCAL_BATCH, LOCAL_MODEL, LOCAL_TIMEOUT_MS, askJev, jevKeyStatus, localInvoke } from '~/utils/jev'
import { askBatches, jevStatusForClick, useJevLifetime } from '~/utils/jev-ask'
import { batches } from '~/utils/jev-batches'

const invoke = vi.hoisted(() => vi.fn())
vi.mock('@tauri-apps/api/core', () => ({ invoke }))

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  invoke.mockReset()
})

describe('local Jev cancellation', () => {
  it('uses the saved local model on the very first click without a status prefetch', async () => {
    vi.resetModules()
    vi.stubGlobal('insideTauri', () => true)
    const { jevStatusForClick: read } = await import('~/utils/jev-ask')
    const { askJev: ask, jevProvider, LOCAL_MODEL } = await import('~/utils/jev')
    expect(jevProvider.value).toBeNull()
    const signal = new AbortController().signal
    invoke.mockResolvedValueOnce({ provider: 'local', ready: true, local: { generation: 7 } })
    invoke.mockResolvedValueOnce({ model: LOCAL_MODEL, answers: {} })
    const status = await read(signal)
    expect(status?.provider).toBe('local')
    await ask({}, {}, { signal, generation: status!.local!.generation })
    expect(invoke.mock.calls.map(args => args[0])).toEqual(['jev_key_status', 'jev_system_one'])
    expect(invoke.mock.calls[1]![1]).toMatchObject({ body: { model: LOCAL_MODEL }, generation: 7, requestId: expect.any(String) })
  })

  it('never treats an unknown provider as permission to pay', async () => {
    vi.resetModules()
    vi.stubGlobal('insideTauri', () => true)
    const { jevStatusForClick: read } = await import('~/utils/jev-ask')
    const { askJev: ask } = await import('~/utils/jev')
    invoke.mockResolvedValueOnce({ ready: true, set: true })
    await expect(read(new AbortController().signal)).resolves.toBeNull()
    await expect(ask({}, {})).rejects.toThrow('cancelled')
    expect(invoke.mock.calls.map(args => args[0])).toEqual(['jev_key_status'])
  })

  it.each([false, true])('never converts a local click to a paid ask while status is pending (disposed: %s)', async (dispose) => {
    vi.stubGlobal('insideTauri', () => true)
    invoke.mockResolvedValueOnce({ provider: 'local', ready: true })
    await jevKeyStatus()
    let release!: () => void
    const delayed = new Promise<void>((resolve) => { release = resolve })
    invoke.mockReturnValueOnce(delayed.then(() => ({ provider: 'typesafe', ready: true, set: true })))
    const scope = effectScope()
    const signal = scope.run(useJevLifetime)!()
    const click = jevStatusForClick(signal).then(() => askJev({}, {}))
    await vi.waitFor(() => expect(invoke).toHaveBeenCalledTimes(2))
    if (dispose) scope.stop()
    release()
    await expect(click).rejects.toThrow('cancelled')
    expect(invoke.mock.calls.map(args => args[0])).toEqual(['jev_key_status', 'jev_key_status'])
    scope.stop()
  })

  it('rejects a local batch if the provider changes after status and before dispatch', async () => {
    vi.stubGlobal('insideTauri', () => true)
    invoke.mockResolvedValueOnce({ provider: 'local', ready: true, local: { generation: 4 } })
    const status = await jevKeyStatus()
    const local = { signal: new AbortController().signal, generation: status.local!.generation }
    invoke.mockResolvedValueOnce({ provider: 'typesafe', ready: true, set: true })
    await jevKeyStatus()
    await expect(askJev({}, {}, local)).rejects.toThrow('cancelled')
    expect(invoke.mock.calls.map(args => args[0])).toEqual(['jev_key_status', 'jev_key_status'])
  })

  it('retires only the request whose scope went away, including before the next slot', async () => {
    const scope = effectScope()
    const old = { signal: scope.run(useJevLifetime)!(), generation: 4 }
    const next = { signal: new AbortController().signal, generation: 4 }
    let finish!: () => void
    const waiting = new Promise<number[]>((resolve) => { finish = () => resolve([1]) })
    invoke.mockImplementationOnce(() => new Promise(() => {})).mockReturnValueOnce(waiting).mockResolvedValue(undefined)
    const pending = localInvoke('jev_teacher_rank', {}, old)
    await vi.waitFor(() => expect(invoke).toHaveBeenCalledTimes(1))
    const newer = localInvoke('jev_teacher_rank', {}, next)
    await vi.waitFor(() => expect(invoke).toHaveBeenCalledTimes(2))
    scope.stop()
    await expect(pending).rejects.toThrow('cancelled')
    await expect(localInvoke('jev_teacher_rank', {}, old)).rejects.toThrow('cancelled')
    await vi.waitFor(() => expect(invoke).toHaveBeenCalledTimes(3))
    const first = invoke.mock.calls[0]![1]
    expect(first.requestId).not.toBe(invoke.mock.calls[1]![1].requestId)
    expect(invoke).toHaveBeenLastCalledWith('jev_local_cancel', { requestId: first.requestId, generation: 4 })
    finish()
    await expect(newer).resolves.toEqual([1])
  })

  it('cancels an expired batch with the same identity sent to the shell', async () => {
    vi.useFakeTimers()
    invoke.mockImplementationOnce(() => new Promise(() => {})).mockResolvedValue(undefined)
    const call = { signal: new AbortController().signal, generation: 5 }
    const result = expect(localInvoke('jev_system_one', {}, call)).rejects.toThrow('timed out')
    await vi.advanceTimersByTimeAsync(LOCAL_TIMEOUT_MS)
    await result
    vi.useRealTimers()
    await vi.waitFor(() => expect(invoke).toHaveBeenCalledTimes(2))
    expect(invoke).toHaveBeenLastCalledWith('jev_local_cancel', invoke.mock.calls[0]![1])
  })

  it('gives each local batch its own time limit, counted from when it is sent', async () => {
    vi.stubGlobal('insideTauri', () => true)
    invoke.mockResolvedValueOnce({ provider: 'local', ready: true, local: { generation: 3 } })
    await jevKeyStatus()
    const replies: (() => void)[] = []
    const sent: string[] = []
    invoke.mockImplementation((command: string, args: { body: { questions: Record<string, unknown> } }) => {
      if (command !== 'jev_system_one') return Promise.resolve()
      const names = Object.keys(args.body.questions)
      sent.push(...names)
      return new Promise(resolve => replies.push(() => resolve({ model: LOCAL_MODEL, answers: Object.fromEntries(names.map(name => [name, { noul: 1 }])) })))
    })
    const names = Array.from({ length: 2 * LOCAL_BATCH + 1 }, (_, index) => `q${index}`)
    const parts = batches({ state: {}, questions: Object.fromEntries(names.map(name => [name, { type: 'noul' as const, instructions: name }])) })
    expect(parts.map(part => Object.keys(part.questions).length)).toEqual([LOCAL_BATCH, LOCAL_BATCH, 1])
    vi.useFakeTimers()
    const local = { signal: new AbortController().signal, generation: 3 }
    const asked = askBatches(parts, { ask: (state, questions) => askJev(state, questions, local) })
    // Three batches of half the limit each: more than one limit in all, none past its own.
    for (let count = 1; count <= parts.length; count++) {
      await vi.waitFor(() => expect(replies).toHaveLength(count))
      await vi.advanceTimersByTimeAsync(LOCAL_TIMEOUT_MS / 2)
      replies[count - 1]!()
    }
    const result = await asked
    expect(result.coverage).toEqual({ asked: names.length, answered: names.length })
    expect(sent).toEqual(names)
    expect(Object.keys(result.answers)).toEqual(names)
  })
})
