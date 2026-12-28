import { flushPromises, mount } from '@vue/test-utils'
import { computed, effectScope, nextTick, onMounted, onUnmounted, reactive, ref, shallowRef, watch } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { translate } from '#common/utils/i18n'
import { chooseDamagePatch, damageReason, loadDamageData } from '~/utils/damage'
import { target } from '~/components/damage-calc/scenario'
import PatchNotice from '~/components/damage-calc/PatchNotice.vue'
import ResultDetails from '~/components/damage-calc/ResultDetails.vue'
import { reasonText } from '~/components/damage-calc/reasons'
import { useDamageScenario } from '~/composables/useDamageScenario'
import DamagePage from '~/pages/damage.vue'

vi.mock('~/utils/damage', async (original) => {
  const api = await original<typeof import('~/utils/damage')>()
  return { ...api, chooseDamagePatch: vi.fn(), loadDamageData: vi.fn() }
})
vi.mock('~/composables/useDamageAssets', async () => {
  const { ref } = await import('vue')
  return {
    useDamageAssets: () => ({
      items: ref({}), engineItems: ref({}), summoners: ref({}), runeTree: ref(null),
      unavailable: ref(false), pending: ref(false), loadChampion: vi.fn(), championStatic: () => null, retry: vi.fn(),
    }),
  }
})

const current = { patch: '16.24.1', game: '16.24.1', rules: '16.24', reason: null }
const global = {
  stubs: {
    SharedPage: { template: '<div><slot /></div>' },
    PageHeader: { template: '<header><slot name="actions" /></header>' },
    ChampionPicker: true, UIcon: true, USelectMenu: true,
  },
}

beforeEach(() => {
  const champions = new Map([[99, { id: 99, championId: 99, name: 'Lux', iconUrl: '' }]])
  const mocks = {
    computed, nextTick, onMounted, onUnmounted, reactive, ref, shallowRef, watch, useDamageScenario,
    useState: (_: string, init: () => unknown) => ref(init()),
    // The app's newest patch is past the one the calculator may use.
    useChampionStatics: () => ({
      champions: ref(champions), patch: ref('17.1.1'), loaded: ref(true), failed: ref(false),
      nameOf: () => 'Lux', portraitOf: () => '',
    }),
  }
  for (const [key, value] of Object.entries(mocks)) vi.stubGlobal(key, value)
  vi.mocked(chooseDamagePatch).mockReset().mockResolvedValue(current)
  vi.mocked(loadDamageData).mockReset().mockImplementation(async patch => ({ patch, champions: { 99: { stats: {} } } }))
})

afterEach(() => vi.unstubAllGlobals())

describe('patch notice', () => {
  it.each([
    ['says nothing on the reviewed patch', current, []],
    ['warns that newer numbers follow older rules', { patch: '16.25.1', game: '16.25.1', rules: '16.24', reason: null },
      [['dc.patchNumbers', { patch: '16.25', rules: '16.24' }]]],
    ['names the patch in use while the data lags', { patch: '16.24.1', game: '16.25.1', rules: '16.24', reason: 'patchSources' as const },
      [['dc.patchSources', { patch: '16.24.1', game: '16.25.1' }]]],
    ['names a season not reviewed yet', { patch: '16.24.1', game: '17.1.1', rules: '16.24', reason: 'patchSeason' as const },
      [['dc.patchSeason', { patch: '16.24.1', game: '17.1.1' }]]],
  ] as const)('%s', (_, choice, lines) => {
    for (const locale of ['en', 'pt-BR'] as const) {
      for (const [key] of lines) expect(translate(locale, key)).not.toBe(key)
    }
    const view = mount(PatchNotice, { props: { choice } })
    expect(view.findAll('p').map(el => el.text())).toEqual(lines.map(([key, values]) => translate('en', key, values)))
    // Information, not a failure.
    expect(view.find('[role="alert"]').exists()).toBe(false)
    view.unmount()
  })
})

describe('calculating on the chosen patch', () => {
  it('uses it everywhere instead of the newest one', async () => {
    vi.mocked(chooseDamagePatch).mockResolvedValue({ patch: '16.24.1', game: '17.1.1', rules: '16.24', reason: 'patchSeason' })
    const view = mount(DamagePage, { global })
    await flushPromises()
    expect(vi.mocked(loadDamageData)).toHaveBeenCalledWith('16.24.1', [99])
    expect(view.text()).toContain(translate('en', 'dc.patch', { patch: '16.24.1' }))
    expect(view.text()).toContain(translate('en', 'dc.patchSeason', { patch: '16.24.1', game: '17.1.1' }))
    view.unmount()
  })

  it('offers to try again when no patch can be chosen', async () => {
    vi.mocked(chooseDamagePatch).mockRejectedValueOnce(new Error('offline'))
    const view = mount(DamagePage, { global })
    await flushPromises()
    expect(view.get('[role="alert"]').text()).toContain(translate('en', 'dc.patchError'))
    expect(vi.mocked(loadDamageData)).not.toHaveBeenCalled()
    await view.get('[role="alert"] button').trigger('click')
    await flushPromises()
    expect(view.text()).not.toContain(translate('en', 'dc.patchError'))
    expect(vi.mocked(loadDamageData)).toHaveBeenCalledWith('16.24.1', [99])
    view.unmount()
  })

  it('says which champion changed and which checks could not run', async () => {
    vi.mocked(chooseDamagePatch).mockResolvedValue({ patch: '16.25.1', game: '16.25.1', rules: '16.24', reason: null })
    vi.mocked(loadDamageData).mockResolvedValue({
      patch: '16.25.1', champions: { 99: { stats: {}, changes: ['lux/basedamage'] } },
      review: { rules: '16.24', items: null, runes: new Set<number>(), spells: new Set<number>() },
    })
    const view = mount(DamagePage, { global })
    await flushPromises()
    expect(view.text()).toContain(translate('en', 'dc.championChanged', { patch: '16.25' }))
    expect(view.text()).toContain(translate('en', 'dc.unchecked'))
    view.unmount()
  })

  it('keeps the previous patch when choosing again fails', async () => {
    const scope = effectScope()
    try {
      const editor = scope.run(() => useDamageScenario())!
      await flushPromises()
      vi.mocked(chooseDamagePatch).mockRejectedValue(new Error('offline'))
      editor.retry()
      await flushPromises()
      expect(editor.patchFailed.value).toBe(false)
      expect(editor.board.value.patch).toBe('16.24.1')
      expect(editor.data.value?.patch).toBe('16.24.1')
    }
    finally {
      scope.stop()
    }
  })

  it('keeps values no patch file carries in sight, by name and in both languages', () => {
    for (const code of ['wikiItem:3078', 'wikiRune:8112', 'wikiSpell:14', 'wikiChampion:22']) {
      for (const locale of ['en', 'pt-BR']) expect(damageReason(code, locale)).not.toBe(code)
    }
    const line = {
      key: 'combo' as const, state: 'estimated' as const, reason: null, total: 1, byType: null,
      healthLost: 1, healthLostPercent: 0.001, events: [], assumptions: ['wikiChampion:22', 'wikiItem:3078'],
    }
    const view = mount(ResultDetails, {
      props: {
        assumptions: ['estimate'],
        catalogue: { champions: [{ championId: 22, name: 'Ashe', iconUrl: '' }], items: {}, runes: {}, spells: {} },
        result: { target: target('dummy'), lines: [], combo: line, fight: { ...line, key: 'fight', duration: 6, dps: 1, timeToKill: null } },
      },
    })
    // Outside the collapsed list, and by number only when the catalogue has no name.
    expect(view.findAll('.details > ul li').map(el => el.text())).toEqual([
      translate('en', 'dc.wikiValue', { name: 'Ashe', patch: '16.24' }), damageReason('wikiItem:3078', 'en'),
    ])
    expect(view.get('details').text()).not.toContain('Ashe')
    view.unmount()
  })

  it('gives a line refused for a patch change its own reason, naming what changed', () => {
    const catalogue = {
      champions: [], spells: {}, runes: { 8112: { id: 8112, name: 'Electrocute', iconUrl: '' } },
      items: { 3153: { id: 3153, name: 'Blade of the Ruined King', iconUrl: '', totalGold: 3200 } },
    }
    expect(reasonText('changedItem:3153', catalogue))
      .toBe(translate('en', 'dc.changedItem', { name: 'Blade of the Ruined King' }))
    expect(reasonText('changedRune:8112', catalogue)).toBe(translate('en', 'dc.changedRune', { name: 'Electrocute' }))
    expect(reasonText('changedSpell:14', catalogue)).toBe(translate('en', 'dc.changedSpell', { name: '#14' }))
    expect(reasonText('changed', catalogue)).not.toBe('changed')
  })
})
