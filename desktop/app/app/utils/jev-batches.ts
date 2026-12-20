import type { JevQuestion } from '~/utils/jev'
import type { Request } from '~/utils/jev-read'
import { jevModel, LOCAL_BATCH, LOCAL_MODEL } from '~/utils/jev'

/**
 * What a request is estimated to cost against Jev's context limits
 * (docs.typesafe.ai/models#context-length: 64k tokens a request, 32k the
 * state and any one question): its JSON at `CHARS_PER_TOKEN`, and each
 * question's own share of what Jev adds to it (`QUESTION_TOKENS`). Both on
 * the high side: over 315 requests of `tools/jev-calibrate.mjs` (2026-12-11,
 * jev-1.14.0), `usage.input_tokens` came to 3.8–4.7 characters a token and
 * 43–87 tokens a question, never more than 0.66 of this estimate.
 */
export const CHARS_PER_TOKEN = 3.5
export const QUESTION_TOKENS = 250
export const tokensOf = (value: unknown) => Math.ceil(JSON.stringify(value ?? '').length / CHARS_PER_TOKEN)

/**
 * What one request may carry: well under the 64k per-request context, and
 * under the shell's 200 KiB body (`src-tauri/src/jev.rs`) — a question now
 * carries its subject (`about`), so the questions, not the state, fill it.
 */
export const REQUEST_TOKENS = 40_000

/**
 * Requests split so none carries more than `size` questions nor, by its
 * estimate (`tokensOf`), more than `tokens`; each part keeps the whole state.
 * A question too large for a part alone still goes, alone. The local model
 * takes smaller parts (`LOCAL_BATCH`).
 */
export function batches(request: Request, size = jevModel() === LOCAL_MODEL ? LOCAL_BATCH : 150, tokens = REQUEST_TOKENS): Request[] {
  const entries = Object.entries(request.questions)
  if (!entries.length) return []
  const base = tokensOf(request.state)
  const parts: Request[] = []
  let current: [string, JevQuestion][] = []
  let used = base
  for (const entry of entries) {
    const cost = tokensOf(entry[1]) + QUESTION_TOKENS
    if (current.length && (current.length >= size || used + cost > tokens)) {
      parts.push({ state: request.state, questions: Object.fromEntries(current) })
      current = []
      used = base
    }
    current.push(entry)
    used += cost
  }
  parts.push(current.length === entries.length ? request : { state: request.state, questions: Object.fromEntries(current) })
  return parts
}
