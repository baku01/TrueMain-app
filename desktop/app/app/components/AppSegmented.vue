<script setup lang="ts" generic="T extends string | number">
/**
 * The app's segmented control (the dashboard's queue filter), for a short list
 * of exclusive choices. A radio group as the ARIA pattern has it: named by
 * `aria-label` or `aria-labelledby`, one tab stop (the checked choice, else
 * the first), the arrow keys move the choice and wrap, Home and End jump to
 * the ends.
 */
const props = defineProps<{
  items: { value: T, label: string }[]
  /** What the choices choose, said to a screen reader when no visible label names the group. */
  ariaLabel?: string
  /** The id of the visible label that names the group. */
  ariaLabelledby?: string
}>()
const model = defineModel<T>({ required: true })

const checkedIndex = computed(() => props.items.findIndex(option => option.value === model.value))
const tabStop = computed(() => Math.max(0, checkedIndex.value))

const STEPS: Record<string, (index: number, count: number) => number> = {
  ArrowRight: (index, count) => (index + 1) % count,
  ArrowDown: (index, count) => (index + 1) % count,
  ArrowLeft: (index, count) => (index - 1 + count) % count,
  ArrowUp: (index, count) => (index - 1 + count) % count,
  Home: () => 0,
  End: (_, count) => count - 1,
}

function onKeydown(event: KeyboardEvent, index: number) {
  const step = STEPS[event.key]
  const count = props.items.length
  if (!step || !count) return
  event.preventDefault()
  const next = step(index, count)
  model.value = props.items[next]!.value
  // The group's own children, in the items' order (a `v-for` ref array keeps no order).
  const target = (event.currentTarget as HTMLElement).parentElement?.children[next]
  if (target instanceof HTMLElement) target.focus()
}
</script>

<template>
  <div class="flex w-fit rounded-lg bg-elevated p-0.5 ring-1 ring-default" role="radiogroup" :aria-label="ariaLabel" :aria-labelledby="ariaLabelledby">
    <button
      v-for="(option, index) in items"
      :key="option.value"
      type="button"
      role="radio"
      :aria-checked="model === option.value"
      :tabindex="index === tabStop ? 0 : -1"
      class="rounded-md px-2.5 py-1 text-xs font-medium transition-colors"
      :class="model === option.value ? 'bg-accented text-highlighted' : 'text-muted hover:text-highlighted'"
      @click="model = option.value"
      @keydown="onKeydown($event, index)"
    >
      {{ option.label }}
    </button>
  </div>
</template>
