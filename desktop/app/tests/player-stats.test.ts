import { describe, expect, it } from 'vitest'
import type { MatchAnswer, Participant } from '~/utils/blitz/player'
import { detailedStats, edgeOf } from '~/utils/player-stats'

const player = (fields: Partial<Participant>): Participant => ({
  puuid: 'other', championId: 1, teamId: 100, teamPosition: 'MIDDLE', participantId: 1, win: true, kills: 0, deaths: 0, assists: 0, ...fields,
} as Participant)
const match = (me: Partial<Participant>, rival: Partial<Participant> | null): MatchAnswer => ({
  info: {
    gameCreation: 0, gameDuration: 1800, gameVersion: '16.22', queueId: 420, platformId: 'BR1',
    participants: [player({ puuid: 'me', ...me }), ...(rival ? [player({ teamId: 200, win: !(me.win ?? true), ...rival })] : [player({ teamId: 200, teamPosition: 'TOP' })])],
  },
})
const line = (stats: ReturnType<typeof detailedStats>, key: string) => stats!.groups.flatMap(group => group.lines).find(entry => entry.key === key)!

describe('edgeOf (audit)', () => {
  it('is symmetric: 2 against 1 as far up as 1 against 2 is down', () => {
    // Before: +1 (+100%, capped) and −0.5.
    expect(edgeOf('kda', 2, 1)).toBeCloseTo(Math.log(2))
    expect(edgeOf('kda', 1, 2)).toBeCloseTo(-Math.log(2))
  })

  it('does not explode on small counts', () => {
    // 0.4 solo kills a game against 0.2. Before: +1, "twice as good", capped.
    expect(edgeOf('soloKills', 0.4, 0.2, 'count')).toBeCloseTo(Math.log(0.9 / 0.7))
    expect(edgeOf('deaths', 5, 6, 'count')).toBeCloseTo(-Math.log(5.5 / 6.5))
    expect(edgeOf('barons', 0.1, 0, 'count')).toBeCloseTo(Math.log(0.6 / 0.5))
  })

  it('is null for a side unknown or not positive', () => {
    expect(edgeOf('kda', null, 1)).toBeNull()
    expect(edgeOf('kda', 1, 0)).toBeNull()
  })
})

describe('detailedStats (audit)', () => {
  it('reads KDA over the games as one ratio of sums, not a mean of each game\'s', () => {
    const stats = detailedStats([match({ kills: 10, deaths: 0, assists: 0 }, {}), match({ kills: 2, deaths: 4, assists: 0 }, {})], 'me')
    // Before: (10 + 0.5) / 2 = 5.25.
    expect(line(stats, 'kda').all).toBeCloseTo(3)
  })

  it('compares the player with the opponents over the same games only', () => {
    // Two deaths against two in the game with a lane rival; ten deaths in a game where none was found.
    const stats = detailedStats([match({ deaths: 2, kills: 1 }, { deaths: 2, kills: 1 }), match({ deaths: 10, kills: 1 }, null)], 'me')
    const deaths = line(stats, 'deaths')
    expect(deaths.all).toBe(6)
    expect(deaths.opponents).toBe(2)
    // Before: −1, the player's six deaths a game set against the rival's two of one game.
    expect(deaths.edge).toBeCloseTo(0)
  })
})
