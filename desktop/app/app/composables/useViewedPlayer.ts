import type { RankHistoryEntry } from '#shared/types/rank-history'
import type { PlayerGame, PlayerRecord } from '~/types/record'
import type { PlayerAccount } from '~/utils/blitz/player'
import { homeRegionOf, platformOf, readPlayerAccount, splitRiotId } from '~/utils/blitz/player'
import { profileMatchIds, rankedOf, readProfileGames } from '~/utils/blitz/profile'
import { readOpggProfile } from '~/utils/sources/opgg-profile'

const PAGE = 10

/**
 * Another player on the dashboard — clicked in a game, or found by the
 * search: their account and ranks, then their games ten at a time, read from
 * Blitz, and their LP over recent weeks from op.gg. The same shape the
 * player's own record has (`usePlayerRecord`), so the dashboard draws either.
 * Without a region the one their games are played on is found.
 */
export function useViewedPlayer(target: Ref<{ riotId: string, region: string | null } | null>) {
  const account = shallowRef<PlayerAccount | null>(null)
  const region = ref<string | null>(null)
  const record = shallowRef<PlayerRecord | null>(null)
  const games = shallowRef<PlayerGame[]>([])
  const rankHistory = shallowRef<RankHistoryEntry[]>([])
  const status = ref<'idle' | 'pending' | 'ready' | 'error' | 'missing'>('idle')
  const loadingOlder = ref(false)
  const ids = shallowRef<string[]>([])
  /** The next match id to read: a match without the player is skipped, so it runs ahead of the games held. */
  const next = ref(0)
  let read = 0

  async function load() {
    const mine = ++read
    const current = target.value
    region.value = null
    loadingOlder.value = false
    const parts = current ? splitRiotId(current.riotId) : null
    account.value = null
    record.value = null
    games.value = []
    rankHistory.value = []
    ids.value = []
    next.value = 0
    if (!current || !parts?.gameName || !parts.tagLine) {
      status.value = current ? 'missing' : 'idle'
      return
    }
    status.value = 'pending'
    try {
      const home = current.region ?? await homeRegionOf(parts.gameName, parts.tagLine) ?? 'br'
      if (mine !== read) return
      const found = await trackLoad(readPlayerAccount(home, parts.gameName, parts.tagLine))
      if (mine !== read) return
      if (!found) {
        status.value = 'missing'
        return
      }
      region.value = home
      account.value = found
      const matches = await profileMatchIds(home, parts.gameName, parts.tagLine)
      if (mine !== read) return
      const first = await trackLoad(readProfileGames(matches, found.puuid, 0, PAGE))
      if (mine !== read) return
      ids.value = matches
      next.value = PAGE
      games.value = first
      record.value = { platformId: platformOf(home), ranked: rankedOf(found), backgroundSkinId: null, games: first }
      status.value = 'ready'
      // The LP curve is op.gg's; the profile stands without it.
      readOpggProfile(home, parts.gameName, parts.tagLine)
        .then((profile) => {
          if (mine === read) rankHistory.value = profile?.lpHistory ?? []
        })
        .catch(() => {})
    }
    catch {
      if (mine === read) status.value = 'error'
    }
  }

  const hasOlder = computed(() => status.value === 'ready' && next.value < ids.value.length)

  async function loadOlder() {
    const found = account.value
    if (!found || loadingOlder.value || !hasOlder.value) return
    const mine = read
    const begin = next.value
    loadingOlder.value = true
    try {
      const more = await readProfileGames(ids.value, found.puuid, begin, PAGE)
      if (mine !== read || next.value !== begin) return
      next.value = begin + PAGE
      games.value = [...games.value, ...more]
    }
    catch {
      // Stop automatic read-ahead for this profile until the next refresh.
      if (mine === read) ids.value = []
    }
    finally {
      if (mine === read) loadingOlder.value = false
    }
  }

  watch(() => (target.value ? `${target.value.riotId}|${target.value.region ?? ''}` : ''), () => void load(), { immediate: true, flush: 'sync' })

  return { account, region, record, games, rankHistory, status, hasOlder, loadingOlder, loadOlder, refresh: load }
}
