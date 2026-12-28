import type { LoadingSnapshot, LoadingUpdate } from '~/types/loading'

async function retryOnce<T>(read: () => Promise<T>) {
  try {
    return await read()
  }
  catch {
    return read()
  }
}

/** A gap needs a snapshot. Compare snapshots too: an event can overtake the initial read. */
export function nextRoster(current: LoadingSnapshot, update: LoadingUpdate): LoadingSnapshot | null {
  if (update.generation < current.generation || (update.generation === current.generation && update.revision <= current.revision)) return current
  if ('players' in update) return update
  if (!('player' in update) || update.generation !== current.generation || update.revision !== current.revision + 1 || !current.players[update.index]) return null
  const players = current.players.slice()
  players[update.index] = update.player
  return { generation: update.generation, revision: update.revision, platformId: update.platformId, players }
}

/**
 * The loading screen's roster (#1753) as the shell reads it through the
 * player's own client: the ten players, then each one's form as its history
 * lands (`src-tauri/src/loading.rs`). Subscribe before reading on mount.
 * In a browser-only `npm run dev`, the "In game ·
 * loading" scenario stands in (`utils/loading-dev.ts`).
 */
export function useLoadingPlayers() {
  const view = useState<LoadingSnapshot>('loading-players', () => ({ generation: -1, revision: 0, players: [], platformId: '' }))
  const connection = useState<'idle' | 'connecting' | 'listening' | 'stale'>('loading-players-connection', () => 'idle')

  onMounted(async () => {
    if (connection.value === 'connecting' || connection.value === 'listening') return
    const subscribed = connection.value === 'stale'
    connection.value = 'connecting'
    try {
      if (insideTauri()) {
        const { invoke } = await import('@tauri-apps/api/core')
        const { listen } = await import('@tauri-apps/api/event')
        function apply(update: LoadingUpdate) {
          const next = nextRoster(view.value, update)
          if (!next) return false
          if (next !== view.value) view.value = next
          return true
        }
        // One read covers a burst of gaps. If both attempts fail, a later
        // mount can refresh the roster without adding another listener.
        let reading: Promise<void> | undefined
        function snapshot() {
          reading ??= retryOnce(() => invoke<LoadingSnapshot>('loading_players'))
            .then((value) => {
              apply(value)
              connection.value = 'listening'
            })
            .catch(() => { connection.value = 'stale' })
            .finally(() => { reading = undefined })
          return reading
        }
        async function receive(update: LoadingUpdate) {
          if (apply(update)) return
          if (reading) await reading
          if (!apply(update)) await snapshot()
        }
        if (!subscribed) await retryOnce(() => listen<LoadingUpdate>('loading://players', event => void receive(event.payload)))
        await snapshot()
      }
      else if (import.meta.dev) {
        const { devLoadingView } = await import('~/utils/loading-dev')
        view.value = { ...devLoadingView(), generation: 0, revision: 0 }
        connection.value = 'listening'
      }
    }
    catch {
      connection.value = subscribed ? 'stale' : 'idle'
    }
  })

  return { view }
}
