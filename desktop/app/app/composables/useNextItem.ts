import type { Ref } from 'vue'
import type { GameState } from '~/types/game'
import type { NextItemResponse } from '~/utils/next-item'
import { nextItemRequest, nextItemSignature, noteNewItems } from '~/utils/next-item'

/** A purchase often lands as several readings (component, then the combine); wait for the inventory to settle. */
const SETTLE_MS = 600
/** A failed read is asked again after these waits, then left until the next change: the game moving is otherwise the only trigger. */
const RETRY_MS = [2000, 5000, 15000]

/**
 * The next item to complete in the running game (#1751), from the mains'
 * measured choices (`POST /champions/{id}/next-item`, #1749).
 *
 * Asked again whenever an item changes hands anywhere on the board — never on
 * a timer: the answer depends on our build and on what the game looks like,
 * and nothing else moves it. A request still out when the next one is due is
 * dropped rather than waited for. A read that failed is retried a few times,
 * so one dropped request does not leave the panel offline until the next purchase.
 */
export function useNextItem(game: Ref<GameState | null>) {
  const { champions } = useChampionStatics()

  const answer = ref<NextItemResponse | null>(null)
  // In a browser-only `npm run dev`, a dev scenario may carry the answer (#2183).
  const devAnswer = import.meta.dev && !insideTauri() ? useDevScenarios().nextItem : null
  const pending = ref(false)
  const failed = ref(false)
  /** What the last failed read said, for the panel to show beside "unreachable". */
  const failure = ref<string | null>(null)

  /** The order our items appeared in, kept for this game only. */
  const order = useState<number[]>('next-item-order', () => [])
  /** The game the order belongs to: who we are, on what, and the latest game time it saw. */
  const orderOf = useState<{ owner: string, gameTime: number } | null>('next-item-order-of', () => null)

  const idByAlias = computed(() => {
    const map = new Map<string, number>()
    for (const champion of champions.value.values()) map.set(champion.alias.toLowerCase(), champion.id)
    return map
  })
  const championIdOf = (alias: string) => idByAlias.value.get(alias.toLowerCase()) ?? null

  // A new game starts a new order. The same player on the same champion twice
  // in a row is the common case, so the owner alone cannot tell two games
  // apart: the game ending (no state) or its clock going back both can.
  watch(game, (current) => {
    const me = current?.players.find(player => player.isMe)
    if (!current || !me) {
      orderOf.value = null
      order.value = []
      return
    }
    const owner = `${me.riotId}|${me.champion}`
    if (orderOf.value?.owner !== owner || current.gameTime < orderOf.value.gameTime) order.value = []
    orderOf.value = { owner, gameTime: current.gameTime }
    order.value = noteNewItems(order.value, me.items.map(item => item.itemId))
  }, { immediate: true, flush: 'sync' })

  let generation = 0
  let settle: ReturnType<typeof setTimeout> | undefined
  let controller: AbortController | undefined

  let retries = 0

  function invalidate() {
    generation++
    clearTimeout(settle)
    controller?.abort()
    pending.value = false
  }

  async function ask() {
    const current = game.value
    const request = current ? nextItemRequest(current, order.value, championIdOf) : null
    if (!request) {
      answer.value = null
      return
    }
    if (devAnswer?.value) {
      answer.value = devAnswer.value
      failed.value = false
      return
    }
    const mine = ++generation
    controller?.abort()
    controller = new AbortController()
    pending.value = true
    try {
      const response = await apiPost<NextItemResponse>(`/champions/${request.championId}/next-item`, request.body, {}, { signal: controller.signal, background: true })
      if (mine !== generation) return
      answer.value = response
      failed.value = false
      failure.value = null
      retries = 0
    }
    catch (error) {
      if (mine !== generation) return
      failed.value = true
      failure.value = String(error)
      console.warn('next-item read failed', error)
      const wait = RETRY_MS[retries++]
      if (wait !== undefined) {
        clearTimeout(settle)
        settle = setTimeout(ask, wait)
      }
    }
    finally {
      if (mine === generation) pending.value = false
    }
  }

  watch(
    () => (game.value ? `${nextItemSignature(game.value)}#${idByAlias.value.size}` : ''),
    (signature, previous) => {
      // Retire the old read before the settling delay. Even an error can otherwise
      // cancel the new timer by scheduling a retry of the old inventory.
      const warm = !!answer.value
      invalidate()
      answer.value = null
      failure.value = null
      failed.value = false
      retries = 0
      if (!signature) return
      // Once the board is cached, recalculate immediately without flashing a skeleton.
      if (warm || !previous) void ask()
      else settle = setTimeout(ask, SETTLE_MS)
    },
    { immediate: true, flush: 'sync' },
  )

  onScopeDispose(invalidate)

  return { answer, pending, failed, failure, order }
}
