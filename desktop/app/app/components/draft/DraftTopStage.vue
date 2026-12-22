<script setup lang="ts">
import type { Lane, TeamRow } from '~/types/draft'
import type { DraftState } from '~/types/lcu'
import type { EnemyCounter } from '~/utils/draft-counters'

/**
 * The draft's top stage: 5 horizontal ally splash cards on the left,
 * phase clock hub centered in the middle, and 5 horizontal enemy splash cards
 * on the right, freeing 100% of the viewport width below for picks & builds.
 */
const props = defineProps<{
  allyRows: TeamRow[]
  enemyRows: TeamRow[]
  allyBans: number[]
  enemyBans: number[]
  /** The draft itself, not its seconds: a prop read here, so a tick re-renders this strip alone, never the screen above. */
  clock: Pick<DraftState, 'secondsLeft'>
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

const secondsLeft = computed(() => props.clock.secondsLeft)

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
watch(secondsLeft, (next, previous) => {
  if (previous === undefined || next > previous || next > phaseLength.value) phaseLength.value = Math.max(next, 1)
}, { immediate: true })

const progress = computed(() => (phaseLength.value > 0 ? Math.min(1, secondsLeft.value / phaseLength.value) : 0))
const urgent = computed(() => secondsLeft.value > 0 && secondsLeft.value <= 10)
</script>

<template>
  <div class="grid items-start gap-2 md:grid-cols-[minmax(0,1fr)_5.5rem_minmax(0,1fr)] lg:gap-3 xl:grid-cols-[minmax(0,1fr)_7.5rem_minmax(0,1fr)]">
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

    <div class="flex flex-col items-center justify-center gap-1 px-1 text-center md:mt-5">
      <div class="relative flex size-14 items-center justify-center xl:size-16">
        <svg viewBox="0 0 64 64" class="pointer-events-none absolute inset-0 size-full -rotate-90">
          <circle cx="32" cy="32" r="28" fill="none" stroke-width="3" class="stroke-white/10" />
          <circle
            cx="32"
            cy="32"
            r="28"
            fill="none"
            stroke-width="3"
            stroke-linecap="round"
            class="transition-[stroke-dashoffset] duration-1000 ease-linear"
            :class="urgent ? 'stroke-primary' : 'stroke-ink-200'"
            :stroke-dasharray="175.93"
            :stroke-dashoffset="175.93 * (1 - (secondsLeft > 0 ? progress : 1))"
          />
        </svg>
        <span
          v-if="secondsLeft > 0"
          class="relative font-display text-sm font-bold leading-none tabular-nums xl:text-base"
          :class="urgent ? 'text-primary' : 'text-highlighted'"
        >0:{{ String(secondsLeft).padStart(2, '0') }}</span>
        <UIcon v-else name="i-tabler-swords" class="relative size-5 text-dimmed" />
      </div>
      <span class="stat-label max-w-full text-balance text-3xs! leading-tight!" :class="urgent && 'text-primary!'">{{ label }}</span>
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
