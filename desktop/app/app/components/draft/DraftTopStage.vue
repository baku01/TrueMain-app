<script setup lang="ts">
import type { Lane, TeamRow } from '~/types/draft'
import type { EnemyCounter } from '~/utils/draft-counters'

/**
 * Invade-style top draft stage: 5 horizontal ally splash cards on the left,
 * phase clock hub centered in the middle, and 5 horizontal enemy splash cards
 * on the right, freeing 100% of the viewport width below for picks & builds.
 */
const props = defineProps<{
  allyRows: TeamRow[]
  enemyRows: TeamRow[]
  allyBans: number[]
  enemyBans: number[]
  secondsLeft: number
  label: string
  selectedCell: { ally: number, enemy: number }
  opponentCell: { ally: number, enemy: number }
  suggested: number[]
  correctable: boolean
  hasCorrections: boolean
  enemyCounters: Map<number, EnemyCounter[]>
  allyDamagePicks: { championId: number, position: string | null }[]
  enemyDamagePicks: { championId: number, position: string | null }[]
}>()

const emit = defineEmits<{
  view: [team: 'ally' | 'enemy', championId: number]
  preview: [championId: number]
  swap: [from: Lane, to: Lane]
  reset: []
}>()

const { nameOf, portraitOf } = useChampionStatics()
const { t } = useT()

const pad = (bans: number[]) => Array.from({ length: 5 }, (_, index) => bans[index] ?? null)

const phaseLength = ref(0)
watch(() => props.secondsLeft, (next, previous) => {
  if (previous === undefined || next > previous || next > phaseLength.value) phaseLength.value = Math.max(next, 1)
}, { immediate: true })

const progress = computed(() => (phaseLength.value > 0 ? Math.min(1, props.secondsLeft / phaseLength.value) : 0))
const urgent = computed(() => props.secondsLeft > 0 && props.secondsLeft <= 10)
</script>

<template>
  <div class="grid items-start gap-3 lg:grid-cols-[minmax(0,1fr)_9.5rem_minmax(0,1fr)]">
    <DraftTeamColumn
      team="ally"
      :rows="allyRows"
      :selected-cell="selectedCell.ally"
      :opponent-cell="opponentCell.ally"
      :suggested="suggested"
      :counters="null"
      :damage-picks="allyDamagePicks"
      @view="emit('view', 'ally', $event)"
    >
      <template #bans>
        <div class="flex items-center gap-1">
          <template v-for="(champion, index) in pad(allyBans)" :key="`ab-${index}`">
            <span
              v-if="champion !== null && portraitOf(champion)"
              class="relative size-5 overflow-hidden rounded ring-1 ring-inset ring-ally/40"
              :title="t('draft.strip.banned', { name: nameOf(champion) })"
            >
              <img :src="portraitOf(champion)!" :alt="nameOf(champion)" class="size-full object-cover opacity-70 grayscale-[75%]">
              <span class="pointer-events-none absolute left-1/2 top-1/2 h-px w-6 -translate-x-1/2 -translate-y-1/2 -rotate-45 bg-ally/80" aria-hidden="true" />
            </span>
            <span v-else class="flex size-5 items-center justify-center rounded bg-elevated/50 ring-1 ring-inset ring-white/[0.06]">
              <UIcon name="i-lucide-ban" class="size-2.5 text-ink-700" />
            </span>
          </template>
        </div>
      </template>
    </DraftTeamColumn>

    <div
      class="surface flex flex-col items-center justify-center gap-1.5 rounded-xl px-3 py-2.5 text-center transition-colors lg:mt-5"
      :class="urgent ? 'ring-1 ring-primary/50' : ''"
    >
      <span
        v-if="secondsLeft > 0"
        class="font-display text-2xl font-bold leading-none tabular-nums"
        :class="urgent ? 'text-primary' : 'text-highlighted'"
      >{{ secondsLeft }}</span>
      <UIcon v-else name="i-tabler-swords" class="size-5 text-dimmed" />
      <span class="stat-label max-w-full truncate text-3xs!" :class="urgent && 'text-primary!'">{{ label }}</span>
      <div class="h-1 w-full overflow-hidden rounded-full bg-accented/80">
        <div
          class="h-full w-full rounded-full transition-transform duration-1000 ease-linear will-change-transform"
          :class="urgent ? 'bg-primary' : 'bg-ink-300'"
          :style="{ transform: `translateX(${(progress - 1) * 100}%)` }"
        />
      </div>
    </div>

    <DraftTeamColumn
      team="enemy"
      :rows="enemyRows"
      :selected-cell="selectedCell.enemy"
      :opponent-cell="opponentCell.enemy"
      :correctable="correctable"
      :has-corrections="hasCorrections"
      :counters="enemyCounters"
      :damage-picks="enemyDamagePicks"
      @view="emit('view', 'enemy', $event)"
      @preview="emit('preview', $event)"
      @swap="(from, to) => emit('swap', from, to)"
      @reset="emit('reset')"
    >
      <template #bans>
        <div class="flex flex-row-reverse items-center gap-1">
          <template v-for="(champion, index) in pad(enemyBans)" :key="`eb-${index}`">
            <span
              v-if="champion !== null && portraitOf(champion)"
              class="relative size-5 overflow-hidden rounded ring-1 ring-inset ring-enemy/40"
              :title="t('draft.strip.banned', { name: nameOf(champion) })"
            >
              <img :src="portraitOf(champion)!" :alt="nameOf(champion)" class="size-full object-cover opacity-70 grayscale-[75%]">
              <span class="pointer-events-none absolute left-1/2 top-1/2 h-px w-6 -translate-x-1/2 -translate-y-1/2 -rotate-45 bg-enemy/80" aria-hidden="true" />
            </span>
            <span v-else class="flex size-5 items-center justify-center rounded bg-elevated/50 ring-1 ring-inset ring-white/[0.06]">
              <UIcon name="i-lucide-ban" class="size-2.5 text-ink-700" />
            </span>
          </template>
        </div>
      </template>
    </DraftTeamColumn>
  </div>
</template>
