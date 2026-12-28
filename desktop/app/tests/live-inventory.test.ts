import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, effectScope, nextTick, onScopeDispose, ref, shallowRef, toRef, watch } from 'vue'
import { applyGameChanges } from '~/composables/useLiveGame'
import { useNextItem } from '~/composables/useNextItem'
import { useNextItemPanel } from '~/composables/useNextItemPanel'
import { useStarter } from '~/composables/useStarter'
import GameNextItem from '~/components/game/GameNextItem.vue'
import GameSkillOrder from '~/components/game/GameSkillOrder.vue'
import OverlayNextItemCard from '~/components/overlay/OverlayNextItemCard.vue'
import { tr } from '#common/utils/i18n'
import { sampleGame } from '~/utils/overlay-sample'
import { goldToComplete, starterCost } from '~/utils/next-item'
import { lanePlates } from '~/utils/lane-gold'
import { itemGold } from '~/utils/item-value'
import { item } from './kit-fixtures'

const gameWith = (itemId: number) => applyGameChanges(sampleGame(), [
  { kind: 'items', player: 2, items: [{ itemId, count: 1, slot: 0 }] },
])

let scope: ReturnType<typeof effectScope>
beforeEach(() => {
  scope = effectScope()
  vi.useFakeTimers()
  for (const [name, value] of Object.entries({ ref, computed, watch, onScopeDispose, toRef })) vi.stubGlobal(name, value)
  vi.stubGlobal('insideTauri', () => true)
  vi.stubGlobal('useState', (_key: string, init: () => unknown) => ref(init()))
  vi.stubGlobal('useChampionStatics', () => ({ champions: ref(new Map([[103, { id: 103, alias: 'Ahri' }]])) }))
})
afterEach(() => {
  scope.stop()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

// The launch and minimum windows fit the same single recipe row and side-by-side skill grid.
function expectPanelSize(classes: string[], pixels: number) {
  expect(classes).toContain(`min-h-[${pixels / 16}rem]`)
  expect(classes.some(name => /^(h-|max-h-|overflow-)/.test(name))).toBe(false)
}

describe('live updates', () => {
  it('does not open a lane read after leaving while the starter is pending', async () => {
    let finish!: () => void
    const pending = new Promise((resolve) => { finish = () => resolve({ build: {} }) })
    const post = vi.fn(() => pending)
    const lane = vi.fn().mockResolvedValue({ builds: [] })
    vi.stubGlobal('useStaticData', () => ({ items: ref({}) }))
    vi.stubGlobal('apiPost', post)
    vi.stubGlobal('readChampionBuild', lane)
    scope.run(() => useStarter(ref(sampleGame())))
    expect(post).toHaveBeenCalledTimes(1)
    scope.stop()
    finish()
    await vi.advanceTimersByTimeAsync(0)
    expect(lane).not.toHaveBeenCalled()
  })

  it('shares unchanged players and never writes through to the preceding revision', () => {
    const game = sampleGame()
    const before = { ...game.players[1]! }
    const gold = applyGameChanges(game, [{ kind: 'gold', gold: 800 }])
    expect(gold.players).toBe(game.players)
    const next = applyGameChanges(gold, [
      { kind: 'levelUp', player: 1, level: 17 },
      { kind: 'died', player: 1, respawnAt: 2000 },
    ])
    expect(game.players[1]).toEqual(before)
    expect(next.players[1]).toMatchObject({ level: 17, dead: true, respawnAt: 2000 })
    next.players.forEach((player, index) => {
      expect(player === game.players[index]).toBe(index !== 1)
    })
  })

  it.each(['resolve', 'reject'])('ignores a superseded read during the settling delay (%s)', async (outcome) => {
    let finish!: () => void
    const old = new Promise((resolve, reject) => {
      finish = () => outcome === 'resolve' ? resolve({ patch: 'old' }) : reject(new Error('late'))
    })
    const post = vi.fn().mockReturnValueOnce(old).mockResolvedValue({ patch: 'new' })
    vi.stubGlobal('apiPost', post)
    const game = shallowRef(gameWith(1))
    const view = scope.run(() => useNextItem(game))!
    game.value = gameWith(2)
    expect(post.mock.calls[0]![3].signal.aborted).toBe(true)
    finish()
    await vi.advanceTimersByTimeAsync(599)
    expect(view.answer.value).toBeNull()
    expect(view.failed.value).toBe(false)
    expect(view.failure.value).toBeNull()
    await vi.advanceTimersByTimeAsync(1)
    expect(view.answer.value?.patch).toBe('new')
    expect(post.mock.calls[1]![1].items).toEqual([2])
    game.value = applyGameChanges(game.value, [{ kind: 'gold', gold: 1000 }])
    await vi.advanceTimersByTimeAsync(30000)
    expect(post).toHaveBeenCalledTimes(2)
  })

  it('cancels a scheduled retry on purchase and an outstanding read on disposal', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    let finish!: (result: object) => void
    const post = vi.fn().mockRejectedValueOnce(new Error('temporary')).mockReturnValue(new Promise<object>((resolve) => { finish = resolve }))
    vi.stubGlobal('apiPost', post)
    const game = shallowRef(gameWith(1))
    const view = scope.run(() => useNextItem(game))!
    await vi.advanceTimersByTimeAsync(0)
    expect(view.failed.value).toBe(true)
    game.value = gameWith(2)
    await vi.advanceTimersByTimeAsync(2500)
    expect(post).toHaveBeenCalledTimes(2)
    scope.stop()
    expect(post.mock.calls[1]![3].signal.aborted).toBe(true)
    finish({ patch: 'late' })
    await vi.advanceTimersByTimeAsync(30000)
    expect(view.answer.value).toBeNull()
    expect(view.pending.value).toBe(false)
    expect(post).toHaveBeenCalledTimes(2)
  })

  it('skips an owned suggestion and leaves an unpriced replacement pending', () => {
    const answer = ref({ patch: '16.1', build: { candidates: [{ itemId: 1 }, { itemId: 2 }] } })
    vi.stubGlobal('useNextItem', () => ({ answer, pending: ref(false), failed: ref(false), order: ref([]) }))
    vi.stubGlobal('useStarter', () => ({ starter: ref({ itemIds: [1] }) }))
    vi.stubGlobal('useKitStep', () => ({ kit: ref(null), step: ref(null) }))
    vi.stubGlobal('useStaticData', () => ({ items: ref({}) }))
    const panel = scope.run(() => useNextItemPanel(ref(gameWith(1))))!
    expect(panel.top.value?.itemId).toBe(2)
    expect(panel.starter.value).toBeNull()
    expect(panel.remaining.value).toBeNull()
    expect(panel.path.value).toBeNull()
  })

  it('does not turn missing prices into a free starter, a partial recipe or a tied lane', () => {
    const items = { 1: item(1, { from: [2] }), 3: item(3, { totalGold: 0 }) }
    expect(starterCost([1, 2], items)).toBeNaN()
    expect(starterCost([3], items)).toBe(0)
    expect(goldToComplete(1, [], items)).toBeNaN()
    expect(itemGold(gameWith(2).players[2]!, items)).toBeNaN()
    expect(lanePlates(sampleGame(), {})[0]).toMatchObject({ ahead: null, gold: null })
  })

  it('shows a wait indicator until a real price is covered', async () => {
    const wrapper = mount(OverlayNextItemCard, {
      props: { item: item(1), missing: null, total: null, name: 'Test' },
      global: { stubs: { GameTooltipItemIcon: true, UIcon: true, AppMark: true } },
    })
    expect(wrapper.text()).toContain('…')
    expect(wrapper.find('.animate-overlay-ready').exists()).toBe(false)
    await wrapper.setProps({ missing: 0, total: 300 })
    expect(wrapper.find('.animate-overlay-ready').exists()).toBe(true)
    wrapper.unmount()
  })

  it('keeps the next-item panel in place and waits for a real price', async () => {
    const state = ref('loading')
    const remaining = ref<number | null>(null)
    vi.stubGlobal('useNextItemPanel', () => ({
      state, remaining, statics: ref({}), top: ref({ itemId: 1 }), name: () => 'Item', percent: () => '',
      boots: ref([]), order: ref([]), runnersUp: ref([]), fromKit: ref(true),
    }))
    const wrapper = mount(GameNextItem, {
      props: { game: sampleGame() },
      global: { stubs: ['GameTooltipItemIcon', 'GameBuildPath', 'GameBuildOrder', 'UIcon', 'USkeleton'] },
    })
    expectPanelSize(wrapper.get('section').classes(), 206)
    state.value = 'ready'
    await nextTick()
    expect(wrapper.text()).not.toContain(tr('game.next.ready'))
    remaining.value = 0
    await nextTick()
    expect(wrapper.text()).toContain(tr('game.next.ready'))
    expectPanelSize(wrapper.get('section').classes(), 206)
    wrapper.unmount()
  })

  it('keeps the skill section through loading and omits it without a lane', async () => {
    const pending = ref(true)
    const response = ref<unknown>(null)
    vi.stubGlobal('useStaticData', () => ({ championStatic: () => null, loadChampion: vi.fn(), rosterPending: ref(false) }))
    vi.stubGlobal('useChampionBuilds', () => ({ pending, response }))
    const player = sampleGame().players[2]!
    const wrapper = mount(GameSkillOrder, {
      props: { player, championId: 103 },
      global: { stubs: { BuildSkillGrid: true, UIcon: true, USkeleton: true } },
    })
    const section = wrapper.get('section').element
    expectPanelSize(wrapper.get('section').classes(), 271)
    pending.value = false
    response.value = { builds: [{ core: { skillOrder: { sequence: ['Q', 'W', 'E'] } } }] }
    await nextTick()
    expect(wrapper.get('section').element).toBe(section)
    expectPanelSize(wrapper.get('section').classes(), 271)
    expect(wrapper.find('build-skill-grid-stub').exists()).toBe(true)
    await wrapper.setProps({ player: { ...player, position: '' } })
    expect(wrapper.find('section').exists()).toBe(false)
    wrapper.unmount()
  })
})
