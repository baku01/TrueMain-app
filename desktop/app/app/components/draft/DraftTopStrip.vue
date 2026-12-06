<script setup lang="ts">
/**
 * The strip over the draft: each side's bans at its own edge, and between them
 * where the draft stands and the phase timer running down.
 *
 * Beside the clock, the `action` slot: the draft screen's "Lock in" button.
 *
 * The reference apps put a win probability here. We do not have a model that
 * produces one, and a number that comes from neither an endpoint nor a
 * measurement is not one this app shows (#1671) — so the middle is the clock.
 */
const props = defineProps<{
  allyBans: number[]
  enemyBans: number[]
  secondsLeft: number
  /** What the draft is waiting for, in the player's words. */
  label: string
}>()

const { nameOf, portraitOf } = useChampionStatics()
const { t } = useT()

const pad = (bans: number[]) => Array.from({ length: 5 }, (_, index) => bans[index] ?? null)

/**
 * The client sends the time left, not the phase's length. The longest value
 * seen since the timer last jumped up is the phase's length, near enough for
 * a bar — a new phase always starts from a higher number than the last ended on.
 */
const phaseLength = ref(0)
watch(() => props.secondsLeft, (next, previous) => {
  if (previous === undefined || next > previous || next > phaseLength.value) phaseLength.value = Math.max(next, 1)
}, { immediate: true })

const progress = computed(() => (phaseLength.value > 0 ? Math.min(1, props.secondsLeft / phaseLength.value) : 0))
/** The last ten seconds are when a pick is decided; the timer says so. */
const urgent = computed(() => props.secondsLeft > 0 && props.secondsLeft <= 10)
</script>

<template>
  <div class="grid grid-cols-[1fr_minmax(0,25rem)_1fr] items-center gap-4">
    <div v-for="(side, sideIndex) in [pad(allyBans), pad(enemyBans)]" :key="sideIndex" class="flex items-center gap-1.5" :class="sideIndex === 1 && 'order-3 flex-row-reverse'">
      <template v-for="(champion, index) in side" :key="index">
        <span
          v-if="champion !== null && portraitOf(champion)"
          class="relative size-8 overflow-hidden rounded-md ring-1 ring-inset"
          :class="sideIndex === 0 ? 'ring-ally/40' : 'ring-enemy/40'"
          :title="t('draft.strip.banned', { name: nameOf(champion) })"
        >
          <img
            :src="portraitOf(champion)!"
            :alt="t('draft.strip.banned', { name: nameOf(champion) })"
            class="img-skeleton size-full object-cover opacity-70 grayscale-[75%]"
          >
          <span class="pointer-events-none absolute inset-0 bg-gradient-to-t from-ink-950/60 via-transparent to-transparent" aria-hidden="true" />
          <span
            class="pointer-events-none absolute left-1/2 top-1/2 h-[1.5px] w-10 -translate-x-1/2 -translate-y-1/2 -rotate-45"
            :class="sideIndex === 0 ? 'bg-ally/70' : 'bg-enemy/75'"
            aria-hidden="true"
          />
        </span>
        <span v-else class="flex size-8 items-center justify-center rounded-md bg-elevated/60 ring-1 ring-inset ring-white/[0.06]">
          <UIcon name="i-lucide-ban" class="size-3.5 text-ink-700" />
        </span>
      </template>
    </div>

    <div
      class="order-2 flex items-center gap-3 rounded-xl bg-default/55 px-3.5 py-2 ring-1 ring-inset backdrop-blur-sm transition-colors"
      :class="urgent ? 'ring-primary/50 bg-primary/[0.06]' : 'ring-white/[0.06]'"
    >
      <div class="flex min-w-0 flex-1 flex-col gap-1.5">
        <div class="flex items-baseline justify-between gap-2">
          <span class="flex min-w-0 items-center gap-1.5">
            <span v-if="urgent" class="size-1.5 shrink-0 rounded-full bg-primary motion-safe:animate-ping" aria-hidden="true" />
            <span class="stat-label truncate" :class="urgent && 'text-primary!'">{{ label }}</span>
          </span>
          <span
            v-if="secondsLeft > 0"
            class="stat-value text-xl leading-none tabular-nums transition-colors"
            :class="urgent && 'text-primary! drop-shadow-[0_0_10px_var(--color-rosegold-500)]'"
          >{{ secondsLeft }}</span>
        </div>
        <!-- The bar slides rather than grows (`transform`, the GPU's work): the same look, no layout every frame. -->
        <div class="h-1.5 overflow-hidden rounded-full bg-accented/80">
          <div
            class="h-full w-full rounded-full transition-transform duration-1000 ease-linear will-change-transform"
            :class="urgent ? 'bg-primary shadow-[0_0_8px_var(--color-rosegold-500)]' : 'bg-ink-300'"
            :style="{ transform: `translateX(${(progress - 1) * 100}%)` }"
          />
        </div>
      </div>
      <slot name="action" />
    </div>
  </div>
</template>
