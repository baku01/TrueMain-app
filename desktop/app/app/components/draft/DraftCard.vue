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
    class="relative flex size-full flex-col items-center justify-between overflow-hidden rounded-lg bg-elevated/95 px-1.5 pb-1.5 pt-2 transition-[box-shadow,opacity,filter]"
    :class="ring"
    :title="championId ? nameOf(championId) : undefined"
  >
    <span class="absolute inset-x-0 bottom-0 z-20 h-0.5" :class="team === 'ally' ? 'bg-ally/85' : 'bg-enemy/85'" aria-hidden="true" />
    <template v-if="championId">
      <!-- Subtle ambient background only; the face itself lives in the fixed 1:1 Riot square portrait so no champion is ever cropped at any aspect ratio. -->
      <ChampionArt
        :champion-id="championId"
        kind="tile"
        fade="none"
        position="50% 25%"
        class="pointer-events-none absolute inset-0 scale-110 opacity-20 blur-[2px]"
        :class="tentative && 'grayscale'"
      />
      <span class="pointer-events-none absolute inset-0 bg-gradient-to-b from-ink-950/35 via-ink-950/60 to-ink-950/95" aria-hidden="true" />

      <div class="relative z-10 flex w-full items-center justify-between">
        <TierBadge v-if="tier && !tentative" :caption="false" :size="15" :tier="tier" />
        <span v-else class="size-3.5" />
        <span v-if="lane" class="flex size-4.5 items-center justify-center rounded bg-ink-950/85 ring-1 ring-white/15">
          <img :src="getPositionIconUrl(lane)" alt="" class="size-3">
        </span>
      </div>

      <span class="relative z-10 my-auto block aspect-square size-10 overflow-hidden rounded-lg ring-1 ring-white/20 xl:size-11" :class="tentative && 'opacity-55 grayscale'">
        <img v-if="portraitOf(championId)" :src="portraitOf(championId)!" :alt="nameOf(championId)" class="img-skeleton size-full object-cover">
      </span>

      <div class="relative z-10 w-full text-center">
        <span class="block truncate font-display text-[11px] font-bold leading-tight text-white drop-shadow-[0_1px_2px_rgb(0_0_0/0.9)]">{{ nameOf(championId) }}</span>
        <span v-if="tentative" class="mt-0.5 flex items-center justify-center gap-1 text-3xs font-semibold uppercase tracking-wider text-primary">
          <span class="size-1.5 rounded-full bg-primary motion-safe:animate-pulse" aria-hidden="true" />
          {{ t('draft.card.hovering') }}
        </span>
      </div>
    </template>

    <template v-else>
      <span class="pointer-events-none absolute inset-0 bg-[repeating-linear-gradient(135deg,transparent_0_8px,rgb(255_255_255/0.02)_8px_9px)]" aria-hidden="true" />
      <span class="relative m-auto flex size-9 items-center justify-center rounded-lg border border-dashed border-default bg-default/35">
        <img v-if="lane" :src="getPositionIconUrl(lane)" alt="" class="size-4 opacity-45">
      </span>
      <div v-if="suggested.length" class="relative z-10 flex flex-col items-center gap-1 pb-2">
        <span class="stat-label text-3xs!">{{ t('draft.card.suggested') }}</span>
        <div class="flex -space-x-1">
          <template v-for="id in suggested.slice(0, 3)" :key="id">
            <img v-if="portraitOf(id)" :src="portraitOf(id)!" :alt="nameOf(id)" class="img-skeleton size-5 rounded-full ring-1 ring-ink-950">
          </template>
        </div>
      </div>
    </template>

    <slot />
  </div>
</template>
