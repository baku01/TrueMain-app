import { ref } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { nextRoster, useLoadingPlayers } from '~/composables/useLoadingPlayers'
import { devLoadingView } from '~/utils/loading-dev'

const ipc = vi.hoisted(() => ({ invoke: vi.fn(), listen: vi.fn() }))
vi.mock('@tauri-apps/api/core', () => ({ invoke: ipc.invoke }))
vi.mock('@tauri-apps/api/event', () => ({ listen: ipc.listen }))

afterEach(() => {
  vi.unstubAllGlobals()
  ipc.listen.mockReset()
  ipc.invoke.mockReset()
})

function windowMount() {
  const state = new Map<string, unknown>()
  let mounted!: () => Promise<void>
  vi.stubGlobal('onMounted', (callback: typeof mounted) => { mounted = callback })
  vi.stubGlobal('insideTauri', () => true)
  vi.stubGlobal('useState', (key: string, init: () => unknown) => {
    if (!state.has(key)) state.set(key, ref(init()))
    return state.get(key)
  })
  return async () => {
    const { view } = useLoadingPlayers()
    await mounted()
    return view
  }
}

describe('loading roster updates', () => {
  const initial = { ...devLoadingView(), generation: 1, revision: 1 }
  const row = { generation: 1, revision: 2, platformId: 'BR1', index: 0, player: { ...initial.players[0]!, failed: true } }

  it('retries a failed subscription and repairs a missed last row even if the first refresh fails', async () => {
    const mount = windowMount()
    ipc.listen.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(() => {})
    const final = nextRoster(initial, row)!
    ipc.invoke.mockResolvedValueOnce(initial).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(final)
    const view = await mount()
    expect(view.value.revision).toBe(1)
    expect(ipc.listen).toHaveBeenCalledTimes(2)
    ipc.listen.mock.calls[1]![1]({ payload: { generation: 1, revision: 2 } })
    await vi.waitFor(() => expect(view.value).toEqual(final))
    expect(ipc.invoke).toHaveBeenCalledTimes(3)
  })

  it('recovers on remount after both attempts fail, keeping the live subscription', async () => {
    const mount = windowMount()
    ipc.listen.mockRejectedValueOnce('offline').mockRejectedValueOnce('offline').mockResolvedValueOnce(() => {})
    ipc.invoke.mockRejectedValueOnce('offline').mockRejectedValueOnce('offline').mockResolvedValueOnce(initial)
    const view = await mount()
    expect(ipc.invoke).not.toHaveBeenCalled()
    await mount()
    expect(ipc.invoke).toHaveBeenCalledTimes(2)
    await mount()
    expect(view.value).toEqual(initial)
    expect(ipc.listen).toHaveBeenCalledTimes(3)
  })

  it('applies one row and ignores a late initial read', () => {
    const next = nextRoster(initial, row)!
    expect(next.players[0]).toBe(row.player)
    expect(next.players[1]).toBe(initial.players[1])
    expect(next.platformId).toBe('BR1')
    expect(nextRoster(next, initial)).toBe(next)
    const complete = { generation: 1, revision: 2 }
    expect(nextRoster(next, complete)).toBe(next)
    expect(nextRoster(initial, complete)).toBeNull()
  })

  it('resyncs on a gap or a missed roster and discards the previous game', () => {
    expect(nextRoster(initial, { ...row, revision: 3 })).toBeNull()
    expect(nextRoster(initial, { ...row, generation: 2 })).toBeNull()
    const empty = { generation: 2, revision: 0, players: [], platformId: '' }
    expect(nextRoster(initial, empty)).toBe(empty)
    expect(nextRoster(empty, row)).toBe(empty)
    expect(nextRoster(empty, initial)).toBe(empty)
  })
})
