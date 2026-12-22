<script setup lang="ts">
import { OVERLAY_PANEL_INFO, OVERLAY_PANELS, PANEL_KEY } from '~/types/overlay'
import { numberLocale } from '#shared/utils/number-locale'

/**
 * The running game. The gameflow phase opens this page on its own when a game
 * starts (`app.vue`), and the shell reads the game through its own API while
 * it runs (`useLiveGame`). Outside a game the page waits for the next one.
 *
 * In development a game can be played from a recorded tape without League —
 * `/dev/game-sim`, or `TRUEMAIN_LCU_REPLAY` (desktop/README.md).
 *
 * The in-game overlay is set up on its own page (`/overlay`), linked from
 * here: the page that shows the same panels in this window.
 */
const { state, screen } = useLcuState()
const { game, sync } = useLiveGame()
const { view: loading } = useLoadingPlayers()
/** Each lane's edge (#1863), drawn on the board while the game loads. */
const edges = useLaneEdges(() => loading.value.players)
const { view: overlay } = useGameOverlay()
const { t } = useT()

const overlayStatus = computed(() => {
  const view = overlay.value
  if (!view) return null
  if (!view.supported) return t('game.overlay.unsupported')
  if (!view.settings.enabled) return t('game.overlay.off')
  // Each chord with the panels it brings up, as the player presses it (#1915).
  const byChord = new Map<string, { how: string, chord: string, panels: string[] }>()
  for (const panel of OVERLAY_PANELS) {
    const panelSettings = view.settings[PANEL_KEY[panel]]
    const chord = view.chords[panel]
    if (!panelSettings.enabled || !chord || panelSettings.trigger.kind === 'always') continue
    const how = panelSettings.trigger.kind === 'toggle' ? 'game.overlay.chordToggles' : 'game.overlay.chordShows'
    const key = `${how}:${chord.label}`
    const entry = byChord.get(key) ?? { how, chord: chord.label, panels: [] }
    entry.panels.push(OVERLAY_PANEL_INFO[panel].label.toLowerCase())
    byChord.set(key, entry)
  }
  const list = new Intl.ListFormat(numberLocale(), { type: 'conjunction' })
  const keys = [...byChord.values()].map(({ how, chord, panels }) => t(how, { chord, panel: list.format(panels) }))
  return keys.length
    ? t('game.overlay.statusKeys', { keys: keys.join(', '), shortcut: view.shortcut })
    : t('game.overlay.status', { shortcut: view.shortcut })
})

const waiting = computed(() => {
  if (screen.value === 'in-game') {
    return {
      title: t('game.waiting.loading.title'),
      body: t('game.waiting.loading.body'),
    }
  }
  return {
    title: t('game.waiting.none.title'),
    body: state.value.connected
      ? t('game.waiting.none.connected')
      : t('game.waiting.none.disconnected'),
  }
})
</script>

<template>
  <div class="h-full">
    <GameScreen v-if="screen === 'in-game' && game" :game="game" :sync="sync" :lines="loading.players" :platform-id="loading.platformId">
      <template #actions>
        <UButton icon="i-lucide-layers" color="neutral" variant="ghost" size="sm" to="/overlay" :aria-label="t('game.overlay.settings')" :title="t('game.overlay.settings')" />
      </template>
    </GameScreen>

    <div v-else class="relative flex h-full flex-col items-center justify-center gap-5 overflow-hidden px-8 text-center">
      <ChampionArt :alias="backdropAlias()" fade="vignette" position="60% 25%" class="opacity-40" />
      <span v-if="state.connected || screen === 'in-game'" class="relative flex size-3 items-center justify-center">
        <span class="absolute inline-flex size-full animate-tm-pulse rounded-full bg-primary" />
        <span class="relative inline-flex size-1.5 rounded-full bg-primary" />
      </span>
      <span v-else class="relative flex size-9 items-center justify-center rounded-full bg-warning/15 text-warning ring-1 ring-warning/30">
        <UIcon name="i-lucide-unplug" class="size-4" />
      </span>
      <div class="relative space-y-2">
        <h1 class="text-2xl font-semibold tracking-tight text-highlighted">{{ waiting.title }}</h1>
        <p class="max-w-sm text-sm text-muted">{{ waiting.body }}</p>
      </div>
      <LoadingBoard v-if="screen === 'in-game' && loading.players.length" :players="loading.players" :edges="edges" class="surface surface-blur relative w-full max-w-2xl rounded-xl p-3 text-left" />
      <div v-if="overlayStatus" class="relative mt-4 flex items-center gap-3 rounded-lg bg-elevated/60 py-1.5 pl-3 pr-1.5 ring-1 ring-default">
        <UIcon name="i-lucide-layers" class="size-4 text-primary" />
        <span class="text-xs text-muted">{{ overlayStatus }}</span>
        <UButton :label="t('game.overlay.customize')" color="neutral" variant="ghost" size="xs" to="/overlay" />
      </div>
    </div>
  </div>
</template>
