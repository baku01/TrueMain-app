import { flushPromises, mount } from '@vue/test-utils'
import { computed, nextTick, onMounted, reactive, ref } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { DamageLine } from '~/utils/damage/types'
import { translate } from '#common/utils/i18n'
import { createResolveBuild } from '~/utils/damage/build'
import { hasBuildSpeed } from '~/components/damage-calc/starting'
import AssumptionFields from '~/components/damage-calc/AssumptionFields.vue'
import { boardLink } from '~/components/damage-calc/exchange'
import { comboCost } from '~/components/damage-calc/mana'
import { newBoard, target } from '~/components/damage-calc/scenario'
import ComboEditor from '~/components/damage-calc/ComboEditor.vue'
import Equipment from '~/components/damage-calc/Equipment.vue'
import EstimateTable from '~/components/damage-calc/EstimateTable.vue'
import ScenarioLibrary from '~/components/damage-calc/ScenarioLibrary.vue'
import { setup } from './damage/motor-fixtures'
import { item } from './kit-fixtures'

const patch = '16.24.1'
const catalogue = {
  champions: [{ championId: 99, name: 'Lux', iconUrl: '' }],
  items: {
    3077: { id: 3077, name: 'Tiamat', iconUrl: '', totalGold: 1200 },
    3152: { id: 3152, name: 'Rocketbelt', iconUrl: '', totalGold: 2600 },
  },
  runes: { 8112: { id: 8112, name: 'Electrocute', iconUrl: '' } },
  spells: {},
}
const global = { stubs: { UIcon: true, USelectMenu: true, SkeletonImage: true } }

beforeEach(() => {
  const mocks = { computed, nextTick, onMounted, ref }
  for (const [key, value] of Object.entries(mocks)) vi.stubGlobal(key, value)
})

afterEach(() => {
  vi.unstubAllGlobals()
  localStorage.removeItem('truemain.damage.library.v1')
})

it.each(['resolve', 'reject'])('ignores a superseded file read on %s', async (outcome) => {
  const first = newBoard(patch)
  const second = newBoard(patch)
  second.a.attacker.items = [{ id: 3152 }]
  const view = mount(ScenarioLibrary, { props: { board: second, catalogue, ready: true, valid: true }, global })
  const confirm = () => view.findAll('button').find(b => b.text().startsWith('Open and replace'))
  await view.get('input[maxlength="60"]').setValue('Saved B')
  await view.findAll('button').find(b => b.text().startsWith('Save '))!.trigger('click')
  await view.get('textarea').setValue(boardLink(first))
  await view.findAll('button').find(b => b.text() === 'Preview')!.trigger('click')
  expect(confirm()).toBeDefined()

  let finish!: () => void
  const pending = new Promise<string>((resolve, reject) => {
    finish = () => outcome === 'reject' ? reject(new Error('old read')) : resolve(JSON.stringify(first))
  })
  const file = view.get('input[type="file"]')
  const text = vi.fn(() => pending)
  Object.defineProperty(file.element, 'files', { configurable: true, value: [{ size: 100, text }] })
  await file.trigger('change')
  expect(text).toHaveBeenCalledOnce()
  expect(confirm()).toBeUndefined()
  await view.get('li button').trigger('click')
  finish()
  await flushPromises()
  await confirm()!.trigger('click')
  expect(view.emitted('open')).toEqual([[second]])
  view.unmount()
})

it('identifies the step and separates magical effects of the same cast', () => {
  const combo: DamageLine = {
    key: 'combo', state: 'estimated', reason: null, total: 40, byType: { physical: 0, magic: 40, true: 0 },
    healthLost: 40, healthLostPercent: 0.04, assumptions: [],
    events: ['Q', '3152', '8112', '99999'].map((source, i) => ({
      time: 0, key: 'Q', step: 1, source, type: 'magic', raw: 10, damage: 10,
      absorbed: 0, healthLost: 10, healthAfter: 990 - i * 10,
    })),
  }
  const view = mount(EstimateTable, {
    props: {
      catalogue, title: 'A', assumptions: [],
      result: {
        target: target('dummy'), lines: [], combo,
        fight: { ...combo, key: 'fight', duration: 1, dps: 40, timeToKill: null },
      },
    },
  })
  const rows = view.findAll('details tbody tr').map(row => row.findAll('td')[1]!.text())
  expect(rows).toHaveLength(4)
  expect(rows.every(label => label.includes('Step 2, Q'))).toBe(true)
  expect(rows[1]).toContain('Rocketbelt')
  expect(rows[2]).toContain('Electrocute')
  expect(rows[3]).toContain('#99999')
  view.unmount()
})

it('never presents an impact as the whole cast', () => {
  const combo: DamageLine = {
    key: 'combo', state: 'estimated', coverage: 'impact', reason: null, total: 40,
    byType: { physical: 0, magic: 40, true: 0 }, healthLost: 40, healthLostPercent: 0.04, events: [], assumptions: [],
  }
  const view = mount(EstimateTable, {
    props: {
      catalogue, title: 'A', assumptions: [],
      result: {
        target: target('dummy'), lines: [], combo,
        fight: { ...combo, coverage: 'full', key: 'fight', duration: 1, dps: 40, timeToKill: 1 },
      },
    },
  })
  expect(view.text()).toContain(translate('en', 'dc.partial'))
  expect(view.text()).toContain(translate('en', 'dc.impactOnly'))
  view.unmount()
})

// 16.24.1 bins: spells whose stale `mana` array differs from the current `manaValues`.
it.each([
  [18, 'Q', 'TristanaQ', [30, 35, 40, 45, 50, 50], [15, 20, 25, 30, 35, 40], 35],
  [134, 'E', 'SyndraE', [50, 50, 50, 50, 50, 50], [60, 60, 60, 60, 60, 60], 60],
  [63, 'E', 'BrandE', [70, 75, 80, 85, 90, 95], [90, 90, 90, 90, 90, 90], 90],
] as const)('charges champion %i the current cost of %s', (championId, key, script, mana, values, cost) => {
  const trial = newBoard(patch).a
  trial.attacker.championId = championId
  trial.attacker.ranks = { Q: 5, W: 5, E: 5, R: 2 }
  trial.combo = [{ key }]
  const names = ['Q', 'W', 'E'].map(slot => slot === key ? script : slot)
  const numbers = (mSpell: object) => ({
    stats: {},
    bin: {
      'Characters/Test/CharacterRecords/Root': { spellNames: names },
      'Spell': { mScriptName: script, mSpell },
    },
  })
  expect(comboCost(trial, numbers({ mana, manaValues: { values } }))).toBe(cost)
  expect(comboCost(trial, numbers({ mana }))).toBeNull()
})

it('names each item step and follows its handle after a keyboard move', async () => {
  const trial = reactive(newBoard(patch).a)
  trial.attacker.items = [{ id: 3077 }, { id: 3152 }]
  trial.combo = trial.attacker.items.map(({ id }) => ({ key: 'item', itemId: id }))
  const view = mount(ComboEditor, { attachTo: document.body, props: { catalogue, modelValue: trial }, global })
  try {
    for (const [i, name] of ['Tiamat', 'Rocketbelt'].entries()) {
      const buttons = view.findAll('ol li')[i]!.findAll('button')
      expect(buttons).toHaveLength(4)
      for (const button of buttons) expect(button.attributes('aria-label')).toContain('Step ' + (i + 1) + ', ' + name)
    }
    const handle = view.get<HTMLButtonElement>('button[draggable="true"]')
    handle.element.focus()
    await handle.trigger('keydown', { key: 'ArrowDown' })
    await nextTick()
    const moved = view.findAll('button[draggable="true"]')[1]!
    expect(moved.attributes('aria-label')).toContain('Step 2, Tiamat')
    expect(document.activeElement).toBe(moved.element)
  }
  finally {
    view.unmount()
  }
})

it('associates the stacks and effect state fields with the equipment name', () => {
  const modelValue = newBoard(patch).a.attacker
  modelValue.items = [{ id: 3077 }, { id: 3152 }]
  const view = mount(Equipment, { props: { catalogue, modelValue }, global })
  for (const [i, name] of ['Tiamat', 'Rocketbelt'].entries()) {
    const labels = view.findAll('details')[i]!.findAll('label')
    expect(labels).toHaveLength(2)
    for (const label of labels) expect(label.text()).toContain(name)
  }
  view.unmount()
})

it('recognizes explicit zero and both movement terms from the real shop', () => {
  const shop = {
    1001: item(1001, { totalGold: 300, tags: ['Boots'], description: '<stats>25 Move Speed</stats>' }),
    3006: item(3006, {
      totalGold: 1100, from: [1001, 1042, 1042], tags: ['Boots'],
      description: '<stats>30% Attack Speed<br>45 Move Speed</stats>',
    }),
  }
  for (const id of [40, 86]) {
    const { data, scenario } = setup(id)
    data.resolveBuild = createResolveBuild(data.patch, shop, null, data.champions)
    expect(hasBuildSpeed(scenario.attacker, data)).toBe(true)
    scenario.attacker.items = [{ id: 3006 }]
    expect(hasBuildSpeed(scenario.attacker, data)).toBe(true)
    data.resolveBuild = () => ({})
    expect(hasBuildSpeed(scenario.attacker, data)).toBe(false)
  }
})

it('only hides a manual speed when the selected build provides the entire input', async () => {
  const { scenario: { attacker }, data } = setup(40)
  attacker.items = [{ id: 1001 }]
  for (const stats of [{ moveSpeedFlat: 0 }, { moveSpeedPercent: 0 }, { itemAttackSpeed: 0 }]) {
    data.resolveBuild = () => stats
    expect(hasBuildSpeed(attacker, data)).toBe(false)
  }
  const props = { championId: 40, attack: true, attacker, automaticSpeed: false }
  const view = mount(AssumptionFields, { props })
  const label = translate('en', 'dc.bonusMoveSpeed')
  expect(view.text()).toContain(label)
  data.resolveBuild = () => ({ moveSpeedFlat: 0, moveSpeedPercent: 0 })
  await view.setProps({ automaticSpeed: hasBuildSpeed(attacker, data) })
  expect(view.text()).not.toContain(label)
  expect(view.text()).toContain(translate('en', 'dc.selfShield'))
  await view.setProps({ step: true, action: 'W', automaticSpeed: false })
  expect(view.text()).toContain(label)
  await view.setProps({ automaticSpeed: true })
  expect(view.text()).not.toContain(label)
  view.unmount()
})
