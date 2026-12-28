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

/**
 * The tier list's small figures, on the solid pane under each name. Keep the
 * one-sided data axis: the losing bands step down a neutral ramp, the two
 * winning bands take the accent at different strengths.
 */
export function tierRateTokens(pane: string, accent: string, light: boolean) {
  const neutral = (ratio: number) => legible(pane, [[pane, ratio]], light)
  const mid = neutral(7)
  const good = legible(accent, [[pane, 6]], light)
  // Even a very bright accent needs a separate, quieter step just above average.
  let quiet = good
  for (let amount = 0.02; amount < 1; amount += 0.02) {
    const next = mix(good, pane, amount)
    if (contrast(next, pane) < 4.6) break
    quiet = next
  }
  return {
    '--tm-rate-good': good,
    '--tm-rate-good-dim': quiet,
    '--tm-rate-mid': mid,
    '--tm-rate-bad-dim': neutral(5.6),
    '--tm-rate-bad': neutral(4.6),
  }
}

/** The catalogue tints a header by up to 22%. Bound every tree tint by white on dark, black on light. */
export function runeTitleInk(text: string, surfaces: string[], light: boolean) {
  const tint = light ? '#000000' : '#ffffff'
  // Include the pane's faint top light as well as the tree wash.
  return legible(text, surfaces.map(surface => [mix(surface, tint, 0.25), 4.6] as const), light)
}
