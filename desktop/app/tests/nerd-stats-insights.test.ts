import { describe, expect, it } from 'vitest'
import type { CellRate, MetricAssociation } from '~/utils/nerd-stats/analysis'
import { analyse } from '~/utils/nerd-stats/analysis'
import { filterRows, gameRows, METRIC_DEFINITIONS } from '~/utils/nerd-stats/features'
import { confidenceOf, contrast, dayParts, metricSplit, sittingContrast, streakReading } from '~/utils/nerd-stats/insights'
import { quantileBins } from '~/utils/nerd-stats/stats'
import { syntheticHistory } from '~/fixtures/synthetic-history'
import { game } from './fixtures'

function association(key: 'goldDiff15' | 'firstBlood' | 'csPerMin', winValues: number[], lossValues: number[], q = 0.03): MetricAssociation {
  const values = [...winValues, ...lossValues]
  return {
    definition: METRIC_DEFINITIONS.find(entry => entry.key === key)!,
    games: values.length,
    winValues,
    lossValues,
    effect: null,
    correlation: { r: 0.3, p: q / 2, low: 0.1, high: 0.5 },
    q,
    bins: quantileBins(values, values.map((_, i) => i < winValues.length), 3),
    mean: 0,
    sd: 1,
    p5: 0,
    p95: 0,
  } as MetricAssociation
}

describe('confidence in words', () => {
  it('reads a p- or q-value on four steps', () => {
    expect(confidenceOf(0.004)).toBe('strong')
    expect(confidenceOf(0.03)).toBe('moderate')
    expect(confidenceOf(0.12)).toBe('weak')
    expect(confidenceOf(0.5)).toBe('uncertain')
    expect(confidenceOf(null)).toBe('uncertain')
    expect(confidenceOf(Number.NaN)).toBe('uncertain')
  })
})

describe('a metric split for a sentence', () => {
  it('splits a lead at zero: ahead against behind, ties left out', () => {
    const split = metricSplit(association('goldDiff15', [500, 300, -100, 200, 0], [-400, -200, 100, -50, 0]))!
    expect(split.kind).toBe('sign')
    expect(split.high).toMatchObject({ games: 4, wins: 3, rate: 0.75, from: 100, to: 500 })
    expect(split.low).toMatchObject({ games: 4, wins: 1, rate: 0.25, from: -400, to: -50 })
    expect(split.difference).toBeCloseTo(0.5)
    expect(split.confidence).toBe('moderate')
  })

  it('splits a yes/no metric into yes and no', () => {
    const split = metricSplit(association('firstBlood', [1, 1, 1, 0, 0], [1, 0, 0, 0, 0], 0.5))!
    expect(split.kind).toBe('binary')
    expect(split.high.rate).toBeCloseTo(3 / 4)
    expect(split.low.rate).toBeCloseTo(2 / 6)
    expect(split.confidence).toBe('uncertain')
  })

  it('compares a rate\'s top bin with its bottom one, and gives up without games enough', () => {
    const split = metricSplit(association('csPerMin', [8, 8.5, 9, 7.5, 7], [5, 5.5, 6, 6.5, 7.2]))!
    expect(split.kind).toBe('bins')
    expect(split.high.rate).toBeGreaterThan(split.low.rate)
    expect(split.high.from).toBeGreaterThanOrEqual(split.low.to)
    expect(metricSplit(association('csPerMin', [8], [5]))).toBeNull()
  })
})

describe('contrasts', () => {
  it('picks the best and worst cells with games enough, and tests the gap', () => {
    const read = contrast([{ id: 'a', games: 40, wins: 30 }, { id: 'b', games: 3, wins: 0 }, { id: 'c', games: 40, wins: 12 }, { id: 'd', games: 20, wins: 10 }])!
    expect(read.best.id).toBe('a')
    expect(read.worst.id).toBe('c')
    expect(read.difference).toBeCloseTo(0.45)
    expect(read.confidence).toBe('strong')
    expect(contrast([{ games: 4, wins: 4 }, { games: 30, wins: 10 }])).toBeNull()
  })

  it('pools the hours into four parts of the day', () => {
    const hours: CellRate[] = Array.from({ length: 24 }, (_, key) => ({ key, games: key < 6 ? 2 : 1, wins: key < 6 ? 0 : 1, rate: 0, shrunk: null }))
    expect(dayParts(hours)).toEqual([
      { key: 'night', games: 12, wins: 0 },
      { key: 'morning', games: 6, wins: 6 },
      { key: 'afternoon', games: 6, wins: 6 },
      { key: 'evening', games: 6, wins: 6 },
    ])
  })

  it('reads the first game of a sitting against the latest place with games enough', () => {
    const sessions = [
      { position: 1, games: 30, wins: 20, rate: 2 / 3, low: 0, high: 1 },
      { position: 2, games: 20, wins: 10, rate: 0.5, low: 0, high: 1 },
      { position: 3, games: 10, wins: 3, rate: 0.3, low: 0, high: 1 },
      { position: 4, games: 2, wins: 0, rate: 0, low: 0, high: 1 },
    ]
    const read = sittingContrast(sessions)!
    expect(read.late.position).toBe(3)
    expect(read.difference).toBeCloseTo(2 / 3 - 0.3)
  })
})

describe('on a whole report', () => {
  const rows = filterRows(gameRows(syntheticHistory([game({ gameId: 9_000_000_000 })], 200, 'insights')), 'rift')
  const report = analyse(rows)

  it('splits metrics with enough games for the coach', () => {
    const splits = report.metrics.map(metricSplit)
    expect(splits.filter(Boolean).length).toBeGreaterThan(report.metrics.length * 0.8)
    const lead = metricSplit(report.metrics.find(entry => entry.definition.key === 'goldDiff15')!)!
    expect(lead.kind).toBe('sign')
    expect(lead.high.games + lead.low.games).toBeLessThanOrEqual(report.metrics.find(entry => entry.definition.key === 'goldDiff15')!.games)
  })

  it('reads the streak pattern', () => {
    expect(['none', 'random', 'streaky', 'alternating']).toContain(streakReading(report.sequence).pattern)
  })
})
