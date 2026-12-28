<script setup lang="ts">
import { formatFixed } from '#shared/utils/number-locale'
import type { DraftState } from '~/types/lcu'
import type { JevAnswerStatus } from '~/utils/jev-answers'
import type { useDraftAutoImport } from '~/composables/useDraftAutoImport'
import type { LocalReading } from '~/utils/jev-pace'
import { winRateTone } from '#common/utils/rate-tone'

/**
 * The header of the draft's card (`DraftScreen`): its two tabs, who ranks and
 * builds (the source or Jev) with the click that asks Jev, our lane's duel —
 * its opponent changeable by hand —, the automatic import's state and the
 * lock. The screen keeps the state; this only shows it and says what was
 * clicked.
 */
const props = defineProps<{
  draft: DraftState
  tab: 'suggestions' | 'builds'
  /** Whether our lane is known: the suggestions are ranked for one. */
  byLane: boolean
  /** Whether a build has a champion to be for. */
  hasSubject: boolean
  suggestionKind: 'pick' | 'ban'
  jevStatus: JevAnswerStatus
  /** How far the local model is through the pick's questions, and whether it waits for the player. */
  jevReading: LocalReading | null
  askDisabled: boolean
  /** The champion the build is for and the one it faces (`useDraftSubject`'s `duel`). */
  duel: { championId: number | null, opponentId: number | null, position: string | null }
  /** Whether the enemies' lanes were solved, so one can be put on ours by hand. */
  correctable: boolean
  /** How often the duel's lane is won, from the build on screen when it is the duel's. */
  laneWinRate: number | null
  autoImport: ReturnType<typeof useDraftAutoImport>
}>()

const emit = defineEmits<{
  openTab: [tab: 'suggestions' | 'builds']
  ask: []
  stop: []
  resume: []
  chooseOpponent: [championId: number]
}>()

const withJev = defineModel<boolean>('withJev', { required: true })

const { t } = useT()
const { nameOf } = useChampionStatics()

/** The local read on screen, while it is out: its button stops it. */
const reading = computed(() => (props.jevStatus === 'loading' ? props.jevReading : null))

/** Our lane opponent by hand (`DraftScreen`'s `chooseOpponent`): the popover closes on the pick. */
const opponentOpen = ref(false)
function chooseOpponent(championId: number) {
  emit('chooseOpponent', championId)
  opponentOpen.value = false
}

const tabs = computed(() => [
  { key: 'suggestions', icon: 'i-lucide-sparkle', label: t('draft.tab.suggestions'), disabled: !props.byLane },
  { key: 'builds', icon: 'i-lucide-scroll-text', label: t('draft.tab.builds'), disabled: !props.hasSubject && props.draft.myChampion === null },
] as const)
</script>

<template>
  <header class="flex items-center justify-between gap-2 border-b border-default px-3 py-1.5">
    <div class="flex shrink-0 gap-0.5 rounded-lg bg-elevated/60 p-0.5" role="tablist">
      <button
        v-for="entry in tabs"
        :key="entry.key"
        type="button"
        role="tab"
        :aria-selected="tab === entry.key"
        :disabled="entry.disabled"
        class="flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-40"
        :class="tab === entry.key ? 'bg-default text-highlighted shadow-sm ring-1 ring-default' : 'text-muted hover:text-highlighted'"
        @click="emit('openTab', entry.key)"
      >
        <UIcon :name="entry.icon" class="size-3.5" :class="tab === entry.key && 'text-primary'" />{{ entry.label }}
      </button>
    </div>

    <div class="flex flex-wrap items-center justify-end gap-1.5 py-1.5">
      <!-- Who ranks and builds: the source, or Jev. -->
      <div class="flex overflow-hidden rounded-lg ring-1 ring-inset ring-default" role="group">
        <button
          v-for="entry in [{ jev: false, label: t('draft.source.source'), icon: 'i-lucide-database' }, { jev: true, label: 'Jev', icon: 'i-tabler-chess-knight' }]"
          :key="entry.label"
          type="button"
          class="flex h-8 items-center gap-1.5 border-default px-2.5 text-xs font-semibold transition-colors not-first:border-l focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary disabled:opacity-40"
          :class="withJev === entry.jev ? 'bg-accented/80 text-highlighted' : 'text-muted hover:text-highlighted'"
          :aria-pressed="withJev === entry.jev"
          :disabled="entry.jev && suggestionKind === 'ban' && tab === 'suggestions'"
          :title="entry.jev ? t('jev.pick.description') : undefined"
          @click="withJev = entry.jev"
        >
          <UIcon :name="entry.icon" class="size-3.5" :class="entry.jev && withJev ? 'text-primary' : ''" />{{ entry.label }}
        </button>
      </div>
      <template v-if="withJev && !(suggestionKind === 'ban' && tab === 'suggestions')">
        <div v-if="reading?.waiting" class="flex flex-wrap items-center gap-1.5 rounded-lg bg-warning/10 px-2.5 py-1 text-xs font-medium text-default ring-1 ring-inset ring-warning/30" role="alert" data-jev-wait>
          <span>{{ t('jev.local.wait', { minutes: reading.waiting }) }}</span>
          <UButton size="xs" color="neutral" variant="soft" :label="t('jev.local.go')" data-jev-go @click="emit('resume')" />
          <UButton size="xs" color="neutral" variant="ghost" :label="t('jev.local.stop')" data-jev-stop @click="emit('stop')" />
        </div>
        <UButton
          v-else-if="reading"
          size="sm"
          icon="i-lucide-loader-circle"
          :ui="{ leadingIcon: 'animate-spin' }"
          :label="t('jev.card.reading', { done: reading.done, asked: reading.asked })"
          color="neutral"
          variant="soft"
          data-jev-stop
          @click="emit('stop')"
        />
        <UButton
          v-else
          size="sm"
          icon="i-tabler-chess-knight"
          :label="t(jevStatus === 'ready' ? 'jev.card.again' : 'jev.card.ask')"
          :loading="jevStatus === 'loading'"
          :disabled="askDisabled"
          color="neutral"
          variant="soft"
          @click="emit('ask')"
        />
      </template>

      <!-- Our lane: us against the one we face, and how often the lane is won. -->
      <div v-if="duel.position && (duel.championId || duel.opponentId)" class="flex h-8 items-center gap-1.5 rounded-lg bg-elevated/45 px-2 ring-1 ring-inset ring-default">
        <template v-if="duel.championId">
          <ChampionPortrait :champion-id="duel.championId" size="sm" class="size-5! rounded! ring-1 ring-ally/60" />
          <span class="stat-label text-3xs!">{{ t('draft.duel.vs') }}</span>
        </template>
        <span v-else class="stat-label text-3xs!">{{ t('draft.duel.vs') }}</span>
        <!-- The guessed opponent, changeable: any enemy put on our lane by hand. -->
        <UPopover v-if="correctable && draft.enemyChampions.length" v-model:open="opponentOpen" :content="{ align: 'end', sideOffset: 6 }">
          <button type="button" class="flex items-center gap-0.5 rounded-md transition-colors hover:bg-accented/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary" :title="t('draft.duel.pickOpponent')" :aria-label="t('draft.duel.pickOpponent')">
            <ChampionPortrait v-if="duel.opponentId" :champion-id="duel.opponentId" size="sm" class="size-5! rounded! ring-1 ring-enemy/60" />
            <span v-else class="grid size-5 place-items-center rounded border border-dashed border-accented text-dimmed"><UIcon name="i-lucide-plus" class="size-3" /></span>
            <UIcon name="i-lucide-chevron-down" class="size-3 text-dimmed" />
          </button>
          <template #content>
            <div class="flex flex-col gap-1 p-2">
              <p class="stat-label px-1">{{ t('draft.duel.pickOpponent') }}</p>
              <div class="flex gap-1.5">
                <button
                  v-for="id in draft.enemyChampions"
                  :key="id"
                  type="button"
                  class="rounded-md p-0.5 transition-colors hover:bg-accented"
                  :class="id === duel.opponentId ? 'ring-2 ring-enemy/70' : ''"
                  :title="nameOf(id)"
                  :aria-label="nameOf(id)"
                  @click="chooseOpponent(id)"
                >
                  <ChampionPortrait :champion-id="id" size="sm" class="size-9! rounded-md!" />
                </button>
              </div>
            </div>
          </template>
        </UPopover>
        <template v-else>
          <ChampionPortrait v-if="duel.opponentId" :champion-id="duel.opponentId" size="sm" class="size-6! rounded-md! ring-1 ring-enemy/60" />
          <span v-else class="grid size-6 place-items-center rounded-md border border-dashed border-accented text-2xs font-semibold text-dimmed" aria-hidden="true">?</span>
        </template>
        <span v-if="laneWinRate != null" class="text-xs font-semibold tabular-nums" :class="winRateTone(laneWinRate)" :title="t('draft.duel.laneWinRate')">{{ `${formatFixed(laneWinRate * 100)}%` }}</span>
      </div>

      <button
        v-if="autoImport.enabled.value && draft.myChampionLocked && autoImport.lastError.value"
        type="button"
        class="flex h-9 items-center gap-1.5 rounded-lg bg-error/10 px-2.5 text-xs font-semibold text-error ring-1 ring-inset ring-error/30 transition-colors hover:bg-error/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        :title="autoImport.lastError.value"
        @click="autoImport.retry()"
      >
        <UIcon name="i-lucide-rotate-cw" class="size-3.5" />{{ t('draft.autoImport.failed') }}
      </button>
      <span v-else-if="autoImport.enabled.value && draft.myChampionLocked && autoImport.importing.value" class="flex h-9 items-center gap-1.5 rounded-lg bg-accented/60 px-2.5 text-xs font-medium text-muted ring-1 ring-inset ring-default">
        <UIcon name="i-lucide-loader-circle" class="size-3.5 animate-spin text-primary" />{{ t('draft.autoImport.importing') }}
      </span>
      <span v-else-if="autoImport.enabled.value && draft.myChampionLocked && autoImport.importedParts.value.length" class="flex h-9 items-center gap-1.5 rounded-lg bg-data-good/10 px-2.5 text-xs font-semibold text-data-good ring-1 ring-inset ring-data-good/30" :title="autoImport.importedParts.value.join(' · ')">
        <UIcon name="i-lucide-check" class="size-3.5" />{{ t('draft.autoImport.done') }}
      </span>

      <slot name="panels" />
      <DraftLockButton />
    </div>
  </header>
</template>
