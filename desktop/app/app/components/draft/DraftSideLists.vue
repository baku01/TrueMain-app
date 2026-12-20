<script setup lang="ts">
import type { EnemyReading } from '~/composables/useJevEnemies'
import type { EnemyCounter } from '~/utils/draft-counters'
import { formatCount } from '#shared/utils/counts'
import { formatPercentage, getPositionIconUrl } from '#shared/utils/ddragon'
import { positionLabel } from '#common/utils/positions'

/**
 * The suggestions' side lists, as Blitz keeps them beside its suggestion
 * grid: folding groups of compact rows — the player's favourite champions
 * still to be had (Blitz's "Your Favorite Picks"), who beats our lane
 * opponent, the lane's tier list, and, once Jev has read them, the enemies'
 * kits. A row's
 * click opens that champion's build; its control hovers (or bans) it in the
 * client. Each group scrolls on its own rather than stretch the screen.
 */
const props = withDefaults(defineProps<{
  position: string
  opponentId: number | null
  /** Who beats our lane opponent on our lane, best first. */
  opponentCounters: EnemyCounter[]
  /** The enemies as Jev read them; null until Jev is asked. */
  jevReadings: EnemyReading[] | null
  /** Which groups this column shows. */
  groups: ('favorites' | 'counters' | 'tiers' | 'jev')[]
  /** Whether side drawers start expanded; collapsed in Draft keeps the 5v5 view uncluttered. */
  defaultOpen?: boolean
}>(), { defaultOpen: true })
const emit = defineEmits<{ preview: [championId: number] }>()
const { t } = useT()
const { nameOf } = useChampionStatics()
const { laneEntries, entryOf } = useTierList()
const { champions: favoriteChampions } = useFavoriteChampions()
const { taken, shownKind } = useChampSelectActions()

const tierList = computed(() => laneEntries(props.position))
const TIER_PREVIEW = 12
const tiersExpanded = ref(false)
watch(() => props.position, () => (tiersExpanded.value = false))
const shownTiers = computed(() => (tiersExpanded.value ? tierList.value : tierList.value.slice(0, TIER_PREVIEW)))

/**
 * The champions the player starred (`useFavoriteChampions`) for our lane or
 * for every lane, newest first, the ones banned or locked left out: a pick a
 * click away, hovered or banned with the same control as a suggestion.
 */
const favorites = computed(() => [...new Set(favoriteChampions.value
  .filter(entry => entry.position === null || !props.position || entry.position === props.position)
  .map(entry => entry.championId))]
  .filter(championId => !taken.value.has(championId))
  .map(championId => ({ championId, entry: entryOf(championId, props.position) })))

const FACTS = ['cc', 'heal', 'burst', 'autos', 'tank'] as const
const standout = (reading: EnemyReading) => FACTS.filter(fact => reading.read[fact] >= 0.34).sort((a, b) => reading.read[b] - reading.read[a])
</script>

<template>
  <div class="flex min-h-0 min-w-0 flex-col gap-2.5 overflow-y-auto">
    <!-- The player's favourites still to be had. -->
    <details v-if="groups.includes('favorites')" :open="defaultOpen" class="group/sec rounded-lg bg-accented/20 ring-1 ring-inset ring-white/[0.05]">
      <summary class="flex cursor-pointer list-none items-center gap-2 px-2.5 py-2 text-xs font-semibold text-highlighted [&::-webkit-details-marker]:hidden">
        <UIcon name="i-lucide-star" class="size-4 text-primary" />
        <span class="truncate">{{ shownKind === 'ban' ? t('draft.side.favoriteBans') : t('draft.side.favoritePicks') }}</span>
        <span v-if="favorites.length" class="ml-auto text-mini font-normal tabular-nums text-dimmed">{{ favorites.length }}</span>
        <UIcon name="i-lucide-chevron-right" class="size-3.5 shrink-0 text-dimmed transition-transform group-open/sec:rotate-90" :class="!favorites.length && 'ml-auto'" />
      </summary>
      <ul v-if="favorites.length" class="flex flex-col px-1.5 pb-1.5">
        <li v-for="{ championId, entry } in favorites" :key="championId" class="group flex items-center gap-2 rounded-md px-1 py-1 transition-colors hover:bg-accented/45">
          <button type="button" class="flex min-w-0 flex-1 items-center gap-2 text-left" @click="emit('preview', championId)">
            <ChampionPortrait :champion-id="championId" size="sm" class="size-7! rounded-md!" />
            <span class="min-w-0 flex-1">
              <span class="block truncate text-xs font-semibold text-highlighted">{{ nameOf(championId) }}</span>
              <span v-if="entry" class="flex items-center gap-1 text-2xs text-dimmed"><TierBadge :caption="false" :size="14" :tier="entry.tier" />{{ formatPercentage(entry.pickRate) }}</span>
              <span v-else class="text-2xs text-dimmed">{{ t('draft.side.offLane') }}</span>
            </span>
            <span v-if="entry" class="w-11 text-right text-xs font-semibold tabular-nums" :class="winRateTone(entry.winRate)">{{ formatPercentage(entry.winRate) }}</span>
          </button>
          <DraftChampionAction :champion-id="championId" compact class="opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 focus-within:opacity-100" />
        </li>
      </ul>
      <p v-else class="px-2.5 pb-2.5 text-mini text-dimmed">{{ t('draft.side.favoritesEmpty') }}</p>
    </details>

    <!-- Who beats our lane opponent. -->
    <details v-if="groups.includes('counters') && opponentId !== null && opponentCounters.length" :open="defaultOpen" class="group/sec rounded-lg bg-accented/20 ring-1 ring-inset ring-white/[0.05]">
      <summary class="flex cursor-pointer list-none items-center gap-2 px-2.5 py-2 text-xs font-semibold text-data-good [&::-webkit-details-marker]:hidden">
        <ChampionPortrait :champion-id="opponentId" size="sm" class="size-5! rounded!" />
        <span class="truncate">{{ t('draft.side.counters', { name: nameOf(opponentId) }) }}</span>
        <span class="ml-auto text-mini font-normal tabular-nums text-dimmed">{{ opponentCounters.length }}</span>
        <UIcon name="i-lucide-chevron-right" class="size-3.5 shrink-0 text-dimmed transition-transform group-open/sec:rotate-90" />
      </summary>
      <ul class="flex flex-col px-1.5 pb-1.5">
        <li v-for="counter in opponentCounters" :key="counter.championId" class="group flex items-center gap-2 rounded-md px-1 py-1 transition-colors hover:bg-accented/45">
          <button type="button" class="flex min-w-0 flex-1 items-center gap-2 text-left" @click="emit('preview', counter.championId)">
            <ChampionPortrait :champion-id="counter.championId" size="sm" class="size-7! rounded-md!" />
            <span class="min-w-0 flex-1">
              <span class="block truncate text-xs font-semibold text-highlighted">{{ nameOf(counter.championId) }}</span>
              <span class="whitespace-nowrap text-2xs text-dimmed">{{ t('draft.side.games', { games: formatCount(counter.games) }) }}</span>
            </span>
            <span class="w-11 text-right text-xs font-semibold tabular-nums text-data-good">{{ formatPercentage(counter.winRate) }}</span>
          </button>
          <DraftChampionAction :champion-id="counter.championId" compact class="opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 focus-within:opacity-100" />
        </li>
      </ul>
    </details>

    <!-- The lane's tier list. -->
    <details v-if="groups.includes('tiers') && tierList.length" :open="defaultOpen" class="group/sec rounded-lg bg-accented/20 ring-1 ring-inset ring-white/[0.05]">
      <summary class="flex cursor-pointer list-none items-center gap-2 px-2.5 py-2 text-xs font-semibold text-highlighted [&::-webkit-details-marker]:hidden">
        <img :src="getPositionIconUrl(position)" alt="" class="size-4">
        <span class="truncate">{{ t('draft.side.tierList', { lane: positionLabel(position, { short: true }) ?? '' }) }}</span>
        <span class="ml-auto text-mini font-normal tabular-nums text-dimmed">{{ tierList.length }}</span>
        <UIcon name="i-lucide-chevron-right" class="size-3.5 shrink-0 text-dimmed transition-transform group-open/sec:rotate-90" />
      </summary>
      <ul class="flex flex-col px-1.5 pb-1.5">
        <li v-for="entry in shownTiers" :key="entry.championId" class="group flex items-center gap-2 rounded-md px-1 py-1 transition-colors hover:bg-accented/45">
          <button type="button" class="flex min-w-0 flex-1 items-center gap-2 text-left" @click="emit('preview', entry.championId)">
            <ChampionPortrait :champion-id="entry.championId" size="sm" class="size-7! rounded-md!" />
            <span class="min-w-0 flex-1">
              <span class="block truncate text-xs font-semibold text-highlighted">{{ nameOf(entry.championId) }}</span>
              <span class="flex items-center gap-1 text-2xs text-dimmed"><TierBadge :caption="false" :size="14" :tier="entry.tier" />{{ formatPercentage(entry.pickRate) }}</span>
            </span>
            <span class="w-11 text-right text-xs font-semibold tabular-nums" :class="winRateTone(entry.winRate)">{{ formatPercentage(entry.winRate) }}</span>
          </button>
          <DraftChampionAction :champion-id="entry.championId" compact class="opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 focus-within:opacity-100" />
        </li>
      </ul>
      <button
        v-if="tierList.length > TIER_PREVIEW"
        type="button"
        class="flex w-full items-center justify-center gap-1 border-t border-white/[0.05] py-1.5 text-mini font-medium text-muted transition-colors hover:bg-accented/30 hover:text-highlighted"
        @click="tiersExpanded = !tiersExpanded"
      >
        {{ tiersExpanded ? t('draft.side.collapse') : t('draft.side.more') }}
        <UIcon :name="tiersExpanded ? 'i-lucide-chevron-up' : 'i-lucide-chevron-down'" class="size-3" />
      </button>
    </details>

    <!-- The enemies as Jev read their kits. -->
    <details v-if="groups.includes('jev') && jevReadings?.length" :open="defaultOpen" class="group/sec rounded-lg bg-accented/20 ring-1 ring-inset ring-white/[0.05]">
      <summary class="flex cursor-pointer list-none items-center gap-2 px-2.5 py-2 text-xs font-semibold text-data-bad [&::-webkit-details-marker]:hidden">
        <UIcon name="i-tabler-chess-knight" class="size-4 text-primary" />
        <span class="truncate">{{ t('draft.side.jevEnemies') }}</span>
        <UIcon name="i-lucide-chevron-right" class="ml-auto size-3.5 shrink-0 text-dimmed transition-transform group-open/sec:rotate-90" />
      </summary>
      <ul class="flex flex-col gap-1 px-2 pb-2">
        <li v-for="reading in jevReadings" :key="reading.id" class="flex items-center gap-2 py-0.5">
          <ChampionPortrait :champion-id="reading.id" size="sm" class="size-7! rounded-md! ring-2" :class="reading.opponent ? 'ring-enemy/70' : 'ring-transparent'" />
          <span class="w-16 truncate text-xs font-semibold text-highlighted">{{ reading.name }}</span>
          <span class="flex min-w-0 flex-1 flex-wrap gap-1">
            <span v-for="fact in standout(reading)" :key="fact" class="rounded px-1 py-px text-2xs font-semibold" :class="reading.read[fact] >= 0.67 ? 'bg-primary/15 text-primary' : 'bg-accented/60 text-default'" :title="t(`jev.fact.${fact}.hint`)">{{ t(`jev.fact.${fact}`) }}</span>
          </span>
        </li>
      </ul>
    </details>

    <p v-if="groups.includes('tiers') && !tierList.length" class="text-xs text-dimmed">{{ t('draft.sugg.tierListLoading') }}</p>
  </div>
</template>
