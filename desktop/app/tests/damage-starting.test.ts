import { flushPromises, mount } from '@vue/test-utils'
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, shallowRef, watch } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { translate } from '#common/utils/i18n'
import { chooseDamagePatch, loadDamageData } from '~/utils/damage'
import { boardLink, inspectBoard, readBoard } from '~/components/damage-calc/exchange'
import { copy, newBoard, resetSpeeds, scenario, target } from '~/components/damage-calc/scenario'
import { choices, conditionLabel, validConditions } from '~/components/damage-calc/conditions'
import AssumptionFields from '~/components/damage-calc/AssumptionFields.vue'
import { comboCost, manaBudget } from '~/components/damage-calc/mana'
import { optionName, startingOptions } from '~/components/damage-calc/starting'
import { useDamageScenario } from '~/composables/useDamageScenario'
import DamagePage from '~/pages/damage.vue'
import InitialFields from '~/components/damage-calc/InitialFields.vue'
import ScenarioLibrary from '~/components/damage-calc/ScenarioLibrary.vue'
import { champion, setup } from './damage/motor-fixtures'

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
    ChampionPicker: { template: '<button class="change" @click="$emit(\'update:championId\', 99)">Lux</button>' },
    UIcon: true, USelectMenu: true,
  },
}

const board = ref(newBoard(patch))

beforeEach(() => {
  board.value = newBoard(patch)
  const champions = new Map(catalogue.champions.map(c => [c.championId, { ...c, id: c.championId }]))
  const mocks = {
    computed, nextTick, onMounted, onUnmounted, reactive, ref, shallowRef, watch, useDamageScenario,
    useState: () => board,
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
  vi.mocked(loadDamageData).mockReset().mockResolvedValue({ patch, champions: { 99: { stats: {} }, 22: { stats: {} } } })
})

afterEach(() => {
  vi.unstubAllGlobals()
  localStorage.removeItem('truemain.damage.library.v1')
})

it('keeps each mark on its side and target, including after duplication and champion changes', async () => {
  board.value.a.attacker.championId = 22
  const view = mount(DamagePage, { global })
  const press = (key: string) => view.findAll('button').find(b => b.text() === translate('en', key))!.trigger('click')
  const fields = () => view.getComponent(InitialFields)
  const input = (i: number) => fields().findAll('input')[i]!
  try {
    await flushPromises()
    expect(input(0).element.value).toBe('0')
    expect(input(0).attributes('max')).toBe('4')
    expect(fields().get('label').text()).toContain('Focus')
    expect(optionName(startingOptions(board.value.a.attacker, 'attacker')[0]!, 'pt-BR')).toBe('Foco')
    await input(0).setValue('3')
    expect(fields().text()).toContain(translate('en', 'dc.enterTime'))
    expect(input(1).attributes('aria-invalid')).toBe('true')
    await input(1).setValue('1.25')
    expect(board.value.a.attacker.initial).toEqual([{ key: 'focus', stacks: 3, remaining: 1.25 }])
    await press('dc.target')
    expect(fields().get('label').text()).toContain('Frost')
    await input(0).setValue('1')
    expect(input(1).attributes('max')).toBe('2')
    await input(1).setValue('1.5')
    await press('dc.compare')
    await input(1).setValue('0.5')
    await press('dc.duplicate')
    await input(0).setValue('0')
    const a = scenario(board.value, board.value.a)
    const b = scenario(board.value, board.value.b!)
    expect(a.targets.map(t => t.marks?.[0]?.remaining)).toEqual([1.5, 1.5])
    expect(b.targets.map(t => t.marks?.[0]?.remaining)).toEqual([0.5, undefined])
    expect(b.targets[0]).not.toHaveProperty('marksB')
    expect(readBoard(boardLink(board.value))).toEqual(board.value)
    await press('dc.attacker')
    await view.get('.change').trigger('click')
    expect(board.value.b!.attacker.initial).toBeUndefined()
    expect(board.value.targets[0]!.marksB).toBeUndefined()
    expect(board.value.a.attacker.initial?.[0]?.stacks).toBe(3)
    expect(fields().find('input').exists()).toBe(false)
    await press('dc.closeB')
    expect(readBoard(JSON.stringify(board.value))).toEqual(board.value)
  }
  finally {
    view.unmount()
  }
})

it('rejects invalid presets before preview, including the wrong champion or a stale B', async () => {
  const value = newBoard(patch)
  const lux = { key: 'lux', stacks: 1, remaining: 6 }
  const raw = (marks: unknown) => JSON.stringify({ ...value, targets: [{ ...value.targets[0], marks }] })
  expect(inspectBoard(raw([lux]))).toEqual({ ...value, targets: [{ ...value.targets[0], marks: [lux] }] })
  for (const effects of [null, {}, [lux, lux], [{ ...lux, key: 'frost' }], [{ ...lux, name: 'unknown' }]]) {
    expect(inspectBoard(raw(effects))).toBe('invalidEffect')
  }
  for (const stacks of [-1, 0, 0.5, 2, '1']) expect(inspectBoard(raw([{ ...lux, stacks }]))).toBe('invalidStacks')
  for (const remaining of [undefined, null, 0, -1, 6.01, '1']) {
    expect(inspectBoard(raw([{ ...lux, remaining }]))).toBe('invalidTime')
  }
  value.targets[0]!.marksB = [lux]
  expect(readBoard(JSON.stringify(value))).toBeNull()
  delete value.targets[0]!.marksB
  value.a.attacker.initial = [lux]
  expect(inspectBoard(JSON.stringify(value))).toBe('invalidEffect')
  delete value.a.attacker.initial
  const view = mount(ScenarioLibrary, { props: { board: value, catalogue, ready: true, valid: true }, global })
  await view.get('textarea').setValue(raw([{ ...lux, remaining: 7 }]))
  await view.findAll('button').find(b => b.text() === 'Preview')!.trigger('click')
  expect(view.get('[role="status"]').text()).toBe(translate('en', 'dc.invalidTime'))
  expect(view.emitted('open')).toBeUndefined()
  view.unmount()
})

it('restores both builds from storage and either exchange format without changing older scenarios', async () => {
  const value = newBoard(patch)
  expect(readBoard(boardLink(value))).toEqual(value)
  value.a.attacker.mana = 0
  value.targets.push(target('champion'))
  value.targets[0]!.marks = [{ key: 'lux', stacks: 1, remaining: 2 }]
  value.b = copy(value.a)
  value.b.attacker.championId = 22
  delete value.b.attacker.mana
  value.b.attacker.initial = [{ key: 'focus', stacks: 2, remaining: 4 }]
  value.targets[1]!.marksB = [{ key: 'frost', stacks: 1, remaining: 1 }]
  expect(readBoard(boardLink(value))).toEqual(value)
  expect(readBoard(JSON.stringify(value))).toEqual(value)
  const props = { board: value, catalogue, ready: true, valid: true }
  const first = mount(ScenarioLibrary, { props, global })
  await first.get('input[maxlength="60"]').setValue('saved')
  await first.findAll('button').find(b => b.text().startsWith('Save '))!.trigger('click')
  first.unmount()
  const second = mount(ScenarioLibrary, { props: { ...props, board: newBoard(patch) }, global })
  await nextTick()
  await second.get('li button').trigger('click')
  await second.findAll('button').find(b => b.text() === translate('en', 'dc.replace'))!.trigger('click')
  expect(second.emitted('open')).toEqual([[value]])
  second.unmount()
})

it('checks untimed stacks and preserves legacy defaults without accepting two sources', () => {
  const value = newBoard(patch)
  const attacker = value.a.attacker
  attacker.championId = 75
  attacker.conditions = { nasusStacks: 75 }
  expect(readBoard(boardLink(value))).toEqual(value)
  attacker.initial = [{ key: 'nasusStacks', stacks: 100 }]
  expect(inspectBoard(JSON.stringify(value))).toBe('invalidEffect')
  delete attacker.conditions
  attacker.initial[0]!.remaining = 2
  expect(inspectBoard(JSON.stringify(value))).toBe('invalidTime')
  delete attacker.initial[0]!.remaining
  expect(readBoard(boardLink(value))).toEqual(value)
  attacker.mana = -1
  expect(inspectBoard(JSON.stringify(value))).toBe('invalidMana')
})

it('uses rank costs, warns below the cost and restores full mana when cleared', async () => {
  const { data, stats } = setup(99)
  // 16.24.1 lux.bin.json
  Object.assign(stats, { mp: 440, mpperlevel: 23.5 })
  const numbers = data.champions[99]!
  const spellNames = ['LuxLightBindingAbility/LuxLightBinding', 'LuxPrismaticWaveAbility/LuxPrismaticWave',
    'LuxLightStrikeKugelAbility/LuxLightStrikeKugel']
  numbers.bin = {
    ...champion(stats, [], { spellNames }).bin,
    'Q': { mScriptName: 'LuxLightBinding', mSpell: { manaValues: { values: [50, 50, 50, 50, 50, 50] } } },
    'E': { mScriptName: 'LuxLightStrikeKugel', mSpell: { manaValues: { values: [70, 80, 90, 100, 110, 110] } } },
  }
  vi.mocked(loadDamageData).mockResolvedValue(data)
  const trial = board.value.a
  trial.attacker.level = 9
  trial.attacker.ranks = { Q: 3, W: 1, E: 3, R: 1 }
  trial.combo = [{ key: 'AA' }, { key: 'Q' }, { key: 'E' }]
  expect(comboCost(trial, numbers)).toBe(140)
  const full = { base: 440, bonus: 0, maximum: 440, available: 440 }
  expect(manaBudget(trial, undefined, numbers)).toBeUndefined()
  expect(manaBudget(trial, full, numbers)?.short).toBe(false)
  expect(manaBudget(trial, { ...full, available: 140 }, numbers)?.short).toBe(false)
  expect(manaBudget(trial, { ...full, available: 139 }, numbers)?.short).toBe(true)
  expect(comboCost({ ...trial, combo: [{ key: 'E' }, { key: 'E' }] }, numbers)).toBeNull()
  // Teemo's E is a passive: as a step it costs nothing, with no cost in any file.
  const teemo = { ...trial.attacker, championId: 17 }
  expect(comboCost({ ...trial, attacker: teemo, combo: [{ key: 'E' }] }, numbers)).toBe(0)
  const view = mount(DamagePage, { global })
  try {
    await flushPromises()
    const input = () => view.get<HTMLInputElement>('input[placeholder="Full"]')
    expect(Number(input().attributes('max'))).toBeCloseTo(598.39)
    await input().setValue('0')
    expect(trial.attacker.mana).toBe(0)
    expect(view.text()).toContain(translate('en', 'dc.manaShort', { cost: '140' }))
    await input().setValue('')
    expect(trial.attacker.mana).toBeUndefined()
    expect(view.text()).toContain('Mana 598/598')
  }
  finally {
    view.unmount()
  }
})

it('exposes the matching champion and action defaults in both languages', () => {
  for (const id of [1, 4, 16, 21, 25, 30, 31, 32, 40, 43, 45, 51, 53, 54, 57, 63, 67, 75, 76, 86, 101,
    103, 110, 111, 112, 113, 115, 122, 134, 142, 161, 222, 412, 518,
    3, 5, 7, 23, 29, 50, 56, 79, 80, 96, 114, 119, 120, 143, 145, 163, 164, 202, 266, 360, 429, 498, 887]) {
    for (const [key, choice] of Object.entries(choices(id, 'attacker'))) {
      const label = 'dc.' + conditionLabel(id, key, choice)
      for (const locale of ['en', 'pt-BR'] as const) {
        expect(translate(locale, label)).not.toBe(label)
        if (!('min' in choice)) {
          for (const v of choice) expect(translate(locale, 'dc.option.' + v)).not.toBe('dc.option.' + v)
        }
      }
    }
  }
  expect(choices(40, 'step', 'E')).toHaveProperty('selfShield')
  expect(choices(40, 'step', 'W')).not.toHaveProperty('selfShield')
  expect(choices(40, 'target')).not.toHaveProperty('bonusMoveSpeed')
  expect(choices(54, 'step', 'W')).toHaveProperty('graniteShield')
  expect(choices(120, 'step', 'AA')).toHaveProperty('charged')
  expect(validConditions({ mimic: 'W' }, 7, 'step', 'R')).toBe(true)
  expect(validConditions({ mimic: 'R' }, 7, 'attacker')).toBe(false)
  expect(choices(99, 'attacker')).not.toHaveProperty('graniteShield')
  expect(choices(266, 'step', 'Q')).toHaveProperty('edge')
  expect(choices(266, 'step', 'Q')).not.toHaveProperty('passiveReady')
  expect(choices(80, 'attacker')).toHaveProperty('stacks')
  expect(validConditions({ markSeconds: 1.8 }, 51, 'step', 'W')).toBe(true)
  expect(validConditions({ markSeconds: 1.81 }, 51, 'step', 'W')).toBe(false)
  expect(validConditions({ itemAttackSpeed: 0.25 }, 86, 'attacker')).toBe(true)
  expect(validConditions({ itemAttackSpeed: 3.1 }, 86, 'attacker')).toBe(false)
  expect(validConditions({ itemAttackSpeed: 0 }, 86, 'step', 'E')).toBe(false)
  for (const [id, key] of [[31, 'feastStacks'], [67, 'silverStacks'], [75, 'nasusStacks'], [115, 'shortFuse']] as const)
    expect(choices(id, 'step')).not.toHaveProperty(key)
})

it('round-trips action overrides and excludes manual speed from a different inventory', () => {
  const value = newBoard(patch)
  value.a.attacker.championId = 40
  value.a.attacker.conditions = { selfShield: false, bonusMoveSpeed: 63.5 }
  value.a.combo = [{ key: 'E', conditions: { selfShield: true } }, { key: 'AA', conditions: { bonusMoveSpeed: 15 } }]
  value.b = copy(value.a)
  value.b.attacker.championId = 54
  value.b.attacker.conditions = { graniteShield: true }
  value.b.combo = [{ key: 'E', conditions: { graniteShield: false } }]
  expect(readBoard(boardLink(value))).toEqual(value)
  resetSpeeds(value.a)
  expect(value.a.attacker.conditions).toEqual({ selfShield: false })
  expect(value.a.combo[1]!.conditions).toEqual({})
  expect(value.b.attacker.conditions.graniteShield).toBe(true)
})

it('lets Ziggs start ready or on a timer, with no implicit choice', async () => {
  const attacker = newBoard(patch).a.attacker
  attacker.championId = 115
  const view = mount(AssumptionFields, { props: { attack: true, championId: 115, attacker } })
  const ready = () => view.findAll('label').find(el => el.text().includes(translate('en', 'dc.shortFuse')))
  expect(ready()!.get('select').element.value).toBe('')
  await ready()!.get('select').setValue('true')
  expect(view.emitted('update:modelValue')?.[0]).toEqual([{ shortFuse: true }])
  await view.setProps({ attacker: { ...attacker, initial: [{ key: 'fuse', stacks: 1, remaining: 4 }] }, modelValue: {} })
  expect(ready()).toBeUndefined()
  view.unmount()
})

it('rejects saved mana over the patch cap before replacing a board', async () => {
  const { data, stats } = setup(99)
  Object.assign(stats, { mp: 440, mpperlevel: 0 })
  vi.mocked(loadDamageData).mockResolvedValue(data)
  const view = mount(DamagePage, { global })
  try {
    await flushPromises()
    await view.findAll('button').find(b => b.text() === translate('en', 'dc.library'))!.trigger('click')
    const saved = newBoard(patch)
    saved.a.attacker.mana = 441
    await view.get('textarea').setValue(boardLink(saved))
    await view.findAll('button').find(b => b.text() === translate('en', 'dc.preview'))!.trigger('click')
    await view.findAll('button').find(b => b.text() === translate('en', 'dc.replace'))!.trigger('click')
    await flushPromises()
    expect(view.text()).toContain(translate('en', 'dc.invalidMana'))
    expect(board.value.a.attacker.mana).toBeUndefined()
  }
  finally {
    view.unmount()
  }
})
