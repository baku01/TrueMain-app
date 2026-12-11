import type { AppState, Screen } from '~/types/lcu'
import { EMPTY_STATE } from '~/types/lcu'

/**
 * Whether the shell is hosting us, rather than a plain browser.
 *
 * The test is on `__TAURI_INTERNALS__` rather than a try/catch around the
 * first call, so a genuine failure inside Tauri still surfaces instead of
 * looking like "not running under Tauri".
 */
export function insideTauri() {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
}

/**
 * The app's state, pushed from Rust.
 *
 * Runs in a plain browser too: `npm run dev` outside Tauri opens on a dev
 * scenario, which is how the UI is worked on without League installed.
 */
/** The broadcast channel the draft simulator plays the client on, for the app in a browser tab (development only). */
export const SIM_CHANNEL = 'truemain-lcu-sim'

export function useLcuState() {
  const state = useState<AppState>('lcu-state', () => ({ ...EMPTY_STATE }))
  const ready = useState<boolean>('lcu-ready', () => false)
  // Every component that reads the state calls this; only the first one —
  // `app.vue`, which lives as long as the window — subscribes.
  const subscribed = useState<boolean>('lcu-subscribed', () => false)

  if (!subscribed.value) {
    subscribed.value = true
    onMounted(subscribe)
  }

  async function subscribe() {
    if (!insideTauri()) {
      if (import.meta.dev) {
        const { load, select } = useDevScenarios()
        await load()
        select(new URLSearchParams(window.location.search).get('scenario') ?? '')
        // The draft simulator open in another tab plays the client for this one (`/dev/draft-sim`) — not for itself.
        if (window.location.hash.startsWith('#/dev/')) return void (ready.value = true)
        const channel = new BroadcastChannel(SIM_CHANNEL)
        channel.onmessage = (event) => {
          if (event.data?.state) state.value = markRaw(event.data.state as AppState)
        }
        channel.postMessage({ hello: true })
      }
      ready.value = true
      return
    }

    const { invoke } = await import('@tauri-apps/api/core')
    const { listen } = await import('@tauri-apps/api/event')

    // Subscribe before the first read, or a change landing between the two
    // would be lost and the shell would sit on a stale state. Never unlistened:
    // the state is the window's, for its whole life, whichever component asked first.
    // Every push replaces it whole, the draft's timer included, so it is held raw:
    // no proxy over the draft's slots, and its readers follow the replacement.
    await listen<AppState>('lcu://state', (event) => {
      state.value = markRaw(event.payload)
    })

    state.value = markRaw(await invoke<AppState>('current_state'))
    ready.value = true
  }

  /**
   * Which screen to show. Mirrors `AppState::screen()` in Rust, which is the
   * authority — this exists so the frontend does not round-trip on every
   * render, not to hold a second copy of the rule.
   */
  const screen = computed<Screen>(() => {
    if (!state.value.connected) return 'no-client'
    switch (state.value.phase) {
      case 'ChampSelect': return 'draft'
      case 'InProgress': return 'in-game'
      // A queue with no champion select picks in the lobby, through the queue and the ready check.
      case 'Lobby':
      case 'Matchmaking':
      case 'ReadyCheck': return state.value.lobby ? 'lobby' : 'dashboard'
      default: return 'dashboard'
    }
  })

  return { state, screen, ready }
}
