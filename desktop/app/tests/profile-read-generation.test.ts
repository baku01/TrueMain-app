import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, effectScope, getCurrentScope, markRaw, onScopeDispose, ref, shallowRef, watch, type Ref } from 'vue'
import { useDeepHistory } from '~/composables/useDeepHistory'
import { useViewedPlayer } from '~/composables/useViewedPlayer'
import { usePlayerRecord } from '~/composables/usePlayerRecord'
import { useProfileInsights } from '~/composables/useProfileInsights'
import DashboardInsights from '~/components/dashboard/DashboardInsights.vue'
import { tr } from '#common/utils/i18n'
import { MIN_GAMES } from '~/utils/nerd-stats/analysis'
import { game as match, MINUTE } from './fixtures'

const reads = vi.hoisted(() => ({
  invoke: vi.fn(), ids: vi.fn(), games: vi.fn(), profile: vi.fn(), snapshot: vi.fn(),
  batch: vi.fn(), load: vi.fn(), save: vi.fn(),
}))
vi.mock('~/utils/blitz/history', () => ({ readHistoryGames: reads.batch }))
vi.mock('~/utils/history-store', () => ({ historyStore: () => ({ load: reads.load, save: reads.save }) }))
vi.mock('@tauri-apps/api/core', () => ({ invoke: reads.invoke }))
vi.mock('~/utils/lp-history', () => ({ recordRankSnapshot: reads.snapshot, readRankHistory: () => [], lpDeltaOf: () => null }))
vi.mock('~/utils/blitz/player', async (original) => ({
  ...await original<typeof import('~/utils/blitz/player')>(),
  readPlayerAccount: async (_region: string, gameName: string) => ({ puuid: gameName }),
  readPlayerMatchIds: reads.ids,
}))
vi.mock('~/utils/blitz/profile', async (original) => ({
  ...await original<typeof import('~/utils/blitz/profile')>(),
  profileMatchIds: reads.ids, readProfileGames: reads.games, rankedOf: () => [],
}))
vi.mock('~/utils/sources/rank-history', () => ({ invalidateProfileReads: vi.fn() }))
vi.mock('~/utils/sources/opgg-profile', () => ({ readOpggProfile: reads.profile }))
vi.mock('~/utils/player-stats', () => ({ detailedStats: () => ({}) }))

function delayed<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => { resolve = done })
  return { promise, resolve }
}

const targetOf = (name: string) => ({ riotId: name + '#BR', region: 'br' })
const ids = (name: string) => Array.from({ length: 31 }, (_, index) => name + index)
const game = (gameId: number) => ({ gameId })
const local = (start: number) => ({ ranked: [], games: Array.from({ length: 20 }, (_, index) => game(start + index)) })
const state = ref({ connected: true, riotId: 'A#BR' })
let scope: ReturnType<typeof effectScope>

beforeEach(() => {
  scope = effectScope()
  vi.resetAllMocks()
  reads.ids.mockImplementation(async (_region, name) => ids(name))
  reads.games.mockResolvedValue([game(1)])
  reads.profile.mockResolvedValue(null)
  reads.snapshot.mockReturnValue([])
  const states = new Map<string, Ref>()
  vi.stubGlobal('useState', (key: string, init: () => unknown) => {
    if (!states.has(key)) states.set(key, ref(init()))
    return states.get(key)
  })
  for (const [name, value] of Object.entries({ computed, getCurrentScope, markRaw, onScopeDispose, ref, shallowRef, watch })) vi.stubGlobal(name, value)
  vi.stubGlobal('trackLoad', (promise: Promise<unknown>) => promise)
  vi.stubGlobal('insideTauri', () => true)
  state.value = { connected: true, riotId: 'A#BR' }
  vi.stubGlobal('useLcuState', () => ({ state }))
})

afterEach(() => {
  scope.stop()
  vi.unstubAllGlobals()
})

describe('profile reads belong to one refresh', () => {
  it('does not let old ids overwrite the list used for the next page', async () => {
    const old = delayed<string[]>()
    reads.ids.mockReturnValueOnce(old.promise)
    const target = ref(targetOf('A'))
    const view = scope.run(() => useViewedPlayer(target))!
    await flushPromises()
    target.value = targetOf('B')
    await flushPromises()
    old.resolve(ids('A'))
    await flushPromises()
    await view.loadOlder()
    expect(reads.games).toHaveBeenCalledTimes(2)
    expect(reads.games).toHaveBeenLastCalledWith(ids('B'), 'B', 10, 10)
  })

  it('uses the id offset even when every game in the first page was skipped', async () => {
    reads.games.mockResolvedValueOnce([])
    const view = scope.run(() => useViewedPlayer(ref(targetOf('A'))))!
    await flushPromises()
    expect(view.hasOlder.value).toBe(true)
    await view.loadOlder()
    expect(reads.games).toHaveBeenLastCalledWith(ids('A'), 'A', 10, 10)
  })

  it('retires older pages and LP even on a same-player refresh', async () => {
    const lp = delayed<object>()
    reads.profile.mockReturnValueOnce(lp.promise)
    const view = scope.run(() => useViewedPlayer(ref(targetOf('A'))))!
    await flushPromises()
    const old = delayed<object[]>()
    reads.games.mockReturnValueOnce(old.promise)
    const first = view.loadOlder()
    await view.refresh()
    expect(view.loadingOlder.value).toBe(false)
    const current = delayed<object[]>()
    reads.games.mockReturnValueOnce(current.promise)
    const second = view.loadOlder()
    old.resolve([game(99)])
    lp.resolve({ lpHistory: [{ lp: 1 }] })
    await first
    expect(view.loadingOlder.value).toBe(true)
    expect(view.rankHistory.value).toEqual([])
    expect(view.games.value).toEqual([game(1)])
    current.resolve([game(2)])
    await second
    await view.loadOlder()
    expect(reads.games).toHaveBeenLastCalledWith(ids('A'), 'A', 20, 10)
  })

  it('clears a missing target and discards detail and op.gg answers after an invalid id', async () => {
    const lp = delayed<object>()
    const matches = delayed<string[]>()
    reads.profile.mockReturnValue(lp.promise)
    reads.ids.mockReturnValue(matches.promise)
    const target = ref<ReturnType<typeof targetOf> | null>(targetOf('A'))
    const view = scope.run(() => useViewedPlayer(target))!
    const insights = scope.run(() => useProfileInsights(target, ref<'all'>('all')))!
    await flushPromises()
    target.value = { riotId: 'invalid', region: 'br' }
    expect(view.status.value).toBe('missing')
    expect(insights.loading.value).toBe(false)
    lp.resolve({ lpHistory: [] })
    matches.resolve([])
    await flushPromises()
    expect(insights.stats.value).toBeNull()
    expect(insights.opgg.value).toBeNull()
    expect(view.record.value).toBeNull()
    target.value = targetOf('B')
    target.value = null
    await flushPromises()
    expect(view.status.value).toBe('idle')
    expect(view.account.value).toBeNull()
  })

  it('starts a fresh Insights session during a batch, after completion and across logins', async () => {
    const own = scope.run(usePlayerRecord)!
    const deep = scope.run(() => useDeepHistory(own))!
    const old = delayed<object[]>()
    const first = (id: number) => ({ platformId: 'BR1', ranked: [], games: [game(id)] })
    reads.load.mockResolvedValueOnce({ puuid: 'A', games: [game(7)] })
      .mockResolvedValueOnce({ puuid: null, games: [] })
      .mockResolvedValueOnce({ puuid: 'A', games: [game(10)] })
      .mockResolvedValue({ puuid: null, games: [] })
    reads.ids.mockResolvedValueOnce(['BR1_8']).mockResolvedValueOnce(['BR1_9']).mockResolvedValue([])
    reads.batch.mockReturnValueOnce(old.promise).mockResolvedValueOnce([game(9)])
    reads.invoke.mockResolvedValueOnce(first(1)).mockResolvedValueOnce(first(2))
      .mockResolvedValueOnce({ ...local(100), platformId: 'BR1' }).mockResolvedValueOnce([])
    await own.refresh()
    await flushPromises()
    expect(reads.batch).toHaveBeenCalledTimes(1)
    expect(deep.games.value.map(row => row.gameId)).toContain(7)
    await own.refresh(true)
    await flushPromises()
    const currentIds = () => deep.games.value.map(row => row.gameId)
    expect(currentIds()).toEqual([9, 2])
    old.resolve([game(8)])
    await flushPromises()
    expect(currentIds()).toEqual([9, 2])
    expect(reads.save).toHaveBeenCalledTimes(1)
    await own.refresh(true)
    await flushPromises()
    expect(reads.ids).toHaveBeenCalledTimes(3)
    expect(reads.invoke).toHaveBeenLastCalledWith('player_history', { begin: 20 })
    expect(currentIds()).toContain(10)
    expect(currentIds()).toHaveLength(21)
    const pending = delayed<object>()
    reads.invoke.mockReturnValueOnce(pending.promise)
    state.value.riotId = 'B#BR'
    const switched = own.refresh()
    expect(currentIds()).toEqual([])
    pending.resolve(first(4))
    await switched
    await flushPromises()
    expect(currentIds()).toEqual([4])
    expect(reads.save).toHaveBeenLastCalledWith('B#BR', [game(4)], 'B')
  })

  it('reports a failed Insights refresh before the sample size and retries the same account', async () => {
    state.value.riotId = 'Insights#BR'
    const own = scope.run(usePlayerRecord)!
    const record = {
      platformId: 'BR1', ranked: [],
      games: Array.from({ length: MIN_GAMES }, (_, i) => match({ gameId: i + 1, playedAt: (i + 1) * MINUTE * 40, win: i % 2 === 0 })),
    }
    reads.ids.mockResolvedValue([])
    reads.load.mockResolvedValue({ puuid: 'Insights', games: [] })
    reads.invoke.mockResolvedValueOnce(record).mockRejectedValueOnce(new Error('refresh failed')).mockResolvedValueOnce(record)
    await own.refresh()
    vi.stubGlobal('usePlayerRecord', () => own)
    vi.stubGlobal('useDeepHistory', useDeepHistory)
    vi.stubGlobal('useStaticData', () => ({ items: ref({}) }))
    const wrapper = mount(DashboardInsights, {
      global: {
        stubs: {
          AppSegmented: true, USkeleton: true, EmptyState: true,
          NerdCoach: true, NerdDuration: true, NerdStreaks: true, NerdClock: true,
          UAlert: { props: ['title', 'actions'], template: '<button @click="actions[0].onClick()">{{ title }} {{ actions[0].label }}</button>' },
        },
      },
    })
    try {
      await flushPromises()
      expect(wrapper.find('nerd-coach-stub').exists()).toBe(true)
      await own.refresh(true)
      await flushPromises()
      expect(own.record.value).toBe(record)
      expect(wrapper.find('empty-state-stub').exists()).toBe(false)
      const retry = wrapper.get('button')
      expect(retry.text()).toContain(tr('dash.error.title'))
      expect(retry.text()).toContain(tr('dash.error.retry'))
      await retry.trigger('click')
      await flushPromises()
      expect(reads.invoke).toHaveBeenCalledTimes(3)
      expect(wrapper.find('button').exists()).toBe(false)
      expect(wrapper.find('nerd-coach-stub').exists()).toBe(true)
      state.value.riotId = 'Other#BR'
      reads.invoke.mockRejectedValueOnce(new Error('first read failed'))
      await own.refresh()
      await flushPromises()
      expect(own.record.value).toBeNull()
      expect(wrapper.find('nerd-coach-stub').exists()).toBe(false)
      expect(wrapper.find('empty-state-stub').exists()).toBe(false)
      expect(wrapper.find('button').exists()).toBe(false)
    }
    finally {
      wrapper.unmount()
    }
  })

  it('shares invalidation and the client cursor across record consumers', async () => {
    const a = scope.run(usePlayerRecord)!
    const b = scope.run(usePlayerRecord)!
    reads.invoke.mockResolvedValueOnce(local(1))
    await a.refresh()
    const old = delayed<object[]>()
    reads.invoke.mockReturnValueOnce(old.promise)
    const first = a.loadOlder()
    await flushPromises()
    reads.invoke.mockResolvedValueOnce(local(101))
    await b.refresh(true)
    const current = delayed<object[]>()
    reads.invoke.mockReturnValueOnce(current.promise)
    const second = b.loadOlder()
    await flushPromises()
    expect(reads.invoke).toHaveBeenLastCalledWith('player_history', { begin: 20 })
    old.resolve([game(99)])
    await first
    expect(a.loadingOlder.value).toBe(true)
    expect(a.games.value).toEqual(local(101).games)
    current.resolve([game(200)])
    await second
    reads.invoke.mockResolvedValueOnce([])
    await a.loadOlder()
    expect(reads.invoke).toHaveBeenLastCalledWith('player_history', { begin: 40 })
  })

  it('does not record stale LP or replace a newer first page after refresh or logout', async () => {
    const view = scope.run(usePlayerRecord)!
    const old = delayed<object>()
    reads.invoke.mockReturnValueOnce(old.promise).mockResolvedValueOnce(local(50))
    const first = view.refresh()
    await flushPromises()
    await view.refresh(true)
    old.resolve(local(1))
    await first
    expect(view.games.value).toEqual(local(50).games)
    const last = view.refresh(true)
    state.value.riotId = 'invalid'
    await last
    expect(view.status.value).toBe('idle')
    expect(view.record.value).toBeNull()
    expect(reads.snapshot).toHaveBeenCalledTimes(1)
  })
})
