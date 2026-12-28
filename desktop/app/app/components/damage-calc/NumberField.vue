<script setup lang="ts">
const props = withDefaults(defineProps<{
  label: string
  context?: string
  min?: number
  max?: number
  step?: number | 'any'
  optional?: boolean
  invalid?: boolean
  placeholder?: string
  hideLabel?: boolean
}>(), { min: 0, max: 100000, step: 1 })
const value = defineModel<number>()

function commit(event: Event) {
  const input = event.target as HTMLInputElement
  if (!input.value && props.optional) value.value = undefined
  else if (input.value && input.validity.valid) value.value = input.valueAsNumber
  input.value = value.value?.toString() ?? ''
}
</script>

<template>
  <label class="grid min-w-0 gap-1 text-sm">
    <span :class="{ 'sr-only': hideLabel }">{{ label }}<span v-if="context" class="sr-only"> · {{ context }}</span></span>
    <input
      :value="value" type="number" :min="min" :max="max" :step="step" :required="!optional"
      :aria-invalid="invalid || undefined" :placeholder="placeholder" class="dc-input w-full tabular-nums" @change="commit"
    >
  </label>
</template>
