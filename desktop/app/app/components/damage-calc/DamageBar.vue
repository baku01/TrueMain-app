<script setup lang="ts">
import type { DamageSplit } from '~/utils/damage/types'
import { typeColors, typeParts } from './results'

/** A bar as long as the damage, split by type. The figures beside it carry the same for a screen reader. */
const props = defineProps<{ split: DamageSplit | null, max: number }>()
const parts = computed(() => props.max > 0
  ? typeParts(props.split).map(part => ({ ...part, width: Math.min(100, 100 * part.value / props.max) }))
  : [])
</script>

<template>
  <span aria-hidden="true" class="flex h-2 w-full gap-px overflow-hidden rounded bg-elevated">
    <span v-for="part in parts" :key="part.type" :style="{ width: part.width + '%', background: typeColors[part.type] }" />
  </span>
</template>
