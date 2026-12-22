<script setup lang="ts">
import type { HudSettings, OverlayPanel, OverlaySettings, OverlayView } from '~/types/overlay'
import type { Box, Point, Size } from '~/utils/overlay-layout'
import { DEFAULT_HUD, OVERLAY_PANEL_INFO, OVERLAY_PANELS, PANEL_KEY, onScoreboard, stackedOn } from '~/types/overlay'
import { PANEL_WIDTHS, currentScreen, customAt, panelBox, panelSize, stackedBox } from '~/utils/overlay-layout'
import { platesBox } from '~/utils/scoreboard-geometry'

/**
 * The overlay's layout (#1819): the screen, small, with each panel that is on
 * where it sits over the game, and beside it the panels that are off.
 *
 * A panel is dragged on the screen to move it, and its × takes it off; a
 * panel that is off is dragged from the side onto the screen — or clicked, to
 * come back where it last was. A panel dragged off the screen onto the side
 * goes off too. Arrow keys nudge a focused panel, Delete takes it off. Each
 * drop is one change for the page to save.
 *
 * The lane gold (#2186) is not dragged: it sits on the game's scoreboard,
 * outlined on the screen at the player's HUD scale (`hud`), moved only by its
 * nudge; dropped from the side, it comes back there.
 */
const props = defineProps<{ settings: OverlaySettings, chords?: OverlayView['chords'], hud?: HudSettings, opacity?: number, backdrop?: 'dark' | 'light' }>()
const emit = defineEmits<{ place: [panel: OverlayPanel, custom: Point], show: [panel: OverlayPanel], hide: [panel: OverlayPanel] }>()

const effectiveOpacity = computed(() => props.opacity ?? props.settings.opacity)

const { t } = useT()
const screen = currentScreen()
const canvas = ref<HTMLElement | null>(null)
const tray = useTemplateRef<{ $el: HTMLElement }>('tray')
const canvasWidth = ref(0)
let observer: ResizeObserver | undefined
onMounted(() => {
  observer = new ResizeObserver(([entry]) => (canvasWidth.value = entry?.contentRect.width ?? 0))
  if (canvas.value) observer.observe(canvas.value)
})
onBeforeUnmount(() => observer?.disconnect())

/** Canvas pixels per screen point. */
const ratio = computed(() => canvasWidth.value / screen.width)

const shown = computed(() => OVERLAY_PANELS.filter(panel => props.settings[PANEL_KEY[panel]].enabled))
const hidden = computed(() => OVERLAY_PANELS.filter(panel => !props.settings[PANEL_KEY[panel]].enabled))

/** Each panel's size as drawn with its sample, before its own scale: what it takes in game. */
const measured = reactive<Partial<Record<OverlayPanel, Size>>>({})
function measure(panel: OverlayPanel, size: Size) {
  if (size.width > 0 && size.height > 0) measured[panel] = size
}
const scaleOf = (panel: OverlayPanel) => props.settings[PANEL_KEY[panel]].scale
const sizeOf = (panel: OverlayPanel) => panelSize(panel, scaleOf(panel), measured[panel])
const hud = computed(() => props.hud ?? DEFAULT_HUD)

/** A panel's box on the screen: the scoreboard's rows for the lane gold, its place for the others. */
function boxOf(panel: OverlayPanel): Box {
  if (onScoreboard(panel)) return platesBox(screen, hud.value, props.settings.scoreboardNudge, PANEL_WIDTHS[panel] * scaleOf(panel))
  const base = stackedOn(props.settings, panel)
  if (base) return stackedBox(boxOf(base), sizeOf(panel), screen)
  return panelBox(props.settings[PANEL_KEY[panel]], sizeOf(panel), screen)
}

/** How much a panel is shrunk to be drawn on the canvas: the screen's ratio and the panel's own scale. */
const zoom = (panel: OverlayPanel) => ratio.value * scaleOf(panel)

/** A panel's box on the canvas: its box on the screen, at the canvas's scale — nothing enlarged, so its edges are its edges. */
function drawnSize(panel: OverlayPanel) {
  const size = onScoreboard(panel) ? boxOf(panel) : sizeOf(panel)
  return { width: size.width * ratio.value, height: size.height * ratio.value }
}
function boxStyle(panel: OverlayPanel) {
  const box = boxOf(panel)
  const r = ratio.value
  return { left: `${box.x * r}px`, top: `${box.y * r}px`, width: `${box.width * r}px`, height: `${box.height * r}px` }
}

// The drag, by pointer events so it works the same from the screen and from the side. The pointer is
// read once a frame, against the canvas's and the side's boxes as they stood when the drag began, and
// the ghost follows it by a transform written onto it: the editor itself redraws only when the drag
// starts to move, or what the ghost is over changes — not on every pointer event.
interface Drag { panel: OverlayPanel, from: 'screen' | 'tray', grab: Point, start: Point, moved: boolean }
const drag = ref<Drag | null>(null)
/** What the ghost is over: the canvas, where it lands, or — from the screen — the side, where it goes off. */
const over = ref({ canvas: false, tray: false })
let pointer: Point = { x: 0, y: 0 }
let rects: { canvas: DOMRect | null, tray: DOMRect | null } = { canvas: null, tray: null }
let frame = 0
const ghostBox = useTemplateRef<HTMLElement>('ghostBox')

const inside = (rect: DOMRect | null, point: Point) =>
  !!rect && point.x >= rect.left && point.x <= rect.right && point.y >= rect.top && point.y <= rect.bottom
/** Far enough from where it was grabbed to be a drag rather than a click. */
const travelled = (current: Drag) => Math.hypot(pointer.x - current.start.x, pointer.y - current.start.y) > 3

function begin(panel: OverlayPanel, from: Drag['from'], event: PointerEvent) {
  if (event.button !== 0) return
  event.preventDefault()
  const size = drawnSize(panel)
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
  // From the screen the panel is held where it was grabbed; from the side, by its middle.
  const grab = from === 'screen'
    ? { x: event.clientX - rect.left, y: event.clientY - rect.top }
    : { x: size.width / 2, y: size.height / 2 }
  const point = { x: event.clientX, y: event.clientY }
  // The pointer stays the editor's for the whole gesture, wherever it goes: WebKit
  // otherwise hands a drag that leaves the panel to whatever is under it.
  ;(event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId)
  pointer = point
  rects = { canvas: canvas.value?.getBoundingClientRect() ?? null, tray: tray.value?.$el?.getBoundingClientRect() ?? null }
  over.value = { canvas: false, tray: false }
  drag.value = { panel, from, grab, start: point, moved: false }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', end)
  window.addEventListener('pointercancel', cancel)
}

function move(event: PointerEvent) {
  pointer = { x: event.clientX, y: event.clientY }
  if (!frame) frame = requestAnimationFrame(follow)
}

/** Once a frame: the drag starts moving, what it is over, where the ghost is drawn. */
function follow() {
  frame = 0
  let current = drag.value
  if (!current) return
  if (!current.moved && travelled(current)) drag.value = current = { ...current, moved: true }
  if (!current.moved) return
  const canvasOver = inside(rects.canvas, pointer)
  const trayOver = !canvasOver && current.from === 'screen' && inside(rects.tray, pointer)
  if (over.value.canvas !== canvasOver || over.value.tray !== trayOver) over.value = { canvas: canvasOver, tray: trayOver }
  if (ghostBox.value) ghostBox.value.style.transform = ghostAt(current)
}

function cancel() {
  window.removeEventListener('pointermove', move)
  window.removeEventListener('pointerup', end)
  window.removeEventListener('pointercancel', cancel)
  cancelAnimationFrame(frame)
  frame = 0
  drag.value = null
}

function end(event: PointerEvent) {
  const current = drag.value
  pointer = { x: event.clientX, y: event.clientY }
  cancel()
  if (!current) return
  // A release before the frame that would have seen the move is still a drag.
  if (!current.moved && !travelled(current)) {
    if (current.from === 'tray') emit('show', current.panel)
    return
  }
  if (inside(rects.canvas, pointer) && onScoreboard(current.panel)) {
    if (current.from === 'tray') emit('show', current.panel)
  }
  else if (inside(rects.canvas, pointer)) {
    // Where the drawn box's corner lands is where the panel's corner goes.
    const rect = rects.canvas!
    const origin = {
      x: (pointer.x - current.grab.x - rect.left) / ratio.value,
      y: (pointer.y - current.grab.y - rect.top) / ratio.value,
    }
    emit('place', current.panel, customAt(origin, sizeOf(current.panel), screen))
  }
  else if (current.from === 'screen' && inside(rects.tray, pointer)) {
    emit('hide', current.panel)
  }
}
onBeforeUnmount(cancel)

/** Where the ghost is drawn: under the pointer, held inside the canvas while over it, so it shows where it lands. */
function ghostAt(current: Drag) {
  const { width, height } = drawnSize(current.panel)
  let left = pointer.x - current.grab.x
  let top = pointer.y - current.grab.y
  const rect = rects.canvas
  if (rect && inside(rect, pointer)) {
    left = Math.min(Math.max(left, rect.left), rect.right - width)
    top = Math.min(Math.max(top, rect.top), rect.bottom - height)
  }
  return `translate3d(${left}px, ${top}px, 0)`
}

/** The panel under the pointer, while a drag moves. */
const ghost = computed(() => {
  const current = drag.value
  if (!current?.moved) return null
  const { width, height } = drawnSize(current.panel)
  return { panel: current.panel, over: over.value.canvas, dropping: over.value.tray, style: { width: `${width}px`, height: `${height}px`, transform: ghostAt(current) } }
})

/** Arrow keys move a focused panel by 1 % of the screen (Shift: 5 %). */
function nudge(panel: OverlayPanel, event: KeyboardEvent) {
  if (event.key === 'Delete' || event.key === 'Backspace') {
    event.preventDefault()
    emit('hide', panel)
    return
  }
  const steps: Record<string, Point> = { ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 }, ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 } }
  const step = steps[event.key]
  if (!step || onScoreboard(panel)) return
  event.preventDefault()
  const size = sizeOf(panel)
  const box = panelBox(props.settings[PANEL_KEY[panel]], size, screen)
  const by = event.shiftKey ? 0.05 : 0.01
  emit('place', panel, customAt({ x: box.x + step.x * by * screen.width, y: box.y + step.y * by * screen.height }, size, screen))
}
</script>

<template>
  <!--
    No native drag in the editor: in WebKit (the app's webview on macOS) pulling a
    panel's picture starts the browser's own drag of it, which cancels the pointer —
    the panel then never moves. Pictures are not draggable, nothing is selected.
  -->
  <div class="flex min-h-0 flex-1 select-none flex-col gap-3 [&_img]:[-webkit-user-drag:none]" @dragstart.prevent>
    <!-- Over the screen, one row of chips: at its side they left an empty column under a small picture. -->
    <OverlayHiddenPanels
      ref="tray"
      :hidden="hidden"
      :dragged="drag?.moved ? drag.panel : null"
      :dropping="!!ghost?.dropping"
      @grab="(panel, event) => begin(panel, 'tray', event)"
      @show="panel => emit('show', panel)"
    />
    <div class="mx-auto w-full" :style="{ maxWidth: `calc(60vh * ${screen.width / screen.height})` }">
      <div
        ref="canvas"
        class="relative w-full overflow-hidden rounded-lg ring-1 ring-default transition-colors"
        :class="[
          props.backdrop === 'light'
            ? 'bg-[radial-gradient(ellipse_at_40%_35%,#e2e8f0,#cbd5e1_70%)]'
            : 'bg-[radial-gradient(ellipse_at_40%_35%,var(--ui-bg-accented),var(--ui-bg-muted)_70%)]',
          ghost?.over && 'ring-primary/60',
        ]"
        :style="{ aspectRatio: `${screen.width} / ${screen.height}` }"
        :aria-label="t('overlay.editor.screen')"
      >
        <OverlayScreenHud :screen="screen" :scoreboard="settings.laneGold.enabled ? hud : null" />
        <!-- Subtle alignment centerlines while dragging a panel on the canvas. -->
        <template v-if="drag?.moved">
          <span class="pointer-events-none absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-primary/35" aria-hidden="true" />
          <span class="pointer-events-none absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-primary/35" aria-hidden="true" />
        </template>

        <div
          v-for="panel in shown"
          :key="panel"
          class="group absolute touch-none rounded-sm transition-opacity"
          :style="boxStyle(panel)"
        >
          <div
            class="size-full rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-primary"
            :class="[drag?.panel === panel && drag.moved ? 'opacity-25' : 'hover:ring-1 hover:ring-primary/60', onScoreboard(panel) ? 'cursor-default' : 'cursor-grab']"
            :style="drag?.panel === panel && drag.moved ? undefined : { opacity: effectiveOpacity }"
            tabindex="0"
            role="button"
            :aria-label="t(onScoreboard(panel) ? 'overlay.editor.panelOnScoreboard' : 'overlay.editor.panelMovable', { panel: OVERLAY_PANEL_INFO[panel].label })"
            @pointerdown="!onScoreboard(panel) && begin(panel, 'screen', $event)"
            @keydown="nudge(panel, $event)"
          >
            <OverlayPanelMock
              :panel="panel"
              :zoom="zoom(panel)"
              :chord="chords?.[panel]?.label"
              :height="onScoreboard(panel) ? boxOf(panel).height / scaleOf(panel) : undefined"
              :lanes="panel === 'item-value' ? !settings.laneGold.enabled : undefined"
              @measure="measure(panel, $event)"
            />
          </div>
          <button
            type="button"
            class="absolute -right-1.5 -top-1.5 z-10 flex size-4.5 items-center justify-center rounded-full bg-elevated text-muted opacity-0 shadow ring-1 ring-default transition hover:bg-error hover:text-white focus-visible:opacity-100 group-hover:opacity-100 group-focus-within:opacity-100"
            :aria-label="t('overlay.editor.remove', { panel: OVERLAY_PANEL_INFO[panel].label })"
            :title="t('overlay.editor.remove', { panel: OVERLAY_PANEL_INFO[panel].label })"
            @pointerdown.stop
            @click.stop="emit('hide', panel)"
          >
            <UIcon name="i-lucide-x" class="size-3" />
          </button>
        </div>

        <p v-if="!shown.length" class="absolute inset-0 flex items-center justify-center text-sm text-muted">
          {{ t('overlay.editor.empty') }}
        </p>
      </div>
    </div>

    <Teleport to="body">
      <div v-if="ghost" ref="ghostBox" class="pointer-events-none fixed left-0 top-0 z-50 rounded-sm shadow-lg ring-1 ring-primary" :style="{ ...ghost.style, opacity: ghost.dropping ? effectiveOpacity * 0.6 : effectiveOpacity }">
        <OverlayPanelMock
          :panel="ghost.panel"
          :zoom="zoom(ghost.panel)"
          :height="onScoreboard(ghost.panel) ? boxOf(ghost.panel).height / scaleOf(ghost.panel) : undefined"
          @measure="measure(ghost.panel, $event)"
        />
      </div>
    </Teleport>
  </div>
</template>
