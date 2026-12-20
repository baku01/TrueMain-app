<script setup lang="ts">
import { formatCount } from '#shared/utils/counts'
import { formatPercentage } from '#shared/utils/ddragon'
import type { SubjectMatchupItem } from '~/composables/useSubjectMatchups'

/**
 * Compact side-by-side cards showing which champions the selected pick
 * wins against (`Ganha de`) and which champions counter it (`Counters`),
 * highlighting anyone already picked on the enemy side. Uses `<div>` rows
 * so embedding inside DraftSuggestions preserves `<li>` card counts.
 */
defineProps<{
  championId: number | null
  winsAgainst: SubjectMatchupItem[]
  counters: SubjectMatchupItem[]
  pending?: boolean
  compact?: boolean
}>()

const emit = defineEmits<{ preview: [championId: number] }>()
const { nameOf } = useChampionStatics()
const { t } = useT()
</script>

<template>
  <div v-if="championId !== null" class="grid gap-3 md:grid-cols-2">
    <div
      v-for="group in ([
        { key: 'wins', label: t('draft.matchups.winsAgainst'), icon: 'i-lucide-trending-up', tone: 'text-data-good', items: winsAgainst, highlight: 'ring-primary/50 bg-primary/10' },
        { key: 'counters', label: t('draft.matchups.counters'), icon: 'i-lucide-shield-alert', tone: 'text-data-bad', items: counters, highlight: 'ring-enemy/50 bg-enemy/10' },
      ] as const)"
      :key="group.key"
      class="rounded-lg bg-elevated/35 p-2.5 ring-1 ring-inset ring-white/[0.06]"
    >
      <div class="mb-1.5 flex items-center justify-between gap-2">
        <span class="flex items-center gap-1.5 text-xs font-semibold" :class="group.tone">
          <UIcon :name="group.icon" class="size-3.5" />{{ group.label }}
        </span>
        <span v-if="pending && !group.items.length" class="text-2xs text-dimmed">…</span>
      </div>

      <div v-if="group.items.length" class="flex flex-col gap-1">
        <button
          v-for="item in group.items.slice(0, compact ? 4 : 5)"
          :key="item.championId"
          type="button"
          class="flex w-full items-center gap-2 rounded-lg px-2 py-1 text-left transition-colors hover:bg-accented/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          :class="item.inEnemyTeam ? `ring-1 ring-inset ${group.highlight}` : ''"
          @click="emit('preview', item.championId)"
        >
          <ChampionPortrait :champion-id="item.championId" size="sm" class="size-6! rounded-md!" />
          <span class="min-w-0 flex-1 truncate text-xs font-semibold text-highlighted">{{ nameOf(item.championId) }}</span>
          <span
            v-if="item.inEnemyTeam && compact"
            class="size-1.5 shrink-0 rounded-full"
            :class="group.key === 'wins' ? 'bg-primary' : 'bg-enemy'"
            :title="t('draft.matchups.inDraft')"
          />
          <span v-else-if="item.inEnemyTeam" class="shrink-0 rounded bg-accented px-1 py-px text-3xs font-semibold text-muted">{{ t('draft.matchups.inDraft') }}</span>
          <span class="shrink-0 text-xs font-bold tabular-nums" :class="group.key === 'wins' ? 'text-data-good' : 'text-data-bad'">
            {{ formatPercentage(item.winRate, 1) }}
          </span>
          <span v-if="!compact" class="w-10 shrink-0 text-right text-2xs tabular-nums text-dimmed">{{ formatCount(item.games) }}</span>
        </button>
      </div>
      <p v-else-if="!pending" class="text-xs text-dimmed">{{ t('draft.matchups.empty') }}</p>
      <div v-else class="flex flex-col gap-1.5">
        <USkeleton v-for="n in 3" :key="n" class="h-7 w-full" />
      </div>
    </div>
  </div>
</template>
