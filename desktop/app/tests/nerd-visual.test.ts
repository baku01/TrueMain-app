import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, ref, watch } from 'vue'
import { useChartTip } from '~/composables/useChartTip'
import { chartTipPosition } from '~/utils/chart-tip-position'
import NerdDetails from '~/components/nerd/NerdDetails.vue'

beforeEach(() => {
  vi.stubGlobal('watch', watch)
  vi.stubGlobal('ref', ref)
  vi.stubGlobal('computed', computed)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('nerd charts', () => {
  it('keeps the drawn slot out of keyboard navigation when closed', async () => {
    const wrapper = mount(NerdDetails, {
      slots: { default: '<button id="mark">Mark</button>' },
      global: { stubs: { UIcon: true, NerdMath: true } },
    })
    const toggle = wrapper.get('.nerd-details-toggle')
    const body = wrapper.get('.nerd-details-body')
    expect(wrapper.find('#mark').exists()).toBe(false)
    await toggle.trigger('click')
    expect(body.element.hasAttribute('inert')).toBe(false)
    await toggle.trigger('click')
    expect(wrapper.find('#mark').exists()).toBe(true)
    expect(body.element.hasAttribute('inert')).toBe(true)
    await toggle.trigger('click')
    expect(body.element.hasAttribute('inert')).toBe(false)
    wrapper.unmount()
  })

  it('follows the estimate on focus as a table scrolls, without adding its scroll offset twice', () => {
    const chart = useChartTip()
    const frame = document.createElement('div')
    const strip = document.createElement('div')
    const dot = document.createElement('span')
    dot.setAttribute('data-chart-mark', '')
    strip.append(dot)
    frame.append(strip)
    document.body.append(frame)
    try {
      chart.box.value = frame
      frame.getBoundingClientRect = () => new DOMRect(80, 40, 400, 200)
      strip.getBoundingClientRect = () => new DOMRect(100, 60, 320, 20)
      dot.getBoundingClientRect = () => new DOMRect(335, 65, 10, 10)
      strip.addEventListener('focus', event => chart.show(event, 'Estimate', []))
      strip.dispatchEvent(new FocusEvent('focus'))
      expect(chart.tip.value?.anchor()).toEqual({ x: 340, y: 70 })
      dot.getBoundingClientRect = () => new DOMRect(215, 65, 10, 10)
      expect(chart.tip.value?.anchor()).toEqual({ x: 220, y: 70 })
      frame.setAttribute('inert', '')
      expect(chart.tip.value?.anchor()).toBeNull()
    }
    finally {
      frame.remove()
    }
  })

  it('fits the measured card near either corner of a minimum window', () => {
    expect(chartTipPosition(4, 3, 200, 100, 960, 640)).toEqual({ left: 16, top: 8 })
    expect(chartTipPosition(954, 637, 200, 100, 960, 640)).toEqual({ left: 742, top: 532 })
  })
})
