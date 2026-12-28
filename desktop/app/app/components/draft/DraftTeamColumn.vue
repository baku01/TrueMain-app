<script setup lang="ts">
import type { Lane, TeamRow } from '~/types/draft'
import { teamDamage } from '~/utils/damage-profile'
import type { EnemyCounter } from '~/utils/draft-counters'

/**
 * One side of the board: its five picks over their lanes, under its name in
 * the side's colour (the damage mix is the screen's own section). The enemy side's lanes can be corrected by drag; once they
 * have been, a reset puts the guesser's answer back.
 */
const props = defineProps<{
  team: 'ally' | 'enemy'
  rows: TeamRow[]
  selectedCell: number
  opponentCell: number
  /** Portraits to suggest in our own empty slot. */
  suggested?: number[]
  /** Enemy lanes resolved: the cards can be dragged to correct them. */
  correctable?: boolean
  /** The player moved an enemy lane by hand: the reset is offered. */
  hasCorrections?: boolean
  /** By enemy champion: who beats it on its lane (the enemy side). */
  counters?: Map<number, EnemyCounter[]> | null
  /** One pick a line: the team as a column beside the screen's card. */
  vertical?: boolean
  /** The side's picks as its damage split reads them: a slim bar under the column's name. */
  damagePicks?: { championId: number, position: string | null }[]
}>()

const emit = defineEmits<{ view: [championId: number], preview: [championId: number], swap: [from: Lane, to: Lane], reset: [] }>()
const { t } = useT()
const { profileOf } = useDamageProfiles()
const split = computed(() => {
  const picks = props.damagePicks
  return picks?.length ? teamDamage(picks.map(pick => profileOf(pick.championId, pick.position))) : null
})
const percent = (value: number) => `${Math.round(value * 100)}%`
const damageSummary = computed(() => {
  if (!split.value) return ''
  const parts = [`${percent(split.value.physicalShare)} ${t('draft.damage.unitAd')}`, `${percent(split.value.magicShare)} ${t('draft.damage.unitAp')}`]
  if (split.value.trueShare > 0) parts.push(`${percent(split.value.trueShare)} ${t('draft.damage.unitTrue')}`)
  return `${props.team === 'ally' ? t('draft.team.ours') : t('draft.team.theirs')}: ${parts.join(' · ')}`
})
</script>

<template>
  <div class="flex flex-col gap-1.5">
    <!--
      The damage split in the item tooltip's damage colours (the desktop decision on the draft's damage mix):
      physical in AD orange, magic in MR cyan, true in the true-damage white — each the theme's own shade, deepened on light.
    -->
    <header
      class="flex flex-col gap-1 px-0.5 [--dmg-ad:var(--color-stat-ad)] [--dmg-ap:var(--color-stat-mr)] [--dmg-true:var(--color-stat-true)]"
      :class="team === 'enemy' && 'items-end text-right'"
    >
      <div class="flex min-h-6 w-full items-center justify-between gap-2" :class="team === 'enemy' && 'flex-row-reverse'">
        <div class="flex min-w-0 items-center gap-1.5 overflow-hidden" :class="team === 'enemy' && 'flex-row-reverse'">
          <span class="shrink-0 whitespace-nowrap font-display text-mini font-bold uppercase tracking-[0.14em]" :class="team === 'ally' ? 'text-ally' : 'text-enemy'">{{ team === 'ally' ? t('draft.team.ours') : t('draft.team.theirs') }}</span>
          <!-- Keep the key beside the team name when the figures won't fit. Mirror the bar's order. -->
          <span v-if="split" class="flex shrink-0 items-center gap-1 whitespace-nowrap text-2xs font-semibold text-muted xl:hidden" :class="team === 'enemy' && 'flex-row-reverse'" :title="damageSummary">
            <span class="flex items-center gap-0.5"><span class="size-1.5 rounded-full bg-(--dmg-ad)" />{{ t('draft.damage.unitAd') }}</span>
            <span class="flex items-center gap-0.5"><span class="size-1.5 rounded-full bg-(--dmg-ap)" />{{ t('draft.damage.unitAp') }}</span>
            <span v-if="split.trueShare > 0" class="flex items-center gap-0.5"><span class="size-1.5 rounded-full bg-(--dmg-true)" />{{ t('draft.damage.unitTrue') }}</span>
          </span>
          <span v-if="split" class="hidden items-center gap-x-1 truncate whitespace-nowrap text-2xs font-semibold tabular-nums text-muted xl:flex" :title="damageSummary">
            <span class="text-(--dmg-ad)">{{ percent(split.physicalShare) }} {{ t('draft.damage.unitAd') }}</span>
            <span aria-hidden="true">·</span>
            <span class="text-(--dmg-ap)">{{ percent(split.magicShare) }} {{ t('draft.damage.unitAp') }}</span>
            <template v-if="split.trueShare > 0">
              <span aria-hidden="true">·</span>
              <span class="text-(--dmg-true)">{{ percent(split.trueShare) }} {{ t('draft.damage.unitTrue') }}</span>
            </template>
          </span>
        </div>
        <div class="shrink-0"><slot name="bans" /></div>
      </div>
      <div v-if="split" class="flex h-1 w-full overflow-hidden rounded-full bg-accented/40" :class="team === 'enemy' && 'flex-row-reverse'" :title="damageSummary">
        <span class="bg-(--dmg-ad) transition-[width] duration-300" :style="{ width: percent(split.physicalShare) }" />
        <span class="bg-(--dmg-ap) transition-[width] duration-300" :style="{ width: percent(split.magicShare) }" />
        <span class="bg-(--dmg-true) transition-[width] duration-300" :style="{ width: percent(split.trueShare) }" />
      </div>
    </header>
    <div class="relative">
      <DraftTeam
        :team="team"
        :rows="rows"
        :selected-cell="selectedCell"
        :opponent-cell="opponentCell"
        :suggested="suggested"
        :correctable="correctable"
        :counters="counters"
        :vertical="vertical"
        @view="emit('view', $event)"
        @preview="emit('preview', $event)"
        @swap="(from, to) => emit('swap', from, to)"
      />
      <div v-if="hasCorrections" class="mt-1 flex justify-end">
        <UButton
          size="xs"
          color="neutral"
          variant="ghost"
          icon="i-lucide-rotate-ccw"
          :label="t('draft.team.resetLanes')"
          @click="emit('reset')"
        />
      </div>
    </div>
  </div>
</template>
