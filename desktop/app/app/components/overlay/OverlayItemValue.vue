<script setup lang="ts">
import { formatCount } from '#shared/utils/counts'
import type { GamePlayer, GameState } from '~/types/game'
import { itemGold, laneRows, leftTeam } from '~/utils/item-value'

/**
 * The item value while the scoreboard is open (TAB, #1752): what each team's
 * items are worth, an arrow toward the side ahead with the gap, then the
 * same for each lane, ours against theirs. Arithmetic on what the scoreboard
 * itself shows. The lanes leave the panel while the lane-gold plates (#2186)
 * are on: those pin each lane's gap to the scoreboard's own rows.
 */
const props = withDefaults(defineProps<{ game: GameState, lanes?: boolean }>(), { lanes: true })

const { items } = useStaticData()
const { champions, portraitOf, patch } = useChampionStatics()

const byAlias = computed(() => new Map([...champions.value.values()].map(champion => [champion.alias.toLowerCase(), champion.id])))
function portrait(player: GamePlayer | null) {
  if (!player) return null
  const id = byAlias.value.get(player.champion.toLowerCase())
  if (id !== undefined) return portraitOf(id)
  return patch.value ? `https://ddragon.leagueoflegends.com/cdn/${patch.value}/img/champion/${player.champion}.png` : null
}

const value = (player: GamePlayer | null) => (player ? itemGold(player, items.value) : 0)
const left = computed(() => leftTeam(props.game))
const total = (ours: boolean) => props.game.players
  .filter(player => (player.team === left.value) === ours)
  .reduce((sum, player) => sum + value(player), 0)

const teams = computed(() => ({ ours: total(true), theirs: total(false) }))
/** Our share of all the item gold on the map, for the split bar; even before anyone has bought. */
const share = computed(() => {
  const all = teams.value.ours + teams.value.theirs
  if (!Number.isFinite(all)) return null
  return all > 0 ? Math.round((teams.value.ours / all) * 100) : 50
})
const { t } = useT()
const rows = computed(() => laneRows(props.game).map(({ ally, enemy }) => ({
  ally,
  enemy,
  ours: value(ally),
  theirs: value(enemy),
  key: `${ally?.riotId}-${enemy?.riotId}`,
})))

const number = (value: number) => Number.isFinite(value) ? formatCount(value) : '…'
</script>

<template>
  <div class="flex flex-col gap-2">
    <p class="flex items-center gap-1 text-2xs font-semibold uppercase tracking-wider text-dimmed">
      <AppMark class="size-2.5" />
      {{ t('overlay.panel.itemValue.label') }}
    </p>
    <div class="grid grid-cols-[1fr_auto_1fr] items-center gap-3">
      <span class="stat-value justify-self-end text-lg leading-none tabular-nums text-ally">{{ number(teams.ours) }}</span>
      <OverlayGoldGap :ours="teams.ours" :theirs="teams.theirs" large />
      <span class="stat-value text-lg leading-none tabular-nums text-enemy">{{ number(teams.theirs) }}</span>
    </div>
    <!-- Each side's share of the item gold on the map, meeting where it stands: the same bar as the win probability's. -->
    <div class="relative h-1.5 overflow-hidden rounded-full bg-elevated ring-1 ring-inset ring-white/10" aria-hidden="true">
      <template v-if="share !== null">
        <span class="absolute inset-0 origin-left bg-linear-to-r from-ally/65 to-ally transition-transform duration-700 ease-[var(--tm-ease)] will-change-transform" :style="{ transform: `scaleX(${share / 100})` }" />
        <span class="absolute inset-0 origin-right bg-linear-to-r from-enemy to-enemy/65 transition-transform duration-700 ease-[var(--tm-ease)] will-change-transform" :style="{ transform: `scaleX(${1 - share / 100})` }" />
        <span class="absolute inset-0 transition-transform duration-700 ease-[var(--tm-ease)] will-change-transform" :style="{ transform: `translateX(${share}%)` }"><span class="block h-full w-0.5 bg-white/80" /></span>
      </template>
    </div>

    <ul v-if="lanes" class="flex flex-col gap-1 border-t border-default pt-2">
      <li
        v-for="row in rows"
        :key="row.key"
        class="grid min-h-6 grid-cols-[1.25rem_1fr_auto_1fr_1.25rem] items-center gap-2 rounded-md px-1 py-0.5"
        :class="row.ours > row.theirs ? 'bg-ally/[0.06]' : row.theirs > row.ours ? 'bg-enemy/[0.06]' : ''"
      >
        <img v-if="portrait(row.ally)" :src="portrait(row.ally)!" :alt="row.ally?.championName" class="img-skeleton size-5 rounded ring-1 ring-ally/30">
        <span v-else />
        <span class="justify-self-end text-mini tabular-nums" :class="row.ours > row.theirs ? 'font-semibold text-highlighted' : 'text-dimmed'">{{ number(row.ours) }}</span>
        <OverlayGoldGap :ours="row.ours" :theirs="row.theirs" />
        <span class="text-mini tabular-nums" :class="row.theirs > row.ours ? 'font-semibold text-highlighted' : 'text-dimmed'">{{ number(row.theirs) }}</span>
        <img v-if="portrait(row.enemy)" :src="portrait(row.enemy)!" :alt="row.enemy?.championName" class="img-skeleton size-5 rounded ring-1 ring-enemy/30">
        <span v-else />
      </li>
    </ul>
  </div>
</template>
