<script setup lang="ts">
import type { DamageLine, TargetResult } from '~/utils/damage/types'
import ActionIcon from './ActionIcon.vue'
import DamageBar from './DamageBar.vue'
import DamageTypes from './DamageTypes.vue'
import { action, commonReason, explanation, lostText, percent, whole, type ActionSource } from './results'

const props = defineProps<{ result: TargetResult, source: ActionSource }>()
const { t } = useT()
const max = computed(() => Math.max(0, ...props.result.lines.map(line => line.total ?? 0)))
const shared = computed(() => commonReason(props.result, props.source.catalogue))
const rows = computed(() => props.result.lines.map((line) => {
  const dealt = line.total != null && line.state !== 'noDamage' && line.state !== 'unlearned'
  return { line, dealt, ...action(line.key as Exclude<DamageLine['key'], 'combo' | 'fight'>, props.source), note: note(line) }
}))

function note(line: DamageLine) {
  // Said once above the list when every line shares it.
  if (shared.value) return t('dc.unsupported')
  return explanation(line, props.source.catalogue)
}
</script>

<template>
  <p class="text-xs">{{ t('dc.isolated') }}</p>
  <ul class="lines divide-y divide-default" :aria-label="t('dc.split')">
    <li v-for="row in rows" :key="row.line.key" class="row items-center py-1">
      <ActionIcon :short="row.short" :icon-url="row.iconUrl" :attack="row.attack" />
      <span class="min-w-0">
        <span class="block truncate text-sm font-medium">{{ row.name }}</span>
        <DamageTypes v-if="row.dealt" :split="row.line.byType" />
      </span>
      <template v-if="row.dealt">
        <DamageBar :split="row.line.byType" :max="max" />
        <span class="text-right text-sm tabular-nums">
          <strong class="block">{{ whole(row.line.total) }}</strong>
          <span v-if="row.line.healthLostPercent != null" class="block text-xs">
            {{ t('dc.percentLife', { percent: percent(row.line.healthLostPercent) }) }}
          </span>
          <span v-if="lostText(row.line)" class="block text-xs">{{ lostText(row.line) }}</span>
        </span>
        <span v-if="row.note" class="wide text-xs">{{ row.note }}</span>
      </template>
      <span v-else class="rest text-sm">{{ row.note }}</span>
    </li>
  </ul>
</template>

<style scoped>
/* The rows share the columns, so every bar starts and ends at the same point. */
.lines { display: grid; grid-template-columns: 1.75rem minmax(0, 1fr) minmax(3rem, 1fr) minmax(5.5rem, auto); column-gap: .5rem; }
.row { display: grid; grid-column: 1 / -1; grid-template-columns: subgrid; }
.rest { grid-column: 3 / -1; }
.wide { grid-column: 2 / -1; }
</style>
