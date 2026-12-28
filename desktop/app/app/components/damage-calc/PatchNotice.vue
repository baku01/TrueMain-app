<script setup lang="ts">
import { minorPatch } from './scenario'

const props = defineProps<{
  choice: { patch: string, game: string, rules: string, reason: 'patchSeason' | 'patchSources' | null }
}>()
const { t } = useT()

// Information, not a fault: the numbers in use are older or only partly checked.
const lines = computed(() => {
  const { patch, game, rules, reason } = props.choice
  const older = reason ? [t('dc.' + reason, { patch, game })] : []
  if (patch.startsWith(rules + '.')) return older
  return [...older, t('dc.patchNumbers', { patch: minorPatch(patch), rules })]
})
</script>

<template>
  <div v-if="lines.length" role="status" class="dc-panel space-y-1 text-sm">
    <p v-for="line in lines" :key="line">{{ line }}</p>
  </div>
</template>
