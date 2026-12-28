import type { Outcome, Shown } from '~/utils/jev-answers'
import { IDLE, answerMemory } from '~/utils/jev-answers'
import { failureOf } from '~/utils/jev-ask'

/** Whose answer it is (`id`) and the board it is asked on (`key`, only what Jev reads of it). */
export interface AnswerSubject { id: string, key: string }

/**
 * A Jev answer on screen for the subject on screen (`utils/jev-answers`): kept
 * per subject for this champion select, shown `stale` once the board it was
 * asked on moved, and asked once at a time — `loading` is set before anything
 * is awaited, so a double click pays once. An ask that ends `idle` was
 * stopped by the player (`useJevPick`): the answer it was to replace stays on
 * screen, marked `previous`, for as long as the board is the one it was on.
 */
export function useJevAnswer<T>(subject: () => AnswerSubject | null) {
  const memory = answerMemory<T>()
  const shown = shallowRef<Shown<T> & { previous?: boolean }>(IDLE)
  /** The subjects whose answer is the one a stopped ask was to replace. */
  const kept = new Set<string>()

  function refresh() {
    const current = subject()
    if (!current) {
      shown.value = IDLE
      return
    }
    const next = memory.shown(current.id, current.key)
    if (!kept.has(current.id) || next.status === 'loading') shown.value = next
    else shown.value = next.stale ? IDLE : { ...next, previous: true }
  }
  watch(() => {
    const current = subject()
    return current ? `${current.id}\n${current.key}` : ''
  }, refresh)

  /** Asks for the subject on screen; `work` reads the board before its first await, and its outcome is kept for that board. */
  async function run(work: () => Promise<Outcome<T>>) {
    const current = subject()
    if (!current) return
    const before = memory.shown(current.id, current.key)
    if (!memory.start(current.id)) return
    kept.delete(current.id)
    refresh()
    let outcome: Outcome<T>
    try {
      outcome = await work()
    }
    catch (error) {
      outcome = { status: 'error', failure: failureOf(error) }
    }
    if (outcome.status === 'idle' && before.status === 'ready' && !before.stale) {
      outcome = before
      kept.add(current.id)
    }
    memory.settle(current.id, current.key, outcome)
    refresh()
  }

  return {
    status: computed(() => shown.value.status),
    answer: computed(() => shown.value.answer),
    failure: computed(() => shown.value.failure),
    partial: computed(() => shown.value.partial),
    stale: computed(() => shown.value.status !== 'loading' && shown.value.stale),
    previous: computed(() => !!shown.value.previous),
    run,
  }
}
