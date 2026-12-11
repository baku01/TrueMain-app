import { describe, expect, it } from 'vitest'
import { RATE_BAND, UNKNOWN_SAMPLE_KEEP, comfortScore, familiarity, metaScore, rateScore, shrinkDelta, shrunkRate, winsOverExpected } from '~/utils/draft-categories'
import { BALANCED, ENEMY_TEAM_WEIGHT, WEIGHT_KEYS, clearsMastery, normalized, settingsOf, weightedScore } from '~/utils/draft-weights'

const sum = (weights: Record<string, number>) => WEIGHT_KEYS.reduce((total, key) => total + weights[key]!, 0)

describe('the weights', () => {
  it('are shares of their sum, Balanced when unusable', () => {
    expect(normalized({ meta: 2, counter: 1, teamFit: 1, comfort: 0 })).toEqual({ meta: 0.5, counter: 0.25, teamFit: 0.25, comfort: 0 })
    expect(normalized({ meta: 0, counter: 0, teamFit: 0, comfort: 0 })).toEqual(BALANCED)
    expect(normalized({ meta: -1, counter: Number.NaN })).toEqual(normalized({ ...BALANCED, meta: 0 }))
  })

  it('come back from storage usable, whatever it held', () => {
    expect(settingsOf(null)).toEqual({ weights: BALANCED, minMastery: 0 })
    expect(settingsOf({ weights: 'nope', minMastery: 250 })).toEqual({ weights: BALANCED, minMastery: 100 })
    const climber = { weights: { meta: 0.4, counter: 0.15, teamFit: 0.05, comfort: 0.4 }, minMastery: 25 }
    const kept = settingsOf(JSON.parse(JSON.stringify(climber)))
    expect(kept.minMastery).toBe(25)
    for (const key of WEIGHT_KEYS) expect(kept.weights[key]).toBeCloseTo(climber.weights[key])
    expect(sum(kept.weights)).toBeCloseTo(1)
  })
})

describe('the mastery floor', () => {
  it('keeps the champions at the share of the top level asked for', () => {
    expect(clearsMastery(5, 10, 50)).toBe(true)
    expect(clearsMastery(4, 10, 50)).toBe(false)
    expect(clearsMastery(null, 10, 10)).toBe(false)
  })

  it('lets everything through with no floor or no mastery read', () => {
    expect(clearsMastery(0, 10, 0)).toBe(true)
    expect(clearsMastery(undefined, 0, 90)).toBe(true)
  })
})

describe('each category', () => {
  it('pulls a win rate toward even by its games, then places it between 40% and 60%', () => {
    expect(shrunkRate(0.6, 0)).toBe(0.5)
    // k = 400, the API back-test's (`DELTA_SHRINK_GAMES`): 400 games keep half the gap.
    expect(shrunkRate(0.6, 400)).toBeCloseTo(0.55)
    expect(rateScore(0.55)).toBeCloseTo(0.75)
    expect(rateScore(0.3)).toBe(0)
  })

  it('reads the meta as the win rate on the shared band, an untiered champion as even, a sample of unknown size at half', () => {
    expect(metaScore(0.6, 1_000_000)).toBeCloseTo(1, 2)
    expect(metaScore(0.5, 1_000_000)).toBeCloseTo(0.5, 2)
    expect(metaScore(0.4, 1_000_000)).toBeCloseTo(0, 2)
    expect(metaScore(0.52, 100)).toBeLessThan(metaScore(0.52, 10_000))
    // Tencent counts no games: the delta kept at half, neither whole (old: 1) nor dropped.
    expect(metaScore(0.6, 0)).toBeCloseTo(0.75)
    expect(metaScore(0.6, null)).toBeCloseTo(0.75)
    // Untiered: even, as every unmeasured category (old: 0, D).
    expect(metaScore(null, 5000)).toBe(0.5)
  })

  it('reads comfort from mastery, games, recency and wins, and nothing as unknown', () => {
    const now = Date.UTC(2026, 10, 6)
    expect(familiarity({ points: 100_000, games: 20, lastPlayedAt: now, now })).toBeCloseTo(1)
    expect(familiarity({})).toBeNull()
    expect(winsOverExpected({ games: 0 })).toBeNull()
    // 15 wins of 20 against an even lane: (15 + 10) / 40 − 0.5 = +12.5 points, past the +5 that reads 1.
    expect(winsOverExpected({ games: 20, wins: 15, expectedWinRate: 0.5 })).toBe(1)
    expect(comfortScore({})).toBeNull()
    expect(comfortScore({ games: 20, wins: 15, points: 100_000, lastPlayedAt: now, now })).toBeCloseTo(1)
  })
})

describe('a suggestion\'s weighted score', () => {
  const counterPick = { winRate: 0.487, games: 20_000, matchupDelta: 0.06, matchupGames: 900, synergyDelta: 0, synergyGames: 0, comfort: null }
  const metaPick = { winRate: 0.53, games: 20_000, matchupDelta: -0.02, matchupGames: 900, synergyDelta: 0, synergyGames: 0, comfort: null }

  it('is each category times its weight, summed', () => {
    const score = weightedScore(metaPick, BALANCED)
    expect(score.parts.meta.value).toBeCloseTo(rateScore(shrunkRate(0.53, 20_000)))
    expect(score.parts.comfort.value).toBe(0.5)
    expect(score.total).toBeCloseTo(WEIGHT_KEYS.reduce((total, key) => total + score.parts[key].points, 0))
  })

  it('orders as the weights ask', () => {
    const hardCounter = { meta: 0.15, counter: 0.7, teamFit: 0.05, comfort: 0.1 }
    const metaFollower = { meta: 0.7, counter: 0.15, teamFit: 0.15, comfort: 0 }
    expect(weightedScore(counterPick, hardCounter).total).toBeGreaterThan(weightedScore(metaPick, hardCounter).total)
    expect(weightedScore(metaPick, metaFollower).total).toBeGreaterThan(weightedScore(counterPick, metaFollower).total)
  })

  it('reads an unknown opponent as an even matchup', () => {
    expect(weightedScore({ ...counterPick, matchupGames: 0 }, BALANCED).parts.counter.value).toBe(0.5)
  })

  it('takes the counter-pick risk off the counter category\'s win rate, a point of risk 0.05 of it', () => {
    const blind = { ...counterPick, matchupGames: 0 }
    const safe = weightedScore(blind, BALANCED)
    const risky = weightedScore({ ...blind, counterRisk: 0.01 }, BALANCED)
    expect(safe.risk).toEqual({ rate: 0, points: 0 })
    expect(risky.parts.counter.value).toBe(0.5)
    expect(risky.risk.rate).toBe(0.01)
    expect(risky.risk.points).toBeCloseTo(0.05 * BALANCED.counter)
    expect(risky.total).toBeCloseTo(safe.total - 0.05 * BALANCED.counter)
    expect(risky.total).toBeCloseTo(WEIGHT_KEYS.reduce((total, key) => total + risky.parts[key].points, 0) - risky.risk.points)
  })

  it('never takes more than the counter category holds, and ignores a risk that is no number', () => {
    const lost = weightedScore({ ...counterPick, matchupDelta: -0.12, matchupGames: 1_000_000, counterRisk: 0.05 }, BALANCED)
    expect(lost.parts.counter.value).toBe(0)
    expect(lost.risk.points).toBe(0)
    expect(weightedScore({ ...counterPick, counterRisk: Number.NaN }, BALANCED).risk.rate).toBe(0)
  })

  it('blends enemy-team matchup deltas into counter both with and without a lane opponent', () => {
    const noLane = weightedScore({ ...counterPick, matchupGames: 0, enemyDelta: 0.04, enemyGames: 1_500 }, BALANCED)
    expect(noLane.parts.counter.measured).toBe(true)
    expect(noLane.parts.counter.value).toBeGreaterThan(0.5)

    const withLaneOnly = weightedScore(counterPick, BALANCED)
    const withEnemyCounter = weightedScore({ ...counterPick, enemyDelta: -0.04, enemyGames: 1_500 }, BALANCED)
    expect(withEnemyCounter.parts.counter.value).toBeLessThan(withLaneOnly.parts.counter.value)
  })

  it('applies structural comp balance delta to teamFit even before synergy tables exist', () => {
    const neutral = weightedScore({ ...counterPick, synergyDelta: 0, synergyGames: 0 }, BALANCED)
    const balanced = weightedScore({ ...counterPick, synergyDelta: 0, synergyGames: 0, compDelta: 0.0225 }, BALANCED)
    const stacked = weightedScore({ ...counterPick, synergyDelta: 0, synergyGames: 0, compDelta: -0.015 }, BALANCED)
    // A rule of thumb, not a measure: flagged heuristic, never measured.
    expect(balanced.parts.teamFit).toMatchObject({ measured: false, heuristic: true })
    expect(neutral.parts.teamFit).toMatchObject({ measured: false, heuristic: false })
    expect(weightedScore({ ...counterPick, synergyDelta: 0.02, synergyGames: 800, compDelta: 0.015 }, BALANCED).parts.teamFit).toMatchObject({ measured: true, heuristic: true })
    expect(balanced.parts.teamFit.value).toBeGreaterThan(neutral.parts.teamFit.value)
    expect(stacked.parts.teamFit.value).toBeLessThan(neutral.parts.teamFit.value)
  })
})

describe('one band for every category (audit)', () => {
  const pick = { winRate: 0.5, games: 1_000_000, matchupDelta: 0, matchupGames: 1_000_000, synergyDelta: 0, synergyGames: 0, comfort: null }

  it('moves the meta and the counter alike for a point of win rate: the weights alone say which counts more', () => {
    // Before: a point of meta was 0.161 of the category (46.3%–52.5%), a point of counter 0.05 — three times less.
    const meta = weightedScore({ ...pick, winRate: 0.51 }, BALANCED).parts.meta.value - weightedScore(pick, BALANCED).parts.meta.value
    const counter = weightedScore({ ...pick, matchupDelta: 0.01 }, BALANCED).parts.counter.value - weightedScore(pick, BALANCED).parts.counter.value
    expect(meta).toBeCloseTo(0.05, 3)
    expect(counter).toBeCloseTo(0.05, 3)
    expect(RATE_BAND).toBe(0.1)
  })

  it('no longer saturates the meta past 52.5%', () => {
    // Before: 53% and 55% both read 1.
    expect(metaScore(0.55, 1_000_000)).toBeGreaterThan(metaScore(0.53, 1_000_000))
    expect(metaScore(0.53, 1_000_000)).toBeLessThan(1)
  })

  it('reads an untiered champion as even and unmeasured, as the other categories', () => {
    const untiered = weightedScore({ ...pick, winRate: null }, BALANCED)
    expect(untiered.parts.meta).toMatchObject({ value: 0.5, measured: false })
  })

  it('keeps half of a delta whose games are unknown', () => {
    expect(UNKNOWN_SAMPLE_KEEP).toBe(0.5)
    expect(shrinkDelta(0.04, null)).toBeCloseTo(0.02)
    expect(shrinkDelta(0.04, 0)).toBe(0)
  })
})

describe('the counter blend is continuous (audit)', () => {
  const base = { winRate: 0.5, games: 10_000, synergyDelta: 0, synergyGames: 0, comfort: null, enemyDelta: 0.04, enemyGames: 1_500 }

  it('does not jump when the lane opponent\'s even matchup comes in', () => {
    // Before: enemy alone 0.5 + 0.65 × 0.04 read 0.63; with an even lane read, 0.65 × 0.5 + 0.35 × 0.54 read 0.57.
    const enemyOnly = weightedScore({ ...base, matchupDelta: 0, matchupGames: 0 }, BALANCED)
    const evenLane = weightedScore({ ...base, matchupDelta: 0, matchupGames: 5_000 }, BALANCED)
    expect(evenLane.parts.counter.value).toBeCloseTo(enemyOnly.parts.counter.value)
    expect(enemyOnly.parts.counter.value).toBeCloseTo(rateScore(0.5 + ENEMY_TEAM_WEIGHT * 0.04))
  })

  it('adds the lane delta with the sources\' order\'s weight, as many games make it whole', () => {
    const withLane = weightedScore({ ...base, matchupDelta: 0.03, matchupGames: 1_000_000 }, BALANCED)
    expect(withLane.parts.counter.value).toBeCloseTo(rateScore(0.5 + 0.03 + ENEMY_TEAM_WEIGHT * 0.04), 3)
  })
})
