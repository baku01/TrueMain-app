<script setup lang="ts">
import type { ComboStep } from '~/utils/damage/types'
import ActionIcon from './ActionIcon.vue'
import { action, type ActionSource } from './results'

/** The combo as the player casts it. The whole strip is the button that opens the editor. */
const props = defineProps<{ combo: ComboStep[], source: ActionSource, label: string }>()
defineEmits<{ edit: [] }>()
const { t } = useT()
const steps = computed(() => props.combo.map(step => action(step.key, props.source, step.itemId)))
const spoken = computed(() => steps.value.map(step => step.short || step.name).join(' → ') || t('dc.emptyCombo'))
</script>

<template>
  <button type="button" class="dc-btn max-w-full flex-wrap" :aria-label="label + ': ' + spoken" @click="$emit('edit')">
    <template v-for="(step, i) in steps" :key="i">
      <span v-if="i" aria-hidden="true">→</span>
      <ActionIcon :short="step.short" :icon-url="step.iconUrl" :attack="step.attack" />
    </template>
    <span v-if="!steps.length">{{ t('dc.emptyCombo') }}</span>
    <UIcon name="i-tabler-pencil" />
    <span class="text-xs">{{ label }}</span>
  </button>
</template>
