import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, effectScope, nextTick, onScopeDispose, ref, watch } from 'vue'
import { useSubjectMatchups } from '~/composables/useSubjectMatchups'
import { useEnemyCounters } from '~/composables/useEnemyCounters'
import { useDraftRisk } from '~/composables/useDraftRisk'
import { useDraftSuggestionItems } from '~/composables/useDraftSuggestionItems'
import { DEFAULT_SETTINGS } from '~/utils/draft-weights'
import { useDraftSubject } from '~/composables/useDraftSubject'
import type { DraftRecommendation, TeamRow } from '~/types/draft'
import type { DraftState } from '~/types/lcu'
import { counterRisk } from '~/utils/draft-risk'

const reads = vi.hoisted(() => ({ matchups: vi.fn(), counters: vi.fn() }))
vi.mock('~/utils/sources', () => ({ activeProvider: () => ({ matchups: reads.matchups }) }))
vi.mock('~/utils/sources/counters', () => ({ readCounters: reads.counters }))
vi.mock('~/utils/draft-risk', async (original) => {
  const risk = await original<typeof import('~/utils/draft-risk')>()
  return { ...risk, counterRisk: vi.fn(risk.counterRisk) }
})

const draft = () => ref<DraftState>({
  myPosition: 'MIDDLE', myChampion: null, myChampionLocked: false,
  enemyChampions: [], allyChampions: [], allyBans: [], enemyBans: [], myTeam: [],
  secondsLeft: 30, timerPhase: 'BAN_PICK', myAction: null, myNextAction: null, turnsUntilMyAction: null,
})
let scope: ReturnType<typeof effectScope>
beforeEach(() => {
  vi.useFakeTimers()
  vi.clearAllMocks()
  scope = effectScope()
  vi.stubGlobal('useState', (_key: string, init: () => unknown) => ref(init()))
  vi.stubGlobal('useTierList', () => ({ laneEntries: () => [{ championId: 99, pickRate: 0.2 }] }))
  for (const [name, value] of Object.entries({ computed, watch, onScopeDispose })) vi.stubGlobal(name, value)
  reads.matchups.mockResolvedValue({ matchups: [] })
})
afterEach(() => {
  scope.stop()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('draft reads', () => {
  it('stops Builds retries while hidden and restarts the same key even after exhaustion', async () => {
    const tab = ref('builds')
    const view = scope.run(() => useSubjectMatchups(
      ref(103), ref('MIDDLE'), ref('GOLD_PLUS'), ref([]), computed(() => tab.value === 'builds'),
    ))!
    await vi.advanceTimersByTimeAsync(10)
    tab.value = 'suggestions'
    await nextTick()
    expect(view.pending.value).toBe(false)
    await vi.advanceTimersByTimeAsync(12000)
    expect(reads.matchups).toHaveBeenCalledTimes(1)
    tab.value = 'builds'
    await nextTick()
    await vi.advanceTimersByTimeAsync(12000)
    expect(reads.matchups).toHaveBeenCalledTimes(4)
    expect(view.pending.value).toBe(false)
    tab.value = 'suggestions'
    await nextTick()
    tab.value = 'builds'
    await nextTick()
    expect(view.pending.value).toBe(true)
    expect(reads.matchups).toHaveBeenCalledTimes(5)
    expect(reads.matchups).toHaveBeenLastCalledWith(103, { position: 'MIDDLE', eloBracket: 'GOLD_PLUS' })
    await vi.advanceTimersByTimeAsync(0)
  })

  it('ends the skeleton and allows a fresh selection of the same champion after exhaustion', async () => {
    const id = ref<number | null>(103)
    const view = scope.run(() => useSubjectMatchups(id, ref('MIDDLE')))!
    expect(view.pending.value).toBe(true)
    await vi.advanceTimersByTimeAsync(11000)
    expect(reads.matchups).toHaveBeenCalledTimes(3)
    expect(view.pending.value).toBe(false)
    expect(view.counters.value).toEqual([])
    id.value = null
    await nextTick()
    id.value = 103
    await nextTick()
    expect(reads.matchups).toHaveBeenCalledTimes(4)
    expect(view.pending.value).toBe(true)
    scope.stop()
    await vi.advanceTimersByTimeAsync(12000)
    expect(reads.matchups).toHaveBeenCalledTimes(4)
  })

  it('uses the bracket in the key and stops scheduled enemy reads when leaving', async () => {
    const bracket = ref('GOLD_PLUS')
    const rows = ref<TeamRow[]>([{ championId: 103, lane: 'MIDDLE', locked: true }])
    scope.run(() => useEnemyCounters(draft(), rows, bracket))
    await vi.advanceTimersByTimeAsync(0)
    bracket.value = 'MASTER_PLUS'
    await nextTick()
    await vi.advanceTimersByTimeAsync(4100)
    expect(reads.matchups.mock.calls.map(([, query]) => query.eloBracket)).toEqual(['GOLD_PLUS', 'MASTER_PLUS', 'MASTER_PLUS'])
    scope.stop()
    await vi.advanceTimersByTimeAsync(30000)
    expect(reads.matchups).toHaveBeenCalledTimes(3)
  })

  it('groups answers, reuses earlier scores and assigns the median to empty answers', async () => {
    const board = draft()
    const recommendation = ref<DraftRecommendation>({
      position: 'MIDDLE', patch: null, eloBracket: '', enemyLanes: [], laneOpponentChampionId: null, laneOpponentConfidence: 0,
      candidates: [1, 2, 3].map(championId => ({ championId, matchupDelta: 0, matchupGames: 500, synergyDelta: 0, synergyGames: 0, score: 1, thinSample: false })),
    })
    const answer = (score: number) => ({ rows: [{ championId: 99, score, games: 400 }] })
    reads.counters.mockResolvedValueOnce(answer(-0.02)).mockResolvedValueOnce(answer(-0.04))
      .mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce(answer(-0.06))
    const risks = scope.run(() => useDraftRisk(board, recommendation, ref(true)))!
    expect(risks.value.size).toBe(0)
    const publish = vi.fn()
    scope.run(() => watch(risks, publish))
    await vi.advanceTimersByTimeAsync(100)
    expect(publish).toHaveBeenCalledTimes(1)
    expect(counterRisk).toHaveBeenCalledTimes(2)
    expect(risks.value.get(3)).toBeGreaterThan(0)
    expect(risks.value.get(3)).toBe((risks.value.get(1)! + risks.value.get(2)!) / 2)
    board.value = { ...board.value, secondsLeft: 29 }
    await vi.advanceTimersByTimeAsync(1000)
    expect(counterRisk).toHaveBeenCalledTimes(3)
    expect(publish).toHaveBeenCalledTimes(2)
    expect([...risks.value].sort((a, b) => a[1] - b[1]).map(([id]) => id)).toEqual([1, 2, 3])
    board.value.enemyBans = [99]
    expect([...risks.value.values()]).toEqual([0, 0, 0])
  })

  it('orders the displayed picks by comfort, risk and name after out-of-order batches', async () => {
    const recommendation = ref<DraftRecommendation>({
      position: 'MIDDLE', patch: null, eloBracket: '', enemyLanes: [], laneOpponentChampionId: null, laneOpponentConfidence: 0,
      candidates: [2, 1, 4, 3].map(championId => ({ championId, matchupDelta: 0, matchupGames: 500, synergyDelta: 0, synergyGames: 0, score: 1, thinSample: false })),
    })
    vi.stubGlobal('useDraftRisk', useDraftRisk)
    vi.stubGlobal('useSuggestionWeights', () => ({ settings: ref(DEFAULT_SETTINGS) }))
    vi.stubGlobal('useTierList', () => ({ laneEntries: () => [{ championId: 99, pickRate: 0.2 }], entryOf: () => null }))
    vi.stubGlobal('useChampionStatics', () => ({ nameOf: (id: number) => ['', 'Zed', 'Ahri', 'Lux', 'Jax'][id]! }))
    vi.stubGlobal('usePlayerRecord', () => ({ games: ref([]) }))
    vi.stubGlobal('useLcuState', () => ({ state: ref({ championMastery: [{ championId: 3, championLevel: 10, championPoints: 100000 }] }) }))
    vi.stubGlobal('useDamageProfiles', () => ({ profileOf: () => null }))
    vi.stubGlobal('useExperienceShifts', () => ref({}))
    const answer = (score: number) => ({ rows: [{ championId: 99, score, games: 400 }] })
    let last!: () => void
    reads.counters.mockReturnValueOnce(new Promise((resolve) => { last = () => resolve(answer(-0.06)) }))
      .mockResolvedValueOnce(answer(-0.02)).mockResolvedValueOnce(answer(-0.02)).mockResolvedValueOnce(answer(-0.04))
    const view = scope.run(() => useDraftSuggestionItems(draft(), recommendation, ref(null), ref<'pick' | 'ban'>('pick'), { scores: ref(null), ranked: ref([]) }))!
    const ids = () => view.shownPicks.value.map(pick => pick.championId)
    await vi.advanceTimersByTimeAsync(100)
    expect(ids()).toEqual([3, 2, 4, 1])
    last()
    await vi.advanceTimersByTimeAsync(100)
    // Comfort keeps 3 first. The safer pair ties on score and sorts by name.
    expect(ids()).toEqual([3, 4, 1, 2])
  })

  it('distinguishes a locked pick without a lane from an empty draft', () => {
    const board = draft()
    board.value.myPosition = ''
    const view = scope.run(() => useDraftSubject(board, ref([]), ref(null), ref(null)))!
    expect(view.lockedWithoutLane.value).toBe(false)
    board.value.myChampion = 103
    board.value.myChampionLocked = true
    expect(view.lockedWithoutLane.value).toBe(true)
    board.value.myPosition = 'MIDDLE'
    expect(view.lockedWithoutLane.value).toBe(false)
    expect(view.subject.value?.championId).toBe(103)
  })
})
