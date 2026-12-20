<script setup lang="ts">
import { computed, ref, toRef } from 'vue'
import { formatPercentage } from '#shared/utils/ddragon'
import { positionLabel } from '#common/utils/positions'
import type { TierEntry } from '~/composables/useTierList'
import type { DraftCandidate, DraftSuggestionItem } from '~/types/draft'
import type { DamageNote } from '~/utils/draft-damage'
import type { WeightedScore } from '~/utils/draft-weights'
import type { RankedPick } from '~/utils/jev-recommend'
import { useSubjectMatchups } from '~/composables/useSubjectMatchups'
import type { RadarAxis } from '~/components/draft/DraftPickRadar.vue'
import { shiftOf } from '~/utils/draft-experience'
import { projectDraftPick } from '~/utils/draft-model'
import { formatPoints } from '~/utils/counters'

/**
 * Right-hand inspector for the currently highlighted suggestion in Draft:
 * combines Fixed-Experience lane strength with Empirical-Bayes shrunk
 * enemy/ally draft effects and blind counter-risk in log-odds space (`draft-model.ts`).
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
  laneOpponentConfidence?: number
  eloBracket?: string | null
}>(), { candidate: null, weighted: null, jev: null, note: null, comfort: null, enemies: () => [], laneOpponentConfidence: 1, eloBracket: null })

const emit = defineEmits<{ preview: [championId: number] }>()

const { nameOf } = useChampionStatics()
const { t } = useT()
const shifts = typeof useExperienceShifts === 'function' ? useExperienceShifts() : ref<Record<string, number>>({})

const inspectedId = computed(() => props.item.championId)
const posRef = toRef(props, 'position')
const bracketRef = computed(() => props.eloBracket)
const enemiesRef = computed(() => props.enemies)
const { winsAgainst, counters, pending: matchupsPending } = useSubjectMatchups(inspectedId, posRef, bracketRef, enemiesRef)

const draftScore = computed(() => {
  const raw = props.jev?.total ?? props.weighted?.total ?? null
  return raw !== null ? Math.round(raw * 100) : null
})

const projection = computed(() => {
  const c = props.candidate
  const expShift = shiftOf(shifts.value, props.item.championId, props.position)
  const riskRate = props.weighted?.risk.rate ?? 0
  return projectDraftPick({
    winRate: props.entry?.winRate ?? null,
    games: props.entry?.games ?? null,
    experienceShift: expShift,
    laneOpponentConfidence: props.laneOpponentConfidence,
    matchupDelta: c?.matchupDelta ?? 0,
    matchupGames: c?.matchupGames ?? 0,
    enemyDelta: c?.enemyDelta ?? 0,
    enemyGames: c?.enemyGames ?? 0,
    synergyDelta: c?.synergyDelta ?? 0,
    synergyGames: c?.synergyGames ?? 0,
    teamFitDelta: c?.teamFitDelta ?? 0,
    teamFitGames: c?.teamFitGames ?? 0,
    counterRisk: riskRate,
  })
})

const factorBars = computed(() => {
  const w = props.weighted?.parts
  const j = props.jev?.parts
  const p = projection.value
  const c = props.candidate

  const enemyPct = j?.enemy !== undefined ? Math.round(j.enemy * 100) : w ? Math.round(w.counter.value * 100) : null
  const teamPct = j?.team !== undefined ? Math.round(j.team * 100) : w ? Math.round(w.teamFit.value * 100) : null
  const metaPct = j?.stats !== undefined ? Math.round(j.stats * 100) : w ? Math.round(w.meta.value * 100) : null
  const safetyPct = j?.lane !== undefined ? Math.round(j.lane * 100) : w ? Math.round(w.comfort.value * 100) : null

  const hasEnemyData = !!(c && (c.matchupGames > 0 || (c.enemyGames ?? 0) > 0))
  const hasTeamData = !!(c && (c.synergyGames > 0 || (c.teamFitGames ?? 0) > 0))

  const enemyVal = hasEnemyData ? formatPoints(p.enemyNetDelta) : '—'
  const teamVal = hasTeamData ? formatPoints(p.teamNetDelta) : '—'
  const metaVal = props.entry ? formatPercentage(p.baseWinRate, 1) : '—'
  const safetyVal = p.riskDelta > 0.001
    ? formatPoints(-p.riskDelta)
    : props.comfort
      ? '✓'
      : w?.comfort.measured ? `${Math.round(w.comfort.value * 100)}/100` : '—'

  return [
    { key: 'enemy', label: t('draft.inspector.factor.enemy'), pct: enemyPct ?? 50, value: enemyVal, tone: 'bg-primary' },
    { key: 'team', label: t('draft.inspector.factor.team'), pct: teamPct ?? 50, value: teamVal, tone: 'bg-ally' },
    { key: 'meta', label: t('draft.inspector.factor.meta'), pct: metaPct ?? 50, value: metaVal, tone: 'bg-data-good' },
    { key: 'safety', label: t('draft.inspector.factor.safety'), pct: safetyPct ?? 50, value: safetyVal, tone: 'bg-accent-300' },
  ]
})

const radarAxes = computed<RadarAxis[]>(() => {
  const [enemy, team, meta, safety] = factorBars.value
  const w = props.weighted?.parts
  const j = props.jev?.parts
  const c = props.candidate
  const synergyVal = c && c.synergyGames > 0 ? formatPoints(c.synergyDelta) : '—'
  const synergyPct = j?.team !== undefined ? Math.round(j.team * 100) : w ? Math.round(w.teamFit.value * 100) : 50
  return [
    { key: 'enemy', label: 'Counter', value: enemy!.pct, display: enemy!.value },
    { key: 'lane', label: 'Lane', value: meta!.pct, display: meta!.value },
    { key: 'synergy', label: 'Synergy', value: synergyPct, display: synergyVal },
    { key: 'team', label: 'Team Fit', value: team!.pct, display: team!.value },
    { key: 'safety', label: 'Safety', value: safety!.pct, display: safety!.value },
  ]
})

const reasonLines = computed(() => props.item.reasons.slice(0, 4).map(r => describeReason(r, nameOf, props.position)))
</script>

<template>
  <div class="@container flex min-w-0 flex-col gap-2 lg:border-l lg:border-default lg:pl-4">
    <div class="flex flex-wrap items-center justify-between gap-2 border-b border-default pb-1.5">
      <div class="flex min-w-0 items-center gap-2.5">
        <ChampionPortrait :champion-id="item.championId" size="md" class="size-10! rounded-xl! ring-1 ring-white/10" />
        <div class="min-w-0">
          <div class="flex items-center gap-1.5">
            <span class="rounded bg-primary/15 px-1.5 py-0.5 text-3xs font-bold tabular-nums text-primary">#{{ rank }}</span>
            <h3 class="truncate font-display text-base font-bold text-highlighted">{{ nameOf(item.championId) }}</h3>
            <TierBadge v-if="entry" :caption="false" :size="18" :tier="entry.tier" />
          </div>
          <p class="mt-0.5 truncate text-mini text-muted">
            {{ positionLabel(position, { short: true }) ?? position }}
            <template v-if="entry"> · {{ formatPercentage(projection.baseWinRate, 1) }} WR</template>
            <template v-if="comfort"> · {{ comfort }}</template>
          </p>
        </div>
      </div>

      <div class="flex items-center gap-2.5">
        <div v-if="entry || draftScore !== null" class="text-right">
          <p v-if="entry" class="font-display text-lg font-bold leading-none tabular-nums" :class="winRateTone(projection.projectedWinRate)">
            {{ formatPercentage(projection.projectedWinRate, 1) }}
          </p>
          <p class="mt-0.5 whitespace-nowrap text-3xs font-semibold tabular-nums text-muted">
            <template v-if="entry && Math.abs(projection.netDraftDelta) >= 0.0005">{{ t('draft.inspector.deltaVsAvg', { delta: formatPoints(projection.netDraftDelta) }) }}</template>
            <template v-if="entry && Math.abs(projection.netDraftDelta) >= 0.0005 && draftScore !== null"> · </template>
            <template v-if="draftScore !== null">{{ t('draft.inspector.pickScore') }} {{ draftScore }}</template>
          </p>
        </div>
        <div class="flex items-center gap-1.5">
          <UButton size="xs" color="neutral" variant="soft" icon="i-lucide-scroll-text" :label="t('draft.inspector.openBuild')" @click="emit('preview', item.championId)" />
          <DraftChampionAction :champion-id="item.championId" />
        </div>
      </div>
    </div>

    <div class="grid items-center gap-2.5 @xl:grid-cols-[15rem_minmax(0,1fr)]">
      <div class="flex items-center justify-center rounded-lg bg-elevated/25 py-0.5">
        <DraftPickRadar :axes="radarAxes" />
      </div>

      <div class="flex min-w-0 flex-col gap-1.5">
        <div class="grid grid-cols-1 gap-1.5 @sm:grid-cols-2">
          <div v-for="bar in factorBars" :key="bar.key" class="flex flex-col gap-0.5 rounded-md bg-elevated/35 px-2.5 py-1">
            <div class="flex items-center justify-between gap-2 text-mini">
              <span class="whitespace-nowrap font-medium text-muted">{{ bar.label }}</span>
              <span class="shrink-0 font-bold tabular-nums text-highlighted">{{ bar.value }}</span>
            </div>
            <div class="h-1 overflow-hidden rounded-full bg-accented/70">
              <div class="h-full rounded-full transition-[width] duration-300" :class="bar.tone" :style="{ width: `${Math.max(8, Math.min(100, bar.pct))}%` }" />
            </div>
          </div>
        </div>

        <div v-if="reasonLines.length || note" class="flex flex-wrap items-center gap-1">
          <span class="stat-label mr-1 text-3xs!">{{ t('draft.inspector.whyPick') }}:</span>
          <span
            v-for="(line, index) in reasonLines"
            :key="index"
            class="rounded bg-elevated/60 px-1.5 py-0.5 text-3xs font-medium ring-1 ring-inset ring-white/[0.05]"
            :class="line.tone === 'good' ? 'text-data-good' : line.tone === 'bad' ? 'text-data-bad' : 'text-default'"
            :title="line.full"
          >{{ line.short }}</span>
          <span v-if="note" class="rounded bg-primary/10 px-1.5 py-0.5 text-3xs font-semibold text-primary ring-1 ring-inset ring-primary/25" :title="note.text">
            {{ note.adds === 'magic' ? t('draft.card.addsMagic') : t('draft.card.addsPhysical') }}
          </span>
        </div>
      </div>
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
