import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, effectScope, markRaw, nextTick, ref, shallowRef, watch, type Ref } from 'vue'
import { tr } from '#common/utils/i18n'
import { winRateTone } from '#common/utils/rate-tone'
import { useChampionStatics } from '~/composables/useChampionStatics'
import { useStaticData } from '~/composables/useStaticData'
import { starterCost } from '~/utils/next-item'
import Analytics from '~/pages/analytics.vue'
import AnalyticsSummaryBuild from '~/components/analytics/AnalyticsSummaryBuild.vue'
import { RUNE_TREE } from './kit-fixtures'

const runes = vi.hoisted(() => vi.fn())
vi.mock('~/utils/static-data', async (original) => ({
  ...await original<typeof import('~/utils/static-data')>(),
  fetchRuneTree: runes,
}))
vi.mock('~/utils/sources/analytics-read', () => ({ MATCHUP_SOURCES: [], readAnalytics: () => new Promise(() => {}) }))
vi.mock('~/utils/sources/lolalytics', () => ({ LOLALYTICS_REGIONS: ['all'] }))
vi.mock('~/utils/site-build', () => ({ LANES: ['MIDDLE'] }))

let scope: ReturnType<typeof effectScope>
beforeEach(() => {
  scope = effectScope()
  vi.useFakeTimers()
  runes.mockReset()
  const cache = new Map<string, Ref>()
  vi.stubGlobal('useState', (key: string, init: () => unknown) => {
    if (!cache.has(key)) cache.set(key, ref(init()))
    return cache.get(key)
  })
  for (const [name, value] of Object.entries({ computed, watch, markRaw, ref, shallowRef, useChampionStatics })) vi.stubGlobal(name, value)
  vi.stubGlobal('onMounted', (load: () => void) => load())
})
afterEach(() => {
  scope.stop()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const roster = { data: { Ahri: { key: '103', id: 'Ahri', name: 'Ahri' } } }
function fetchData(url: string) {
  if (url.endsWith('/versions.json')) return ['16.1.1']
  if (url.endsWith('/champion.json')) return roster
  if (url.endsWith('/item.json')) return { data: {
    1: { name: 'Free', image: { full: '1.png' }, gold: { total: 0 } },
    2: { name: 'Unknown', image: { full: '2.png' } },
  } }
  if (url.endsWith('/summoner.json')) return { data: { Flash: { key: '4', name: 'Flash', image: { full: 'Flash.png' } } } }
  if (url.endsWith('/champion/Ahri.json')) return { data: { Ahri: { spells: [] } } }
  throw new Error(url)
}

describe('independent static resources', () => {
  it('publishes prices and spells before the roster or runes and shares the champion read', async () => {
    let finish!: (value: typeof roster) => void
    const slow = new Promise<typeof roster>((resolve) => { finish = resolve })
    const fetcher = vi.fn(async (url: string) => url.endsWith('/champion.json') ? slow : fetchData(url))
    vi.stubGlobal('$fetch', fetcher)
    runes.mockReturnValue(new Promise(() => {}))
    const data = scope.run(useStaticData)!
    const first = data.loadChampion(103)
    const second = data.loadChampion(103)
    await vi.advanceTimersByTimeAsync(0)
    expect(data.pending.value).toBe(true)
    expect(data.summoners.value[4]?.name).toBe('Flash')
    expect(data.summonersPending.value).toBe(false)
    expect(data.rosterPending.value).toBe(true)
    expect(starterCost([1], data.items.value)).toBe(0)
    expect(starterCost([2], data.items.value)).toBeNaN()
    finish(roster)
    await Promise.all([first, second])
    expect(data.championStatic(103)?.championName).toBe('Ahri')
    expect(fetcher.mock.calls.filter(([url]) => url.endsWith('/Ahri.json'))).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(32000)
    expect(data.pending.value).toBe(false)
    expect(data.unavailable.value).toBe(true)
    expect(runes).toHaveBeenCalledTimes(2)
    runes.mockResolvedValue(RUNE_TREE)
    data.retry()
    await vi.advanceTimersByTimeAsync(0)
    expect(data.unavailable.value).toBe(false)
    expect(data.runeTree.value).toEqual(RUNE_TREE)
    expect(fetcher.mock.calls.filter(([url]) => url.endsWith('/item.json'))).toHaveLength(1)
  })

  it('bounds version failures and resumes the history resources on an explicit retry', async () => {
    const fetcher = vi.fn().mockRejectedValue(new Error('offline'))
    vi.stubGlobal('$fetch', fetcher)
    runes.mockResolvedValue(RUNE_TREE)
    const data = scope.run(useStaticData)!
    await vi.advanceTimersByTimeAsync(10000)
    expect(fetcher).toHaveBeenCalledTimes(2)
    expect(data.unavailable.value).toBe(true)
    fetcher.mockImplementation(async (url: string) => fetchData(url))
    data.retry()
    await vi.advanceTimersByTimeAsync(0)
    expect(data.unavailable.value).toBe(false)
    expect(data.items.value[1]?.name).toBe('Free')
  })
})

describe('analytics on a cold link', () => {
  it('waits for both version and alias on /analytics?champion=103', async () => {
    const champions = ref(new Map<number, { id: number, alias: string }>())
    const patch = ref('')
    const loadChampion = vi.fn()
    vi.stubGlobal('useRoute', () => ({ query: { champion: '103' } }))
    vi.stubGlobal('useRouter', () => ({ replace: vi.fn() }))
    vi.stubGlobal('useChampionStatics', () => ({ champions, patch, portraitOf: () => null, nameOf: () => 'Ahri' }))
    vi.stubGlobal('useStaticData', () => ({ loadChampion, championStatic: () => null }))
    vi.stubGlobal('useTierList', () => ({ mainEntryOf: () => null }))
    vi.stubGlobal('leadSource', ref('blitz'))
    vi.stubGlobal('trackLoad', (read: Promise<unknown>) => read)
    const wrapper = mount(Analytics, { global: { stubs: [
      'SharedPage', 'PageHeader', 'ChampionPicker', 'EmptyState', 'GameTooltipChampionSpellIcon', 'ItemRankBadge',
      'JunglePaths', 'UBadge', 'UButton', 'UIcon', 'USelect', 'USkeleton', 'AnalyticsGameLength', 'AnalyticsHeader',
      'AnalyticsItemSlots', 'AnalyticsItemTable', 'AnalyticsLaneRows', 'AnalyticsObjectives', 'AnalyticsPlayerBase',
      'AnalyticsPlayers', 'AnalyticsRunesTable', 'AnalyticsSection', 'AnalyticsSkillPaths', 'AnalyticsStats',
      'AnalyticsSummaryBuild', 'AnalyticsSummaryLine', 'AnalyticsTrend',
    ] } })
    patch.value = '16.1.1'
    await nextTick()
    expect(loadChampion).not.toHaveBeenCalled()
    champions.value = new Map([[103, { id: 103, alias: 'Ahri' }]])
    await nextTick()
    expect(loadChampion).toHaveBeenCalledWith(103)
    wrapper.unmount()
  })

  it('shows letters without icons, explains absent points and uses the shared rate tone', () => {
    const measure = { games: 200, winRate: 0.501, pickRate: 0.4 }
    const common = {
      skillPriority: { ...measure, order: ['Q'] }, skillOrder: null, spells: null, starters: null, core: null, runes: null,
      after: [{ slot: 4, options: [{ ...measure, itemId: 1 }] }],
    }
    const wrapper = mount(AnalyticsSummaryBuild, {
      props: { summary: { common, winning: null }, championStatic: null, items: {}, summoners: {}, runeTree: null },
      global: { stubs: ['BuildSkillGrid', 'GameTooltipChampionSpellIcon', 'GameTooltipItemIcon', 'GameTooltipPerkIcon', 'GameTooltipSummonerSpellIcon', 'ItemRankBadge', 'UIcon'] },
    })
    expect(wrapper.findAll('span').some(node => node.text() === 'Q')).toBe(true)
    expect(wrapper.text()).toContain(tr('analytics.summary.noSkillOrder'))
    expect(wrapper.get('.w-16 p').classes()).toContain(winRateTone(measure.winRate))
    wrapper.unmount()
  })
})
