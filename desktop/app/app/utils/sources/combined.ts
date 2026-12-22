import type { ChampionMatchupEntry, ChampionMatchups } from '#shared/types/champions/matchups'
import type { BuildOptions, ItemOption, Measure, SlotGroup } from '~/utils/sources/model'
import { wilson } from '~/utils/blitz/stats'
import { isBoots } from '~/utils/blitz/builds'
import { isQuestReward } from '~/utils/support-quest'
import { rescaleOf, sameGames, samePatch, sameScale, scaleOf } from '~/utils/sources/combined-scale'

/**
 * Several sources read as one, without counting a game twice.
 *
 * lolalytics, Mobalytics, op.gg and Blitz count the same ranked games — Riot's
 * — and nearly all of them: Ahri's mid lane on 16.22, Emerald+, is 262,160
 * games on lolalytics, 263,049 on Mobalytics, 240,148 on op.gg and 244,970 on
 * Blitz, one set of games four times over, not a million. Their counts are
 * never added up. What they disagree on is how they process the same games
 * (Briar against Viego: 52.5 % on lolalytics, 50.4 % on Mobalytics over the
 * same ~3,800 games), so each rate is their mean — the multiple-frame
 * estimator's for units every frame holds (Mecatti 2007: the mean of the
 * frames, not their sum) —, weighed by each one's variance with that
 * processing spread added: near-equal for large samples, a thin one counting
 * little. The games shown are the largest source's: the effective sample of
 * nested samples is the largest one's (two estimates of the same games:
 * Lyons et al. 1988), and a guaranteed lower bound on the distinct games.
 *
 * Tencent, China's servers, is another population — another meta — and is
 * never averaged in (`utils/sources/index.ts` keeps it apart). Counts may be
 * added only across populations proven disjoint, which these are not.
 * Which answers count the same games, and on what scale, is
 * `utils/sources/combined-scale`'s call; the tier list's and the trends' rows
 * are pooled in `utils/sources/combined-rows`.
 *
 * Measured, 20 lanes' matchups on 16.22, Emerald+, every pair of sources over
 * the cells both count: the squared gap between their win rates, fitted
 * against the two samples' variances (Δ² = φ·(v₁ + v₂) + 2τ²), is flat — φ
 * 0.07 for lolalytics and Mobalytics over 841 cells, the two counting
 * 1.003 times each other's games: the same games, their chance shared, not
 * two samples (that would be φ = 1) — and τ, what is left once
 * lolalytics' bracket lift is taken off (`bracketLift`), is 0.2 to 0.4 points
 * for every pair.
 */

/** How far two sources' processing of the same games parts, beyond chance: 0.3 points of win rate (measured above). */
export const SOURCE_SPREAD = 0.003

/** A source's weight for a rate measured on `games` games: the inverse of its variance with the sources' spread added. */
export function weightOf(games: number): number {
  return games > 0 ? 1 / (0.25 / games + SOURCE_SPREAD ** 2) : 0
}

/** The weighted mean of `values`, each with the weight of its games; null for no weight at all. */
export function mean(values: { value: number, games: number }[]): number | null {
  const total = values.reduce((sum, entry) => sum + weightOf(entry.games), 0)
  return total > 0 ? values.reduce((sum, entry) => sum + weightOf(entry.games) * entry.value, 0) / total : null
}

/** One figure measured by several sources over the same games: rates pooled, the games the largest source's. */
export function poolMeasure<T extends Measure>(measures: T[]): T {
  const largest = measures.reduce((best, measure) => (measure.games > best.games ? measure : best), measures[0]!)
  return {
    ...largest,
    games: largest.games,
    winRate: mean(measures.map(measure => ({ value: measure.winRate, games: measure.games }))) ?? largest.winRate,
    pickRate: mean(measures.map(measure => ({ value: measure.pickRate, games: measure.games }))) ?? largest.pickRate,
  }
}

/**
 * Lists of the same kind of option from several sources, as one: each option
 * pooled over the sources that listed it — an option a source left out is
 * below its threshold there, not 0 —, most picked first. A list whose shares
 * are of something else is brought to the first's scale (`scaleOf`): op.gg
 * gives a core's share of the games that finished three items (Ahri's
 * Malignance, Shadowflame, Zhonya's: 12 %, over 7,378 of her 232,093 games),
 * where a share is meant of all the games on the lane.
 */
export function poolLists<T extends Measure>(lists: T[][], key: (option: T) => string): T[] {
  const byKey = new Map<string, T[]>()
  const scales = scaleOf(lists, list => new Map(list.map(option => [key(option), option.pickRate])))
  for (const list of lists) {
    const scale = rescaleOf(scales.get(list))
    for (const option of scale === 1 ? list : list.map(entry => ({ ...entry, pickRate: Math.min(1, entry.pickRate / scale) }))) {
      const id = key(option)
      byKey.set(id, [...(byKey.get(id) ?? []), option])
    }
  }
  return [...byKey.values()].map(poolMeasure).sort((a, b) => b.pickRate - a.pickRate || b.games - a.games)
}

const ids = (list: number[]) => list.join(',')

/** A core's completed items: sources differ on whether a core holds the boots (lolalytics' does, Mobalytics' does not). */
const completed = (itemIds: number[]) => itemIds.filter(id => !isBoots(id) && !isQuestReward(id))

/**
 * A source's cores without the boots, the ones that then read alike added
 * up — within one source they are other games (Ahri's Luden's, Sorcerer's
 * Shoes, Shadowflame and her Luden's, Shadowflame, Sorcerer's Shoes) —,
 * most played first.
 */
function coresOf(options: BuildOptions): ItemOption[] {
  const byPath = new Map<string, ItemOption>()
  for (const core of options.cores) {
    const itemIds = completed(core.itemIds)
    if (!itemIds.length) continue
    const known = byPath.get(ids(itemIds))
    if (!known) {
      byPath.set(ids(itemIds), { ...core, itemIds })
      continue
    }
    const games = known.games + core.games
    byPath.set(ids(itemIds), { ...known, games, pickRate: known.pickRate + core.pickRate, winRate: games ? (known.winRate * known.games + core.winRate * core.games) / games : known.winRate })
  }
  return [...byPath.values()].sort((a, b) => b.games - a.games)
}

const pageKey = (page: BuildOptions['pages'][number]['page']) => {
  const [s1, s2] = [page.secondaryPerk1Id, page.secondaryPerk2Id].sort((a, b) => a - b)
  return `${page.primaryStyleId}:${page.primaryKeystoneId}:${page.primaryPerk1Id}:${page.primaryPerk2Id}:${page.primaryPerk3Id}|${page.secondaryStyleId}:${s1}:${s2}|${page.statOffense}:${page.statFlex}:${page.statDefense}`
}

/** The sources' options on one lane as one (`poolLists`, list by list); null when none answered. */
export function combineOptions(...answers: (BuildOptions | null)[]): BuildOptions | null {
  const answered = samePatch(
    answers.filter((options): options is BuildOptions => !!options && (options.games > 0 || options.cores.length > 0 || options.boots.length > 0)),
    options => options.patch,
  )
  const present = sameGames(answered, options => new Map([['lane', options.games]]))
  if (!present.length) return answers.find(options => !!options) ?? null
  if (present.length === 1) return present[0]!
  const pool = <T extends Measure>(pick: (options: BuildOptions) => T[] | undefined, key: (option: T) => string) => poolLists(present.map(options => pick(options) ?? []), key)
  const optional = <T extends Measure>(pick: (options: BuildOptions) => T[] | undefined, key: (option: T) => string) =>
    (present.some(options => pick(options)) ? pool(pick, key) : undefined)
  const places = present.some(options => options.places)
    ? Array.from({ length: Math.max(...present.map(options => options.places?.length ?? 0)) }, (_, at) => poolLists(present.map(options => options.places?.[at] ?? []), option => ids(option.itemIds)))
    : undefined
  return {
    patch: present.find(options => options.patch)?.patch ?? null,
    games: Math.max(...present.map(options => options.games)),
    pages: pool(options => options.pages, option => pageKey(option.page)),
    // Only lolalytics counts runes one by one: its shares, as they are.
    shares: present.find(options => options.shares)?.shares ?? null,
    spells: pool(options => options.spells, option => ids([...option.spellIds].sort((a, b) => a - b))),
    starters: pool(options => options.starters, option => ids([...option.itemIds].sort((a, b) => a - b))),
    boots: pool(options => options.boots, option => ids(option.itemIds)),
    cores: poolLists(present.map(coresOf), option => ids(option.itemIds)),
    // What follows a core: pooled, slot by slot, over the sources that
    // measured that same core — over every source's lane when none did.
    followUps: (core) => {
      const own = (options: BuildOptions) => (core ? options.cores.find(option => ids(completed(option.itemIds)) === ids(core.itemIds)) ?? null : null)
      const measured = core ? present.filter(options => own(options)) : present
      const groups = (measured.length ? measured : present).flatMap(options => options.followUps(own(options)))
      const slots = [...new Set(groups.map(group => group.slot))].sort((a, b) => a - b)
      return slots.map((slot): SlotGroup => ({ slot, options: poolLists(groups.filter(group => group.slot === slot).map(group => group.options), (option: ItemOption) => ids(option.itemIds)) }))
    },
    skills: pool(options => options.skills, option => ids(option.points)),
    priorities: optional(options => options.priorities, option => option.order.join('')),
    situational: optional(options => options.situational, option => ids(option.itemIds)),
    questRewards: optional(options => options.questRewards, option => ids(option.itemIds)),
    places,
  }
}

/**
 * The games a pooled win rate is as sure as: the largest source's, less what
 * the sources' processing adds — the variance p(1−p)/n + τ²/k of a mean of
 * k sources over the same n games (`SOURCE_SPREAD`), as the games a single
 * count that sure would take (the effective sample, n* = p(1−p) / variance).
 */
export function effectiveGames(winRate: number, games: number, sources: number): number {
  const spread = SOURCE_SPREAD ** 2 / Math.max(sources, 1)
  return games / (1 + games * spread / (winRate * (1 - winRate) || 0.25))
}

/**
 * The sources' matchups of one champion on one lane as one: each opponent's
 * figures pooled over the sources that met it, its games the largest
 * source's, its wins read from those, its Wilson interval from the games it
 * is as sure as (`effectiveGames`).
 */
export function combineMatchups(championId: number, position: string, answers: (ChampionMatchups | null)[]): ChampionMatchups {
  const matched = samePatch(answers.filter((answer): answer is ChampionMatchups => !!answer), answer => answer.patch)
  const counted = sameGames(matched, answer => new Map(answer.matchups.map(entry => [String(entry.opponentChampionId), entry.games])))
  // The play rates pooled over the sources measuring them alike (`sameScale`).
  const playing = new Set(sameScale(counted, answer => new Map(answer.matchups.map(entry => [String(entry.opponentChampionId), entry.playRate]))).flatMap(answer => answer.matchups))
  const byOpponent = new Map<number, ChampionMatchupEntry[]>()
  for (const entry of counted.flatMap(answer => answer.matchups)) {
    if (entry.games > 0) byOpponent.set(entry.opponentChampionId, [...(byOpponent.get(entry.opponentChampionId) ?? []), entry])
  }
  const matchups = [...byOpponent.values()].map((entries) => {
    const played = entries.filter(entry => playing.has(entry))
    const pooled = { ...poolMeasure(entries.map(entry => ({ ...entry, pickRate: entry.playRate }))), pickRate: mean(played.map(entry => ({ value: entry.playRate, games: entry.games }))) ?? 0 }
    const gold = entries.filter(entry => entry.averageGoldDiffAt15 !== null)
    const goldDiff = mean(gold.map(entry => ({ value: entry.averageGoldDiffAt15!, games: entry.goldDiffLaneGames || entry.games })))
    const lane = entries.filter(entry => entry.laneWinRate !== null)
    const laneWinRate = mean(lane.map(entry => ({ value: entry.laneWinRate!, games: entry.decidedLaneGames || entry.games })))
    const wins = Math.round(pooled.winRate * pooled.games)
    const sure = effectiveGames(pooled.winRate, pooled.games, entries.length)
    const [low, high] = wilson(pooled.winRate * sure, sure)
    const { pickRate, ...entry } = pooled
    return {
      ...entry,
      wins,
      playRate: pickRate,
      laneWinRate,
      decidedLaneGames: Math.max(0, ...lane.map(one => one.decidedLaneGames || one.games)),
      averageGoldDiffAt15: goldDiff,
      goldDiffLaneGames: Math.max(0, ...gold.map(one => one.goldDiffLaneGames || one.games)),
      winRateLowerBound: low,
      winRateUpperBound: high,
    }
  })
  return { championId, position, patch: matched.find(answer => answer.patch)?.patch ?? null, matchups }
}
