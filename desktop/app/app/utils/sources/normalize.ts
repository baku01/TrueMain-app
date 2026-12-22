import type { ChampionBuild, ChampionBuildResponse } from '~/types/build'
import type { BuildOptions, ItemOption, Measure, SlotGroup } from '~/utils/sources/model'
import { isBoots } from '~/utils/blitz/builds'
import { isQuestReward } from '~/utils/support-quest'

/**
 * Single centralized normalization pipeline for all API sources (`activeProvider`,
 * Blitz playstyles/OTPs/matchups, and Analytics). Any change to sample-size
 * thresholds, 2-item core aggregation, or Bayesian smoothing here propagates
 * uniformly across Draft, Champions, BuildSourcePanel, Runes, Choices, and Analytics.
 *
 * For what a view shows, not for what an algorithm chooses from: it folds a
 * core's third items into the most played one and drops the rare pairs of
 * boots, which are the choices `utils/jev-build` and `utils/draft-build` make.
 * Those read the options as measured (`ActiveProvider.measured`).
 */

export const MIN_FULL_SAMPLE = 250
export const THIN_FALLBACK_FLOOR = 30
export const MIN_SAMPLE_SHARE = 0.015
export const SHRINK_PRIOR_GAMES = 300

/**
 * The games an option needs to stand on its own. `listed`, the games of its
 * own list where fewer than the lane's: op.gg counts a lane's starters over
 * 2,093 of its 232,093 games, and 98 % of those is no thin sample.
 */
export function sampleFloor(totalGames: number, listed = totalGames): number {
  if (totalGames <= 0) return THIN_FALLBACK_FLOOR
  const shareFloor = Math.round(Math.min(totalGames, listed) * MIN_SAMPLE_SHARE)
  return totalGames >= 2000
    ? Math.max(MIN_FULL_SAMPLE, shareFloor)
    : Math.max(THIN_FALLBACK_FLOOR, shareFloor)
}

export function smoothWinRate(winRate: number, games: number, baselineWr: number, prior = SHRINK_PRIOR_GAMES): number {
  if (games <= 0) return baselineWr
  return (winRate * games + baselineWr * prior) / (games + prior)
}

/** The games-weighted win rate of a list of builds — what a build's own rate is read against; null without games. */
export function weightedWinRate(items: { games: number, winRate: number | null }[]): number | null {
  const measured = items.filter(item => item.games > 0 && item.winRate !== null)
  const games = measured.reduce((sum, item) => sum + item.games, 0)
  return games > 0 ? measured.reduce((sum, item) => sum + item.winRate! * item.games, 0) / games : null
}

/**
 * The win rate of the build computed for a draft, on the same footing as the
 * lane's builds: its games are a draft-similar slice of the matchup, so under
 * a full sample it is shrunk toward `baseline` (the matchup's rate, else the
 * lane's) and marked as such — never the raw share of a few dozen lucky games.
 */
export function draftBuildWinRate(wins: number, games: number, baseline: number | null): { winRate: number | null, lowSample: boolean } {
  if (!(games > 0)) return { winRate: null, lowSample: false }
  const raw = wins / games
  if (games >= MIN_FULL_SAMPLE || baseline === null) return { winRate: raw, lowSample: baseline === null ? games < MIN_FULL_SAMPLE : false }
  return { winRate: smoothWinRate(raw, games, baseline), lowSample: true }
}

/**
 * What a thin option is pulled toward: the win rate of its whole list, itself
 * pulled toward `around` by its games. Never the most played option's own
 * rate — pulled toward itself it stays where chance put it, and takes the
 * others there: 9 wins in 12 read 75 % and lifted every build of the lane.
 */
export function laneBaseline(items: { games: number, winRate: number | null }[], around = 0.5): number {
  const rate = weightedWinRate(items)
  if (rate === null) return around
  const games = items.reduce((sum, item) => sum + (item.winRate === null ? 0 : Math.max(0, item.games)), 0)
  return smoothWinRate(rate, games, around)
}

/**
 * Consolidates 3-item cores sharing the same 1st+2nd item prefix (and boots)
 * so secondary archetypes keep their full sample instead of splitting into tiny
 * 3rd-item permutations.
 */
export function mergeCoresByPrefix(cores: ItemOption[]): ItemOption[] {
  const merged = new Map<string, ItemOption>()
  for (const core of cores) {
    const completed = core.itemIds.filter(id => !isBoots(id) && !isQuestReward(id))
    const prefix = completed.slice(0, 2)
    const key = `${prefix.join(',')}|${core.itemIds.filter(isBoots).join(',')}`
    const known = merged.get(key)
    if (!known) {
      merged.set(key, core)
      continue
    }
    const games = known.games + core.games
    merged.set(key, {
      ...(core.games > known.games ? core : known),
      games,
      pickRate: known.pickRate + core.pickRate,
      winRate: games > 0 ? (known.winRate * known.games + core.winRate * core.games) / games : 0,
    })
  }
  return [...merged.values()].sort((a, b) => b.games - a.games)
}

/**
 * Filters a list of measured options (rune pages, spells, starters, boots, cores,
 * skills) to statistically reliable choices, falling back to the single top-played
 * choice marked `lowSample: true` with a Bayesian-smoothed win rate if none clears
 * the floor. One already marked is not smoothed again: a second pass would
 * count the prior twice.
 */
export function normalizeMeasureList<T extends Measure>(
  list: T[],
  totalGames: number,
  baselineWr = laneBaseline(list),
): T[] {
  const nonEmpty = list.filter(entry => entry.games > 0)
  if (!nonEmpty.length) return []
  const listed = nonEmpty.reduce((sum, entry) => sum + entry.games, 0)
  const total = totalGames > 0 ? totalGames : listed
  const floor = sampleFloor(total, listed)
  const reliable = nonEmpty.filter(entry => entry.games >= floor)
  if (reliable.length > 0) return reliable

  const top = [...nonEmpty].sort((a, b) => b.games - a.games)[0]!
  if (top.lowSample) return [top]
  return [{
    ...top,
    winRate: smoothWinRate(top.winRate, top.games, baselineWr),
    lowSample: true,
  }]
}

function normalizeFollowUpGroup(group: SlotGroup, contextGames: number, baselineWr: number): SlotGroup {
  const floor = contextGames >= 2000
    ? Math.max(50, Math.round(contextGames * 0.02))
    : Math.max(15, Math.round(contextGames * 0.02))
  const nonEmpty = group.options.filter(option => option.games > 0)
  const reliable = nonEmpty.filter(option => option.games >= floor)
  const kept = reliable.length > 0
    ? reliable
    : nonEmpty.slice(0, 1).map(option => ({
        ...option,
        winRate: smoothWinRate(option.winRate, option.games, laneBaseline(group.options, baselineWr)),
        lowSample: true,
      }))
  return { ...group, options: kept }
}

/**
 * Each list against its own win rate: a finished core wins more than the lane
 * (the game went on), and spells or pages pulled toward it would read above
 * what they measured.
 */
export function normalizeBuildOptions(options: BuildOptions): BuildOptions {
  const total = options.games
  const baseline = laneBaseline(options.cores.length ? options.cores : options.pages)
  const mergedCores = mergeCoresByPrefix(options.cores)
  const cores = normalizeMeasureList(mergedCores, total, baseline)

  return {
    ...options,
    pages: normalizeMeasureList(options.pages, total),
    spells: normalizeMeasureList(options.spells, total),
    starters: normalizeMeasureList(options.starters, total),
    boots: normalizeMeasureList(options.boots, total),
    cores,
    skills: normalizeMeasureList(options.skills, total),
    ...(options.priorities ? { priorities: normalizeMeasureList(options.priorities, total) } : {}),
    ...(options.questRewards ? { questRewards: normalizeMeasureList(options.questRewards, total) } : {}),
    followUps: (core) => {
      const groups = options.followUps(core)
      const contextGames = core?.games ?? cores[0]?.games ?? total
      return groups
        .map(group => normalizeFollowUpGroup(group, contextGames, baseline))
        .filter(group => group.options.length > 0)
    },
  }
}

/**
 * A response's builds against its own floor. Safe to pass twice — a build
 * marked `lowSample` was smoothed by the first pass and keeps its rate —, as
 * the build list does with what the provider already normalized.
 */
export function normalizeChampionBuilds(
  response: ChampionBuildResponse,
  laneGamesOverride?: number,
  options: { dropLowSample?: boolean } = {},
): ChampionBuildResponse {
  const laneGames = laneGamesOverride ?? (response.totalGames || response.builds.reduce((sum, build) => sum + build.games, 0))
  const floor = sampleFloor(laneGames)
  const baseline = laneBaseline(response.builds)

  const treated = response.builds
    .filter(build => build.games > 0)
    .map((build): ChampionBuild => {
      const lowSample = build.lowSample || build.games < floor
      const winRate = lowSample && !build.lowSample
        ? smoothWinRate(build.winRate, build.games, baseline)
        : build.winRate
      return { ...build, winRate, ...(lowSample ? { lowSample: true } : {}) }
    })
    .filter(build => !options.dropLowSample || !build.lowSample)
    .sort((a, b) => {
      const aReliable = a.lowSample ? 0 : 1
      const bReliable = b.lowSample ? 0 : 1
      const aComplete = (a.core.itemPath?.itemIds.length ?? 0) >= 3 ? 1 : 0
      const bComplete = (b.core.itemPath?.itemIds.length ?? 0) >= 3 ? 1 : 0
      return bReliable - aReliable || bComplete - aComplete || b.games - a.games
    })

  return { ...response, builds: treated }
}
