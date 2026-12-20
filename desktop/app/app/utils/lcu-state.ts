import type { Ref } from 'vue'
import { shallowReactive } from 'vue'
import type { AppState, DraftState } from '~/types/lcu'
import { sameShape } from '~/utils/stable'

/** The states `holdAppState` made: patched in place by `applyAppState` rather than replaced. */
const held = new WeakSet<object>()

/**
 * The app's state as the window holds it: one object for the window's life,
 * reactive key by key and no deeper — the shell's values under it stay plain
 * data, as the shell sent them.
 */
export function holdAppState(state: AppState): AppState {
  const holder = shallowReactive({ ...state, draft: holdDraft(state.draft) })
  held.add(holder)
  return holder
}

function holdDraft(draft: DraftState | null): DraftState | null {
  return draft ? shallowReactive({ ...draft }) : null
}

/** Set every key of `next` whose value reads differently, by shape; drop the ones it no longer has. */
function patch<T extends object>(target: T, next: T, skip?: keyof T) {
  const into = target as Record<string, unknown>
  const from = next as Record<string, unknown>
  for (const key of Object.keys(into)) {
    if (!(key in from)) Reflect.deleteProperty(into, key)
  }
  for (const [key, value] of Object.entries(from)) {
    if (key !== skip && !sameShape(into[key], value)) into[key] = value
  }
}

/**
 * Take a state the shell pushed. The shell pushes the whole state on every
 * change — in champion select, on every hover and with the timer's every move
 * — so replacing it would re-run everything derived from any part of it: the
 * pool, the mastery, the picks, the rows, the suggestions' scores. Patched in
 * place instead, a part that reads the same keeps its value, by identity, and
 * only the readers of what moved run again: a push that moves the timer
 * reaches the clock alone. The draft is patched the same way while champion
 * select lasts, and held anew when one starts.
 */
export function applyAppState(state: Ref<AppState>, next: AppState) {
  const current = state.value
  if (!held.has(current)) {
    state.value = holdAppState(next)
    return
  }
  patch(current, next, 'draft')
  if (current.draft && next.draft) patch(current.draft, next.draft)
  else if (current.draft !== next.draft) current.draft = holdDraft(next.draft)
}
