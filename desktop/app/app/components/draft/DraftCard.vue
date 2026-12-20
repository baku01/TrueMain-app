<script setup lang="ts">
import { getPositionIconUrl } from '#shared/utils/ddragon'
import { positionLabel } from '#common/utils/positions'

/**
 * One pick of a team, as Blitz draws a player in champion select: the
 * champion's splash faint behind the card, a round portrait in the side's
 * colour with its lane on a badge over its edge, the name under it, its tier
 * on its lane in the corner. The card's outline is the side's colour.
 *
 * One ring, in TrueMain's colour, marks the card whose build and lane are on
 * screen (`selected`); a faint one of the same colour marks its lane opponent
 * across the board, so the duel reads as a pair rather than as a second
 * selection. A dragged enemy shows its drop targets.
 */
const props = withDefaults(defineProps<{
  championId?: number | null
  team: 'ally' | 'enemy'
  tier?: string | null
  /** The lane glyph an empty slot shows. */
  lane?: string | null
  /** Hovered, not locked in yet. */
  tentative?: boolean
  /** Its build and lane are the ones on screen. */
  selected?: boolean
  /** The selected champion's lane opponent. */
  opponent?: boolean
  dropTarget?: boolean
  /** Portraits to suggest in our own empty slot. */
  suggested?: number[]
  /** One line — portrait, name, tier — for a team drawn as a column. */
  row?: boolean
}>(), { championId: null, tier: null, lane: null, suggested: () => [] })

const { nameOf, portraitOf } = useChampionStatics()
const { t } = useT()

const ring = computed(() => {
  if (props.dropTarget) return 'ring-2 ring-accented'
  if (props.selected) return 'ring-2 ring-primary'
  if (props.opponent) return 'ring-2 ring-primary/35'
  return props.team === 'ally' ? 'ring-1 ring-ally/35' : 'ring-1 ring-enemy/35'
})
</script>

<template>
  <!-- A broadcast band: the splash across the row, the side's colour on its outer edge, the name in capitals. -->
  <div
    v-if="row"
    class="draft-band relative flex size-full items-center gap-3 overflow-hidden rounded-md px-3 transition-[box-shadow,opacity,background-color]"
    :class="[
      team === 'enemy' && 'flex-row-reverse text-right',
      dropTarget ? 'ring-2 ring-primary/80 bg-primary/10' : selected ? 'ring-2 ring-primary shadow-[0_0_14px_-6px_var(--ui-primary)]' : opponent ? 'ring-1 ring-primary/45' : 'ring-1 ring-white/[0.05]',
    ]"
    :title="championId ? nameOf(championId) : undefined"
  >
    <span class="absolute inset-y-0 w-1" :class="team === 'ally' ? 'left-0 bg-ally' : 'right-0 bg-enemy'" />
    <template v-if="championId">
      <!--
        The face-centred tile, not the splash: a band this flat shows a strip of
        a splash, and the face fell outside it for half the roster. Held to the
        outer edge and faded in, so the face sits clear of the name.
      -->
      <ChampionArt
        :champion-id="championId"
        kind="tile"
        fade="none"
        position="50% 28%"
        class="transition duration-300"
        :class="[
          team === 'ally' ? 'left-[30%] [mask-image:linear-gradient(to_right,transparent,black_45%)]' : 'right-[30%] [mask-image:linear-gradient(to_left,transparent,black_45%)]',
          tentative ? 'opacity-30 grayscale' : 'opacity-65',
        ]"
      />
      <span class="absolute inset-0" :class="team === 'ally' ? 'bg-gradient-to-r from-ink-950/95 via-ink-950/75 to-ink-950/20' : 'bg-gradient-to-l from-ink-950/95 via-ink-950/75 to-ink-950/20'" />
      <span class="relative min-w-0 flex-1" :class="team === 'enemy' ? 'text-right' : ''">
        <!-- Light in both themes: the band is always dark under its gradient. -->
        <span class="block truncate font-display text-compact font-bold uppercase tracking-[0.08em] text-white drop-shadow-[0_1px_2px_rgb(0_0_0/0.6)]">{{ nameOf(championId) }}</span>
        <span v-if="tentative" class="inline-flex items-center gap-1 text-2xs font-semibold uppercase tracking-widest text-white/70" :class="team === 'enemy' && 'flex-row-reverse'">
          <span class="size-1.5 rounded-full bg-primary motion-safe:animate-pulse" aria-hidden="true" />
          {{ t('draft.card.hovering') }}
        </span>
      </span>
      <TierBadge v-if="tier && !tentative" :caption="false" :size="20" :tier="tier" class="relative shrink-0" />
    </template>
    <template v-else>
      <span class="absolute inset-0 bg-[repeating-linear-gradient(135deg,transparent_0_8px,rgb(255_255_255/0.025)_8px_9px)]" />
      <div class="relative flex items-center gap-1.5" :class="team === 'enemy' && 'flex-row-reverse'">
        <img v-if="lane" :src="getPositionIconUrl(lane)" alt="" class="size-4 opacity-35">
        <span v-if="lane && !suggested.length" class="text-mini font-semibold uppercase tracking-wider text-dimmed/70">{{ positionLabel(lane, { short: true }) }}</span>
      </div>
      <div v-if="suggested.length" class="relative flex min-w-0 items-center gap-1.5">
        <span class="text-2xs font-semibold uppercase tracking-widest text-dimmed">{{ t('draft.card.suggested') }}</span>
        <div class="flex -space-x-1">
          <template v-for="id in suggested.slice(0, 3)" :key="id">
            <img v-if="portraitOf(id)" :src="portraitOf(id)!" :alt="nameOf(id)" class="img-skeleton size-5 rounded-full ring-1 ring-ink-950">
          </template>
        </div>
      </div>
    </template>
    <slot />
  </div>

  <div
    v-else
    class="group flex w-full flex-col items-center gap-1.5 px-0.5 py-0.5 transition-opacity"
    :title="championId ? nameOf(championId) : undefined"
  >
    <template v-if="championId">
      <!-- Clean Invade collection-style bare artwork tile: fixed 1:1 Riot face icon with zero corner overlays, metadata strictly below. -->
      <div
        class="relative aspect-square w-full max-w-[4.5rem] overflow-hidden rounded-xl bg-elevated transition-[box-shadow,filter,opacity]"
        :class="[
          dropTarget ? 'ring-2 ring-accented' : selected ? 'ring-2 ring-primary shadow-[0_0_14px_-4px_var(--ui-primary)]' : opponent ? 'ring-2 ring-primary/45' : 'ring-1 ring-white/[0.10]',
          tentative && 'opacity-50 grayscale',
        ]"
      >
        <img v-if="portraitOf(championId)" :src="portraitOf(championId)!" :alt="nameOf(championId)" class="img-skeleton size-full object-cover">
        <span class="pointer-events-none absolute inset-x-0 bottom-0 h-[2px]" :class="team === 'ally' ? 'bg-ally' : 'bg-enemy'" aria-hidden="true" />
      </div>

      <div class="flex w-full min-w-0 flex-col items-center text-center leading-tight">
        <div class="flex max-w-full items-center justify-center gap-1">
          <img v-if="lane" :src="getPositionIconUrl(lane)" alt="" class="size-3 shrink-0 opacity-80">
          <span class="truncate text-mini font-semibold text-highlighted">{{ nameOf(championId) }}</span>
        </div>
        <span v-if="tentative" class="mt-0.5 inline-flex items-center gap-1 text-3xs font-semibold uppercase tracking-wider text-primary">
          <span class="size-1.5 rounded-full bg-primary motion-safe:animate-pulse" aria-hidden="true" />
          {{ t('draft.card.hovering') }}
        </span>
        <span v-else-if="tier" class="mt-0.5 text-3xs font-semibold text-dimmed">{{ tier }}</span>
      </div>
    </template>

    <template v-else>
      <div
        class="relative flex aspect-square w-full max-w-[4.5rem] items-center justify-center overflow-hidden rounded-xl border border-dashed bg-elevated/40 transition-colors"
        :class="selected ? 'border-primary/80 bg-primary/[0.06]' : 'border-white/[0.12]'"
      >
        <img v-if="lane" :src="getPositionIconUrl(lane)" alt="" class="size-5 opacity-40">
      </div>
      <div v-if="suggested.length" class="flex flex-col items-center gap-0.5">
        <div class="flex -space-x-1">
          <template v-for="id in suggested.slice(0, 3)" :key="id">
            <img v-if="portraitOf(id)" :src="portraitOf(id)!" :alt="nameOf(id)" class="img-skeleton size-4 rounded-full ring-1 ring-ink-950">
          </template>
        </div>
        <span class="text-3xs font-medium text-dimmed">{{ t('draft.card.suggested') }}</span>
      </div>
      <span v-else-if="lane" class="text-3xs font-medium text-dimmed">{{ positionLabel(lane, { short: true }) }}</span>
    </template>

    <slot />
  </div>
</template>
