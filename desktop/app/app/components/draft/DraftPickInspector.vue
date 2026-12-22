<script setup lang="ts">
import { computed, toRef } from 'vue'
import { formatPercentage } from '#shared/utils/ddragon'
import { positionLabel } from '#common/utils/positions'
import type { TierEntry } from '~/composables/useTierList'
import type { DraftCandidate, DraftSuggestionItem } from '~/types/draft'
import type { DamageNote } from '~/utils/draft-damage'
import type { DraftProjection } from '~/utils/draft-model'
import type { WeightedScore } from '~/utils/draft-weights'
import type { RankedPick } from '~/utils/jev-recommend'
import { useSubjectMatchups } from '~/composables/useSubjectMatchups'
import { formatPoints } from '~/utils/counters'
import { riskLevel } from '~/utils/draft-risk'

/**
 * Right-hand inspector for the highlighted suggestion in Draft: its win rate
 * in this draft (`useDraftProjections`, the figure the list shows too), then
 * what moves it — lane strength, the enemy team, our team, the player's
 * comfort — each a tile with its measure, and the counter-pick risk apart,
 * since it is a cost, not a strength.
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
  projection?: DraftProjection | null
  enemies?: number[]
  eloBracket?: string | null
}>(), { candidate: null, weighted: null, jev: null, note: null, comfort: null, projection: null, enemies: () => [], eloBracket: null })

const emit = defineEmits<{ preview: [championId: number] }>()

const { nameOf } = useChampionStatics()
const { t } = useT()

const inspectedId = computed(() => props.item.championId)
const bracketRef = computed(() => props.eloBracket)
const enemiesRef = computed(() => props.enemies)
const { winsAgainst, counters, pending: matchupsPending } = useSubjectMatchups(inspectedId, toRef(props, 'position'), bracketRef, enemiesRef)

const draftScore = computed(() => {
  const raw = props.jev?.total ?? props.weighted?.total ?? null
  return raw !== null ? Math.round(raw * 100) : null
})

/** The projection, only when there is a lane rate under it — without one it is the neutral prior, not a measure. */
const projected = computed(() => (props.entry ? props.projection : null))
const delta = computed(() => {
  const net = projected.value?.netDraftDelta ?? 0
  return Math.abs(net) >= 0.0005 ? net : null
})

const pct = (value: number | undefined) => (value !== undefined ? Math.round(value * 100) : null)

interface Tile { key: string, label: string, value: string, pct: number | null, tone: string, measured: boolean }

const tiles = computed<Tile[]>(() => {
  const w = props.weighted?.parts
  const j = props.jev?.parts
  const p = projected.value
  const c = props.candidate
  const hasEnemy = !!(c && (c.matchupGames > 0 || (c.enemyGames ?? 0) > 0))
  const hasTeam = !!(c && (c.synergyGames > 0 || (c.teamFitGames ?? 0) > 0))
  // The player's comfort is only ever the weights' measure: Jev's `lane` part is the lane matchup, not comfort.
  const comfortPct = w?.comfort.measured ? pct(w.comfort.value) : null
  return [
    { key: 'meta', label: t('draft.inspector.factor.meta'), value: p ? formatPercentage(p.baseWinRate, 1) : '—', pct: pct(w?.meta.value ?? j?.stats), tone: 'bg-data-good', measured: !!p },
    { key: 'enemy', label: t('draft.inspector.factor.enemy'), value: hasEnemy && p ? formatPoints(p.enemyNetDelta) : '—', pct: pct(j?.enemy ?? w?.counter.value), tone: 'bg-primary', measured: hasEnemy },
    { key: 'team', label: t('draft.inspector.factor.team'), value: hasTeam && p ? formatPoints(p.teamNetDelta) : '—', pct: pct(j?.team ?? w?.teamFit.value), tone: 'bg-ally', measured: hasTeam },
    { key: 'comfort', label: t('draft.inspector.factor.comfort'), value: comfortPct !== null ? `${comfortPct}/100` : props.comfort ? '✓' : '—', pct: comfortPct, tone: 'bg-accent-300', measured: comfortPct !== null || !!props.comfort },
  ]
})

const RISK_TONE = { medium: 'text-warning bg-warning/10 ring-warning/25', high: 'text-error bg-error/10 ring-error/30', extreme: 'text-inverted bg-error ring-error' } as const

/** The counter-pick risk: what the lane opponent, picking after us, may take off. */
const risk = computed(() => {
  const rate = props.weighted?.risk.rate ?? 0
  const level = riskLevel(rate)
  return level === 'none' ? null : { label: t(`draft.weights.risk.${level}`), tone: RISK_TONE[level], value: formatPoints(-(projected.value?.riskDelta ?? rate)) }
})

const reasonLines = computed(() => props.item.reasons.slice(0, 4).map(r => describeReason(r, nameOf, props.position)))
</script>

<template>
  <!-- Its blocks keep their height and the column scrolls: squeezed, the first one cut its own buttons. -->
  <div class="@container flex min-w-0 flex-col gap-3 *:shrink-0 md:border-l md:border-default md:pl-4">
    <!-- Hero: the pick, its art, and its win rate in this draft. -->
    <div class="relative overflow-hidden rounded-xl bg-elevated/40 ring-1 ring-white/[0.06]">
      <ChampionArt :champion-id="item.championId" kind="splash" fade="x" position="70% 22%" class="absolute inset-y-0 right-0 w-3/4 opacity-60" />
      <div class="absolute inset-0 bg-gradient-to-r from-default via-default/85 via-45% to-transparent" />

      <div class="relative flex flex-wrap items-end justify-between gap-3 p-3.5">
        <div class="flex min-w-0 items-center gap-3">
          <ChampionPortrait :champion-id="item.championId" size="md" class="size-12! rounded-xl! ring-1 ring-white/15" />
          <div class="min-w-0">
            <div class="flex items-center gap-1.5">
              <span class="rounded-md bg-primary/15 px-1.5 py-0.5 text-3xs font-bold tabular-nums text-primary">#{{ rank }}</span>
              <TierBadge v-if="entry" :caption="false" :size="18" :tier="entry.tier" />
            </div>
            <h3 class="mt-0.5 truncate font-display text-xl font-bold leading-tight text-highlighted">{{ nameOf(item.championId) }}</h3>
            <p class="truncate text-mini text-muted">
              {{ positionLabel(position, { short: true }) ?? position }}
              <template v-if="comfort"> · {{ comfort }}</template>
            </p>
          </div>
        </div>

        <div v-if="projected" class="text-right">
          <p class="text-3xs font-semibold text-muted">{{ t('draft.inspector.projectedWin') }}</p>
          <p class="font-display text-3xl font-bold leading-none tabular-nums" :class="winRateTone(projected.projectedWinRate)">
            {{ formatPercentage(projected.projectedWinRate, 1) }}
          </p>
          <p class="mt-1 whitespace-nowrap text-3xs font-semibold tabular-nums text-muted">
            {{ t('draft.inspector.baseLane', { rate: formatPercentage(projected.baseWinRate, 1) }) }}
            <template v-if="delta !== null"> · <span :class="delta > 0 ? 'text-data-good' : 'text-data-bad'">{{ formatPoints(delta) }}</span></template>
          </p>
        </div>
      </div>

      <div class="relative flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] bg-default/40 px-3.5 py-2">
        <p v-if="draftScore !== null" class="text-mini text-muted">
          {{ t('draft.inspector.pickScore') }} <span class="font-display font-bold tabular-nums text-highlighted">{{ draftScore }}</span><span class="text-dimmed">/100</span>
        </p>
        <span v-else />
        <div class="flex items-center gap-1.5">
          <UButton size="xs" color="neutral" variant="soft" icon="i-lucide-scroll-text" :label="t('draft.inspector.openBuild')" @click="emit('preview', item.championId)" />
          <DraftChampionAction :champion-id="item.championId" />
        </div>
      </div>
    </div>

    <!-- What moves the figure. -->
    <div class="grid grid-cols-2 gap-2 @xl:grid-cols-4">
      <div v-for="tile in tiles" :key="tile.key" class="flex flex-col gap-1.5 rounded-lg bg-elevated/35 px-3 py-2" :class="!tile.measured && 'opacity-60'">
        <span class="truncate text-3xs font-medium text-muted">{{ tile.label }}</span>
        <span class="font-display text-base font-bold leading-none tabular-nums text-highlighted">{{ tile.value }}</span>
        <div class="h-1 overflow-hidden rounded-full bg-accented/60">
          <div v-if="tile.pct !== null" class="h-full rounded-full transition-[width] duration-300" :class="tile.tone" :style="{ width: `${Math.max(6, Math.min(100, tile.pct))}%` }" />
        </div>
      </div>
    </div>

    <div v-if="risk || reasonLines.length || note" class="flex flex-wrap items-center gap-1.5">
      <span v-if="risk" class="flex items-center gap-1 rounded-md px-1.5 py-0.5 text-3xs font-semibold ring-1 ring-inset" :class="risk.tone" :title="t('draft.weights.risk.hint')">
        <UIcon name="i-lucide-shield-alert" class="size-3" />{{ t('draft.weights.risk') }} · {{ risk.label }} · {{ risk.value }}
      </span>
      <span
        v-for="(line, index) in reasonLines"
        :key="index"
        class="rounded-md bg-elevated/60 px-1.5 py-0.5 text-3xs font-medium"
        :class="line.tone === 'good' ? 'text-data-good' : line.tone === 'bad' ? 'text-data-bad' : 'text-default'"
        :title="line.full"
      >{{ line.short }}</span>
      <span v-if="note" class="rounded-md bg-primary/10 px-1.5 py-0.5 text-3xs font-semibold text-primary" :title="note.text">
        {{ note.adds === 'magic' ? t('draft.card.addsMagic') : t('draft.card.addsPhysical') }}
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
