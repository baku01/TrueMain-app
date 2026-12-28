<script setup lang="ts">
import type { LanePlate } from '~/utils/lane-gold'
import { plateGold } from '~/utils/lane-gold'

/**
 * One lane-gold plate (#2186): the gap between a scoreboard row's two
 * players, a chevron pointing at the side ahead, in that side's colour — ours
 * blue, theirs red. Dark whatever the app's theme: it sits on the game's own
 * dark scoreboard. Even reads as a dimmed dash.
 */
const props = defineProps<{ plate: LanePlate }>()

const tone = computed(() => (props.plate.ahead === null ? 'text-white/50 ring-white/15' : props.plate.ours ? 'text-ally ring-ally/45' : 'text-enemy ring-enemy/45'))
</script>

<template>
  <div
    class="flex h-5 min-w-12 items-center justify-center gap-0.5 rounded-md bg-neutral-950/90 px-1.5 text-mini leading-none font-bold tabular-nums shadow-md ring-1"
    :class="tone"
    :data-ahead="plate.gold === null ? 'pending' : plate.ahead ?? 'even'"
  >
    <span v-if="plate.gold === null">…</span>
    <template v-else-if="plate.ahead">
      <UIcon v-if="plate.ahead === 'left'" name="i-lucide-chevron-left" class="size-3 shrink-0" />
      <span>{{ plateGold(plate.gold) }}</span>
      <UIcon v-if="plate.ahead === 'right'" name="i-lucide-chevron-right" class="size-3 shrink-0" />
    </template>
    <UIcon v-else name="i-lucide-minus" class="size-3" />
  </div>
</template>
