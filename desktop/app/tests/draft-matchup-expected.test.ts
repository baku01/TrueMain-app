import { describe, expect, it } from 'vitest'
import type { CandidateInput } from '~/utils/draft-scoring'
import { STRENGTH_WEIGHT, scoreCandidate } from '~/utils/draft-scoring'
import { sharesOf } from '~/utils/draft-lanes'
import { draftBansFromSource, draftRecommendationFromSource } from '~/utils/sources/draft'

const input = (fields: Partial<CandidateInput> = {}): CandidateInput => ({
  championId: 1,
  position: 'MIDDLE',
  own: { winRate: 0.5, games: 20_000 },
  average: 0.5,
  opponent: { championId: 9, confidence: 1 },
  opponentWinRate: 0.53,
  matchupsRead: true,
  versus: null,
  allies: [],
  patch: '16.23',
  ...fields,
})

describe('the lane matchup against what both lane rates predict (audit)', () => {
  it('gives no pick an edge from its sample size when the opponent is merely strong', () => {
    // The opponent wins 53% on an even lane, and 53% against each pick: no interaction at all.
    // Before, set against the pick's own rate only: 4,000 games −0.0273, 100 games −0.0060, unmeasured 0.
    const big = scoreCandidate(input({ versus: { winRate: 0.53, games: 4_000 } }))
    const thin = scoreCandidate(input({ versus: { winRate: 0.53, games: 100 } }))
    const unmeasured = scoreCandidate(input({ versus: null }))
    expect(big.matchupDelta).toBeCloseTo(0)
    expect(big.score).toBeCloseTo(0)
    expect(thin.score).toBeCloseTo(0)
    expect(unmeasured.score).toBe(0)
  })

  it('reads a real interaction as such: the strong opponent held to even is +3 points for the pick', () => {
    expect(scoreCandidate(input({ versus: { winRate: 0.5, games: 1_000_000 } })).matchupDelta).toBeCloseTo(0.03)
  })

  it('reads the opponent at the lane\'s average when its rate is unknown', () => {
    expect(scoreCandidate(input({ opponentWinRate: null, versus: { winRate: 0.53, games: 4_000 } })).matchupDelta).toBeCloseTo(-0.03)
  })

  it('shrinks a strength of unknown sample (Tencent) at half, never as a made-up thousand games', () => {
    const tencent = scoreCandidate(input({ opponent: null, versus: null, matchupsRead: false, own: { winRate: 0.54, games: null } }))
    // Before: 1,000 games made up — 0.5 × 0.04 × 1000 / 1400 = 0.0143.
    expect(tencent.score).toBeCloseTo(STRENGTH_WEIGHT * 0.04 * 0.5)
    expect(tencent.strengthGames).toBe(0)
  })
})

const matchup = (opponentChampionId: number, games: number, winRate: number) => ({
  opponentChampionId, games, wins: Math.round(games * winRate), winRate, playRate: 0.05, winRateLowerBound: 0, winRateUpperBound: 1,
  laneWinRate: null, decidedLaneGames: 0, averageGoldDiffAt15: null, goldDiffLaneGames: 0, averageXpDiffAt15: null, xpDiffLaneGames: 0,
})
const entry = (championId: number, winRate: number, games = 10_000) => ({ championId, position: 'MIDDLE', games, winRate, pickRate: 0.05, banRate: 0.02 })

describe('draftRecommendationFromSource (audit)', () => {
  it('reads the opponent\'s rate from the tier list, so a strong opponent ranks no pick by its games', async () => {
    const provider = {
      tierList: async () => ({ patchVersion: '16.23', tiers: [{ tier: 'A', entries: [entry(1, 0.5), entry(2, 0.5), entry(3, 0.5), entry(9, 0.53), entry(8, 0.47)] }] }),
      matchups: async (championId: number) => ({ championId, position: 'MIDDLE', patch: '16.23', matchups: [matchup(1, 4_000, 0.53), matchup(2, 100, 0.53)] }),
    } as unknown as Parameters<typeof draftRecommendationFromSource>[0]
    const answer = await draftRecommendationFromSource(provider, { position: 'MIDDLE', enemyChampions: [9], candidates: [1, 2, 3] })
    expect(answer.laneOpponentChampionId).toBe(9)
    for (const candidate of answer.candidates) expect(Math.abs(candidate.score)).toBeLessThan(1e-4)
  })

  it('states no games for a source that counts none, in the strength and the ban reasons', async () => {
    const provider = {
      tierList: async () => ({ patchVersion: '16.23', tiers: [{ tier: 'A', entries: [entry(1, 0.54, 0), entry(2, 0.5, 0)] }] }),
      matchups: async () => null,
    } as unknown as Parameters<typeof draftRecommendationFromSource>[0]
    const answer = await draftRecommendationFromSource(provider, { position: 'MIDDLE', enemyChampions: [], candidates: [1] })
    expect(answer.candidates[0]!.reasons![0]).toMatchObject({ kind: 'laneStrength', games: 0 })
    const bans = await draftBansFromSource(provider, { position: 'MIDDLE', plannedPick: null, pool: [], allyChampions: [], enemyChampions: [], bans: [] })
    // Before: "of 1,000 games".
    expect(bans.candidates[0]!.reasons[0]).toMatchObject({ kind: 'banRate', games: 0 })
  })
})

describe('sharesOf (audit)', () => {
  it('reads a pick rate not measured as no share', () => {
    const share = sharesOf([{ championId: 1, position: 'TOP', pickRate: 0.1 }, { championId: 1, position: 'MIDDLE', pickRate: null }, { championId: 1, position: 'JUNGLE', pickRate: Number.NaN }])
    expect(share(1, 'TOP')).toBe(1)
    expect(share(1, 'MIDDLE')).toBe(0)
    expect(share(1, 'JUNGLE')).toBe(0)
  })
})
