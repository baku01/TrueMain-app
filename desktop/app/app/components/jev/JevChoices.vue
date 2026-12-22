<script setup lang="ts">
import { formatFixed } from '#shared/utils/number-locale'
import type { Parts, RankedSlot } from '~/utils/jev-recommend'
import { formatPercentage } from '#shared/utils/ddragon'
import { getActiveLocale } from '#common/utils/i18n'
import { winRateTone } from '#common/utils/rate-tone'

/**
 * Every choice of the build as a table, one panel per choice and one row per
 * option, the recommended first — the best score among the popular options,
 * a rarer one only with a reason (`POPULAR`, `DEVIATE`), so not always the
 * best score — then best score first,
 * the columns the same in every panel so options compare at a glance: the
 * option (its icons with their tooltips), its score, what lolalytics and
 * Blitz measured (win rate, pick rate and games, win probability added on the
 * lane and against the opponent), the parts of the score and the needs it
 * answers. The recommended row stands out in the
 * accent, the most played carries its mark, and a panel where the two part
 * says so.
 */
const props = defineProps<{ ranked: RankedSlot[], championId: number, compact?: boolean }>()
const { t } = useT()
const compactNum = computed(() => new Intl.NumberFormat(getActiveLocale(), { notation: 'compact', maximumFractionDigits: 1 }))
const tone = (value: number) => winRateTone(value)
const percent = (value: number | undefined) => `${Math.round((value ?? 0) * 100)}%`
const signed = (value: number) => `${value >= 0 ? '+' : ''}${formatFixed(value * 100)}%`
const wpaTone = (value: number) => (value >= 0.01 ? 'text-primary' : value <= -0.01 ? 'text-error' : 'text-muted')
const slotLabel = (entry: RankedSlot) => {
  if (entry.slot.kind !== 'item') return t(`jev.slot.${entry.slot.name}`)
  const place = props.ranked.filter(item => item.slot.kind === 'item').indexOf(entry) + 1
  return t('jev.slot.item', { slot: place || entry.slot.place || entry.slot.name.slice(4) })
}
/** The parts in three fixed places, so they line up down the table: the statistics, the team or the lane, the kit. */
const partsOf = (parts: Parts) => ([['stats'], ['draft', 'lane'], ['kit']] as (keyof Parts)[][]).map((places) => {
  const part = places.find(name => parts[name] !== undefined)
  return part ? { part, value: parts[part]! } : null
})
const barTone = (value: number) => (value >= 0.6 ? 'bg-primary' : value <= 0.35 ? 'bg-error/70' : 'bg-(--ui-text-dimmed)')
const has = (value: number | null | undefined): value is number => value !== null && value !== undefined
/** Each slot's options, the recommended first, then best score first. */
const rows = computed(() => props.ranked.map(entry => ({
  entry,
  options: [...entry.slot.options].sort((a, b) => Number(b.key === entry.pick.key) - Number(a.key === entry.pick.key) || (entry.scored[b.key]?.total ?? 0) - (entry.scored[a.key]?.total ?? 0)),
})))
/**
 * The columns every panel shares: marks, option, score, win rate, pick rate and games, WPA, score parts, answers.
 * By the table's own width: from 66rem all on one line; narrower (the window at its 960px minimum), the parts and
 * the answers drop to lines of their own under the option (`WRAPPED`), so the table fits without a sideways scroll.
 */
const COLUMNS = 'grid grid-cols-[1.5rem_minmax(8rem,1fr)_5.5rem_3.5rem_5.5rem_6.5rem] items-center gap-x-2 gap-y-1 @min-[66rem]:grid-cols-[1.5rem_11rem_5.5rem_3.5rem_5.5rem_6.5rem_20.5rem_minmax(8rem,1fr)]'
const WRAPPED = 'col-span-5 col-start-2 @min-[66rem]:col-span-1 @min-[66rem]:col-start-auto'
</script>

<template>
  <div v-if="props.compact" class="flex flex-col gap-2">
    <section v-for="{ entry, options } in rows" :key="entry.slot.name" class="rounded-xl bg-accented/15 p-1.5">
      <ul class="flex flex-col gap-1">
        <li
          v-for="option in options"
          :key="option.key"
          :class="option.key === entry.pick.key ? 'bg-primary/10 ring-1 ring-primary/40' : ''"
          class="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg px-2 py-1.5"
        >
          <span class="flex w-4 shrink-0 flex-col items-center gap-0.5">
            <UIcon v-if="option.key === entry.pick.key" name="i-tabler-chess-knight" class="size-4 text-primary" :aria-label="t('jev.card.jevPick')" />
            <UIcon v-if="option.key === entry.standard.key" name="i-tabler-database" class="size-3.5 text-dimmed" :aria-label="t('jev.card.standardPick')" />
          </span>
          <span class="flex min-w-0 flex-1 flex-wrap items-center gap-1">
            <JevOptionVisual :option="option" :champion-id="championId" />
            <UBadge v-if="option.situational" :label="t('jev.card.situational')" color="warning" variant="subtle" size="xs" />
            <UBadge v-if="entry.scored[option.key]?.misfit" :label="t('jev.card.misfit')" color="error" variant="subtle" size="xs" :title="t('jev.card.misfitHint')" />
          </span>
          <span v-if="entry.teacherRanks" class="text-sm font-semibold tabular-nums">{{ entry.teacherRanks[option.key] ? '#' + entry.teacherRanks[option.key] : '—' }}</span>
          <span v-else class="text-sm font-semibold tabular-nums" :class="option.key === entry.pick.key ? 'text-primary' : 'text-muted'" :title="t('jev.card.totalHint')">{{ Math.round((entry.scored[option.key]?.total ?? 0) * 100) }}</span>
          <span class="w-12 text-right text-xs font-semibold tabular-nums" :class="option.games ? tone(option.winRate) : 'text-dimmed'">{{ option.games ? formatPercentage(option.winRate, 1) : '—' }}</span>
          <span class="w-18 text-right text-mini tabular-nums text-muted">{{ option.games ? `${formatPercentage(option.pickRate, 1)} · ${compactNum.format(option.games)}` : '—' }}</span>
          <span v-if="entry.scored[option.key]?.answers.length" class="flex flex-wrap gap-1 text-2xs font-semibold">
            <span v-for="answer in entry.scored[option.key]?.answers.slice(0, 3) ?? []" :key="answer.need" class="rounded bg-primary/15 px-1.5 py-px text-primary" :title="t('jev.card.answersHint')">{{ t(`jev.need.${answer.need}`) }}</span>
          </span>
        </li>
      </ul>
    </section>
  </div>

  <div v-else class="@container overflow-x-auto">
    <div class="flex min-w-[33rem] flex-col gap-2">
      <!-- The column names, once over every panel. -->
      <div :class="COLUMNS" class="px-2 text-2xs font-semibold uppercase tracking-wide text-dimmed">
        <span />
        <span>{{ t('jev.col.option') }}</span>
        <span>{{ ranked[0]?.teacherRanks ? 'Teacher' : t('jev.col.score') }}</span>
        <span class="text-right">{{ t('jev.col.winRate') }}</span>
        <span class="text-right">{{ t('jev.col.pick') }}</span>
        <span class="text-right">{{ t('jev.col.wpa') }}</span>
        <span class="hidden @min-[66rem]:block">{{ t('jev.col.parts') }}</span>
        <span class="hidden @min-[66rem]:block">{{ t('jev.col.answers') }}</span>
      </div>

      <section v-for="{ entry, options } in rows" :key="entry.slot.name" class="rounded-xl bg-accented/15 p-1.5">
        <header v-if="ranked.length > 1" class="flex items-center gap-2 px-2 pb-1 pt-0.5">
          <h4 class="text-sm font-semibold text-highlighted">{{ slotLabel(entry) }}</h4>
          <UBadge v-if="entry.pick.key !== entry.standard.key" :label="t('jev.card.differs')" color="primary" variant="soft" size="sm" />
        </header>
        <ul class="flex flex-col gap-0.5">
          <li
            v-for="option in options"
            :key="option.key"
            :class="[COLUMNS, option.key === entry.pick.key ? 'bg-primary/10 ring-1 ring-primary/40' : '']"
            class="rounded-lg px-2 py-1.5"
          >
            <!-- Marks: recommended, most played. -->
            <span class="flex flex-col items-center gap-0.5">
              <UIcon v-if="option.key === entry.pick.key" name="i-tabler-chess-knight" class="size-4 text-primary" :aria-label="t('jev.card.jevPick')" />
              <UIcon v-if="option.key === entry.standard.key" name="i-tabler-database" class="size-3.5 text-dimmed" :aria-label="t('jev.card.standardPick')" />
            </span>

            <!-- The option itself, every icon with its tooltip. -->
            <span class="flex min-w-0 flex-wrap items-center gap-1">
              <JevOptionVisual :option="option" :champion-id="championId" />
              <UBadge v-if="option.situational" :label="t('jev.card.situational')" color="warning" variant="subtle" size="xs" />
              <UBadge v-if="entry.scored[option.key]?.misfit" :label="t('jev.card.misfit')" color="error" variant="subtle" size="xs" :title="t('jev.card.misfitHint')" />
            </span>

            <!-- The score. -->
            <span v-if="entry.teacherRanks" class="tabular-nums">{{ entry.teacherRanks[option.key] ? '#' + entry.teacherRanks[option.key] : '—' }}</span>
            <span v-else class="flex items-center gap-2" :title="t('jev.card.totalHint')">
              <span class="w-7 text-right text-base font-semibold tabular-nums" :class="option.key === entry.pick.key ? 'text-primary' : 'text-muted'">{{ Math.round((entry.scored[option.key]?.total ?? 0) * 100) }}</span>
              <span class="h-1.5 flex-1 overflow-hidden rounded-full bg-accented/70">
                <span class="block h-full rounded-full" :class="option.key === entry.pick.key ? 'bg-primary' : 'bg-(--ui-text-dimmed)'" :style="{ width: percent(entry.scored[option.key]?.total) }" />
              </span>
            </span>

            <!-- What was measured. -->
            <span class="text-right text-sm font-semibold tabular-nums" :class="option.games ? tone(option.winRate) : 'text-dimmed'">{{ option.games ? formatPercentage(option.winRate, 1) : '—' }}</span>
            <span class="text-right text-xs tabular-nums text-muted">{{ option.games ? `${formatPercentage(option.pickRate, 1)} · ${compactNum.format(option.games)}` : '—' }}</span>
            <span class="flex flex-col items-end text-xs font-semibold tabular-nums">
              <span v-if="has(option.wpa)" :class="wpaTone(option.wpa)" :title="t('jev.card.wpaHint')">{{ signed(option.wpa) }}</span>
              <span v-if="has(option.slotWpa)" class="text-2xs" :class="wpaTone(option.slotWpa)" :title="t('jev.card.slotWpaHint', { games: option.slotGames ?? 0 })">{{ t('jev.card.slot') }} {{ signed(option.slotWpa) }}</span>
              <span v-if="has(option.vsWpa)" class="text-2xs" :class="wpaTone(option.vsWpa)" :title="t('jev.card.vsWpaHint', { games: option.vsGames ?? 0 })">{{ t('jev.card.vs') }} {{ signed(option.vsWpa) }}</span>
              <span v-if="!has(option.wpa) && !has(option.vsWpa)" class="text-dimmed">—</span>
            </span>

            <!-- The parts of the score. -->
            <span class="grid grid-cols-3 gap-x-2" :class="WRAPPED">
              <template v-for="(part, index) in partsOf(entry.scored[option.key]?.parts ?? {})" :key="index">
                <span v-if="part" class="grid grid-cols-[3.1rem_1.75rem_1.25rem] items-center gap-1 text-2xs tabular-nums" :title="t(`jev.part.${part.part}.hint`)">
                  <span class="truncate text-muted">{{ t(`jev.part.${part.part}`) }}</span>
                  <span class="h-1 overflow-hidden rounded-full bg-accented/70"><span class="block h-full rounded-full" :class="barTone(part.value)" :style="{ width: percent(part.value) }" /></span>
                  <span class="text-right text-default">{{ Math.round(part.value * 100) }}</span>
                </span>
                <span v-else />
              </template>
            </span>

            <!-- The needs it answers. -->
            <span class="flex flex-wrap gap-1 text-2xs font-semibold" :class="WRAPPED">
              <span v-for="answer in entry.scored[option.key]?.answers.slice(0, 3) ?? []" :key="answer.need" class="rounded bg-primary/15 px-1.5 py-px text-primary" :title="t('jev.card.answersHint')">{{ t(`jev.need.${answer.need}`) }}</span>
            </span>
          </li>
        </ul>
      </section>
    </div>
  </div>
</template>
