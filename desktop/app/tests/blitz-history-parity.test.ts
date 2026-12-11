import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { MatchAnswer, RiotTimeline } from '~/utils/blitz/player'
import { readHistoryGame } from '~/utils/deep-history'

/**
 * The deep history's games are made by the shell in the app
 * (`src-tauri/src/blitz_history.rs`) and by `readHistoryGame` in
 * `npm run dev`: both must make the same game of the same answers. The
 * matches and timelines are in `desktop/fixtures/blitz-history/cases.json`,
 * what the JS reducer makes of them in `expected.json`, which the Rust test
 * reads too. A deliberate change to the reduction rewrites it:
 * `WRITE_BLITZ_PARITY=1 npx vitest run tests/blitz-history-parity.test.ts`,
 * then the Rust side is brought to the same file.
 */
const FOLDER = resolve(__dirname, '../../fixtures/blitz-history')

interface Case { note: string, id: string, puuid: string, match: MatchAnswer, timeline: RiotTimeline | null }

describe('the deep history\'s reduction', () => {
  it('makes the games the shell makes of the same matches', async () => {
    const cases = JSON.parse(readFileSync(resolve(FOLDER, 'cases.json'), 'utf8')) as Case[]
    const games = await Promise.all(cases.map(one => readHistoryGame({
      puuid: one.puuid,
      match: async () => structuredClone(one.match),
      timeline: async () => (one.timeline ? structuredClone(one.timeline) : Promise.reject(new Error('no timeline'))),
    }, one.id)))
    // As the channel carries them: JSON, no `undefined`.
    const made = JSON.parse(JSON.stringify(games)) as unknown[]
    if (process.env.WRITE_BLITZ_PARITY) writeFileSync(resolve(FOLDER, 'expected.json'), `[\n${made.map(game => JSON.stringify(game)).join(',\n')}\n]\n`)
    const expected = JSON.parse(readFileSync(resolve(FOLDER, 'expected.json'), 'utf8')) as unknown[]
    expect(made).toEqual(expected)
    // The cases cover what the reduction branches on.
    expect(made.filter(game => game === null)).toHaveLength(1)
    expect(cases.some(one => one.note.includes('remake'))).toBe(true)
  })
})
