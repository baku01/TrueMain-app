<script setup lang="ts">
import { computed } from 'vue'

export interface RadarAxis {
  key: string
  label: string
  /** Normalized 0..100 score along this draft dimension. */
  value: number
  display: string
}

/**
 * Clean 5-axis SVG Draft Radar Chart (Meta, Vs Enemy, Synergy, Team Fit, Safety),
 * styled after Invade's Draft Inspector to visualize multi-factor trade-offs at a glance.
 */
const props = defineProps<{
  axes: RadarAxis[]
}>()

const CX = 110
const CY = 92
const R = 56
const RINGS = [0.33, 0.66, 1]

function point(index: number, ratio: number) {
  const angle = -Math.PI / 2 + (index * 2 * Math.PI) / Math.max(props.axes.length, 1)
  return { x: CX + R * ratio * Math.cos(angle), y: CY + R * ratio * Math.sin(angle) }
}

const gridRings = computed(() =>
  RINGS.map(r => props.axes.map((_, i) => point(i, r)).map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')),
)

const spokes = computed(() =>
  props.axes.map((_, i) => {
    const p = point(i, 1)
    return { x1: CX, y1: CY, x2: p.x, y2: p.y }
  }),
)

const shapePoints = computed(() =>
  props.axes
    .map((axis, i) => point(i, Math.max(0.12, Math.min(1, axis.value / 100))))
    .map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`)
    .join(' '),
)

const dots = computed(() =>
  props.axes.map((axis, i) => point(i, Math.max(0.12, Math.min(1, axis.value / 100)))),
)

const labelPos = computed(() =>
  props.axes.map((axis, i) => {
    const p = point(i, 1.32)
    const dx = p.x - CX
    const anchor = Math.abs(dx) < 8 ? 'middle' : dx > 0 ? 'start' : 'end'
    return { ...axis, x: p.x, y: p.y, anchor }
  }),
)
</script>

<template>
  <svg viewBox="0 0 220 184" class="h-44 w-full select-none overflow-visible" aria-hidden="true">
    <polygon
      v-for="(pts, rIdx) in gridRings"
      :key="rIdx"
      :points="pts"
      fill="none"
      class="stroke-white/10"
      stroke-width="1"
    />
    <line
      v-for="(spoke, sIdx) in spokes"
      :key="sIdx"
      :x1="spoke.x1"
      :y1="spoke.y1"
      :x2="spoke.x2"
      :y2="spoke.y2"
      class="stroke-white/10"
      stroke-width="1"
    />
    <polygon
      :points="shapePoints"
      class="fill-primary/20 stroke-primary transition-all duration-300"
      stroke-width="1.75"
      stroke-linejoin="round"
    />
    <circle
      v-for="(dot, dIdx) in dots"
      :key="dIdx"
      :cx="dot.x"
      :cy="dot.y"
      r="2.8"
      class="fill-primary stroke-ink-950"
      stroke-width="1.25"
    />
    <g v-for="lbl in labelPos" :key="lbl.key" :text-anchor="lbl.anchor">
      <text :x="lbl.x" :y="lbl.y - 3" class="fill-ink-300 text-[9px] font-semibold">{{ lbl.label }}</text>
      <text :x="lbl.x" :y="lbl.y + 8" class="fill-white text-[9.5px] font-bold tabular-nums">{{ lbl.display }}</text>
    </g>
  </svg>
</template>
