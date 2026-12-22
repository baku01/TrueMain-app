<script setup lang="ts">
import { formatCount } from '#shared/utils/counts'
import { formatPercentage } from '#shared/utils/ddragon'
import type { DraftReason } from '~/types/draft'
import type { TierEntry } from '~/composables/useTierList'
import type { DamageNote } from '~/utils/draft-damage'
import type { RankedPick } from '~/utils/jev-recommend'
import { PICK_WEIGHTS } from '~/utils/jev-recommend'
import type { WeightedScore } from '~/utils/draft-weights'
import { WEIGHT_KEYS } from '~/utils/draft-weights'
import { formatPoints } from '~/utils/counters'
import { riskLevel } from '~/utils/draft-risk'

/**
 * One suggested pick or ban as a poster (the splash, framed on the face, the rank a large numeral, the name in capitals over the floor): the champion's loading art whole,
 * its rank as a large faint numeral, its tier, name and leading reason over
 * the art's floor;
 * the leading reason's figure in the corner, every reason on hover (#1906) —
 * or, when Jev ranked it, Jev's score in a ring with its breakdown on hover. The figures are the draft
 * endpoint's — a measured delta in win-rate points or a rate, never the
 * ranking score, which is not a number to read. On the card in focus, its lane
 * numbers from the tier list.
 *
 * The default slot covers the card (the click that previews its build); the
 * `action` slot sits over the art's corner, above it (the hover or ban control).
 * A pick that answers a one-sided team's damage mix carries a note (#1907), and
 * the player's own recent games on it are said on hover (#1906) — both said,
 * never scored. Ranked by the player's suggestion weights instead
 * (`weighted`, Blitz's "Suggestion Weights"), it carries that score in the
 * same ring, its four categories on hover, each with its weight and points,
 * and — picked before the lane opponent — the points its counter-pick risk
 * takes off, with LoLTheory's word for how much.
 */
const props = withDefaults(defineProps<{
  championId: number
  /** The facts behind the suggestion, strongest first. */
  reasons: DraftReason[]
  /** Few games behind every reason: drawn as unproven. */
  thin: boolean
  /** Our lane, for the reasons' wording. */
  position: string
  entry: TierEntry | null
  /** Its place among the suggestions, from 1. */
  rank: number
  /** Jev's score of the pick, when Jev ranked it. */
  jev?: RankedPick | null
  /** What the pick does to our team's damage mix, when it answers it. */
  note?: DamageNote | null
  /** The player's own recent games on the champion, from their client — said, never scored. */
  comfort?: string | null
  /** Its score under the player's suggestion weights, when those order the picks. */
  weighted?: WeightedScore | null
  /** Compact scannable list row layout vs vertical poster card. */
  row?: boolean
  /** The pick's win rate in this draft (`useDraftProjections`), the figure the inspector says too; else the lane rate. */
  projected?: number | null
}>(), { row: false, projected: null })

const { nameOf, portraitOf } = useChampionStatics()
const { t } = useT()

/** The row's figure: the draft projection when there is one, the lane rate otherwise. */
const rowRate = computed(() => props.projected ?? props.entry?.winRate ?? null)

const texts = computed(() => props.reasons.map(reason => describeReason(reason, nameOf, props.position)))
const lead = computed(() => texts.value[0] ?? null)

const tone = computed(() => {
  if (!lead.value) return winRateTone(props.entry?.winRate ?? null)
  if (props.thin) return 'text-dimmed'
  return { good: 'text-data-good', bad: 'text-data-bad', neutral: 'text-highlighted' }[lead.value.tone]
})

/** Every reason, one per line — the hover says what the line under the name only starts. */
const why = computed(() => {
  const note = props.note?.text ?? null
  const comfort = props.comfort ?? null
  if (!texts.value.length) {
    const lane = props.entry ? t('draft.card.laneWinRate', { rate: formatPercentage(props.entry.winRate), games: formatCount(props.entry.games) }) : null
    return [lane, note, comfort].filter(Boolean).join('\n') || undefined
  }
  return [...texts.value.map(text => text.full), props.thin ? t('draft.card.fewGamesBehind') : null, note, comfort].filter(Boolean).join('\n')
})

/** The ring's score: Jev's, else the weighted one; 0–1. */
const score = computed(() => props.jev?.total ?? props.weighted?.total ?? null)

/**
 * The score, part by part: each part's share of the weight that counted, and the points it brings. A part with
 * nothing measured behind it (no ally pairing read, no opponent yet) reads even and is drawn dimmed, its hint
 * saying so — its points are a default, not a measure.
 */
const breakdown = computed(() => {
  const parts = props.jev?.parts
  if (!parts) {
    const weighted = props.weighted?.parts
    return weighted
      ? WEIGHT_KEYS.map(key => ({
          key,
          label: t(`draft.weights.part.${key}`),
          hint: weighted[key].measured
            ? t(`draft.weights.part.${key}.hint`)
            : `${t(`draft.weights.part.${key}.hint`)} ${t(weighted[key].heuristic ? 'draft.weights.heuristic' : 'draft.weights.notMeasured')}`,
          ...weighted[key],
          // A part only a rule of thumb moved (the team's damage mix) shows its value, dimmed and said to be estimated.
          shown: weighted[key].measured || weighted[key].heuristic,
          points: weighted[key].points * 100,
        }))
      : []
  }
  const present = (['stats', 'lane', 'team', 'enemy'] as const).filter(part => parts[part] !== undefined)
  const weight = present.reduce((sum, part) => sum + PICK_WEIGHTS[part], 0)
  return present.map(part => ({ key: part, label: t(`jev.pick.part.${part}`), hint: t(`jev.pick.part.${part}.hint`), value: parts[part]!, weight: PICK_WEIGHTS[part] / weight, points: (PICK_WEIGHTS[part] / weight) * parts[part]! * 100, measured: true, shown: true }))
})

const RISK_TONE = { medium: 'text-warning bg-warning/10', high: 'text-error bg-error/10', extreme: 'text-inverted bg-error' } as const

/** The counter-pick risk under the weighted breakdown: its level, its win-rate points, the score points it takes. */
const risk = computed(() => {
  const read = props.jev ? null : props.weighted?.risk
  const level = read ? riskLevel(read.rate) : 'none'
  return read && level !== 'none' ? { level, label: t(`draft.weights.risk.${level}`), tone: RISK_TONE[level], rate: formatPoints(-read.rate), points: read.points * 100 } : null
})
</script>

<template>
  <div
    v-if="row"
    class="group relative flex items-center gap-3 rounded-lg px-2.5 py-2 transition-colors hover:bg-elevated/60"
    :title="why"
  >
    <span class="w-4 shrink-0 text-center font-display text-xs font-bold tabular-nums" :class="rank <= 3 ? 'text-primary' : 'text-dimmed'">{{ rank }}</span>
    <span class="relative size-9 shrink-0 overflow-hidden rounded-lg ring-1 ring-white/10">
      <img v-if="portraitOf(championId)" :src="portraitOf(championId)!" :alt="nameOf(championId)" class="img-skeleton size-full object-cover" :class="thin && 'opacity-70'">
    </span>

    <div class="min-w-0 flex-1">
      <div class="flex items-center gap-1.5">
        <span class="truncate font-display text-compact font-bold text-highlighted">{{ nameOf(championId) }}</span>
        <TierBadge v-if="entry" :caption="false" :size="15" :tier="entry.tier" class="shrink-0" />
      </div>
      <!-- One line, the reasons that fit whole: a second one wraps out of sight rather than cut both short. -->
      <div class="mt-0.5 flex h-4 flex-wrap items-center gap-1 overflow-hidden">
        <span
          v-for="(line, lIdx) in texts.slice(0, 2)"
          :key="lIdx"
          class="max-w-full truncate rounded bg-elevated/80 px-1.5 py-px text-3xs font-semibold leading-tight"
          :class="line.tone === 'good' ? 'text-data-good' : line.tone === 'bad' ? 'text-data-bad' : 'text-muted'"
        >{{ line.short }}</span>
        <span v-if="!texts.length && note" class="truncate rounded bg-primary/10 px-1.5 py-px text-3xs font-semibold text-primary">
          {{ note.adds === 'magic' ? t('draft.card.addsMagic') : t('draft.card.addsPhysical') }}
        </span>
      </div>
    </div>

    <div class="relative z-10 flex shrink-0 items-center gap-1.5">
      <div class="text-right leading-tight">
        <span v-if="entry && rowRate !== null" class="block font-display text-compact font-bold tabular-nums" :class="winRateTone(rowRate)" :title="projected !== null ? t('draft.inspector.projectedWin') : t('draft.card.winRate')">{{ formatPercentage(rowRate, 1) }}</span>
        <span v-if="score !== null" class="block text-3xs font-semibold tabular-nums text-dimmed" :title="t('draft.inspector.pickScore')">{{ Math.round(score * 100) }}</span>
      </div>
      <slot name="action" />
    </div>
    <slot />
  </div>

  <div
    v-else
    class="group relative h-52 overflow-hidden rounded-lg @5xl:h-64 bg-elevated ring-1 ring-white/8 transition-[box-shadow,transform] duration-300 [animation:tm-rise_420ms_var(--tm-ease)_backwards] hover:-translate-y-0.5"
    :style="{ animationDelay: `${(rank - 1) * 55}ms` }"
    :title="why"
  >
    <!--
      The face-centred tile, a fraction of a splash's weight. Not the loading art:
      a wide window makes the card wider than tall, and the strip left of that tall
      portrait cut the face for half the roster. Lazy, the grid scrolling past the fold.
    -->
    <ChampionArt :champion-id="championId" kind="tile" loading="lazy" fade="none" position="50% 35%" class="absolute inset-0 transition duration-500 group-hover:scale-[1.04]" :class="thin && 'opacity-70'" />
    <div class="absolute inset-0 bg-gradient-to-t from-ink-950 via-ink-950/75 via-45% to-transparent to-80%" />

    <!-- The score: Jev's in its ring, its breakdown on hover; else the leading reason's figure. -->
    <div class="absolute right-2 top-2 z-10">
      <UTooltip v-if="score !== null" :content="{ side: 'top' }" :delay-duration="100">
        <button
          type="button"
          class="flex items-center gap-1 rounded-md bg-ink-950/70 px-1.5 py-1 ring-1 ring-white/10 backdrop-blur outline-none focus-visible:ring-2 focus-visible:ring-primary"
          :aria-label="jev ? t('jev.pick.breakdown') : t('draft.weights.breakdown')"
        >
          <svg viewBox="0 0 20 20" class="size-4 -rotate-90"><circle cx="10" cy="10" r="8" fill="none" stroke-width="3" class="stroke-white/15" /><circle cx="10" cy="10" r="8" fill="none" stroke-width="3" stroke-linecap="round" class="stroke-primary" :stroke-dasharray="`${50.27 * score} 50.27`" /></svg>
          <span class="font-display text-xs font-bold tabular-nums text-white">{{ Math.round(score * 100) }}</span>
        </button>
        <template #content>
          <div class="flex w-64 flex-col gap-1.5 rounded-md bg-default p-2 ring-1 ring-default">
            <p class="text-xs font-semibold text-highlighted">{{ jev ? t('jev.pick.breakdown') : t('draft.weights.breakdown') }}</p>
            <div class="grid grid-cols-[minmax(0,1fr)_2.75rem_3rem] gap-x-2 gap-y-1 text-mini tabular-nums">
              <span class="text-dimmed">{{ t('jev.pick.signal') }}</span>
              <span class="text-right text-dimmed">{{ t('jev.pick.weight') }}</span>
              <span class="text-right text-dimmed">{{ t('jev.pick.points') }}</span>
              <template v-for="row in breakdown" :key="row.key">
                <span class="truncate text-muted" :class="!row.measured && 'opacity-50'" :title="row.hint">{{ row.label }} · {{ row.shown ? Math.round(row.value * 100) : '—' }}</span>
                <span class="text-right text-muted" :class="!row.measured && 'opacity-50'">{{ Math.round(row.weight * 100) }}%</span>
                <span class="text-right font-semibold text-highlighted" :class="!row.measured && 'opacity-50'">{{ Math.round(row.points) }}</span>
              </template>
              <template v-if="risk">
                <span class="col-span-2 flex min-w-0 items-center gap-1.5 text-muted" :title="t('draft.weights.risk.hint')">
                  <span class="truncate">{{ t('draft.weights.risk') }} · {{ risk.rate }}</span>
                  <span class="shrink-0 rounded px-1 text-3xs font-bold uppercase leading-4 tracking-wide" :class="risk.tone">{{ risk.label }}</span>
                </span>
                <span class="text-right font-semibold text-highlighted">−{{ Math.round(risk.points) }}</span>
              </template>
            </div>
            <p v-if="jev && jev.confidence !== null" class="text-2xs text-dimmed">{{ t('jev.card.confidence', { value: `${Math.round(jev.confidence * 100)}%` }) }}</p>
          </div>
        </template>
      </UTooltip>
      <span v-else-if="lead" class="block rounded-md bg-ink-950/70 px-1.5 py-1 font-display text-xs font-bold tabular-nums ring-1 ring-white/10 backdrop-blur" :class="tone">{{ lead.headline }}<span class="text-3xs"> {{ lead.unit }}</span></span>
      <span v-else-if="entry" class="block rounded-md bg-ink-950/70 px-1.5 py-1 font-display text-xs font-bold tabular-nums ring-1 ring-white/10 backdrop-blur" :class="tone">{{ formatPercentage(entry.winRate) }}</span>
    </div>
    <div v-if="$slots.action" class="absolute left-2 top-2 z-10">
      <slot name="action" />
    </div>

    <!-- The rank, large and faint, behind the name. -->
    <span class="pointer-events-none absolute -right-1 bottom-6 font-display text-[4.5rem] font-extrabold leading-none tracking-tighter tabular-nums" :class="rank <= 3 ? 'text-primary/[0.11]' : 'text-white/[0.07]'">{{ String(rank).padStart(2, '0') }}</span>

    <div class="absolute inset-x-0 bottom-0 flex flex-col gap-1 p-3">
      <div class="flex items-center gap-1.5">
        <TierBadge v-if="entry" :caption="false" :size="18" :tier="entry.tier" />
        <p class="min-w-0 flex-1 truncate font-display text-compact font-bold uppercase tracking-[0.06em] text-white drop-shadow-[0_1px_2px_rgb(0_0_0/0.6)]">{{ nameOf(championId) }}</p>
        <span v-if="entry && score !== null" class="shrink-0 text-mini font-semibold tabular-nums" :class="winRateTone(entry.winRate)" :title="t('draft.card.winRate')">{{ formatPercentage(entry.winRate) }}</span>
      </div>
      <p v-if="lead" class="truncate text-mini leading-tight text-white/80">{{ lead.short }}</p>
      <div v-if="(lead && thin) || note || (risk && (risk.level === 'high' || risk.level === 'extreme'))" class="flex flex-wrap gap-1">
        <UBadge v-if="lead && thin" color="neutral" variant="soft" size="sm">{{ t('draft.card.fewGames') }}</UBadge>
        <span v-if="note" class="flex items-center gap-1 whitespace-nowrap rounded bg-ink-950/75 px-1.5 py-0.5 text-2xs font-medium leading-none ring-1 ring-white/10" :class="note.adds === 'magic' ? 'text-stat-mr' : 'text-stat-ad'">
          <UIcon name="i-lucide-plus" class="size-2.5" />{{ note.adds === 'magic' ? t('draft.card.addsMagic') : t('draft.card.addsPhysical') }}
        </span>
        <span
          v-if="risk && (risk.level === 'high' || risk.level === 'extreme')"
          class="flex items-center gap-1 whitespace-nowrap rounded bg-ink-950/80 px-1.5 py-0.5 text-2xs font-semibold leading-none ring-1 ring-error/40 text-error"
          :title="t('draft.weights.risk.hint')"
        >
          <UIcon name="i-lucide-shield-alert" class="size-2.5" />{{ risk.label }}
        </span>
      </div>
      <p class="text-2xs font-semibold uppercase tracking-[0.14em] text-white/0 transition-colors duration-200 group-hover:text-primary group-focus-within:text-primary">{{ t('draft.card.cta') }}</p>
    </div>
    <slot />
  </div>
</template>
