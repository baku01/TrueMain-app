import { flushPromises, mount } from '@vue/test-utils'
import { computed, effectScope, nextTick, onMounted, onUnmounted, reactive, ref, shallowRef, watch } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { translate } from '#common/utils/i18n'
import { NAV_GROUPS, navSection } from '~/utils/nav'
import type { DamageData, DamageLine } from '~/utils/damage/types'
import { chooseDamagePatch, damageReason, loadDamageData } from '~/utils/damage'
import { boardLink, maxBytes, readBoard } from '~/components/damage-calc/exchange'
import { copy, knownIds, moveStep, newBoard, scenario, target } from '~/components/damage-calc/scenario'
import { useDamageScenario } from '~/composables/useDamageScenario'
import DamagePage from '~/pages/damage.vue'
import ComboEditor from '~/components/damage-calc/ComboEditor.vue'
import AssumptionFields from '~/components/damage-calc/AssumptionFields.vue'
import ScenarioLibrary from '~/components/damage-calc/ScenarioLibrary.vue'
import EstimateTable from '~/components/damage-calc/EstimateTable.vue'
import BuildSearch from '~/components/damage-calc/BuildSearch.vue'
import AssetPicker from '~/components/damage-calc/AssetPicker.vue'

vi.mock('~/utils/damage', async (original) => {
  const api = await original<typeof import('~/utils/damage')>()
  return { ...api, chooseDamagePatch: vi.fn(), loadDamageData: vi.fn() }
})
// The calculator reads its own catalogue: these tests hand it the one they already describe.
vi.mock('~/composables/useDamageAssets', () => ({
  useDamageAssets: () => {
    const shared = (globalThis as unknown as { useStaticData: () => Record<string, unknown> }).useStaticData()
    return { ...shared, engineItems: shared.items }
  },
}))

const patch = '16.24.1'
const catalogue = {
  champions: [{ championId: 99, name: 'Lux', iconUrl: '' }, { championId: 22, name: 'Ashe', iconUrl: '' }],
  items: {}, runes: {}, spells: {},
}
const global = {
  stubs: {
    SharedPage: { template: '<div><slot /></div>' },
    PageHeader: { template: '<header><slot name="actions" /></header>' },
    ChampionPicker: true, UIcon: true, USelectMenu: true,
  },
}
const data: DamageData = { patch, champions: { 99: { stats: {} } } }

beforeEach(() => {
  const champions = new Map(catalogue.champions.map(c => [c.championId, { ...c, id: c.championId }]))
  const mocks = {
    computed, nextTick, onMounted, onUnmounted, reactive, ref, shallowRef, watch, useDamageScenario,
    useState: (_: string, init: () => unknown) => ref(init()),
    useChampionStatics: () => ({
      champions: ref(champions), patch: ref(patch), loaded: ref(true), failed: ref(false),
      nameOf: (id: number) => champions.get(id)?.name, portraitOf: () => '',
    }),
    useStaticData: () => ({
      items: ref({}), summoners: ref({}), runeTree: ref(null), unavailable: ref(false),
      pending: ref(false), loadChampion: vi.fn(), championStatic: () => null, retry: vi.fn(),
    }),
  }
  for (const [key, value] of Object.entries(mocks)) vi.stubGlobal(key, value)
  vi.mocked(chooseDamagePatch).mockReset().mockResolvedValue({ patch, game: patch, rules: '16.24', reason: null })
  vi.mocked(loadDamageData).mockReset().mockResolvedValue(data)
})

afterEach(() => {
  vi.unstubAllGlobals()
  localStorage.removeItem('truemain.damage.library.v1')
})

describe('manual calculator', () => {
  it('belongs to champions and has a translated rail entry', () => {
    expect(navSection('/damage')).toBe('nav.group.champions')
    const entry = NAV_GROUPS.flatMap(group => group.entries).find(page => page.to === '/damage')
    expect(entry?.label).toBe('nav.damage')
    expect(translate('pt-BR', 'nav.damage')).toBe('Calculadora de dano')
  })

  it('indexes the filtered assets by ID and removes a selected candidate from the picker', async () => {
    const item = { id: 1052, name: 'Tome', iconUrl: '', totalGold: 400, description: '<stats>20 Ability Power</stats>' }
    const rune = { id: 5008, name: 'Shard', iconUrl: '' }
    const spell = { id: 14, name: 'Ignite', iconUrl: '' }
    const items = { 1052: item }
    vi.stubGlobal('useStaticData', () => ({
      items: ref(items), summoners: ref({ 14: spell, 500: { ...spell, id: 500 } }),
      runeTree: ref({ styles: [], shardSlots: [[5008]], perks: { 5008: rune } }),
      unavailable: ref(false), pending: ref(false), loadChampion: vi.fn(), championStatic: () => null,
    }))
    const scope = effectScope()
    try {
      const editor = scope.run(() => useDamageScenario())!
      const assets = editor.catalogue.value
      expect(assets.items).toEqual(items)
      expect(assets.runes).toEqual({ 5008: rune })
      expect(assets.spells).toEqual({ 14: spell })
      const board = newBoard(patch)
      const view = mount(BuildSearch, {
        props: { input: scenario(board, board.a), data, catalogue: assets, items, valid: true }, global,
      })
      const picker = view.getComponent(AssetPicker)
      // A disabled search says what it is waiting for.
      expect(view.text()).toContain(translate('en', 'dc.pickMore', { count: 1 }))
      expect(picker.props('options')).toEqual(items)
      picker.vm.$emit('add', item.id)
      await nextTick()
      expect(picker.props('options')).toEqual({})
      expect(view.text()).toContain('Tome')
      expect(view.find('[aria-label="' + translate('en', 'dc.removeName', { name: 'Tome' }) + '"]').exists()).toBe(true)
      expect(view.text()).not.toContain(translate('en', 'dc.pickMore', { count: 1 }))
      view.unmount()
    }
    finally {
      scope.stop()
    }
  })

  it('shows loading, failure, retry and an explicit unavailable estimate instead of zero', async () => {
    vi.mocked(loadDamageData).mockRejectedValueOnce(new Error('missing'))
    const view = mount(DamagePage, { global })
    expect(view.text()).toContain(translate('en', 'dc.loading'))
    await flushPromises()
    expect(view.get('[role="alert"]').text()).toContain(translate('en', 'dc.error'))
    await view.get('[role="alert"] button').trigger('click')
    await flushPromises()
    expect(view.text()).toContain(translate('en', 'dc.unsupported'))
    expect(view.get('dd').text()).toBe('—')
    expect(view.text()).toContain(patch)
    view.unmount()
  })

  it('does not let a late response replace the newly selected champion', async () => {
    const scope = effectScope()
    let resolveFirst!: (result: DamageData) => void
    vi.mocked(loadDamageData)
      .mockReturnValueOnce(new Promise<DamageData>((resolve) => { resolveFirst = resolve }))
      .mockResolvedValueOnce({ patch, champions: { 22: { stats: {} } } })
    try {
      const editor = scope.run(() => useDamageScenario())!
      // The first load starts once the patch is chosen.
      await flushPromises()
      editor.current.value.attacker.championId = 22
      await flushPromises()
      resolveFirst(data)
      await flushPromises()
      expect(Object.keys(editor.data.value!.champions)).toEqual(['22'])
      expect(editor.pending.value).toBe(false)
    }
    finally {
      scope.stop()
    }
  })

  it('distinguishes a zero from missing damage and leaves out the types that deal nothing', () => {
    const hit: DamageLine = {
      key: 'AA', state: 'estimated', total: 100, byType: { physical: 100, magic: 0, true: 0 },
      reason: null, healthLost: 75, healthLostPercent: 0.075, events: [], assumptions: [],
    }
    const unknown: DamageLine = {
      key: 'P', state: 'unsupported', reason: 'passive', total: null, byType: null,
      healthLost: null, healthLostPercent: null, events: [], assumptions: [],
    }
    const harmless: DamageLine = {
      key: 'W', state: 'noDamage', reason: null, total: 0, byType: { physical: 0, magic: 0, true: 0 },
      healthLost: 0, healthLostPercent: 0, events: [], assumptions: [],
    }
    const view = mount(EstimateTable, {
      global,
      props: {
        title: 'A', assumptions: ['fresh'], catalogue,
        result: {
          target: target('dummy'), lines: [hit, unknown, harmless], combo: { ...hit, key: 'combo' },
          fight: { ...unknown, key: 'fight', duration: 6, dps: null, timeToKill: null, reason: 'fight' },
        },
      },
    })
    expect(view.text()).toContain(translate('en', 'dc.partial'))
    expect(view.findAll('dd').map(el => el.text())).toEqual([
      '100', '—', translate('en', 'dc.unsupported') + ' · ' + damageReason('fight', 'en'),
    ])
    const [attack, passive, none] = view.get('ul[aria-label]').findAll('li').map(el => el.text())
    expect(attack).toContain('100')
    expect(attack).toContain(translate('en', 'damage.meter.physical'))
    expect(attack).not.toContain(translate('en', 'damage.meter.magic'))
    expect(attack).toContain(translate('en', 'dc.percentLife', { percent: '7.5%' }))
    expect(attack).toContain(translate('en', 'dc.healthLost', { value: '75' }))
    expect(passive).toContain(translate('en', 'dc.unsupported'))
    expect(passive).not.toMatch(/\d/)
    expect(none).toContain(translate('en', 'dc.noDamage'))
    expect(none).not.toMatch(/\d/)
    view.unmount()
  })

  it('compares two builds, with a shared selected target', async () => {
    const view = mount(DamagePage, { global })
    await flushPromises()
    await view.findAll('button').find(b => b.text() === translate('en', 'dc.compare'))!.trigger('click')
    expect(view.findAll('h3').map(el => el.text())).toEqual(['A · Lux', 'B · Lux'])
    const add = () => view.get('[aria-label="Add target"]')
    for (let i = 0; i < 5; i++) await add().trigger('click')
    expect(add().attributes('disabled')).toBeDefined()
    expect(view.text()).toContain('6 · ' + translate('en', 'dc.dummy'))
    expect(vi.mocked(loadDamageData)).toHaveBeenCalledTimes(1)
    view.unmount()
  })

  it('edits attacker defaults independently of B and overrides only the selected hit', async () => {
    const board = ref(newBoard(patch))
    board.value.a.attacker.championId = 518
    board.value.a.attacker.conditions = { blooms: 1 }
    vi.stubGlobal('useState', () => board)
    const view = mount(DamagePage, { global })
    const button = (key: string) => view.findAll('button').find(b => b.text() === translate('en', key))!
    const blooms = () => view.getComponent(AssumptionFields).findAll('label')
      .find(el => el.text().includes(translate('en', 'dc.blooms')))!.get('input')
    expect(blooms().element.value).toBe('1')
    await blooms().setValue('2')
    expect(board.value.a.attacker.conditions?.blooms).toBe(2)
    await button('dc.compare').trigger('click')
    await blooms().setValue('3')
    await button('dc.combo').trigger('click')
    await blooms().setValue('1')
    await view.get('[aria-label="Add basic attack to combo"]').trigger('click')
    expect(board.value.a.attacker.conditions?.blooms).toBe(2)
    expect(board.value.a.combo[0]?.conditions).toBeUndefined()
    expect(board.value.b?.attacker.conditions?.blooms).toBe(3)
    expect(board.value.b?.combo[0]?.conditions).toEqual({ blooms: 1 })
    expect(board.value.b?.combo[1]?.conditions).toBeUndefined()
    expect(board.value.b?.combo.at(-1)?.key).toBe('AA')
    view.unmount()
  })

  it('allows global build fields only where they can be edited', () => {
    const board = newBoard(patch)
    const general = { adaptive: 'magic', baseMana: 300, attackSpeedRatio: 0.625 }
    board.a.attacker.conditions = general
    board.a.combo[0]!.conditions = { impaired: true }
    expect(readBoard(boardLink(board))).toEqual(board)
    for (const [key, value] of Object.entries(general)) {
      board.a.combo[0]!.conditions = { [key]: value }
      expect(readBoard(JSON.stringify(board))).toBeNull()
    }
  })

  it('moves a step with its delay using the keyboard and ignores invalid drops', async () => {
    const trial = newBoard(patch).a
    trial.combo[0]!.delay = 2
    const view = mount(ComboEditor, { props: { modelValue: trial, catalogue }, global })
    await view.get('button[draggable="true"]').trigger('keydown', { key: 'ArrowDown' })
    expect(trial.combo).toEqual([{ key: 'E' }, { key: 'Q', delay: 2 }, { key: 'R' }])
    moveStep(trial.combo, 0, -1)
    expect(trial.combo[0]?.key).toBe('E')
    view.unmount()
  })

  it('keeps A independent when changing B and preserves patch-bound input through both formats', () => {
    const board = newBoard(patch)
    board.b = copy(board.a)
    board.b.attacker.items.push({ id: 1052, stacks: 2, active: false })
    board.b.attacker.conditions = { adaptive: 'magic' }
    board.b.combo.push({ key: 'item', itemId: 1052, delay: 0.5 })
    board.targets.push(target('champion'))
    expect(board.a.attacker.items).toEqual([])
    expect(scenario(board, board.b).targets).toEqual(board.targets)
    expect(readBoard(boardLink(board))).toEqual(board)
    expect(readBoard(JSON.stringify(board))).toEqual(board)
    expect(knownIds(board, catalogue)).toBe(false)
  })

  it('rejects unknown fields and excessive input before loading anything', () => {
    const board = newBoard(patch)
    for (const value of [
      { ...board, puuid: 'x' }, { ...board, duration: 0 }, { ...board, version: 0 },
      { ...board, targets: [] }, { ...board, targets: Array(7).fill(target('tank')) },
      { ...board, targets: [{ ...target('dummy'), currentHealth: 1001 }] },
      { ...board, a: { ...board.a, combo: Array(33).fill({ key: 'AA' }) } },
      { ...board, a: { ...board.a, combo: [{ key: 'item', itemId: 10 }] } },
      { ...board, a: { ...board.a, attacker: { ...board.a.attacker, conditions: { url: 'x' } } } },
    ]) expect(readBoard(JSON.stringify(value))).toBeNull()
    expect(readBoard('truemain://damage/v1#%')).toBeNull()
    expect(readBoard(' '.repeat(maxBytes) + '{}')).toBeNull()
  })

  it('keeps saved boards independent of subsequent edits and omits their names from sharing', async () => {
    const board = newBoard(patch)
    const view = mount(ScenarioLibrary, { props: { board, catalogue, ready: true, valid: true }, global })
    await view.get('input[maxlength="60"]').setValue('Local name')
    await view.findAll('button').find(b => b.text().startsWith('Save'))!.trigger('click')
    board.a.attacker.level = 13
    await view.get('li button').trigger('click')
    await view.findAll('button').find(b => b.text() === translate('en', 'dc.replace'))!.trigger('click')
    expect(view.emitted('open')?.[0]?.[0]).toEqual(newBoard(patch))
    expect(readBoard(boardLink(board))).toEqual(board)
    view.unmount()
  })

  it('requires confirmation before recalculating an older scenario', async () => {
    const board = newBoard(patch)
    const view = mount(ScenarioLibrary, { props: { board, catalogue, ready: true, valid: true }, global })
    const old = newBoard('15.1.1')
    old.duration = 8
    await view.get('textarea').setValue(boardLink(old))
    await view.findAll('button').find(b => b.text() === translate('en', 'dc.preview'))!.trigger('click')
    expect(view.emitted('open')).toBeUndefined()
    expect(view.text()).toContain(translate('en', 'dc.migrate', { patch }))
    await view.findAll('button').find(b => b.text() === translate('en', 'dc.replace'))!.trigger('click')
    expect(view.emitted('open')?.[0]?.[0]).toEqual({ ...old, patch })
    expect(board.duration).toBe(6)
    view.unmount()
  })
})
