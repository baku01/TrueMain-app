<script setup lang="ts">
import { winRateTone } from '#common/utils/rate-tone'
import { formatCount } from '#shared/utils/counts'
import type { TrendSeries } from '~/utils/sources/analytics'
import { formatPercentage } from '#shared/utils/ddragon'
import { rankColor } from '~/utils/rank-colors'

/**
 * The trend: four small charts — win, pick and ban rate, games — a line per
 * elo bracket the source charts, the overall one in the accent. With a single
 * point (a source that keeps one patch) the value stands alone.
 */
const props = defineProps<{ trend: { winRate: TrendSeries[], pickRate: TrendSeries[], banRate: TrendSeries[], games: TrendSeries[] } }>()
const { t } = useT()
/** The days shown, the source's whole window down to today alone. */
const RANGES = ['max', '14', '7', '1'] as const
const range = ref<typeof RANGES[number]>('max')
const sliced = (series: TrendSeries[]) => (range.value === 'max' ? series : series.map(line => ({ ...line, points: line.points.slice(-Number(range.value)) })))
const daily = computed(() => props.trend.winRate.some(line => line.points.length > 2))

/** A bracket's line: the overall one in the accent, an elo in its rank's colour (`diamond_plus` in Diamond's). */
const colorOf = (bracket: string) => (bracket === 'all' ? 'var(--ui-primary)' : rankColor(bracket.replace(/_plus$/, '')))
const W = 300
const H = 120

const charts = computed(() => (['winRate', 'pickRate', 'banRate', 'games'] as const).map((key) => {
  const series = sliced(props.trend[key]).filter(line => line.points.length)
  const values = series.flatMap(line => line.points.map(point => point.value))
  const min = Math.min(...values)
  const max = Math.max(...values)
  const span = max - min || 1
  const pointCoords = (line: TrendSeries) => line.points.map((point, index) => ({
    x: line.points.length === 1 ? W / 2 : (index / (line.points.length - 1)) * W,
    y: H - 8 - ((point.value - min) / span) * (H - 16),
    label: `${point.label}: ${format(point.value)}`,
  }))
  const path = (line: TrendSeries) => pointCoords(line).map((pt, index) => `${index ? 'L' : 'M'}${pt.x.toFixed(1)},${pt.y.toFixed(1)}`).join(' ')
  const format = (value: number) => (key === 'games' ? formatCount(Math.round(value)) : formatPercentage(value, 2))
  return { key, series, path, pointCoords, min: format(min), max: format(max), last: series[0]?.points.at(-1) ? format(series[0].points.at(-1)!.value) : '—', single: series.every(line => line.points.length < 2) }
}).filter(chart => chart.series.length))
const brackets = computed(() => [...new Set(props.trend.winRate.map(line => line.label))])
</script>

<template>
  <div class="space-y-3">
    <div v-if="daily" class="flex flex-wrap gap-1.5">
      <UButton v-for="option in RANGES" :key="option" :label="t(`analytics.trend.range.${option}`)" size="xs" :color="range === option ? 'primary' : 'neutral'" :variant="range === option ? 'soft' : 'ghost'" @click="range = option" />
    </div>
    <div v-if="brackets.length > 1" class="flex flex-wrap gap-3 text-mini text-muted">
      <span v-for="bracket in brackets" :key="bracket" class="flex items-center gap-1.5"><span class="h-0.5 w-3 rounded" :style="{ background: colorOf(bracket) }" />{{ t(`analytics.trend.bracket.${bracket}`) }}</span>
    </div>
    <div class="grid gap-3 @3xl:grid-cols-2 @6xl:grid-cols-4">
      <div v-for="chart in charts" :key="chart.key" class="rounded-xl bg-accented/15 p-3">
        <p class="stat-label">{{ t(`analytics.trend.${chart.key}`) }}</p>
        <p class="text-lg font-semibold tabular-nums" :class="chart.key === 'winRate' ? winRateTone(chart.series[0]?.points.at(-1)?.value) : 'text-highlighted'">{{ chart.last }}</p>
        <svg v-if="!chart.single" :viewBox="`0 0 ${W} ${H}`" class="mt-1 h-28 w-full" preserveAspectRatio="none" role="img" :aria-label="t(`analytics.trend.${chart.key}`)">
          <path v-for="line in [...chart.series].reverse()" :key="line.label" :d="chart.path(line)" fill="none" :style="{ stroke: colorOf(line.label) }" :stroke-width="line.label === 'all' ? 2.5 : 1.25" vector-effect="non-scaling-stroke" stroke-linejoin="round" />
          <g v-if="chart.series[0]">
            <circle v-for="(pt, idx) in chart.pointCoords(chart.series[0])" :key="idx" :cx="pt.x" :cy="pt.y" r="5" fill="transparent" class="cursor-pointer hover:fill-primary/40">
              <title>{{ pt.label }}</title>
            </circle>
          </g>
        </svg>
        <div v-if="!chart.single" class="flex justify-between text-2xs tabular-nums text-dimmed"><span>{{ chart.min }}</span><span>{{ chart.max }}</span></div>
      </div>
    </div>
  </div>
</template>
