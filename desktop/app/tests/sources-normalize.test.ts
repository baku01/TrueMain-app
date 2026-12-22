import { describe, expect, it } from 'vitest'
import type { ChampionBuildResponse } from '~/types/build'
import type { BuildOptions } from '~/utils/sources/model'
import { laneBaseline, normalizeBuildOptions, normalizeChampionBuilds, normalizeMeasureList, sampleFloor, smoothWinRate } from '~/utils/sources/normalize'

const m = (games: number, winRate: number, pickRate = 0.1) => ({ games, winRate, pickRate })
const response = (...builds: ReturnType<typeof m>[]) =>
  ({ totalGames: 20_000, builds: builds.map(build => ({ ...build, core: {} })) }) as unknown as ChampionBuildResponse

describe('a thin build\'s win rate', () => {
  it('is shrunk once, however many times the response is normalized', () => {
    const once = normalizeChampionBuilds(response(m(10_000, 0.52), m(150, 0.6)))
    const twice = normalizeChampionBuilds(once)
    const thin = once.builds.find(build => build.games === 150)!
    expect(thin.lowSample).toBe(true)
    expect(thin.winRate).toBeCloseTo(0.547, 2)
    expect(twice.builds.map(build => build.winRate)).toEqual(once.builds.map(build => build.winRate))
  })

  it('is not read against itself when it is the most played', () => {
    const [build] = normalizeChampionBuilds(response(m(12, 0.75))).builds
    expect(build!.winRate).toBeLessThan(0.52)
  })
})

describe('laneBaseline', () => {
  it('is the list\'s own rate, held to even by few games', () => {
    expect(laneBaseline([])).toBe(0.5)
    expect(laneBaseline([m(12, 0.75)])).toBeCloseTo(smoothWinRate(0.75, 12, 0.5))
    expect(laneBaseline([m(60_000, 0.54), m(40_000, 0.5)])).toBeCloseTo(0.524, 3)
  })
})

describe('sampleFloor', () => {
  it('reads a list counted over fewer games than the lane against its own', () => {
    expect(sampleFloor(232_093)).toBe(3481)
    expect(sampleFloor(232_093, 2093)).toBe(250)
    const starters = [m(2051, 0.51, 0.98)]
    expect(normalizeMeasureList(starters, 232_093)).toEqual(starters)
  })
})

describe('normalizeBuildOptions', () => {
  it('pulls a thin list toward its own rate, not the finished cores\'', () => {
    const options: BuildOptions = {
      patch: null, games: 20_000, pages: [], shares: null, starters: [], boots: [], skills: [],
      spells: [{ ...m(100, 0.5), spells: [4, 14] } as unknown as BuildOptions['spells'][number]],
      cores: [{ ...m(9000, 0.6), itemIds: [6655, 3089, 3157] }],
      followUps: () => [],
    }
    const { spells, cores } = normalizeBuildOptions(options)
    expect(spells[0]).toMatchObject({ lowSample: true })
    expect(spells[0]!.winRate).toBeCloseTo(0.5)
    expect(cores[0]!.winRate).toBe(0.6)
  })
})
