import { expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { effectScope, ref, shallowRef, watch } from 'vue'
import { useChampionPool } from '~/composables/useChampionPool'
import { usePlayedWith } from '~/composables/usePlayedWith'
import { invalidateProfileReads, RANK_HISTORY_CARRIERS } from '~/utils/sources/rank-history'
import { readOpggProfile } from '~/utils/sources/opgg-profile'

const reads = vi.hoisted(() => ({ blitz: vi.fn(), opgg: vi.fn() }))
vi.mock('~/composables/useApi', () => ({ apiGet: vi.fn() }))
vi.mock('~/utils/blitz/client', () => ({ blitzGet: reads.blitz }))
vi.mock('~/utils/sources/opgg', () => ({ callOpgg: reads.opgg, asList: () => [], num: () => 0 }))

it('shares each fresh LP and op.gg read even when the previous generation fails late', async () => {
  const player = { riotId: 'Player#BR', region: 'br' }
  const blitz = () => RANK_HISTORY_CARRIERS.blitz!.read(player, 'RANKED_SOLO_5x5')
  const profile = () => readOpggProfile('BR1', 'Player', 'BR')
  let reject!: (error: Error) => void
  const old = new Promise<never>((_, fail) => { reject = fail })
  reads.blitz.mockReturnValueOnce(old).mockResolvedValue({})
  reads.opgg.mockReturnValueOnce(old).mockResolvedValue({})
  const stale = Promise.allSettled([blitz(), profile()])
  invalidateProfileReads(player)
  const current = profile()
  await Promise.all([blitz(), current])
  reject(new Error('old request failed'))
  await stale
  await blitz()
  expect(profile()).toBe(current)
  expect(reads.blitz).toHaveBeenCalledTimes(2)
  expect(reads.opgg).toHaveBeenCalledTimes(2)
})

it.each(['resolve', 'reject'])('shares only the refreshed pool and partners after a late %s', async (outcome) => {
  const player = { riotId: 'Player#BR', region: 'br' }
  const target = ref<typeof player | null>(player)
  const queue = ref<'solo' | 'all'>('all')
  const own = ref(true)
  const scope = effectScope()
  for (const [name, value] of Object.entries({ ref, shallowRef, watch })) vi.stubGlobal(name, value)
  const poolRows = (id: number) => [{ champion_id: id, game_count: 10, queue_id: 420, wins: 5, kills: 2, deaths: 1, assists: 3 }]
  let finish!: () => void
  const old = new Promise<void>((resolve, reject) => {
    finish = () => outcome === 'resolve' ? resolve() : reject(new Error('old generation'))
  })
  const pools = vi.fn().mockReturnValueOnce(old.then(() => poolRows(1))).mockResolvedValue(poolRows(2))
  const partnersRead = vi.fn().mockReturnValueOnce(old.then(() => ({ total_games: 1 }))).mockResolvedValue({ total_games: 2 })
  reads.blitz.mockReset().mockImplementation((_source, path: string) => path.includes('player_champion_aggregate') ? pools() : partnersRead())
  try {
    invalidateProfileReads(player)
    const pool = scope.run(() => useChampionPool(target, queue, ref(true)))!
    const partners = scope.run(() => usePlayedWith(target, own, ref([]), ref<'client'>('client')))!
    await flushPromises()
    expect(reads.blitz).toHaveBeenCalledTimes(2)
    target.value = null
    invalidateProfileReads(player)
    target.value = player
    await flushPromises()
    expect(reads.blitz).toHaveBeenCalledTimes(4)
    const verify = () => {
      expect(pool.pool.value?.roles[0]?.champions[0]?.championId).toBe(2)
      expect(partners.playedWith.value?.games).toBe(2)
    }
    verify()
    finish()
    await flushPromises()
    verify()
    queue.value = 'solo'
    own.value = false
    await flushPromises()
    verify()
    expect(reads.blitz).toHaveBeenCalledTimes(4)
  }
  finally {
    scope.stop()
    vi.unstubAllGlobals()
  }
})
