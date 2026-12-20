import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, effectScope, inject, markRaw, nextTick, onScopeDispose, provide, readonly, ref, shallowReactive, watch, type Ref } from 'vue'
import type { DraftCandidate, DraftRecommendation } from '~/types/draft'
import type { AppState, DraftState } from '~/types/lcu'

/**
 * What a client push costs the draft screen. The client pushes champion select
 * on every hover, its timer included; a push that moves only the timer must not
 * re-run what the draft derives from its picks, nor hand the screen new arrays.
 */

const shell = vi.hoisted(() => ({ invoke: vi.fn(), listeners: new Map<string, (event: { payload: unknown }) => void>() }))
vi.mock('@tauri-apps/api/core', () => ({ invoke: shell.invoke }))
vi.mock('~/utils/sources/counters', () => ({ readCounters: () => new Promise(() => {}) }))
vi.mock('@tauri-apps/api/event', () => ({
  listen: vi.fn(async (name: string, handler: (event: { payload: unknown }) => void) => {
    shell.listeners.set(name, handler)
    return () => {}
  }),
}))

const flush = () => new Promise(resolve => setTimeout(resolve, 0))

function draft(change: Partial<DraftState> = {}): DraftState {
  return {
    myPosition: 'MIDDLE',
    myChampion: 103,
    myChampionLocked: false,
    allyChampions: [64],
    enemyChampions: [157, 238],
    myTeam: [
      { championId: 64, position: 'JUNGLE', locked: true, isMe: false },
      { championId: 103, position: 'MIDDLE', locked: false, isMe: true },
    ],
    allyBans: [1],
    enemyBans: [2],
    secondsLeft: 27,
    timerPhase: 'BAN_PICK',
    myAction: { id: 7, kind: 'pick', championId: 103, inProgress: true, completed: false },
    myNextAction: null,
    turnsUntilMyAction: null,
    ...change,
  }
}

function appState(next: DraftState | null): AppState {
  return {
    connected: true,
    phase: 'ChampSelect',
    riotId: 'Me#EUW',
    profileIconId: 1,
    summonerLevel: 30,
    championPool: [103, 238, 157],
    championMastery: [{ championId: 103, championPoints: 1000, championLevel: 7 }],
    draft: next,
  }
}

const push = (state: AppState) => shell.listeners.get('lcu://state')!({ payload: JSON.parse(JSON.stringify(state)) })

let states: Map<string, Ref<unknown>>

beforeEach(() => {
  vi.resetModules()
  states = new Map()
  shell.invoke.mockReset()
  shell.listeners.clear()
  ;(window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {}
  vi.stubGlobal('computed', computed)
  vi.stubGlobal('ref', ref)
  vi.stubGlobal('watch', watch)
  vi.stubGlobal('readonly', readonly)
  vi.stubGlobal('markRaw', markRaw)
  vi.stubGlobal('shallowReactive', shallowReactive)
  vi.stubGlobal('provide', provide)
  vi.stubGlobal('inject', inject)
  vi.stubGlobal('onScopeDispose', onScopeDispose)
  vi.stubGlobal('onMounted', (run: () => void) => run())
  vi.stubGlobal('useState', (key: string, init: () => unknown) => {
    if (!states.has(key)) states.set(key, ref(init()))
    return states.get(key)
  })
})

afterEach(() => {
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__
  vi.unstubAllGlobals()
})

async function attached(first: AppState) {
  const { useLcuState, insideTauri } = await import('~/composables/useLcuState')
  vi.stubGlobal('useLcuState', useLcuState)
  vi.stubGlobal('insideTauri', insideTauri)
  shell.invoke.mockImplementation(async (command: string) => (command === 'current_state' ? JSON.parse(JSON.stringify(first)) : { writable: true, pickable: null, bannable: null }))
  const lcu = useLcuState()
  await flush()
  return lcu
}

describe('a push that moves only the timer', () => {
  it('keeps every part of the state the timer is not', async () => {
    const { state } = await attached(appState(draft()))
    const before = state.value
    const team = state.value.draft!.myTeam
    const mastery = state.value.championMastery

    let teamReads = 0
    const scope = effectScope()
    scope.run(() => watch(() => (teamReads++, state.value.draft!.myTeam), () => {}, { immediate: true }))
    teamReads = 0

    push(appState(draft({ secondsLeft: 26 })))
    await nextTick()
    expect(state.value.draft!.secondsLeft).toBe(26)
    expect(state.value.draft!.myTeam).toBe(team)
    expect(state.value.championMastery).toBe(mastery)
    expect(state.value).toBe(before)
    expect(teamReads).toBe(0)

    // A real change still reaches its readers, the parts it did not touch kept.
    push(appState(draft({ secondsLeft: 25, enemyChampions: [157, 238, 64] })))
    await nextTick()
    expect(state.value.draft!.enemyChampions).toEqual([157, 238, 64])
    expect(state.value.draft!.myTeam).toBe(team)
    scope.stop()
  })

  it('hands the newest state over a first read an event overtook', async () => {
    const { useLcuState } = await import('~/composables/useLcuState')
    let answer!: (state: AppState) => void
    shell.invoke.mockImplementation(() => new Promise(resolve => (answer = resolve)))
    const { state } = useLcuState()
    await flush()
    push(appState(draft({ secondsLeft: 20 })))
    answer(appState(draft({ secondsLeft: 21 })))
    await flush()
    expect(state.value.draft!.secondsLeft).toBe(20)
  })

  it('leaves and enters champion select whole', async () => {
    const { state } = await attached(appState(draft()))
    push({ ...appState(null), phase: 'InProgress' })
    expect(state.value.draft).toBeNull()
    expect(state.value.phase).toBe('InProgress')
    push(appState(draft({ myChampion: 1 })))
    expect(state.value.draft!.myChampion).toBe(1)
  })

  it('does not re-run the candidates or the controls\' sets', async () => {
    const { state } = await attached(appState(draft()))
    const entryOf = vi.fn(() => ({ winRate: 0.5 }))
    vi.stubGlobal('useTierList', () => ({ laneEntries: () => [], entryOf }))
    vi.stubGlobal('useToast', () => ({ add: () => {} }))
    vi.stubGlobal('useChampionStatics', () => ({ nameOf: (id: number) => String(id) }))
    const { useDraftCandidates } = await import('~/composables/useDraftCandidates')
    const { provideChampSelectActions } = await import('~/composables/useChampSelectActions')

    const scope = effectScope()
    const screen = scope.run(() => {
      const current = computed(() => state.value.draft!)
      return { ...useDraftCandidates(current), actions: provideChampSelectActions(current) }
    })!
    const pool = screen.candidates.value
    const taken = screen.actions.taken.value
    const calls = entryOf.mock.calls.length
    const reads = shell.invoke.mock.calls.length

    push(appState(draft({ secondsLeft: 26 })))
    await nextTick()
    expect(screen.candidates.value).toBe(pool)
    expect(screen.actions.taken.value).toBe(taken)
    expect(entryOf.mock.calls.length).toBe(calls)
    expect(shell.invoke.mock.calls.length).toBe(reads)
    scope.stop()
  })

  it('does not score the suggestions again', async () => {
    const { state } = await attached(appState(draft()))
    const entryOf = vi.fn(() => ({ winRate: 0.5, games: 1000 }))
    vi.stubGlobal('useTierList', () => ({ laneEntries: () => [], entryOf }))
    vi.stubGlobal('useChampionStatics', () => ({ nameOf: (id: number) => String(id) }))
    vi.stubGlobal('usePlayerRecord', () => ({ games: ref([]) }))
    vi.stubGlobal('useDamageProfiles', () => ({ profileOf: () => null }))
    vi.stubGlobal('useExperienceShifts', () => ref({}))
    const { useSuggestionWeights } = await import('~/composables/useSuggestionWeights')
    const { useDraftRisk } = await import('~/composables/useDraftRisk')
    vi.stubGlobal('useSuggestionWeights', useSuggestionWeights)
    vi.stubGlobal('useDraftRisk', useDraftRisk)
    const { useDraftSuggestionItems } = await import('~/composables/useDraftSuggestionItems')

    const candidate = (championId: number): DraftCandidate => ({ championId, matchupDelta: 0.01, matchupGames: 500, synergyDelta: 0, synergyGames: 0, score: 1, thinSample: false })
    const recommendation = ref<DraftRecommendation | null>({ position: 'MIDDLE', patch: null, eloBracket: '', enemyLanes: [], laneOpponentChampionId: null, laneOpponentConfidence: 0, candidates: [candidate(103), candidate(7)] })
    const scope = effectScope()
    const items = scope.run(() => useDraftSuggestionItems(computed(() => state.value.draft!), recommendation, ref(null), ref<'pick' | 'ban'>('pick'), { scores: ref(null), ranked: ref([]) }))!
    const shown = items.shownPicks.value
    const calls = entryOf.mock.calls.length

    push(appState(draft({ secondsLeft: 26 })))
    await nextTick()
    expect(items.shownPicks.value).toBe(shown)
    expect(entryOf.mock.calls.length).toBe(calls)
    scope.stop()
  })
})
