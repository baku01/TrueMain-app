<script setup lang="ts">
import type { NerdQueueFilter } from '~/utils/nerd-stats/features'
import { analyse, MIN_GAMES } from '~/utils/nerd-stats/analysis'
import { filterRows, gameRows } from '~/utils/nerd-stats/features'

/**
 * Plain-language insights folded into the Dashboard from the nerd-stats
 * engine: shows the player's actionable levers (`NerdCoach`), game duration
 * window (`NerdDuration`), and schedule/streak habits (`NerdClock`,
 * `NerdStreaks`) without exposing statistical formulas or jargon.
 */
const { t } = useT()
const own = usePlayerRecord()
const deep = useDeepHistory(own)
const { items } = useStaticData()

const filter = ref<NerdQueueFilter>('rift')
const filters = computed(() => (['rift', 'ranked', 'solo', 'flex', 'normal', 'aram', 'all'] as const).map(value => ({ value, label: t(`nerd.queue.${value}`) })))

const allRows = computed(() => gameRows(deep.games.value, own.rankHistory.value))
const rows = computed(() => filterRows(allRows.value, filter.value))
const report = computed(() => (rows.value.length >= MIN_GAMES ? analyse(rows.value, id => items.value[id]?.totalGold) : null))
</script>

<template>
  <div class="nerd space-y-4">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h2 class="text-base font-semibold text-highlighted">{{ t('nerd.coach.title') }}</h2>
        <p class="text-xs text-muted">{{ t('nerd.description') }}</p>
      </div>
      <AppSegmented v-model="filter" :items="filters" />
    </div>

    <div v-if="own.status.value === 'pending' && !deep.games.value.length" class="space-y-3" aria-busy="true">
      <USkeleton class="h-44 w-full rounded-lg" />
      <div class="grid gap-3 md:grid-cols-2">
        <USkeleton class="h-40 rounded-lg" />
        <USkeleton class="h-40 rounded-lg" />
      </div>
    </div>

    <template v-else-if="own.status.value === 'error'">
      <!-- Without a record the profile header already offers the retry. -->
      <UAlert
        v-if="own.record.value"
        color="neutral"
        variant="subtle"
        icon="i-lucide-circle-alert"
        :title="t('dash.error.title')"
        :actions="[{ label: t('dash.error.retry'), color: 'neutral', variant: 'outline', onClick: () => own.refresh(true) }]"
      />
    </template>

    <EmptyState
      v-else-if="!report"
      icon="i-tabler-bulb"
      :title="t('nerd.empty.few', { count: rows.length, min: MIN_GAMES })"
      :description="t('nerd.empty.fewHint')"
      class="py-12"
    />

    <div v-else class="space-y-4">
      <NerdCoach :report="report" />
      <div class="grid gap-4 xl:grid-cols-2">
        <NerdDuration :duration="report.duration" :overview="report.overview" :rows="rows" />
        <NerdStreaks :sequence="report.sequence" :rate="report.overview.rate" />
      </div>
      <NerdClock :hours="report.hours" :weekdays="report.weekdays" :rate="report.overview.rate" :sessions="report.sequence.sessions" />
    </div>
  </div>
</template>
