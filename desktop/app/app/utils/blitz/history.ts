import type { PlayerGame } from '~/types/record'

/** One match the shell read (`blitz_history.rs`): its game, null where it could not be read. */
interface HistoryGameRead { id: string, game: PlayerGame | null }

/**
 * How long the last games may trail the command's answer: the channel's
 * messages and the answer travel apart, and the shell sends one per id —
 * past this, an id that never came counts as unread rather than holding the step.
 */
const TRAIL_MS = 2000

/**
 * The player's games of `ids` on Blitz, read and reduced by the shell
 * (`blitz_history_games`), each sent on a channel as it lands: the page gets
 * the games, never the match and timeline behind each, hundreds of KB the
 * two. In the ids' order, null where one could not be read. Inside Tauri only:
 * `npm run dev` reads each itself (`readHistoryGame`).
 */
export async function readHistoryGames(puuid: string, ids: string[]): Promise<(PlayerGame | null)[]> {
  if (!ids.length) return []
  const { Channel, invoke } = await import('@tauri-apps/api/core')
  const landed = new Map<string, PlayerGame | null>()
  const wanted = new Set(ids).size
  let all: () => void = () => {}
  const allLanded = new Promise<void>(resolve => (all = resolve))
  const channel = new Channel<HistoryGameRead>((read) => {
    landed.set(read.id, read.game)
    if (landed.size >= wanted) all()
  })
  await invoke('blitz_history_games', { puuid, matchIds: ids, onGame: channel })
  let timer: ReturnType<typeof setTimeout> | undefined
  await Promise.race([allLanded, new Promise<void>(resolve => (timer = setTimeout(resolve, TRAIL_MS)))])
  clearTimeout(timer)
  return ids.map(id => landed.get(id) ?? null)
}
