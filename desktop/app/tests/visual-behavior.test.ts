import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, ref, watch } from 'vue'
import { setActiveLocale } from '#common/utils/i18n'
import { rankChartDateLabel, setRankChartLocale } from '#common/utils/rank-chart'
import { winRateTone } from '#common/utils/rate-tone'
import { megabytes } from '~/composables/useAppUpdate'
import { scrollMotion } from '~/utils/scroll-motion'
import AnalyticsGameLength from '~/components/analytics/AnalyticsGameLength.vue'
import AnalyticsItemTable from '~/components/analytics/AnalyticsItemTable.vue'
import AnalyticsObjectives from '~/components/analytics/AnalyticsObjectives.vue'
import DraftTeamColumn from '~/components/draft/DraftTeamColumn.vue'

beforeEach(() => {
  vi.stubGlobal('watch', watch)
  vi.stubGlobal('ref', ref)
  vi.stubGlobal('computed', computed)
})

afterEach(() => {
  vi.unstubAllGlobals()
  setActiveLocale('en')
  setRankChartLocale(undefined)
})

describe('the window preferences', () => {
  it('keeps browser dates until the desktop plugin sets the language before the first component renders', async () => {
    const iso = '2026-09-12T12:00:00Z'
    const formatted = (locale?: string) => new Date(iso).toLocaleDateString(locale, { month: 'short', day: 'numeric' })
    expect(rankChartDateLabel(iso)).toBe(formatted())
    const definePlugin = vi.fn((plugin: { enforce: string, setup: () => void }) => plugin)
    vi.stubGlobal('defineNuxtPlugin', definePlugin)
    vi.stubGlobal('insideTauri', () => false)
    await import('~/plugins/i18n')
    const [plugin] = definePlugin.mock.calls[0]!
    expect(plugin.enforce).toBe('pre')
    for (const locale of ['pt-BR', 'en'] as const) {
      vi.stubGlobal('localStorage', { getItem: (key: string) => key === 'truemain-locale' ? locale : null })
      plugin.setup()
      expect(rankChartDateLabel(iso)).toBe(formatted(locale))
      expect(megabytes(1572864)).toBe(locale === 'pt-BR' ? '1,5' : '1.5')
    }
  })

  it('picks up a changed motion preference before the next jump', () => {
    let reduce = false
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: reduce && query === '(prefers-reduced-motion: reduce)' }))
    expect(scrollMotion()).toBe('smooth')
    reduce = true
    expect(scrollMotion()).toBe('instant')
  })
})

describe('the figures and their keys', () => {
  it('uses the same five absolute bands for game length and objectives', () => {
    const bands = [0.47, 0.485, 0.495, 0.5, 0.515, 0.53].map(winRate => ({ games: 250, pickRate: 0.2, winRate }))
    const chart = mount(AnalyticsGameLength, { props: { bands } })
    const table = mount(AnalyticsObjectives, { props: { objectives: bands.map(secure => ({ key: String(secure.winRate), secure, conceded: null })) } })
    const figures = chart.findAll('span.tabular-nums.font-semibold')
    const cells = table.findAll('tbody tr')
    bands.forEach(({ winRate }, index) => {
      expect(figures[index]!.classes()).toContain(winRateTone(winRate))
      expect(cells[index]!.get('td:nth-child(3)').classes()).toContain(winRateTone(winRate))
      expect(cells[index]!.get('td:nth-child(5)').text()).toBe('—')
    })
    chart.unmount()
    table.unmount()
  })

  it('only compares item rates with the average when the caller supplies one', async () => {
    const rows = [{ games: 160, itemIds: [1001], winRate: 0.52, pickRate: 0.1 }]
    const wrapper = mount(AnalyticsItemTable, {
      props: { tabs: [{ key: 'boots', label: 'Boots', rows }] },
      global: { stubs: { GameTooltipItemIcon: true, GameTooltipSummonerSpellIcon: true, UIcon: true, UButton: true } },
    })
    const rate = () => wrapper.get('tbody td:nth-child(2)').classes()
    expect(rate()).toContain(winRateTone(0.52))
    await wrapper.setProps({ average: 0.53 })
    expect(rate()).toContain('text-error')
    await wrapper.setProps({ average: 0.51 })
    expect(rate()).toContain('text-primary')
    wrapper.unmount()
  })

  it.each(['en', 'pt-BR'] as const)('keeps all three damage labels beside either team in the compact header in %s', (locale) => {
    setActiveLocale(locale)
    vi.stubGlobal('useDamageProfiles', () => ({
      profileOf: () => ({ source: 'measured', damagePerGame: 1000, physicalShare: 0.48, magicShare: 0.5, trueShare: 0.02 }),
    }))
    for (const team of ['ally', 'enemy'] as const) {
      const wrapper = mount(DraftTeamColumn, {
        props: { team, rows: [], selectedCell: -1, opponentCell: -1, damagePicks: [{ championId: 103, position: 'MIDDLE' }] },
        global: { stubs: { DraftTeam: true, UIcon: true, UButton: true } },
      })
      const key = wrapper.get('header span[class~="xl:hidden"]')
      expect(key.text()).toContain('AD')
      expect(key.text()).toContain('AP')
      expect(key.text()).toContain(locale === 'en' ? 'true' : 'verd.')
      expect(key.classes().includes('flex-row-reverse')).toBe(team === 'enemy')
      wrapper.unmount()
    }
  })
})
