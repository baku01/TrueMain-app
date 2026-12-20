import { describe, expect, it, vi } from 'vitest'
import type { BuildOptions } from '~/utils/sources/model'
import { teacherBuild } from '~/utils/jev-teacher'

const invoke = vi.hoisted(() => vi.fn())
vi.mock('@tauri-apps/api/core', () => ({ invoke }))

const names = { item: String, perk: String, style: String, spell: String }
const options: BuildOptions = {
  patch: null, games: 500, pages: [], shares: null, spells: [], starters: [], boots: [], skills: [],
  cores: [
    { games: 300, itemIds: [6655, 3089], pickRate: 0.6, winRate: 0.5 },
    { games: 120, itemIds: [3118, 3089], pickRate: 0.24, winRate: 0.5 },
    { games: 80, itemIds: [3118, 3157], pickRate: 0.16, winRate: 0.5 },
  ],
  followUps: () => [],
}
const build = () => teacherBuild(103, {
  position: 'MIDDLE',
  allies: [{ championId: 103, position: 'MIDDLE' }, { championId: 64, position: 'JUNGLE' }],
  enemies: [{ championId: 61, position: 'MIDDLE' }],
}, options, names, () => false)

describe('Teacher builds', () => {
  it('pads teams, reuses the selected purchase and ignores output outside the source pool', async () => {
    invoke.mockReset().mockResolvedValueOnce([999999, 3118]).mockResolvedValueOnce([3157])
    const result = await build()
    const first = result.ranked.find(entry => entry.slot.kind === 'item')!
    expect(first.teacherRanks?.[first.pick.key]).toBe(1)
    expect(invoke).toHaveBeenNthCalledWith(1, 'jev_teacher_rank', {
      champions: [103, 64, 0, 0, 0, 61, 0, 0, 0, 0],
      roles: ['MIDDLE', 'JUNGLE', '', '', '', 'MIDDLE', '', '', '', ''],
      items: [], runes: [], slot: 1, candidates: [6655, 3118],
    })
    expect(invoke).toHaveBeenNthCalledWith(2, 'jev_teacher_rank', expect.objectContaining({ items: [3118], slot: 2 }))
    expect(result.ranked.filter(entry => entry.slot.kind === 'item').map(entry => entry.pick.itemIds[0])).toEqual([3118, 3157])
  })

  it('keeps the popular option when the model does not recognize any candidate', async () => {
    invoke.mockReset().mockResolvedValue([])
    const result = await build()
    expect(result.ranked.find(entry => entry.slot.kind === 'item')?.pick.itemIds).toEqual([6655])
  })

  it('surfaces a failed download without querying a paid provider', async () => {
    invoke.mockReset().mockRejectedValue(new Error('download failed'))
    await expect(build()).rejects.toThrow('download failed')
    expect(invoke).toHaveBeenCalledTimes(1)
  })
})
