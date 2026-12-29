<script setup lang="ts">
import type { ComboStep } from '~/utils/damage/types'
import ActionIcon from './ActionIcon.vue'
import { comboActions, type ActionSource } from './results'

/** The combo as the player casts it. The whole strip is the button that opens the editor. */
const props = defineProps<{ combo: ComboStep[], source: ActionSource, label: string }>()
defineEmits<{ edit: [] }>()
const { t } = useT()
const steps = computed(() => comboActions(props.combo, props.source))
const spoken = computed(() => steps.value.map(step => step.form ? step.name : step.short || step.name).join(' → ') || t('dc.emptyCombo'))
</script>

<template>
  <button type="button" class="dc-btn max-w-full flex-wrap" :aria-label="label + ': ' + spoken" @click="$emit('edit')">
    <template v-for="(step, i) in steps" :key="i">
      <span v-if="i" aria-hidden="true">→</span>
      <span v-if="step.form && step.form !== steps[i - 1]?.form" class="text-xs">{{ t('dc.option.' + step.form) }}</span>
      <ActionIcon :short="step.short" :icon-url="step.iconUrl" :attack="step.attack" :title="step.name" />
    </template>
    <span v-if="!steps.length">{{ t('dc.emptyCombo') }}</span>
    <UIcon name="i-tabler-pencil" />
    <span class="text-xs">{{ label }}</span>
  </button>
</template>
