import { formatFixed } from '#shared/utils/number-locale'
import type { MatchSummaryResponse } from '#shared/types/matches'
import { formatPercentage } from '#shared/utils/ddragon'
import { formatPointDelta } from '#shared/utils/deltas'
import { formatKdaRatio, kdaRatio } from '#shared/utils/kda'
import { formatCount } from '#shared/utils/counts'
import { positionLabel } from '#common/utils/positions'
import { formatTierName } from '#common/utils/tiers'
import { tr } from '#common/utils/i18n'

/** How many of the newest games a form tile weighs against the whole sample. */
export const RECENT_GAMES = 5
/** The shortest sample a move is read on: under it, the "recent" games are most of the sample. */
export const MIN_GAMES_FOR_DELTA = RECENT_GAMES + 3

export interface FormTile {
  key: 'winRate' | 'kda' | 'score' | 'killParticipation' | 'csPerMinute' | 'deaths'
  label: string
  value: string
  /** The newest `RECENT_GAMES` against the sample's average; null on too short a sample. */
  delta: { text: string, direction: 'up' | 'down', good: boolean | null } | null
  /** Game by game, oldest first — the tile's sparkline. */
  series: number[]
  /** The median of the player's tier on their main role (#2076); null where it has no sample. */
  reference: { text: string, tier: string, hint: string } | null
}

/**
 * The tier the tiles are set against (#2076): the median game of `tier`
 * players on `position`, per tile, from the form benchmark. A metric is absent
 * where the benchmark is under its sample floor, and its tile shows no
 * reference: no figure is ever made up to fill the slot.
 */
export interface FormReference {
  /** As Riot spells it (`DIAMOND`). */
  tier: string
  /** A canonical `TeamPosition` (`MIDDLE`). */
  position: string
  /** The games the medians were read from. */
  samples: number
  medians: Partial<Record<FormTile['key'], number>>
}

interface Metric {
  key: FormTile['key']
  label: () => string
  read: (match: MatchSummaryResponse) => number
  format: (value: number) => string
  /** The move's size, unsigned (the arrow gives the direction); `format` unless the unit differs. */
  formatDelta?: (value: number) => string
  higherIsBetter: boolean
  /** Games the metric does not read (an ungraded game has no score); every game when absent. */
  counts?: (match: MatchSummaryResponse) => boolean
  /** The sparkline as a running average rather than game by game: a result is a 0 or a 1. */
  running?: boolean
}

/**
 * The four tiles, in the order the profile opens on them: how often the player
 * wins, how they fight, how TrueMain grades their games, how they farm. Kill
 * participation and deaths are read in the analysis against the lane opponents.
 */
const METRICS: Metric[] = [
  {
    key: 'winRate',
    label: () => tr('match.form.winRate'),
    read: ({ self }) => (self.win ? 1 : 0),
    format: value => formatPercentage(value, 0),
    formatDelta: value => formatPointDelta(value, { digits: 0, signed: false }),
    higherIsBetter: true,
    running: true,
  },
  {
    key: 'kda',
    label: () => 'KDA',
    read: ({ self }) => kdaRatio(self),
    format: formatKdaRatio,
    higherIsBetter: true,
  },
  {
    key: 'score',
    label: () => tr('match.form.score'),
    read: ({ self }) => self.performanceScore,
    format: value => Math.round(value).toString(),
    higherIsBetter: true,
    counts: ({ self }) => self.performanceScore > 0,
  },
  {
    key: 'csPerMinute',
    label: () => tr('match.form.csPerMin'),
    read: ({ self, gameDurationSeconds }) => self.cs / Math.max(gameDurationSeconds / 60, 1),
    format: value => formatFixed(value),
    higherIsBetter: true,
  },
]

const average = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length

/**
 * A player's recent form, the four tiles a profile opens on (#1682's dashboard,
 * shared): the average over the games given, how the newest `RECENT_GAMES`
 * compare with it, and the run game by game. The same reading on the site's
 * profile and the app's dashboard, so the two pages tell the same story.
 * `matches` is newest first, as every history is served.
 */
export function formTiles(matches: MatchSummaryResponse[], benchmark: FormReference | null = null): FormTile[] {
  if (!matches.length) return []
  const oldestFirst = [...matches].reverse()
  return METRICS.flatMap((metric) => {
    const median = benchmark?.medians[metric.key]
    const read = oldestFirst.filter(match => metric.counts?.(match) ?? true).map(metric.read)
    if (!read.length) return []
    const series = metric.running ? read.map((_, index) => average(read.slice(Math.max(0, index - RECENT_GAMES + 1), index + 1))) : read
    const mean = average(read)
    const recent = read.length >= MIN_GAMES_FOR_DELTA ? average(read.slice(-RECENT_GAMES)) : null
    const diff = recent === null ? 0 : recent - mean
    return [{
      key: metric.key,
      label: metric.label(),
      value: metric.format(mean),
      delta: recent === null || diff === 0
        ? null
        : {
            text: (metric.formatDelta ?? metric.format)(Math.abs(diff)),
            direction: diff > 0 ? 'up' : 'down',
            good: (diff > 0) === metric.higherIsBetter,
          },
      series,
      reference: benchmark && median !== undefined ? tierReference(benchmark, metric, median) : null,
    }]
  })
}

function tierReference(benchmark: FormReference, metric: Metric, median: number): NonNullable<FormTile['reference']> {
  const tier = formatTierName(benchmark.tier)
  const lane = positionLabel(benchmark.position, { short: true }) ?? benchmark.position
  return {
    text: metric.format(median),
    tier: benchmark.tier,
    hint: tr('match.form.hint', { metric: metric.label(), tier, lane, value: metric.format(median), games: formatCount(benchmark.samples) }),
  }
}
