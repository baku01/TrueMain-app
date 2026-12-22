import { mix } from '~/utils/catppuccin'

/** WCAG 2's relative luminance of a `#rrggbb` colour. */
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5]
    .map(at => Number.parseInt(hex.slice(at, at + 2), 16) / 255)
    .map(channel => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
}

/** WCAG 2's contrast ratio of two colours, 1 to 21: small text needs 4.5, large text and marks 3. */
export function contrast(a: string, b: string): number {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y)
  return (high! + 0.05) / (low! + 0.05)
}

/** A surface a colour is read on, and the contrast it needs there. */
export type Reading = readonly [surface: string, ratio: number]

/**
 * `color` as it is where it reads on every surface, else moved the least it
 * takes toward black (a light theme) or white, which keeps its hue.
 */
export function legible(color: string, readings: Reading[], light: boolean): string {
  const end = light ? '#000000' : '#ffffff'
  for (let amount = 0; amount < 1; amount += 0.02) {
    const moved = mix(color, end, amount)
    if (readings.every(([surface, ratio]) => contrast(moved, surface) >= ratio)) return moved
  }
  return end
}
