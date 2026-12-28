/**
 * The hover card of the nerd page's charts: one per chart, placed at the
 * pointer in viewport coordinates (`NerdTip`), on the side with more room so it
 * never covers the mark it reads. A mark opens it on pointer and on keyboard
 * focus alike; what it shows is also in the page's tables, so it enhances and
 * never gates.
 */
export interface TipLine {
  label: string
  value: string
  /** A short key of the series' colour beside the line (a CSS colour). */
  swatch?: string
}

export interface ChartTip {
  anchor: () => { x: number, y: number } | null
  title: string
  lines: TipLine[]
}

export function useChartTip() {
  const box = ref<HTMLElement | null>(null)
  const tip = ref<ChartTip | null>(null)

  function show(event: MouseEvent | FocusEvent, title: string, lines: TipLine[]) {
    const frame = box.value
    const mark = event.currentTarget
    if (!frame || !(mark instanceof Element)) return
    // In the forest plots the focusable strip is much wider than the estimate.
    const dot = mark.querySelector('[data-chart-mark]')
    const rect = mark.getBoundingClientRect()
    const pointer = 'clientX' in event && event.type !== 'focus'
    const dx = pointer ? event.clientX - rect.left : rect.width / 2
    const dy = pointer ? event.clientY - rect.top : rect.height / 2

    // A scrolled mark already includes the scroll offset in its viewport rect.
    // Keep the original point on the mark as the table or the page moves.
    const anchor = () => {
      if (!mark.isConnected || mark.closest('[inert]')) return null
      const bounds = frame.getBoundingClientRect()
      const current = mark.getBoundingClientRect()
      const point = dot?.getBoundingClientRect()
      const x = point ? point.left + point.width / 2 : current.left + dx
      const y = point ? point.top + point.height / 2 : current.top + dy
      if (current.right <= bounds.left || current.left >= bounds.right || y < bounds.top || y > bounds.bottom) return null
      return { x: Math.max(bounds.left, Math.min(bounds.right, x)), y }
    }
    tip.value = { anchor, title, lines }
  }

  const hide = () => {
    tip.value = null
  }

  return { box, tip, show, hide }
}
