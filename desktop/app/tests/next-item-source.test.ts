import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { StaticItemData } from '#shared/types/static-data'
import type { Provider } from '~/utils/sources'

const item = (id: number, totalGold: number, from: number[] = [], tags = ['SpellDamage']): StaticItemData => ({ id, name: String(id), iconUrl: '', totalGold, from, tags } as StaticItemData)
const ITEMS: Record<number, StaticItemData> = Object.fromEntries([
  item(1001, 300, [], ['Boots']), item(3020, 1100, [1001], ['Boots']), item(1052, 400), item(1058, 1200),
  item(3118, 2900, [1052]), item(4645, 3200), item(3089, 3600, [1058]), item(3157, 3250), item(3165, 2850),
  item(3004, 2900), item(3042, 2900), item(3053, 3200), item(3156, 3100), item(323118, 2900),
  item(3065, 2900, [], ['SpellBlock', 'Health']), item(3135, 3000, [], ['SpellDamage', 'MagicPenetration']),
].map(entry => [entry.id, entry]))

vi.mock('~/utils/sources/champions', async (original) => ({
  ...await original<typeof import('~/utils/sources/champions')>(),
  championTraits: async () => new Map(),
  liveItems: async () => ITEMS,
}))
vi.mock('~/utils/blitz/pro', async (original) => ({
  ...await original<typeof import('~/utils/blitz/pro')>(),
  readProMatches: async () => [],
}))
const board = vi.hoisted(() => ({ options: vi.fn() }))
vi.mock('~/utils/sources/first-answering', () => ({ firstAnswering: () => board }))

const measure = { games: 100, pickRate: 0.5, winRate: 0.5 }
const provider = {
  options: async () => ({
    patch: '16.22', games: 1000, pages: [], shares: null, spells: [], starters: [], skills: [],
    boots: [{ ...measure, games: 900, itemIds: [3020] }],
    cores: [{ ...measure, itemIds: [3118, 4645, 3089] }],
    followUps: () => [{ slot: 4, options: [{ ...measure, itemIds: [3157] }] }],
  }),
} as unknown as Provider

const { nextItemFromSource } = await import('~/utils/sources/next-item')
let champion = 1
const ask = (items: number[]) => nextItemFromSource(provider, champion, { position: 'MIDDLE', items, allies: [], enemies: [] })
const states = (answer: Awaited<ReturnType<typeof ask>>) => answer.order.map(step => `${step.itemId}:${step.state[0]}`).join(' ')

describe('the overlay\'s next item, read from a source', () => {
  beforeEach(() => { champion++ })

  it('drops the cancelled calculation after a shared board resolves through apiPost', async () => {
    const { apiPost } = await import('~/composables/useApi')
    const controller = new AbortController()
    let release!: () => void
    const gate = new Promise<void>((resolve) => { release = resolve })
    board.options.mockImplementationOnce(async () => {
      await gate
      return provider.options(champion, 'MIDDLE')
    })
    const path = `/champions/${champion}/next-item`
    const body = { position: 'MIDDLE', items: [], allies: [], enemies: [] }
    const discarded = vi.fn(() => body.enemies)
    const staleBody = { ...body, get enemies() { return discarded() } }
    const stale = apiPost(path, staleBody, {}, { background: true, signal: controller.signal })
    const current = apiPost(path, body, {}, { background: true })
    expect(board.options).toHaveBeenCalledTimes(1)
    controller.abort()
    release()
    await expect(stale).rejects.toMatchObject({ name: 'AbortError' })
    // Only the board key used the discarded request's enemies.
    expect(discarded).toHaveBeenCalledTimes(1)
    await expect(current).resolves.toMatchObject({ patch: '16.22' })
  })

  it('walks the build in order', async () => {
    expect(states(await ask([]))).toBe('3118:N 3020:U 4645:U 3089:U 3157:U')
    expect(states(await ask([3118, 3020]))).toBe('3118:C 3020:C 4645:N 3089:U 3157:U')
  })

  it('marks an item bought out of order, and keeps the one skipped next', async () => {
    const answer = await ask([4645])
    expect(states(answer)).toBe('3118:N 3020:U 4645:C 3089:U 3157:U')
    expect(answer.build?.candidates[0]?.itemId).toBe(3118)
  })

  it('gives an item off the build a slot of it, done, the last one to buy making room', async () => {
    expect(states(await ask([3118, 3165]))).toBe('3118:C 3020:N 3165:C 4645:U 3089:U')
  })

  it('does not count components as a slot, and counts no sold item', async () => {
    expect(states(await ask([1052, 1058]))).toBe('3118:N 3020:U 4645:U 3089:U 3157:U')
  })

  it('recognizes Ornn masterwork upgrades as already completed base items', async () => {
    expect(states(await ask([323118, 3020]))).toBe('3118:C 3020:C 4645:N 3089:U 3157:U')
  })

  it('drops a conflicting exclusive-group item first when an off-list item is bought', async () => {
    const lifelineProvider = {
      options: async () => ({
        patch: '16.22', games: 1000, pages: [], shares: null, spells: [], starters: [], skills: [],
        boots: [{ ...measure, games: 900, itemIds: [3020] }],
        cores: [{ ...measure, itemIds: [3118, 3053, 3089] }],
        followUps: () => [{ slot: 4, options: [{ ...measure, itemIds: [3157] }] }],
      }),
    } as unknown as Provider
    const answer = await nextItemFromSource(lifelineProvider, 999, { position: 'TOP', items: [3118, 3156], allies: [], enemies: [] })
    const ids = answer.order!.map(step => step.itemId)
    expect(ids).toContain(3156)
    expect(ids).not.toContain(3053)
    expect(ids).toContain(3157)
  })

  it('reacts in-game when enemies build magic resist by surfacing MagicPenetration with EnemyMagicResistBuilt', async () => {
    const mrProvider = {
      options: async () => ({
        patch: '16.22', games: 1000, pages: [], shares: null, spells: [], starters: [], skills: [],
        boots: [{ ...measure, games: 900, itemIds: [3020] }],
        cores: [{ ...measure, games: 600, itemIds: [3118, 4645] }],
        followUps: () => [{ slot: 4, options: [{ ...measure, games: 500, itemIds: [3089] }, { ...measure, games: 400, itemIds: [3135] }] }],
      }),
    } as unknown as Provider
    const answer = await nextItemFromSource(mrProvider, 777, {
      position: 'MIDDLE',
      items: [3118, 3020, 4645],
      allies: [],
      enemies: [
        { championId: 10, position: 'TOP', items: [3065] },
        { championId: 11, position: 'MIDDLE', items: [3065] },
      ],
    })
    expect(answer.situation.EnemyMagicResistBuilt).toBe('High')
    expect(answer.build?.candidates[0]?.itemId).toBe(3135)
    expect(answer.build?.candidates[0]?.reasons[0]?.axis).toBe('EnemyMagicResistBuilt')
  })
})
