<script setup lang="ts">
import type { DamageSplit } from '~/utils/damage/types'
import { typeColors, typeParts, whole } from './results'

/** Each dealing type in words. A single type needs no amount: it is the total. */
const props = defineProps<{ split: DamageSplit | null, amounts?: boolean }>()
const { t } = useT()
const parts = computed(() => typeParts(props.split))
</script>

<template>
  <span v-if="parts.length" class="flex flex-wrap gap-x-2 text-xs">
    <span v-for="part in parts" :key="part.type" class="inline-flex items-center gap-1 tabular-nums">
      <span aria-hidden="true" class="inline-block size-2 rounded-full" :style="{ background: typeColors[part.type] }" />
      {{ t('damage.meter.' + part.type) }}<template v-if="amounts || parts.length > 1"> {{ whole(part.value) }}</template>
    </span>
  </span>
</template>
