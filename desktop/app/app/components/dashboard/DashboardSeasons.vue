<script setup lang="ts">
import { formatCount } from '#shared/utils/counts'
import type { OpggProfile, SeasonTier } from '~/utils/sources/opgg-profile'
import { formatTierName } from '#common/utils/tiers'
import { rankColor, rankTint } from '~/utils/rank-colors'

/**
 * What op.gg knows of the player beyond this season's rank: their place on the
 * region's ladder, the highest they reached this season, and the tier they
 * ended each past season on, newest first.
 */
const props = defineProps<{ profile: OpggProfile | null }>()
const { t } = useT()

const tierLabel = (season: SeasonTier) => {
  const name = formatTierName(season.tier)
  return ['MASTER', 'GRANDMASTER', 'CHALLENGER'].includes(season.tier) ? `${name} · ${season.leaguePoints} LP` : `${name} ${season.division}`
}
const top = computed(() => {
  const ladder = props.profile?.ladder
  return ladder && ladder.total > 0 ? Math.max(0.01, Math.round((ladder.rank / ladder.total) * 10000) / 100) : null
})
</script>

<template>
  <section v-if="profile && (profile.ladder || profile.peak || profile.previousSeasons.length)" class="surface space-y-3 rounded-2xl p-4">
    <header class="flex items-center gap-2">
      <h2 class="stat-label">{{ t('dash.seasons.title') }}</h2>
      <span class="ml-auto text-2xs text-dimmed">op.gg</span>
    </header>
    <div class="grid grid-cols-2 gap-2">
      <div v-if="profile.ladder" class="rounded-lg bg-elevated/50 px-3 py-2 ring-1 ring-default">
        <p class="stat-label">{{ t('dash.seasons.ladder') }}</p>
        <p class="text-sm font-semibold tabular-nums text-highlighted">#{{ formatCount(profile.ladder.rank) }}</p>
        <p v-if="top !== null" class="text-2xs tabular-nums text-muted">{{ t('dash.seasons.top', { share: top }) }}</p>
      </div>
      <div v-if="profile.peak" class="rounded-lg bg-elevated/50 px-3 py-2 ring-1 ring-default">
        <p class="stat-label">{{ t('dash.seasons.peak') }}</p>
        <p class="text-sm font-semibold" :style="{ color: rankColor(profile.peak.tier) }">{{ tierLabel(profile.peak) }}</p>
      </div>
    </div>
    <div v-if="profile.previousSeasons.length">
      <p class="mb-1.5 stat-label">{{ t('dash.seasons.previous') }}</p>
      <ul class="flex flex-wrap gap-1.5">
        <li
          v-for="season in profile.previousSeasons.slice(0, 8)"
          :key="season.seasonId"
          class="rounded-md px-2 py-1 text-mini font-semibold ring-1 ring-default"
          :style="{ color: rankColor(season.tier), backgroundColor: rankTint(season.tier, 10) }"
          :title="t('dash.seasons.seasonHint', { id: season.seasonId })"
        >
          {{ tierLabel(season) }}
        </li>
      </ul>
    </div>
  </section>
</template>
