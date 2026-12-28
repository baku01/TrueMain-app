import { mount } from '@vue/test-utils'
import { computed, nextTick, reactive, ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { translate } from '#common/utils/i18n'
import type { DamageData, DamageLine, RotationInfo, RotationResult, TargetResult } from '~/utils/damage/types'
import { damageReason, rotationOptions, suggestedRotation } from '~/utils/damage'
import CompareResults from '~/components/damage-calc/CompareResults.vue'
import EstimateTable from '~/components/damage-calc/EstimateTable.vue'
import RotationEditor from '~/components/damage-calc/RotationEditor.vue'
import { boardLink, readBoard } from '~/components/damage-calc/exchange'
import { leftOutText } from '~/components/damage-calc/results'
import { copy, newBoard, target, type Trial } from '~/components/damage-calc/scenario'

vi.mock('~/utils/damage', async (original) => {
  const api = await original<typeof import('~/utils/damage')>()
  return { ...api, rotationOptions: vi.fn(), suggestedRotation: vi.fn() }
})

const catalogue = { champions: [], items: {}, runes: {}, spells: {} }
const global = { stubs: { UIcon: true } }
const info = (key: RotationInfo['key'], reason: string | null = null): RotationInfo =>
  ({ key, casts: 0, cooldown: null, castTime: null, cost: null, reason })

beforeEach(() => {
  for (const [key, value] of Object.entries({ computed, nextTick, ref })) vi.stubGlobal(key, value)
  vi.mocked(rotationOptions).mockReturnValue([info('Q'), info('E'), info('R', 'rotation')])
  vi.mocked(suggestedRotation).mockReturnValue({ priority: [{ key: 'Q' }, { key: 'E' }] })
})
afterEach(() => vi.unstubAllGlobals())

describe('ability rotation', () => {
  it('keeps the suggestion until it is edited, and says why a button is out', async () => {
    const trial = reactive<Trial>(copy(newBoard('16.24.1').a))
    const view = mount(RotationEditor, { global, props: { modelValue: trial, catalogue, data: {} as DamageData } })
    expect(view.text()).toContain(translate('en', 'dc.suggestedOrder'))
    expect(view.get('[data-outside]').text()).toContain(damageReason('rotation', 'en'))
    expect(trial.rotation).toBeUndefined()

    await view.get('[data-list="priority"] [aria-label^="Move down"]').trigger('click')
    expect(trial.rotation?.priority.map(row => row.key)).toEqual(['E', 'Q'])
    expect(view.text()).toContain(translate('en', 'dc.yourOrder'))

    await view.findAll('button').find(b => b.text() === translate('en', 'dc.restoreOrder'))!.trigger('click')
    expect(trial.rotation).toBeUndefined()
    view.unmount()
  })

  it('takes a health threshold per priority row, in percent', async () => {
    const trial = reactive<Trial>(copy(newBoard('16.24.1').a))
    const view = mount(RotationEditor, { global, props: { modelValue: trial, catalogue, data: {} as DamageData } })
    await view.get('[data-list="priority"] input[placeholder="—"]').setValue('40')
    expect(trial.rotation?.priority[0]).toEqual({ key: 'Q', healthBelow: 0.4 })
    view.unmount()
  })

  it('says a reason shared by every button once, and keeps one on the row that refused', () => {
    const trial = reactive<Trial>(copy(newBoard('16.24.1').a))
    const rows = (props: object) => mount(RotationEditor, { global, props: { modelValue: trial, catalogue, data: {} as DamageData, ...props } })
    const times = (text: string, reason: string) => text.split(damageReason(reason, 'en')).length - 1

    vi.mocked(rotationOptions).mockReturnValue([info('Q', 'rotationKit'), info('E', 'rotationKit'), info('AA', 'rotationKit')])
    vi.mocked(suggestedRotation).mockReturnValue({ priority: [] })
    const kit = rows({})
    expect(times(kit.text(), 'rotationKit')).toBe(1)
    expect(kit.text()).not.toContain(translate('en', 'dc.suggestedOrder'))
    kit.unmount()

    vi.mocked(rotationOptions).mockReturnValue([info('Q', 'idle'), info('E')])
    trial.rotation = { priority: [{ key: 'Q' }, { key: 'E' }] }
    const plan = rows({ result: { state: 'unsupported', reason: 'idle', rows: [] } })
    expect(plan.get('[data-list="priority"] li').text()).toContain(damageReason('idle', 'en'))
    plan.unmount()
  })

  it('states the rule of the suggested order', () => {
    // The engine owns the sentence: it applies the rule.
    expect(damageReason('rotationOrder', 'en')).not.toBe('rotationOrder')
    expect(damageReason('rotationOrder', 'pt-BR')).not.toBe('rotationOrder')
  })

  it('saves a chosen order with the scenario and refuses a broken one', () => {
    const board = newBoard('16.24.1')
    board.a.rotation = { opening: [{ key: 'E' }], priority: [{ key: 'Q', uses: 2, healthBelow: 0.4 }, { key: 'AA' }] }
    expect(readBoard(boardLink(board))?.a.rotation).toEqual(board.a.rotation)
    for (const priority of [[{ key: 'Q' }, { key: 'Q' }], [{ key: 'P' }], [{ key: 'Q', uses: 0 }], [{ key: 'R', healthBelow: 40 }]]) {
      expect(readBoard(JSON.stringify({ ...board, a: { ...board.a, rotation: { priority } } }))).toBeNull()
    }
  })

  it('shows damage per second with abilities beside the attack-only figure', () => {
    const line = (key: DamageLine['key'], total: number, assumptions: string[] = []): DamageLine => ({
      key, state: 'estimated', reason: null, total, byType: { physical: 0, magic: total, true: 0 },
      healthLost: total, healthLostPercent: total / 1000, events: [], assumptions,
    })
    const result: TargetResult = {
      target: target('dummy'), lines: [], combo: line('combo', 300),
      fight: { ...line('fight', 120), duration: 6, dps: 20, timeToKill: 9 },
      rotation: {
        ...line('fight', 900), duration: 6, dps: 150, timeToKill: 4,
        plan: { priority: [{ key: 'Q' }] }, casts: [], rows: [info('Q'), info('W', 'rotation'), info('E', 'idle')],
        mana: { start: 400, spent: 250, end: 150 },
      },
    }
    const view = mount(EstimateTable, { global, props: { result, assumptions: [], title: 'A', catalogue } })
    const text = view.text()
    expect(text.indexOf(translate('en', 'dc.rotationDps'))).toBeLessThan(text.indexOf(translate('en', 'dc.dps')))
    expect(text).toContain('150')
    // Which button is missing, and which way the figure is off. An idle one is not missed.
    expect(text).toContain(translate('en', 'dc.without', { buttons: 'W' }))
    // Both times to kill say where the clock starts: a rotation may open with a buff, which hits nothing.
    expect(text).toContain(translate('en', 'dc.fromFirstAction'))
    expect(text).toContain(translate('en', 'dc.fromFirstHit'))
    expect(text).toContain(translate('en', 'dc.suggestedOrder'))
    expect(text).toContain(translate('en', 'dc.manaFlow', { start: '400', spent: '250', end: '150' }))
    view.unmount()
  })

  it('names what the player took out, gives unknown regeneration a floor and compares no cut rotation', () => {
    const fight = {
      key: 'fight' as const, state: 'estimated' as const, reason: null, total: 120,
      byType: { physical: 120, magic: 0, true: 0 }, healthLost: 120, healthLostPercent: 0.12,
      events: [], assumptions: [] as string[], duration: 6, dps: 20, timeToKill: 9,
    }
    const side = (rows: RotationInfo[], assumptions: string[] = []): TargetResult => ({
      target: target('dummy'), lines: [], combo: { ...fight, key: 'combo' }, fight,
      rotation: {
        ...fight, assumptions, plan: { priority: [{ key: 'Q' }] }, casts: [], rows,
        mana: { start: 400, spent: 250, end: 150 },
      },
    })
    const whole = side([info('Q'), info('R')], ['regenUnknown'])
    const one = mount(EstimateTable, { global, props: { result: whole, assumptions: [], title: 'A', catalogue, customOrder: true } })
    expect(one.text()).toContain(translate('en', 'dc.without', { buttons: 'R' }))
    expect(one.text()).toContain(translate('en', 'dc.manaFlowAtLeast', { start: '400', spent: '250', end: '150' }))
    one.unmount()

    const cut = side([info('Q'), info('W', 'rotation')])
    const difference = { target: 0, combo: 0, dps: 0, timeToKill: 0, rotationDps: 5, rotationTimeToKill: -1 }
    const both = mount(CompareResults, {
      global,
      props: { a: { title: 'A', result: whole }, b: { title: 'B', result: cut }, difference, comparable: true, catalogue },
    })
    const row = both.findAll('tr').find(tr => tr.text().startsWith(translate('en', 'dc.rotationDps')))!
    expect(row.text()).toContain(translate('en', 'dc.without', { buttons: 'W' }))
    expect(row.text()).toContain(translate('en', 'dc.noComparison'))
    const times = both.findAll('tr').find(tr => tr.text().startsWith(translate('en', 'dc.rotationTtk')))!
    expect(times.text()).toContain(translate('en', 'dc.fromFirstAction'))
    both.unmount()
  })

  it('misses an unread active only when it raises damage', () => {
    const active = (itemId: number, reason = 'effect'): RotationInfo => ({ ...info('item', reason), itemId })
    const rotation = {
      state: 'estimated', assumptions: [], plan: { priority: [{ key: 'Q' }] },
      rows: [info('Q'), active(2522), active(3143), active(2140, 'activeOff')],
    } as unknown as RotationResult
    expect(leftOutText(rotation, { catalogue })).toBe(translate('en', 'dc.without', { buttons: '#2522' }))
  })

  it('refuses an unreviewed kit on one line, keeping the attack-only figures', () => {
    const fight = {
      key: 'fight' as const, state: 'estimated' as const, reason: null, total: 120,
      byType: { physical: 120, magic: 0, true: 0 }, healthLost: 120, healthLostPercent: 0.12,
      events: [], assumptions: [], duration: 6, dps: 20, timeToKill: 9,
    }
    const result: TargetResult = {
      target: target('dummy'), lines: [], combo: { ...fight, key: 'combo' }, fight,
      rotation: {
        ...fight, state: 'unsupported', reason: 'rotationKit', total: null, byType: null, dps: null, timeToKill: null,
        plan: { priority: [] }, casts: [], rows: [], mana: null,
      },
    }
    const view = mount(EstimateTable, { global, props: { result, assumptions: [], title: 'A', catalogue } })
    const text = view.text()
    expect(text).toContain(translate('en', 'dc.rotationRefused', { reason: damageReason('rotationKit', 'en') }))
    expect(text).not.toContain(translate('en', 'dc.rotationDps'))
    expect(text).toContain(translate('en', 'dc.dps'))
    expect(text).toContain('20')
    view.unmount()
  })
})
