import type { PickSubject } from '~/composables/useJevPick'
import type { JevQuestion } from '~/utils/jev'
import { computed, effectScope, nextTick, ref, shallowRef, watch } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { answerMemory } from '~/utils/jev-answers'
import { judgeable, pickBoardKey } from '~/utils/jev-read-pick'

const jevMock = vi.hoisted(() => ({
  askJev: vi.fn(async (_state: unknown, questions: Record<string, JevQuestion>) => ({
    model: 'jev-test',
    answers: Object.fromEntries(Object.keys(questions).map(name => [name, { type: 'score', score: 2, confidence: 1, probabilities: {} }])),
    usage: null,
    dropped: [],
  })),
  jevProvider: { value: 'typesafe' },
  jevKeyStatus: vi.fn(async () => ({ set: true, hint: '1234', provider: 'typesafe' })),
  JEV_MODEL: 'jev-test', jevReady: (status: { set: boolean, ready?: boolean }) => status.ready ?? status.set,
}))
vi.mock('~/utils/jev', () => jevMock)
/** The champions whose English kit did not come in. */
const missingKits = new Set<number>()

beforeEach(async () => {
  vi.stubGlobal('computed', computed)
  vi.stubGlobal('ref', ref)
  vi.stubGlobal('shallowRef', shallowRef)
  vi.stubGlobal('watch', watch)
  vi.stubGlobal('useJevAnswer', (await import('~/composables/useJevAnswer')).useJevAnswer)
  vi.stubGlobal('useChampionStatics', () => ({ patch: ref('16.22') }))
  vi.stubGlobal('useChampionTexts', () => ({ textOf: (id: number) => (missingKits.has(id) ? { id, name: `C${id}`, classes: [], kit: [] } : { id, name: `C${id}`, classes: [], kit: [{ key: 'Q', name: 'Q', description: 'q' }] }), loadAll: async () => {} }))
  vi.stubGlobal('useJevEnemies', () => ({
    load: async () => {},
    read: async () => ({ answers: {}, models: [], coverage: { asked: 0, answered: 0 }, failure: null }),
    assess: () => ({ team: {}, lane: {}, readings: [], dues: [] }),
  }))
  jevMock.askJev.mockClear()
  jevMock.jevKeyStatus.mockClear()
  missingKits.clear()
})
afterEach(() => vi.unstubAllGlobals())

describe('answerMemory', () => {
  it('marks an answer stale on another board instead of dropping it, and keeps each subject\'s own', () => {
    const memory = answerMemory<string>()
    expect(memory.start('103:MIDDLE')).toBe(true)
    // A second click while the first ask is out pays nothing.
    expect(memory.start('103:MIDDLE')).toBe(false)
    expect(memory.shown('103:MIDDLE', 'board-1').status).toBe('loading')
    memory.settle('103:MIDDLE', 'board-1', { status: 'ready', answer: 'ahri build' })
    expect(memory.shown('103:MIDDLE', 'board-1')).toMatchObject({ status: 'ready', answer: 'ahri build', stale: false })
    expect(memory.shown('103:MIDDLE', 'board-2')).toMatchObject({ status: 'ready', answer: 'ahri build', stale: true })
    // Another champion has nothing of its own; ours is still there.
    expect(memory.shown('61:MIDDLE', 'board-2')).toMatchObject({ status: 'idle', answer: null })
    expect(memory.shown('103:MIDDLE', 'board-1').answer).toBe('ahri build')
  })
})

describe('useJevAnswer', () => {
  it('restores the answer of the subject that comes back, stale if the board moved, and asks once per double click', async () => {
    const { useJevAnswer } = await import('~/composables/useJevAnswer')
    const subject = ref({ id: '103:MIDDLE', key: 'a' })
    const jev = useJevAnswer<string>(() => subject.value)
    let release = () => {}
    const work = vi.fn(() => new Promise<{ status: 'ready', answer: string }>((resolve) => {
      release = () => resolve({ status: 'ready', answer: 'ours' })
    }))
    const first = jev.run(work)
    const second = jev.run(work)
    expect(jev.status.value).toBe('loading')
    release()
    await Promise.all([first, second])
    expect(work).toHaveBeenCalledTimes(1)
    expect(jev.answer.value).toBe('ours')

    // Peeking at another champion's build: its own (none yet), then ours again.
    subject.value = { id: '61:MIDDLE', key: 'a' }
    await nextTick()
    expect(jev.status.value).toBe('idle')
    subject.value = { id: '103:MIDDLE', key: 'a' }
    await nextTick()
    expect(jev.status.value).toBe('ready')
    expect(jev.stale.value).toBe(false)
    subject.value = { id: '103:MIDDLE', key: 'b' }
    await nextTick()
    expect(jev.answer.value).toBe('ours')
    expect(jev.stale.value).toBe(true)
  })

  it('keeps a failure by its kind', async () => {
    const { useJevAnswer } = await import('~/composables/useJevAnswer')
    const jev = useJevAnswer<string>(() => ({ id: 'x', key: 'k' }))
    await jev.run(async () => { throw 'Jev answered 401 Unauthorized: ' })
    expect(jev.status.value).toBe('error')
    expect(jev.failure.value).toMatchObject({ kind: 'badKey', status: 401 })
  })
})

const pickOn = (fields: Partial<PickSubject> = {}): PickSubject => ({
  position: 'MIDDLE',
  opponentId: 61,
  allies: [],
  enemies: [{ championId: 61, position: 'MIDDLE' }],
  candidates: [{ championId: 1, score: 2 }, { championId: 2, score: 1 }],
  ...fields,
})

describe('the pick\'s board', () => {
  it('is what Jev read, in any order, and a first pick has nothing to judge', async () => {
    const { pickKey } = await import('~/composables/useJevPick')
    expect(pickBoardKey({ position: 'TOP', opponentId: null, allies: [3, 1], enemyIds: [9, 4] })).toBe(pickBoardKey({ position: 'TOP', opponentId: null, allies: [1, 3], enemyIds: [4, 9] }))
    // The source's scores move with every hover: not part of what was asked.
    expect(pickKey(pickOn())).toBe(pickKey(pickOn({ candidates: [{ championId: 2, score: 9 }, { championId: 1, score: 0 }] })))
    expect(pickKey(pickOn())).not.toBe(pickKey(pickOn({ opponentId: 7 })))
    expect(judgeable({ position: 'MIDDLE', opponentId: null, allies: [], enemyIds: [] })).toBe(false)
    expect(judgeable({ position: 'MIDDLE', opponentId: null, allies: [5], enemyIds: [] })).toBe(true)
  })
})

describe('useJevPick', () => {
  it('does not send a paid request when a local click outlives its page and provider', async () => {
    const { useJevPick } = await import('~/composables/useJevPick')
    const scope = effectScope()
    const pick = scope.run(() => useJevPick(ref(pickOn())))!
    let release!: () => void
    const pending = new Promise<void>((resolve) => { release = resolve })
    jevMock.jevProvider.value = 'local'
    jevMock.jevKeyStatus.mockReturnValueOnce(pending.then(() => ({ set: true, hint: '1234', provider: 'typesafe' })))
    const click = pick.ask()
    scope.stop()
    jevMock.jevProvider.value = 'typesafe'
    release()
    await click
    expect(jevMock.jevKeyStatus).toHaveBeenCalledTimes(1)
    expect(jevMock.askJev).not.toHaveBeenCalled()
    expect(pick.status.value).toBe('error')
    expect(pick.failure.value).toMatchObject({ kind: 'other', message: '', retryable: true })
  })

  it('does not ask, nor say Jev ordered anything, on a first pick', async () => {
    const { useJevPick } = await import('~/composables/useJevPick')
    const pick = useJevPick(ref(pickOn({ opponentId: null, enemies: [] })))
    expect(pick.canAsk.value).toBe(false)
    await pick.ask()
    expect(pick.status.value).toBe('nothing')
    expect(pick.ranked.value).toEqual([])
    expect(jevMock.jevKeyStatus).not.toHaveBeenCalled()
    expect(jevMock.askJev).not.toHaveBeenCalled()
  })

  it('ranks again on fresh scores without dropping the answer, goes stale on a new opponent, and reuses the candidates already read', async () => {
    const { useJevPick } = await import('~/composables/useJevPick')
    const subject = ref(pickOn({ candidates: [{ championId: 11, score: 2 }, { championId: 12, score: 1 }] }))
    const pick = useJevPick(subject)
    await pick.ask()
    expect(pick.status.value).toBe('ready')
    expect(jevMock.askJev).toHaveBeenCalledTimes(1)
    const before = pick.ranked.value.map(entry => entry.championId)

    // An ally's hover moves the source's scores: re-ranked under the same reads, current.
    subject.value = pickOn({ candidates: [{ championId: 11, score: 0 }, { championId: 12, score: 5 }] })
    await nextTick()
    expect(pick.status.value).toBe('ready')
    expect(pick.stale.value).toBe(false)
    expect(pick.ranked.value.map(entry => entry.championId)).toEqual([...before].reverse())

    // Another opponent on our lane: what Jev read is kept, marked as asked before.
    subject.value = pickOn({ opponentId: 7, enemies: [{ championId: 7, position: 'MIDDLE' }], candidates: [{ championId: 11, score: 0 }, { championId: 12, score: 5 }] })
    await nextTick()
    expect(pick.status.value).toBe('ready')
    expect(pick.stale.value).toBe(true)
    expect(pick.ranked.value).toHaveLength(2)

    // Back on the board it read: asked again, nothing is paid for twice.
    subject.value = pickOn({ candidates: [{ championId: 11, score: 0 }, { championId: 12, score: 5 }] })
    await nextTick()
    await pick.ask()
    expect(jevMock.askJev).toHaveBeenCalledTimes(1)
    expect(pick.stale.value).toBe(false)
  })
})

describe('useJevPick in the Local mode', () => {
  it('orders every candidate by the source\'s statistics alone, at once, and asks nothing', async () => {
    const { useJevPick } = await import('~/composables/useJevPick')
    const status = { set: true, hint: '', provider: 'local', ready: true }
    jevMock.jevProvider.value = 'local'
    jevMock.jevKeyStatus.mockResolvedValueOnce(status)
    try {
      // More candidates than Jev reads: with nothing read, none is left out.
      const candidates = Array.from({ length: 10 }, (_, index) => ({ championId: index + 1, score: index }))
      const pick = useJevPick(ref(pickOn({ candidates })))
      await pick.ask()
      expect(pick.status.value).toBe('ready')
      expect(pick.statsOnly.value).toBe(true)
      expect(pick.assessment.value).toBeNull()
      expect(pick.ranked.value.map(entry => entry.championId)).toEqual([10, 9, 8, 7, 6, 5, 4, 3, 2, 1])
      expect(Object.keys(pick.ranked.value[0]!.parts)).toEqual(['stats'])
      expect(jevMock.askJev).not.toHaveBeenCalled()
    }
    finally {
      jevMock.jevProvider.value = 'typesafe'
    }
  })
})

describe('useJevPick without every English kit', () => {
  it('does not ask a candidate whose kit did not come in, tells it as not answered, and keeps nothing read beside a missing ally kit', async () => {
    const { useJevPick } = await import('~/composables/useJevPick')
    missingKits.add(22)
    missingKits.add(5)
    const pick = useJevPick(ref(pickOn({ allies: [5], candidates: [{ championId: 21, score: 2 }, { championId: 22, score: 1 }] })))
    await pick.ask()
    expect(pick.status.value).toBe('ready')
    // One request a part (the lane, our team), neither asking the blank candidate.
    expect(jevMock.askJev).toHaveBeenCalledTimes(2)
    const asked = jevMock.askJev.mock.calls.flatMap(call => Object.keys(call[1] as Record<string, unknown>))
    expect(asked.some(name => name.startsWith('p22_'))).toBe(false)
    // Seven questions each (three of the lane, four of our team): the blank candidate's seven not answered.
    expect(pick.partial.value).toEqual({ asked: 14, answered: 7 })
    expect(pick.failure.value).toMatchObject({ kind: 'noTexts', retryable: true })
    // Read beside an ally's missing kit: shown, not kept — once the kits come in, it is read again.
    expect(pick.ranked.value.find(entry => entry.championId === 21)!.parts.lane).toBe(1)
    missingKits.clear()
    await pick.ask()
    expect(jevMock.askJev).toHaveBeenCalledTimes(4)
  })
})
