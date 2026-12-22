<script setup lang="ts">
import type { OverlayPanel } from '~/types/overlay'
import { OVERLAY_PANEL_INFO } from '~/types/overlay'

/**
 * The layout editor's tray, over the screen: the panels that are off, each
 * dragged onto the screen or clicked to come back where it last was — and the
 * drop zone a panel dragged off the screen goes to.
 */
defineProps<{
  hidden: OverlayPanel[]
  /** The panel being dragged, once it has moved. */
  dragged: OverlayPanel | null
  /** A panel from the screen is held over this side: dropping it here takes it off. */
  dropping: boolean
}>()

const emit = defineEmits<{ grab: [panel: OverlayPanel, event: PointerEvent], show: [panel: OverlayPanel] }>()
const { t } = useT()
</script>

<template>
  <section
    class="flex min-h-12 flex-wrap items-center gap-2 rounded-lg px-3 py-2 ring-1 transition-colors"
    :class="dropping ? 'bg-error/5 ring-error/50' : 'bg-accented/30 ring-transparent'"
  >
    <h3 class="stat-label mr-1">{{ t('overlay.hidden.title') }}</h3>
    <p v-if="!hidden.length" class="text-xs text-muted">
      {{ dropping ? t('overlay.hidden.drop') : t('overlay.hidden.empty') }}
    </p>
    <button
      v-for="panel in hidden"
      :key="panel"
      type="button"
      class="flex h-8 cursor-grab touch-none items-center gap-1.5 rounded-md bg-elevated px-2.5 text-xs font-medium text-highlighted ring-1 ring-default transition hover:ring-primary/60"
      :class="dragged === panel && 'opacity-40'"
      :title="`${t('overlay.hidden.show', { panel: OVERLAY_PANEL_INFO[panel].label })}\n${OVERLAY_PANEL_INFO[panel].description}`"
      @pointerdown="emit('grab', panel, $event)"
      @keydown.enter.prevent="emit('show', panel)"
      @keydown.space.prevent="emit('show', panel)"
    >
      <OverlayPanelIcon :panel="panel" class="size-4 shrink-0 text-primary" />
      {{ OVERLAY_PANEL_INFO[panel].label }}
    </button>
  </section>
</template>
