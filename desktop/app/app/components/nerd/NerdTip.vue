<script setup lang="ts">
import { ref, watch, watchPostEffect } from 'vue'
import { chartTipPosition } from '~/utils/chart-tip-position'
import type { ChartTip } from '~/composables/useChartTip'

/**
 * A chart's hover card (`useChartTip`): the value leads and the label follows,
 * each series keyed by a short stroke of its colour, never a filled box.
 */
const props = defineProps<{ tip: ChartTip | null }>()
const card = ref<HTMLElement | null>(null)

// Outside the scrollport, even a mark in the first or last row has room for its card.
function place() {
  const element = card.value
  const point = props.tip?.anchor()
  if (!element) return
  if (!point || point.x < 0 || point.x > window.innerWidth || point.y < 0 || point.y > window.innerHeight) {
    element.style.visibility = 'hidden'
    return
  }
  const { left, top } = chartTipPosition(point.x, point.y, element.offsetWidth, element.offsetHeight, window.innerWidth, window.innerHeight)
  Object.assign(element.style, { left: `${left}px`, top: `${top}px`, visibility: 'visible' })
}

watchPostEffect(place)
watch(card, (element, _, onCleanup) => {
  if (!element) return
  window.addEventListener('scroll', place, true)
  window.addEventListener('resize', place)
  onCleanup(() => {
    window.removeEventListener('scroll', place, true)
    window.removeEventListener('resize', place)
  })
})
</script>

<template>
  <Teleport to="body">
    <div
      v-if="tip"
      ref="card"
      class="nerd pointer-events-none fixed z-50 w-max max-w-64 rounded-md bg-default/95 px-2.5 py-1.5 text-xs shadow-lg ring-1 ring-default backdrop-blur-sm"
      role="status"
    >
      <p class="mb-0.5 font-medium text-muted">{{ tip.title }}</p>
      <p v-for="line in tip.lines" :key="line.label" class="flex items-center gap-1.5 [overflow-wrap:anywhere]">
        <span v-if="line.swatch" class="h-0.5 w-3 shrink-0 rounded-full" :style="{ background: line.swatch }" />
        <span class="font-semibold tabular-nums text-highlighted">{{ line.value }}</span>
        <span class="text-muted">{{ line.label }}</span>
      </p>
    </div>
  </Teleport>
</template>
