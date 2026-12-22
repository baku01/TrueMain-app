<script setup lang="ts">
import { toRef } from 'vue'
import type { DraftCandidate, DraftSuggestionItem } from '~/types/draft'
import type { RankedPick } from '~/utils/jev-recommend'
import type { WeightedScore } from '~/utils/draft-weights'
import { comfortOf, comfortText } from '~/utils/draft-comfort'
import { damageNote } from '~/utils/draft-damage'

/**
 * "Your pick" or "Your ban": what the draft endpoints ranked for our lane,
 * best first, as a grid of posters, all of them — each with the reason that carries it (#1906), or
 * Jev's score when Jev ranked them. A click on one opens its build against this draft. The app never
 * picks or bans on its own: each card carries a separate "Hover" (or, on our
 * ban, "Ban") control the player clicks (#1909), and the search reaches every
 * other champion the same way — the lock itself is the strip's button, away
 * from the cards.
 *
 * Picks: "My pool" ranks the player's own champions (their most-mastered on
 * the lane); off, every champion played on the lane. Bans: the threats to the
 * pick the player declared, else to their pool; never a champion an ally
 * hovers or locks. The bans keep the endpoint's order; the picks are
 * re-ranked by the balanced score (`useSuggestionWeights`), or by Jev once asked.
 */
const props = withDefaults(defineProps<{
  mode: 'pick' | 'ban'
  suggestions: DraftSuggestionItem[]
  /** Bans only: what they protect (`pick`, `pool`, `none`) and who. */
  target?: { kind: string, championIds: number[] } | null
  /** The client has told us the player's champions: "My pool" can be on. */
  hasPool: boolean
  pending: boolean
  position: string
  error: string | null
  /** Our locked allies, ourselves excluded — what a pick's damage note is read against (#1907). */
  allies: { championId: number, position: string | null }[]
  /** Enemy champion IDs in draft, highlighted in the pick inspector's matchup lists. */
  enemies?: number[]
  /** Server/source candidate breakdown matching `suggestions`, for the team+enemy draft score inspector. */
  candidates?: DraftCandidate[]
  laneOpponentConfidence?: number
  eloBracket?: string | null
  /** Jev's score of each pick, when Jev ranked them: the cards show it in place of the source's figure. */
  jevScores?: Map<number, RankedPick> | null
  /** Each pick's score under the player's suggestion weights, while those order the picks (not Jev). */
  weighted?: Map<number, WeightedScore> | null
  /** Under the title: where the order comes from. */
  subtitle?: string | null
}>(), { target: null, enemies: () => [], candidates: () => [], laneOpponentConfidence: 1, eloBracket: null, jevScores: null, weighted: null, subtitle: null })

const myPool = defineModel<boolean>('myPool', { default: true })
const emit = defineEmits<{ preview: [championId: number] }>()

const { nameOf, champions } = useChampionStatics()
const { t } = useT()
const { writable, taken, allyHovering, pickable, bannable } = useChampSelectActions()
const { entryOf, status: tierListStatus } = useTierList()
const { profileOf } = useDamageProfiles()
const { games } = usePlayerRecord()

/** What each pick does to our damage mix, when it answers a one-sided team (#1907). Never part of the order, never on a ban. */
const notes = computed(() => {
  if (props.mode !== 'pick') return new Map()
  const allies = props.allies.map(ally => profileOf(ally.championId, ally.position))
  return new Map(props.suggestions.map(item => [
    item.championId,
    damageNote(allies, profileOf(item.championId, props.position)),
  ]))
})

/** The player's own recent games on each pick, from their client (#1906): said on hover, never part of the order. */
const comforts = computed(() => {
  if (props.mode !== 'pick') return new Map<number, string>()
  return new Map(props.suggestions.flatMap((item) => {
    const comfort = comfortOf(games.value, item.championId)
    return comfort ? [[item.championId, comfortText(nameOf(item.championId), comfort)] as const] : []
  }))
})

const search = ref('')

/**
 * The suggestions still possible now: an answer is for the draft it was asked
 * for, and one still on screen while the next is pending (or after it failed)
 * must not offer a champion banned, locked, hovered by an ally, or one the
 * client does not let the player pick, since.
 */
const available = computed(() => {
  const listed = props.mode === 'ban' ? bannable.value : pickable.value
  return props.suggestions.filter(item => !taken.value.has(item.championId) && !allyHovering(item.championId) && (!listed || listed.has(item.championId)))
})

const shown = computed(() => {
  const query = search.value.trim().toLowerCase()
  return query ? available.value.filter(item => nameOf(item.championId).toLowerCase().includes(query)) : available.value
})

/** The last request failed: what is drawn is the previous answer, and says so. */
const stale = computed(() => props.error !== null && available.value.length > 0)

/** What the bans protect, in a few words. */
const targetLabel = computed(() => {
  const target = props.target
  if (props.mode !== 'ban' || !target) return null
  if (target.kind === 'pick' && target.championIds[0]) return t('draft.sugg.protectingPick', { name: nameOf(target.championIds[0]) })
  if (target.kind === 'pool') return t('draft.sugg.threatsPool')
  return t('draft.sugg.mostBanned')
})

/**
 * Champions the search names that the podium does not rank — so any champion
 * can be hovered or banned from here, not only the lane's candidates.
 */
const others = computed(() => {
  const query = search.value.trim().toLowerCase()
  if (!query || !writable.value) return []
  const ranked = new Set(props.suggestions.map(item => item.championId))
  return [...champions.value.values()]
    .filter(champion => !ranked.has(champion.id) && champion.name.toLowerCase().includes(query))
    .sort((a, b) => a.name.localeCompare(b.name))
    .slice(0, 12)
})

/**
 * Why the podium is empty. The pool is filtered through the tier list, so
 * without it nothing is ranked — that is a load to wait for, not a search
 * that missed (#1783).
 */
const empty = computed(() => {
  if (props.error) return { icon: 'i-lucide-wifi-off', text: props.mode === 'ban' ? t('draft.sugg.rankBansFailed') : t('draft.sugg.rankPicksFailed'), action: null as (() => void) | null, actionLabel: null as string | null }
  if (tierListStatus.value === 'error') return { icon: 'i-lucide-wifi-off', text: t('draft.sugg.tierListFailed'), action: null, actionLabel: null }
  if (tierListStatus.value !== 'ready') return { icon: 'i-lucide-loader-circle', text: t('draft.sugg.tierListLoading'), action: null, actionLabel: null }
  if (props.pending) return { icon: 'i-lucide-loader-circle', text: props.mode === 'ban' ? t('draft.sugg.rankingBans') : t('draft.sugg.rankingPicks'), action: null, actionLabel: null }
  if (props.mode === 'ban') return { icon: 'i-lucide-search-x', text: t('draft.sugg.noBan'), action: search.value.trim() ? () => (search.value = '') : null, actionLabel: search.value.trim() ? t('draft.sugg.clearSearch') : null }
  if (search.value.trim()) return { icon: 'i-lucide-search-x', text: t('draft.sugg.noMatch'), action: () => (search.value = ''), actionLabel: t('draft.sugg.clearSearch') }
  if (myPool.value && props.hasPool) return { icon: 'i-lucide-search-x', text: t('draft.sugg.noPoolOnLane'), action: () => (myPool.value = false), actionLabel: t('draft.sugg.showAllLane') }
  return { icon: 'i-lucide-search-x', text: t('draft.sugg.noneOnLane'), action: null, actionLabel: null }
})

/** Every suggestion, always open: the card scrolls when they outgrow it. */
const cards = computed(() => shown.value)
const inspectedId = ref<number | null>(null)
const candidateMap = computed(() => new Map((props.candidates ?? []).map(c => [c.championId, c])))
/** Each pick's win rate in this draft: one figure for the list and the inspector. */
const projections = useDraftProjections(cards, toRef(props, 'position'), {
  entryOf,
  candidates: toRef(props, 'candidates'),
  weighted: toRef(props, 'weighted'),
  laneOpponentConfidence: toRef(props, 'laneOpponentConfidence'),
})
const inspected = computed(() => {
  const index = inspectedId.value !== null ? cards.value.findIndex(item => item.championId === inspectedId.value) : -1
  const at = index >= 0 ? index : 0
  const item = cards.value[at] ?? null
  return item ? { item, rank: at + 1 } : null
})
</script>

<template>
  <section class="@container flex h-full min-h-0 min-w-0 flex-col gap-2.5">
    <header class="flex shrink-0 flex-col gap-1">
      <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div class="flex items-center gap-2">
          <h2 class="font-display text-lg font-bold tracking-tight text-highlighted">{{ mode === 'ban' ? t('draft.sugg.yourBan') : t('draft.sugg.yourPick') }}</h2>
          <span v-if="shown.length" class="rounded-full bg-accented/70 px-1.5 py-0.5 text-2xs font-semibold tabular-nums text-muted">{{ shown.length }}</span>
        </div>
        <div class="flex flex-wrap items-center gap-2.5">
          <slot name="tools" />
          <UIcon v-if="pending" name="i-lucide-loader-circle" class="size-4 animate-spin text-dimmed" />
          <UTooltip v-if="mode === 'pick'" :text="hasPool ? t('draft.sugg.poolTen') : t('draft.sugg.poolNeedsClient')">
            <USwitch :model-value="myPool && hasPool" :label="t('draft.sugg.myPool')" size="sm" :disabled="!hasPool" :ui="{ label: 'stat-label' }" @update:model-value="myPool = $event" />
          </UTooltip>
          <div class="relative">
            <UInput v-model="search" icon="i-lucide-search" :placeholder="t('draft.sugg.search')" size="sm" class="w-44" @keydown.escape="search = ''" />
            <button
              v-if="search"
              type="button"
              class="absolute right-1.5 top-1/2 flex size-5 -translate-y-1/2 items-center justify-center rounded text-dimmed transition-colors hover:bg-accented hover:text-highlighted"
              :aria-label="t('draft.sugg.clearSearch')"
              @click="search = ''"
            >
              <UIcon name="i-lucide-x" class="size-3" />
            </button>
          </div>
        </div>
      </div>
      <p v-if="targetLabel || subtitle" class="text-xs text-muted">
        <UTooltip v-if="targetLabel" :text="t('draft.sugg.neverAlly')"><span>{{ targetLabel }}</span></UTooltip>
        <template v-else>{{ subtitle }}</template>
      </p>
    </header>

    <p v-if="stale" class="flex items-center gap-1.5 text-xs text-muted" role="status">
      <UIcon name="i-lucide-history" class="size-3.5 shrink-0 text-dimmed" />{{ t('draft.sugg.stale') }}
    </p>

    <template v-if="shown.length || others.length">
      <div class="grid min-h-0 flex-1 items-stretch gap-3" :class="mode === 'pick' && cards.length ? 'md:grid-cols-[minmax(16.5rem,18.5rem)_minmax(0,1fr)] xl:grid-cols-[21rem_minmax(0,1fr)]' : ''">
        <!-- The card in focus is ringed by CSS (the style below), never by a hovered id held here: one would re-render every card on each hover. -->
        <ol
          v-if="cards.length"
          class="suggestion-grid"
          :class="mode === 'pick' ? 'flex min-h-0 flex-col gap-0.5 overflow-y-auto pr-1' : 'grid grid-cols-2 content-start gap-2.5 overflow-y-auto @lg:grid-cols-3 @3xl:grid-cols-5'"
        >
          <li
            v-for="(item, index) in cards"
            :key="item.championId"
            class="relative"
            @mouseenter="inspectedId = item.championId"
            @focusin="inspectedId = item.championId"
          >
            <DraftSuggestionCard
              class="suggestion-card"
              :row="mode === 'pick'"
              :champion-id="item.championId"
              :reasons="item.reasons"
              :thin="item.thin"
              :position="position"
              :entry="entryOf(item.championId, position)"
              :rank="index + 1"
              :jev="jevScores?.get(item.championId) ?? null"
              :weighted="weighted?.get(item.championId) ?? null"
              :note="notes.get(item.championId) ?? null"
              :comfort="comforts.get(item.championId) ?? null"
              :projected="mode === 'pick' && entryOf(item.championId, position) ? projections.get(item.championId)?.projectedWinRate ?? null : null"
            >
              <!-- The card's click opens the build; the write is the control over its corner, a separate target. -->
              <button
                type="button"
                class="absolute inset-0 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-primary"
                :aria-label="t('draft.sugg.buildFor', { name: nameOf(item.championId) })"
                @click="emit('preview', item.championId)"
              />
              <template #action>
                <DraftChampionAction :champion-id="item.championId" compact />
              </template>
            </DraftSuggestionCard>
          </li>
        </ol>

        <DraftPickInspector
          v-if="mode === 'pick' && inspected"
          :item="inspected.item"
          :candidate="candidateMap.get(inspected.item.championId) ?? null"
          :position="position"
          :entry="entryOf(inspected.item.championId, position)"
          :rank="inspected.rank"
          :weighted="weighted?.get(inspected.item.championId) ?? null"
          :jev="jevScores?.get(inspected.item.championId) ?? null"
          :note="notes.get(inspected.item.championId) ?? null"
          :comfort="comforts.get(inspected.item.championId) ?? null"
          :projection="projections.get(inspected.item.championId) ?? null"
          :enemies="enemies"
          :elo-bracket="eloBracket"
          class="min-h-0 overflow-y-auto"
          @preview="emit('preview', $event)"
        />
      </div>

      <div v-if="others.length" class="flex flex-col gap-1.5">
        <span class="stat-label">{{ t('draft.sugg.notRanked') }}</span>
        <div class="grid grid-cols-2 gap-1.5 @2xl:grid-cols-3">
          <div v-for="champion in others" :key="champion.id" class="flex items-center gap-2 rounded-lg bg-elevated p-1.5 ring-1 ring-default">
            <ChampionPortrait :champion-id="champion.id" size="sm" class="size-8! rounded-md!" />
            <span class="min-w-0 flex-1 truncate text-xs font-semibold text-highlighted">{{ champion.name }}</span>
            <DraftChampionAction :champion-id="champion.id" />
          </div>
        </div>
      </div>
    </template>

    <div v-else class="flex min-h-48 flex-col items-center justify-center gap-2.5 text-center">
      <UIcon :name="empty.icon" class="size-6 text-dimmed" :class="empty.icon === 'i-lucide-loader-circle' && 'animate-spin'" />
      <p class="text-sm text-muted">{{ empty.text }}</p>
      <UButton v-if="empty.action && empty.actionLabel" size="xs" color="neutral" variant="soft" :label="empty.actionLabel" @click="empty.action()" />
    </div>
  </section>
</template>

<style scoped>
/*
 * The card in focus, ringed: the one under the pointer or holding the keyboard's focus, else —
 * the pointer and the focus elsewhere — the best. Higher than the card's own `ring-1`, so it
 * takes its box shadow, the card's transition easing the move.
 */
.suggestion-grid > li:is(:hover, :focus-within) > .suggestion-card,
.suggestion-grid:not(:hover, :focus-within) > li:first-child > .suggestion-card {
  box-shadow: 0 0 0 1.5px var(--ui-primary);
}
</style>
