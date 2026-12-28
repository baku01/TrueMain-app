/** Keep a chart's floating card beside its mark, including at either edge of the window. */
export function chartTipPosition(x: number, y: number, width: number, height: number, viewportWidth: number, viewportHeight: number) {
  const gap = 12
  const inset = 8
  const left = x > viewportWidth / 2 ? x - width - gap : x + gap
  return {
    left: Math.max(inset, Math.min(left, viewportWidth - width - inset)),
    top: Math.max(inset, Math.min(y - height / 2, viewportHeight - height - inset)),
  }
}
