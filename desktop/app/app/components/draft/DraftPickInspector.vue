<script setup lang="ts">
import { computed, toRef } from 'vue'
import { formatPercentage } from '#shared/utils/ddragon'
import { positionLabel } from '#common/utils/positions'
import type { TierEntry } from '~/composables/useTierList'
import type { DraftCandidate, DraftSuggestionItem } from '~/types/draft'
import type { DamageNote } from '~/utils/draft-damage'
import type { WeightedScore } from '~/utils/draft-weights'
import type { RankedPick } from '~/utils/jev-recommend'
import { useSubjectMatchups } from '~/composables/useSubjectMatchups'
import { formatPoints } from '~/utils/counters'

/**
 * Right-hand inspector for the currently highlighted suggestion in Draft:
 * presents a composite team+enemy draft fit stat alongside category bars
 * (`Vs enemy team`, `With your team`, `Lane strength`, `Safety & comfort`),
 * concrete draft matchup notes, and `Wins against` / `Countered by` lists.
 */
const props = withDefaults(defineProps<{
  item: DraftSuggestionItem
  candidate?: DraftCandidate | null
  position: string
  entry: TierEntry | null
  rank: number
  weighted?: WeightedScore | null
  jev?: RankedPick | null
  note?: DamageNote | null
  comfort?: string | null
  enemies?: number[]
  eloBracket?: string | null
}>(), { candidate: null, weighted: null, jev: null, note: null, comfort: null, enemies: () => [], eloBracket: null })

const emit = defineEmits<{ preview: [championId: number] }>()

const { nameOf } = useChampionStatics()
const { t } = useT()

const inspectedId = computed(() => props.item.championId)
const posRef = toRef(props, 'position')
const bracketRef = computed(() => props.eloBracket)
const enemiesRef = computed(() => props.enemies)
const { winsAgainst, counters, pending: matchupsPending } = useSubjectMatchups(inspectedId, posRef, bracketRef, enemiesRef)

const draftScore = computed(() => {
  const raw = props.jev?.total ?? props.weighted?.total ?? null
  return raw !== null ? Math.round(raw * 100) : null
})

/** Combined measured delta from enemy matchups, ally synergy, and team composition balance. */
const netDraftDelta = computed(() => {
  const c = props.candidate
  if (!c) return null
  const matchup = (c.matchupGames > 0 ? c.matchupDelta : 0) + ((c.enemyGames ?? 0) > 0 ? (c.enemyDelta ?? 0) * 0.5 : 0)
  const team = (c.synergyGames > 0 ? c.synergyDelta : 0) + ((c.teamFitGames ?? 0) > 0 ? (c.teamFitDelta ?? 0) * 0.5 : 0)
  const total = matchup + team
  return c.matchupGames > 0 || c.synergyGames > 0 || (c.enemyGames ?? 0) > 0 || (c.teamFitGames ?? 0) > 0 ? total : null
})

const estimatedDraftWinRate = computed(() => {
  if (!props.entry) return null
  const delta = netDraftDelta.value ?? 0
  return Math.max(0.35, Math.min(0.68, props.entry.winRate + delta))
})

const factorBars = computed(() => {
  const w = props.weighted?.parts
  const j = props.jev?.parts
  const c = props.candidate
  const enemyPct = j?.enemy !== undefined ? Math.round(j.enemy * 100) : w ? Math.round(w.counter.value * 100) : null
  const teamPct = j?.team !== undefined ? Math.round(j.team * 100) : w ? Math.round(w.teamFit.value * 100) : null
  const metaPct = j?.stats !== undefined ? Math.round(j.stats * 100) : w ? Math.round(w.meta.value * 100) : null
  const safetyPct = j?.lane !== undefined ? Math.round(j.lane * 100) : w ? Math.round(w.comfort.value * 100) : null

  const enemyVal = c && (c.matchupGames > 0 || (c.enemyGames ?? 0) > 0)
    ? formatPoints(c.matchupDelta + (c.enemyDelta ?? 0) * 0.5)
    : props.entry ? formatPercentage(props.entry.winRate, 1) : '—'
  const teamVal = c && (c.synergyGames > 0 || (c.teamFitGames ?? 0) > 0)
    ? formatPoints(c.synergyDelta + (c.teamFitDelta ?? 0) * 0.5)
    : '—'
  const metaVal = props.entry ? formatPercentage(props.entry.winRate, 1) : '—'
  const safetyVal = props.weighted?.risk && props.weighted.risk.rate > 0
    ? formatPoints(-props.weighted.risk.rate)
    : props.comfort ? '✓' : '—'

  return [
    { key: 'enemy', label: t('draft.inspector.factor.enemy'), pct: enemyPct ?? 50, value: enemyVal, tone: 'bg-primary' },
    { key: 'team', label: t('draft.inspector.factor.team'), pct: teamPct ?? 50, value: teamVal, tone: 'bg-ally' },
    { key: 'meta', label: t('draft.inspector.factor.meta'), pct: metaPct ?? 50, value: metaVal, tone: 'bg-data-good' },
    { key: 'safety', label: t('draft.inspector.factor.safety'), pct: safetyPct ?? 50, value: safetyVal, tone: 'bg-accent-300' },
  ]
})

const reasonLines = computed(() => props.item.reasons.slice(0, 4).map(r => describeReason(r, nameOf, props.position)))
</script>

<template>
  <div class="surface flex min-w-0 flex-col gap-3 rounded-xl p-4">
    <div class="flex flex-wrap items-center justify-between gap-3 border-b border-default pb-3">
      <div class="flex min-w-0 items-center gap-3">
        <ChampionPortrait :champion-id="item.championId" size="md" class="size-12! rounded-xl! ring-1 ring-white/10" />
        <div class="min-w-0">
          <div class="flex items-center gap-2">
            <span class="rounded bg-primary/15 px-1.5 py-0.5 text-2xs font-bold tabular-nums text-primary">#{{ rank }}</span>
            <h3 class="truncate font-display text-lg font-bold text-highlighted">{{ nameOf(item.championId) }}</h3>
            <TierBadge v-if="entry" :caption="false" :size="20" :tier="entry.tier" />
          </div>
          <p class="mt-0.5 text-xs text-muted">
            {{ positionLabel(position, { short: true }) ?? position }}
            <template v-if="entry"> · {{ formatPercentage(entry.winRate, 1) }} WR</template>
            <template v-if="comfort"> · {{ comfort }}</template>
          </p>
        </div>
      </div>

      <div class="flex items-center gap-3">
        <div v-if="estimatedDraftWinRate !== null || draftScore !== null" class="text-right">
          <p v-if="estimatedDraftWinRate !== null" class="font-display text-xl font-bold leading-none tabular-nums" :class="winRateTone(estimatedDraftWinRate)">
            {{ formatPercentage(estimatedDraftWinRate, 1) }}
          </p>
          <p class="mt-1 text-2xs font-semibold tabular-nums text-muted">
            <template v-if="netDraftDelta !== null">{{ t('draft.inspector.deltaVsAvg', { delta: formatPoints(netDraftDelta) }) }}</template>
            <template v-if="netDraftDelta !== null && draftScore !== null"> · </template>
            <template v-if="draftScore !== null">{{ t('draft.inspector.pickScore') }} {{ draftScore }}</template>
          </p>
        </div>
        <div class="flex items-center gap-1.5">
          <UButton size="xs" color="neutral" variant="soft" icon="i-lucide-scroll-text" :label="t('draft.inspector.openBuild')" @click="emit('preview', item.championId)" />
          <DraftChampionAction :champion-id="item.championId" />
        </div>
      </div>
    </div>

    <div class="grid gap-2.5 sm:grid-cols-2">
      <div v-for="bar in factorBars" :key="bar.key" class="flex flex-col gap-1 rounded-lg bg-elevated/45 px-2.5 py-2 ring-1 ring-inset ring-white/[0.04]">
        <div class="flex items-center justify-between gap-2 text-xs">
          <span class="font-medium text-muted">{{ bar.label }}</span>
          <span class="font-bold tabular-nums text-highlighted">{{ bar.value }}</span>
        </div>
        <div class="h-1.5 overflow-hidden rounded-full bg-accented/70">
          <div class="h-full rounded-full transition-[width] duration-300" :class="bar.tone" :style="{ width: `${Math.max(8, Math.min(100, bar.pct))}%` }" />
        </div>
      </div>
    </div>

    <div v-if="reasonLines.length || note" class="flex flex-wrap items-center gap-1.5">
      <span class="stat-label mr-1">{{ t('draft.inspector.whyPick') }}:</span>
      <span
        v-for="(line, index) in reasonLines"
        :key="index"
        class="rounded-md bg-elevated/70 px-2 py-0.5 text-mini font-medium ring-1 ring-inset ring-white/[0.06]"
        :class="line.tone === 'good' ? 'text-data-good' : line.tone === 'bad' ? 'text-data-bad' : 'text-default'"
        :title="line.full"
      >{{ line.short }}</span>
      <span v-if="note" class="rounded-md bg-primary/10 px-2 py-0.5 text-mini font-semibold text-primary ring-1 ring-inset ring-primary/25" :title="note.text">
        {{ note.kind === 'magic' ? t('draft.card.addsMagic') : t('draft.card.addsPhysical') }}
      </span>
    </div>

    <DraftMatchupRelations
      :champion-id="item.championId"
      :wins-against="winsAgainst"
      :counters="counters"
      :pending="matchupsPending"
      compact
      @preview="emit('preview', $event)"
    />
  </div>
</template>
