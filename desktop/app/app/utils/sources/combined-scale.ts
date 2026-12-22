/**
 * Which sources' answers may be pooled at all (`utils/sources/combined`):
 * those on the same patch, counting the same games and measuring their
 * shares on the same scale — and, for one that measures them on another, how
 * far its scale sits from the first's.
 */

/**
 * How far a source's games may sit from the first source's, cell by cell, and
 * still be the same games: op.gg's matchups count seven tenths of
 * lolalytics' (0.66 to 0.73 of them) and Blitz's 1.03 (0.99 to 1.11), their
 * win rates within 0.4 points. A bracket a source does not keep, read as
 * another, is outside: on lolalytics, Platinum+ is 0.47 of every rank's
 * games, Gold alone 0.32 of Gold+'s, Master+ 13.7 times Grandmaster+'s, and
 * op.gg's lists, which keep no bracket, are five times Master+'s.
 */
const SAME_GAMES = [0.6, 1 / 0.6] as const

/** Major.minor patch segment (`16.22.1` → `16.22`), or null when absent/invalid. */
const patchKey = (patch: string | null | undefined): string | null =>
  typeof patch === 'string' && /^\d+\.\d+/.test(patch) ? patch.split('.').slice(0, 2).join('.') : null

/**
 * The answers read on the first patch-bearing source's patch: when Settings
 * picks an older patch (lolalytics, Mobalytics), live-patch sources (op.gg,
 * Blitz) must not blend another patch's figures into it. An answer that names
 * no patch is kept for `sameGames` to judge.
 */
export function samePatch<T>(answers: T[], patchOf: (answer: T) => string | null | undefined): T[] {
  const lead = answers.map(patchOf).map(patchKey).find((value): value is string => value !== null)
  if (!lead) return answers
  return answers.filter((answer) => {
    const own = patchKey(patchOf(answer))
    return own === null || own === lead
  })
}

/**
 * The answers that count the games the first one does — the first that
 * counts any, the order given, most complete first: an answer is kept when
 * the median, over the cells both count, of its games over the first's is
 * inside `SAME_GAMES`, or when they share no cell to tell. Another bracket,
 * another patch or another queue is another population (Mecatti 2007's
 * frames must cover the same one): averaged in, its rates would pull every
 * figure toward its own.
 */
export function sameGames<T>(answers: T[], cells: (answer: T) => Map<string, number>): T[] {
  return alike(answers, cells, SAME_GAMES, true)
}

/**
 * How far a source's shares — pick, ban and play rates — may sit from the
 * first source's, cell by cell, and still be the same measure. Blitz's pick
 * and ban rates are another: about 0.54 of the others' over the same games
 * (Ahri's mid lane, Emerald+: 6.13 % and 1.96 % on Blitz, 11.41 % and 3.65 %
 * on lolalytics, 11.38 % and 3.66 % on Mobalytics; its list's picks add up
 * to 534 %, lolalytics' to 987 %, ten picks a game). Its matchups' play rates
 * are the others' (Zed against Ahri: 4.74 %, 4.26 %, 4.72 %).
 */
const SAME_SCALE = [0.8, 1.25] as const

/**
 * The answers whose shares measure what the first one's do (`SAME_SCALE`),
 * by the same rule as `sameGames`; an answer giving none (op.gg's matchups,
 * every play rate 0) measures none.
 */
export function sameScale<T>(answers: T[], cells: (answer: T) => Map<string, number>): T[] {
  return alike(answers, cells, SAME_SCALE, false)
}

/** The middle value, the mean of the two middle ones of an even count; null for none. */
function medianOf(values: number[]): number | null {
  if (!values.length) return null
  const sorted = [...values].sort((a, b) => a - b)
  const at = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[at]! : (sorted[at - 1]! + sorted[at]!) / 2
}

/** `ratio` where it sets a share on another scale (`SAME_SCALE`), 1 where it does not or cannot tell. */
export const rescaleOf = (ratio: number | null | undefined): number =>
  (ratio && (ratio < SAME_SCALE[0] || ratio > SAME_SCALE[1]) ? ratio : 1)

/**
 * The answers whose cells sit within `band` of the first answer's — the
 * first that has a positive one —, by the median of their ratios over the
 * cells both give; one sharing no cell with it is kept, one without a
 * positive cell only when `unmeasured`.
 */
function alike<T>(answers: T[], cells: (answer: T) => Map<string, number>, band: readonly [number, number], unmeasured: boolean): T[] {
  const counted = answers.map(answer => ({ answer, cells: cells(answer) }))
  const positive = (entry: typeof counted[number]) => [...entry.cells.values()].some(value => value > 0)
  const first = counted.find(positive)
  if (!first) return unmeasured ? answers : []
  return counted.filter((entry) => {
    if (entry === first) return true
    if (!positive(entry)) return unmeasured
    const median = medianOf([...entry.cells].flatMap(([key, value]) => {
      const base = first.cells.get(key)
      return base && value > 0 ? [value / base] : []
    }))
    return median === null || (median >= band[0] && median <= band[1])
  }).map(entry => entry.answer)
}

/**
 * Each answer's shares against the first's — the first with a positive one,
 * as `alike` takes it —: the median, over the cells both give, of its value
 * over the first's; 1 for the first, null for an answer sharing no positive
 * cell with it. Blitz's pick rates read 0.54 here (`SAME_SCALE`).
 */
export function scaleOf<T>(answers: T[], cells: (answer: T) => Map<string, number>): Map<T, number | null> {
  const counted = answers.map(answer => ({ answer, cells: cells(answer) }))
  const first = counted.find(entry => [...entry.cells.values()].some(value => value > 0))
  return new Map(counted.map(({ answer, cells: own }) => {
    if (!first) return [answer, null]
    if (answer === first.answer) return [answer, 1]
    return [answer, medianOf([...own].flatMap(([key, value]) => {
      const base = first.cells.get(key)
      return base && value > 0 ? [value / base] : []
    }))]
  }))
}
