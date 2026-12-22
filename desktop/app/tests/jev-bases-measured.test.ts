import { expect, it, vi } from 'vitest'
import type { BuildOptions } from '~/utils/sources/model'
import { laneOptions } from '~/utils/jev-bases'

const core = (third: number, games: number) => ({ itemIds: [6655, 3089, third], games, pickRate: games / 10_000, winRate: 0.52 })
const measured: BuildOptions = {
  patch: '16.24', games: 10_000, pages: [], shares: null, spells: [], starters: [], skills: [], boots: [],
  cores: [core(3157, 900), core(3135, 600)],
  followUps: () => [],
}
vi.mock('~/utils/sources', () => ({
  activeProvider: () => ({ measured: async () => measured, options: async () => { throw new Error('the views\' options') } }),
}))

it('gives Jev the lane as measured: both third items of a core, each with its own games', async () => {
  const lane = await laneOptions(103, 'MIDDLE')
  expect(lane!.cores.map(entry => [entry.itemIds[2], entry.games])).toEqual([[3157, 900], [3135, 600]])
})
