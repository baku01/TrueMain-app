import type { ChampionBuild, ChampionBuildResponse } from '~/types/build'
import type { BuildOptions, ItemOption, Measure, SlotGroup } from '~/utils/sources/model'
import { isBoots } from '~/utils/blitz/builds'
import { isQuestReward } from '~/utils/support-quest'

/**
 * Single centralized normalization pipeline for all API sources (`activeProvider`,
 * Blitz playstyles/OTPs/matchups, and Analytics). Any change to sample-size
 * thresholds, 2-item core aggregation, or Bayesian smoothing here propagates
 * uniformly across Draft, Champions, BuildSourcePanel, Runes, Choices, and Analytics.
 */

export const MIN_FULL_SAMPLE = 250
export const THIN_FALLBACK_FLOOR = 30
export const MIN_SAMPLE_SHARE = 0.015
export const SHRINK_PRIOR_GAMES = 300

export function sampleFloor(totalGames: number): number {
  if (totalGames <= 0) return THIN_FALLBACK_FLOOR
  const shareFloor = Math.round(totalGames * MIN_SAMPLE_SHARE)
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

function laneBaseline(items: { games: number, winRate: number | null }[]): number {
  const top = [...items].sort((a, b) => b.games - a.games)[0]
  return top?.winRate ?? 0.5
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
 * the floor.
 */
export function normalizeMeasureList<T extends Measure>(
  list: T[],
  totalGames: number,
  baselineWr = laneBaseline(list),
): T[] {
  const nonEmpty = list.filter(entry => entry.games > 0)
  if (!nonEmpty.length) return []
  const total = totalGames > 0 ? totalGames : nonEmpty.reduce((sum, entry) => sum + entry.games, 0)
  const floor = sampleFloor(total)
  const reliable = nonEmpty.filter(entry => entry.games >= floor)
  if (reliable.length > 0) return reliable

  const top = [...nonEmpty].sort((a, b) => b.games - a.games)[0]!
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
        winRate: smoothWinRate(option.winRate, option.games, baselineWr),
        lowSample: true,
      }))
  return { ...group, options: kept }
}

export function normalizeBuildOptions(options: BuildOptions): BuildOptions {
  const total = options.games
  const baseline = laneBaseline(options.cores.length ? options.cores : options.pages)
  const mergedCores = mergeCoresByPrefix(options.cores)
  const cores = normalizeMeasureList(mergedCores, total, baseline)

  return {
    ...options,
    pages: normalizeMeasureList(options.pages, total, baseline),
    spells: normalizeMeasureList(options.spells, total, baseline),
    starters: normalizeMeasureList(options.starters, total, baseline),
    boots: normalizeMeasureList(options.boots, total, baseline),
    cores,
    skills: normalizeMeasureList(options.skills, total, baseline),
    ...(options.priorities ? { priorities: normalizeMeasureList(options.priorities, total, baseline) } : {}),
    ...(options.questRewards ? { questRewards: normalizeMeasureList(options.questRewards, total, baseline) } : {}),
    followUps: (core) => {
      const groups = options.followUps(core)
      const contextGames = core?.games ?? cores[0]?.games ?? total
      return groups
        .map(group => normalizeFollowUpGroup(group, contextGames, baseline))
        .filter(group => group.options.length > 0)
    },
  }
}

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
      const lowSample = build.games < floor
      const winRate = lowSample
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
