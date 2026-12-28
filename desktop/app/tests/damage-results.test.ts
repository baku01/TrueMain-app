import { mount } from '@vue/test-utils'
import { computed, nextTick, ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { translate } from '#common/utils/i18n'
import type { DamageLine, TargetResult } from '~/utils/damage/types'
import ComboStrip from '~/components/damage-calc/ComboStrip.vue'
import CompareResults from '~/components/damage-calc/CompareResults.vue'
import RankDots from '~/components/damage-calc/RankDots.vue'
import { maxHealth, timeToKillText, whole } from '~/components/damage-calc/results'
import { rankLimit, target } from '~/components/damage-calc/scenario'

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
    expect(rows).toHaveLength(4)
    const [combo, , kill, q] = rows.map(row => row.findAll('td').at(-1)!.text())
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
    const rows = view.findAll('tbody tr').map(row => row.findAll('td').at(-1)!.text())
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
