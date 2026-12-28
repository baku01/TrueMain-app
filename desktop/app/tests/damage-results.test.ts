import { mount } from '@vue/test-utils'
import { computed, nextTick, reactive, ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { translate } from '#common/utils/i18n'
import type { DamageLine, TargetResult } from '~/utils/damage/types'
import ComboStrip from '~/components/damage-calc/ComboStrip.vue'
import CompareResults from '~/components/damage-calc/CompareResults.vue'
import RankDots from '~/components/damage-calc/RankDots.vue'
import ComboEditor from '~/components/damage-calc/ComboEditor.vue'
import Equipment from '~/components/damage-calc/Equipment.vue'
import DamageTypes from '~/components/damage-calc/DamageTypes.vue'
import ResultDetails from '~/components/damage-calc/ResultDetails.vue'
import ResultLines from '~/components/damage-calc/ResultLines.vue'
import { maxHealth, timeToKillText, whole } from '~/components/damage-calc/results'
import { newBoard, rankLimit, target } from '~/components/damage-calc/scenario'

const catalogue = { champions: [], items: {}, runes: {}, spells: {} }
const global = { stubs: { UIcon: true } }

function line(key: DamageLine['key'], total: number | null, extra: Partial<DamageLine> = {}): DamageLine {
  return {
    key, state: total == null ? 'unsupported' : 'estimated', reason: null, total,
    byType: total == null ? null : { physical: 0, magic: total, true: 0 },
    healthLost: total, healthLostPercent: total == null ? null : total / 1000, events: [], assumptions: [], ...extra,
  }
}

function result(combo: number, q: number | null, timeToKill: number | null): TargetResult {
  return {
    target: target('dummy'),
    lines: [line('Q', q)],
    combo: line('combo', combo),
    fight: {
      ...line('fight', 500), duration: 6, dps: combo / 10, timeToKill,
      reason: timeToKill == null ? 'horizon' : null,
    },
  }
}

beforeEach(() => {
  for (const [key, value] of Object.entries({ computed, nextTick, ref })) vi.stubGlobal(key, value)
})
afterEach(() => vi.unstubAllGlobals())

describe('results', () => {
  it('names the item behind a delayed share and an execution in the hit list', () => {
    const value = result(900, 100, null)
    const event = { time: 1, step: 0, key: 'Q' as const, type: 'true' as const, absorbed: 0, healthAfter: 0 }
    value.combo.events = [
      { ...event, source: '6333', raw: 30, damage: 30, healthLost: 30, stored: true },
      { ...event, source: '6676', raw: 0, damage: 0, healthLost: 47, execute: true },
    ]
    const items = { 6333: { name: 'Death\'s Dance' }, 6676: { name: 'The Collector' } }
    const rows = mount(ResultDetails, {
      global, props: { result: value, assumptions: [], catalogue: { ...catalogue, items } as never },
    }).findAll('tbody tr').map(row => row.text())
    expect(rows[0]).toContain('Death\'s Dance')
    expect(rows[0]).toContain(translate('en', 'dc.stored'))
    expect(rows[1]).toContain('The Collector · ' + translate('en', 'dc.execute'))
    expect(rows[1]).toContain('47')
    expect(rows[1]).toContain('—')
  })

  const sides = (a: TargetResult, b: TargetResult, comparable = true) => mount(CompareResults, {
    global,
    props: {
      catalogue, comparable, a: { title: 'A · Lux', result: a }, b: { title: 'B · Lux', result: b },
      difference: comparable
        ? { combo: a.combo.total! - b.combo.total!, dps: a.fight.dps! - b.fight.dps!, timeToKill: null }
        : { combo: null, dps: null, timeToKill: null },
    },
  })

  it('puts A, B and the difference on one row, and says who is ahead in words', () => {
    const view = sides(result(900, 100, null), result(965, 100, 4))
    const rows = view.findAll('tbody tr')
    expect(rows).toHaveLength(5)
    expect(rows[3]!.text()).toBe(translate('en', 'dc.isolated'))
    const cells = [rows[0]!, rows[2]!, rows[4]!].map(row => row.findAll('td').at(-1)!.text())
    const [combo, kill, q] = cells
    expect(combo).toContain('-65')
    expect(combo).toContain(translate('en', 'dc.ahead', { side: 'B' }))
    expect(kill).toContain(translate('en', 'dc.killsFirst', { side: 'B' }))
    expect(q).toContain(translate('en', 'dc.tie'))
    expect(rows[2]!.text()).toContain(translate('en', 'dc.survives', { seconds: '6' }))
    view.unmount()
  })

  it('refuses a difference against a different target or a missing figure', () => {
    for (const view of [
      sides(result(900, 100, null), result(965, 120, null), false),
      sides(result(900, null, null), result(965, 120, null)),
    ]) {
      const q = view.findAll('tbody tr').at(-1)!.findAll('td').at(-1)!.text()
      expect(q).toContain('—')
      expect(q).toContain(translate('en', 'dc.noComparison'))
      view.unmount()
    }
  })

  it('does not subtract a single impact from a full cast', () => {
    const impact = result(900, 100, null)
    impact.combo.coverage = 'impact'
    impact.lines[0]!.coverage = 'impact'
    const view = sides(impact, result(965, 120, null))
    const rows = view.findAll('tbody tr').map(row => row.findAll('td').at(-1)?.text() ?? '')
    for (const cell of [rows[0]!, rows.at(-1)!]) expect(cell).toContain(translate('en', 'dc.noComparison'))
    expect(view.text()).toContain(translate('en', 'dc.impactOnly'))
    view.unmount()
  })

  it('rounds figures, explains an empty time to kill and finds a champion target health', () => {
    expect([whole(646.213), whole(497.744), whole(null)]).toEqual(['646', '498', '—'])
    const survived = result(900, 100, null).fight
    expect(timeToKillText(survived, catalogue)).toBe(translate('en', 'dc.survives', { seconds: '6' }))
    expect(timeToKillText({ ...survived, timeToKill: 4.25 }, catalogue)).toBe('4.25 s')
    expect(maxHealth({ ...result(250, 100, null), target: { kind: 'champion', championId: 22 } })).toBe(1000)
    expect(maxHealth({ ...result(0, 100, null), target: { kind: 'champion', championId: 22 } })).toBeNull()
  })

  it('opens the combo editor from the icons, which read as the sequence', async () => {
    const view = mount(ComboStrip, {
      global, props: { combo: [{ key: 'Q' }, { key: 'AA' }], source: { catalogue }, label: 'Edit combo A' },
    })
    expect(view.get('button').attributes('aria-label')).toBe('Edit combo A: Q → ' + translate('en', 'dc.AA'))
    await view.get('button').trigger('click')
    expect(view.emitted('edit')).toHaveLength(1)
    view.unmount()
  })

  it('writes each damage type apart from its amount, and why rows exceed the combo', () => {
    const types = mount(DamageTypes, { props: { split: { physical: 74, magic: 955, true: 0 }, amounts: true } })
    expect(types.findAll('.inline-flex').map(el => el.text())).toEqual([
      translate('en', 'damage.meter.physical') + ' 74', translate('en', 'damage.meter.magic') + ' 955',
    ])
    types.unmount()
    const lines = mount(ResultLines, { global, props: { result: result(900, 100, null), source: { catalogue } } })
    expect(lines.get('p').text()).toBe(translate('en', 'dc.isolated'))
    lines.unmount()
  })

  it('keeps a combo step on one line and offers D and F only with a spell there', () => {
    const trial = newBoard('16.24.1').a
    const view = mount(ComboEditor, { global, props: { catalogue, modelValue: trial } })
    const append = (key: string) => view.find('[aria-label="' + translate('en', 'dc.append', { key }) + '"]')
    expect(append('D').exists()).toBe(false)
    expect(append('F').exists()).toBe(false)
    const row = view.get('ol li > div')
    expect(row.findAll('button')).toHaveLength(4)
    expect(row.find('input').exists()).toBe(true)
    view.unmount()
    trial.attacker.spells = [14]
    const equipped = mount(ComboEditor, { global, props: { catalogue, modelValue: trial } })
    expect(equipped.find('[aria-label="' + translate('en', 'dc.append', { key: 'D' }) + '"]').exists()).toBe(true)
    expect(equipped.find('[aria-label="' + translate('en', 'dc.append', { key: 'F' }) + '"]').exists()).toBe(false)
    equipped.unmount()
  })

  it('asks the attacker for the Yun Tal stacks in plain sight', async () => {
    const build = reactive({ kind: 'champion' as const, items: [{ id: 3032 } as { id: number, stacks?: number }], runes: [], spells: [] })
    const view = mount(Equipment, { global: { stubs: { UIcon: true, USelectMenu: true } }, props: { catalogue, modelValue: build } })
    const field = view.findAll('label').find(label => label.text().includes(translate('en', 'dc.yunTalStacks')))!
    expect(field.element.closest('details')).toBeNull()
    await field.get('input').setValue('10')
    expect(build.items[0]!.stacks).toBe(10)
    view.unmount()
    const target = mount(Equipment, { global: { stubs: { UIcon: true, USelectMenu: true } }, props: { catalogue, noSpells: true, modelValue: build } })
    expect(target.text()).not.toContain(translate('en', 'dc.yunTalStacks'))
    target.unmount()
  })

  it('offers a target no summoner spells, unless the scenario already has some', () => {
    const tabs = (spells: number[], noSpells: boolean) => {
      const view = mount(Equipment, {
        global: { stubs: { UIcon: true, USelectMenu: true } },
        props: { catalogue, noSpells, modelValue: { kind: 'champion' as const, items: [], runes: [], spells } },
      })
      const found = view.findAll('button[aria-pressed]').map(button => button.text().split(' ')[0])
      view.unmount()
      return found
    }
    const [items, runes, spells] = ['dc.items', 'dc.runes', 'dc.spells'].map(key => translate('en', key))
    expect(tabs([], true)).toEqual([items, runes])
    expect(tabs([14], true)).toEqual([items, runes, spells])
    expect(tabs([], false)).toEqual([items, runes, spells])
  })

  it('sets a rank by click or keyboard from zero to the ability limit', async () => {
    const view = mount(RankDots, {
      attachTo: document.body,
      props: {
        'label': 'R', 'max': 3, 'modelValue': 3,
        'onUpdate:modelValue': (value: number) => { void view.setProps({ modelValue: value }) },
      },
    })
    const dots = () => view.findAll<HTMLButtonElement>('[role="radio"]')
    try {
      expect(dots()).toHaveLength(4)
      // Zero is a named reset button, with no figure beside the dots.
      expect(dots()[0]!.attributes('aria-label')).toBe(translate('en', 'dc.rankZero'))
      expect(view.text()).toBe('')
      expect(dots().filter(dot => dot.attributes('tabindex') === '0')).toHaveLength(1)
      await dots()[3]!.trigger('keydown', { key: 'ArrowRight' })
      expect(view.props('modelValue')).toBe(0)
      expect(document.activeElement).toBe(dots()[0]!.element)
      await dots()[0]!.trigger('keydown', { key: 'End' })
      expect(view.props('modelValue')).toBe(3)
      await dots()[1]!.trigger('click')
      expect(dots()[1]!.attributes('aria-checked')).toBe('true')
    }
    finally {
      view.unmount()
    }
    expect([rankLimit(99, 'Q', 3), rankLimit(99, 'R', 2), rankLimit(77, 'R', 2), rankLimit(99, 'R', 5)]).toEqual([5, 3, 6, 5])
  })
})
