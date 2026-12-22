import { describe, expect, it } from 'vitest'
import type { PaletteTheme } from '~/utils/themes'
import { flavorTokens } from '~/utils/app-theme'
import { ACCENTS } from '~/utils/catppuccin'
import { contrast, legible } from '~/utils/contrast'
import { PALETTE_THEMES, themeDef } from '~/utils/themes'

/** OKLab's lightness: how far apart two surfaces read. */
const lightness = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map(at => Number.parseInt(hex.slice(at, at + 2), 16) / 255).map(c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  const l = Math.cbrt(0.4122214708 * r! + 0.5363325634 * g! + 0.0514459929 * b!)
  const m = Math.cbrt(0.2119034982 * r! + 0.6806995451 * g! + 0.1073969566 * b!)
  const s = Math.cbrt(0.0883024619 * r! + 0.2817188376 * g! + 0.629978711 * b!)
  return 0.2104542553 * l + 0.793617785 * m - 0.004072042 * s
}

/** The app's own themes: their secondary type legible on page and panes, their panes set apart from the page. */
const OWN: PaletteTheme[] = ['kda-firestarter', 'kda-firestarter-light', 'christmas', 'christmas-light', 'soviet', 'cinnamoroll', 'cinnamoroll-night', 'cinnamoroll-sakura'] as PaletteTheme[]

describe('the app\'s own themes', () => {
  for (const theme of OWN) {
    it(`${theme}: muted type 4.5:1 and dimmed 3:1 on its page and panes, panes apart from the page`, () => {
      const def = themeDef(theme)
      const tokens = { ...flavorTokens(theme, def.accent), ...def.tokens }
      for (const surface of [tokens['--ui-bg']!, tokens['--tm-pane']!]) {
        expect(contrast(tokens['--ui-text-muted']!, surface), `muted on ${surface}`).toBeGreaterThanOrEqual(4.5)
        expect(contrast(tokens['--ui-text-dimmed']!, surface), `dimmed on ${surface}`).toBeGreaterThanOrEqual(3)
      }
      if (!def.light) expect(Math.abs(lightness(tokens['--tm-pane']!) - lightness(tokens['--ui-bg']!))).toBeGreaterThanOrEqual(0.04)
    })
  }
})

describe('every theme', () => {
  /** What small text is written in: each reads on the panes, where nearly all of it is. */
  const SMALL = [
    '--ui-text-highlighted', '--ui-text', '--ui-text-toned', '--ui-text-muted',
    '--ui-primary', '--ui-success', '--ui-warning', '--ui-error', '--ui-info',
    '--color-ally', '--color-enemy', '--color-data-good', '--color-tier-s', '--color-tier-a', '--color-tier-c',
    '--color-stat-ad', '--color-stat-ap', '--color-stat-mr', '--color-stat-health', '--color-stat-haste', '--color-stat-active',
  ]
  const FAINT = ['--ui-text-dimmed', '--color-data-mid', '--color-data-bad-dim', '--color-data-bad', '--color-tier-b', '--color-tier-d']

  for (const theme of PALETTE_THEMES) {
    it(`${theme}: reads in each of its fourteen accents`, () => {
      for (const accent of ACCENTS) {
        const tokens = flavorTokens(theme, accent)
        for (const name of SMALL) {
          expect(contrast(tokens[name]!, tokens['--tm-pane']!), `${accent} ${name} on a pane`).toBeGreaterThanOrEqual(4.5)
          expect(contrast(tokens[name]!, tokens['--ui-bg']!), `${accent} ${name} on the page`).toBeGreaterThanOrEqual(3.5)
        }
        for (const name of FAINT) {
          for (const surface of ['--tm-pane', '--ui-bg']) expect(contrast(tokens[name]!, tokens[surface]!), `${accent} ${name} on ${surface}`).toBeGreaterThanOrEqual(3)
        }
        expect(contrast(tokens['--ui-text-inverted']!, tokens['--ui-primary']!), `${accent} on a filled button`).toBeGreaterThanOrEqual(4)
      }
    })
  }

  it('leaves a colour that already reads as its palette publishes it', () => {
    expect(legible('#89b4fa', [['#1e1e2e', 4.5]], false)).toBe('#89b4fa')
    expect(contrast(legible('#ea9d34', [['#fffaf3', 4.5]], true), '#fffaf3')).toBeGreaterThanOrEqual(4.5)
  })
})
