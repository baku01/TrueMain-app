/**
 * How long the local model takes on this computer, and the player's say over a
 * long read: without a graphics card it reads on a processor, for minutes. A
 * read projected past `ASK_ABOVE_MS` waits for the player before its next
 * batch — at once where this computer was measured before, else as soon as
 * this read is. A read whose first batch runs past its time limit ends there.
 */

export const ASK_ABOVE_MS = 60_000
const PACE_KEY = 'truemain-jev-local-pace'

/** Where a local read stands. */
export interface LocalReading {
  done: number
  asked: number
  /** The minutes still to go, while the player is asked whether to go on. */
  waiting: number | null
}

/** What `askBatches` tells a local read, and passes each batch through. */
export interface LocalRead {
  count: (asked: number, done: number) => void
  turn: <T>(questions: number, work: () => Promise<T>) => Promise<T>
}

/** What a question took the last time it was measured on this computer, in ms; null before that. */
export function knownPace(): number | null {
  const stored = Number(globalThis.localStorage?.getItem?.(PACE_KEY))
  return Number.isFinite(stored) && stored > 0 ? stored : null
}

/** The first batch read after the app starts loads the model too: its time is not the pace. */
let loaded = false

/** One read: its progress shown, its pace measured and kept, the player asked once. `signal` aborted stops it. */
export function localRead(signal: AbortSignal, show: (reading: LocalReading) => void, now: () => number = () => performance.now()) {
  const reading: LocalReading = { done: 0, asked: 0, waiting: null }
  const publish = () => {
    if (!signal.aborted) show({ ...reading })
  }
  let agreed = false
  let answered: (() => void) | null = null
  let spent = 0
  let measured = 0
  let cameBack = false
  /** The overrun that ended the read, told for each batch left. */
  let tooSlow: unknown = null

  function measure(questions: number, ms: number) {
    spent += ms
    measured += questions
    if (spent > 0) globalThis.localStorage?.setItem?.(PACE_KEY, String(spent / measured))
  }

  /** Holds the next batch until the player goes on (`resume`) or stops (`signal`). */
  const hold = (ms: number) => new Promise<void>((resolve) => {
    const end = () => {
      signal.removeEventListener('abort', end)
      answered = null
      reading.waiting = null
      publish()
      resolve()
    }
    signal.addEventListener('abort', end)
    answered = end
    reading.waiting = Math.max(1, Math.round(ms / 60_000))
    publish()
  })

  return {
    count(asked: number, done: number) {
      reading.asked += asked
      reading.done += done
      publish()
    },
    async turn<T>(questions: number, work: () => Promise<T>): Promise<T> {
      if (tooSlow) throw tooSlow
      const pace = measured ? spent / measured : knownPace()
      const left = pace === null ? 0 : pace * (reading.asked - reading.done)
      if (!agreed && !signal.aborted && left > ASK_ABOVE_MS) await hold(left)
      const cold = !loaded
      const started = now()
      try {
        const result = await work()
        loaded = true
        cameBack = true
        if (!cold) measure(questions, now() - started)
        return result
      }
      catch (error) {
        // A batch past its time limit says how slow this computer is, one that loaded the model too: any
        // other failure says nothing. With none back yet, those left would take as long each: not sent.
        if (/local Jev timed out/.test(String(error))) {
          loaded = true
          measure(questions, now() - started)
          if (!cameBack) tooSlow = error
        }
        throw error
      }
    },
    resume() {
      agreed = true
      answered?.()
    },
  }
}
