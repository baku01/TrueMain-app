import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ACCENTS, mix } from '~/utils/catppuccin'
import { flavorTokens } from '~/utils/app-theme'
import { contrast } from '~/utils/contrast'
import { PALETTE_THEMES, themeDef } from '~/utils/themes'

const source = (file: string) => readFileSync(resolve(__dirname, '../app', file), 'utf8')
const css = source('assets/css/main.css')
function colors(selector: string): Record<string, string> {
  const start = css.indexOf(selector)
  expect(start, selector).toBeGreaterThanOrEqual(0)
  const rule = css.slice(start, css.indexOf('}', start))
  return Object.fromEntries([...rule.matchAll(/(--[\w-]+): (#[\da-f]{6});/gi)].map(match => [match[1]!, match[2]!] as const))
}

function reads(ink: string, surface: string) {
  expect(contrast(ink, surface), `${ink} on ${surface}`).toBeGreaterThanOrEqual(4.5)
}

function checkPane(tokens: Record<string, string>, light: boolean, surfaces: string[]) {
  const pane = tokens['--tm-pane']!
  const rates = ['good', 'good-dim', 'mid', 'bad-dim', 'bad'].map(band => tokens[`--tm-rate-${band}`]!)
  for (const ink of rates) reads(ink, pane)
  expect(new Set(rates).size).toBe(5)
  expect(contrast(rates[0]!, pane)).toBeGreaterThan(contrast(rates[1]!, pane))
  expect(contrast(rates[2]!, pane)).toBeGreaterThan(contrast(rates[3]!, pane))
  expect(contrast(rates[3]!, pane)).toBeGreaterThan(contrast(rates[4]!, pane))
  const title = tokens['--tm-rune-title']!
  for (const surface of surfaces) {
    // Catalogue header and secondary tree, at the brightest/darkest end of their gradients.
    for (const tint of ['#c8aa6e', '#d44242', '#9faafc', '#49aab9', '#a1d586']) {
      reads(title, mix(surface, tint, 0.22))
    }
    reads(title, mix(surface, '#ffffff', 0.03))
    reads(title, mix(surface, light ? '#000000' : '#ffffff', 0.22))
  }
}

describe('small figures on the desktop', () => {
  it('keeps the five tier bands and tree names readable in both built-in modes', () => {
    checkPane(colors(':root,\n:root.dark {'), false, ['#101827', '#141d2d', '#0d121c'])
    checkPane(colors(':root:not(.dark) {'), true, ['#ffffff', '#f3f5f9'])
  })

  for (const theme of PALETTE_THEMES) {
    it(`reads on ${theme}, including a red accent`, () => {
      for (const accent of ACCENTS) {
        const tokens = flavorTokens(theme, accent)
        checkPane(tokens, themeDef(theme).light, [tokens['--tm-pane']!, tokens['--tm-pane-2']!, tokens['--ui-bg-muted']!])
      }
    })
  }

  it('reads on the dark panel even over white, including the lane tint and objective timers', () => {
    const tokens = colors('.overlay-window,\n.tm-event-tip {')
    const pane = mix(mix('#ffffff', '#080c14', 0.92), '#ffffff', 0.035)
    const ink = ['--ui-text-highlighted', '--ui-text', '--ui-text-dimmed', '--ui-text-muted', '--ui-primary', '--ui-success', '--ui-warning', '--color-ally', '--color-enemy', '--color-stat-gold']
    for (const surface of [pane, mix(pane, tokens['--ui-bg-elevated']!, 0.8), mix(pane, tokens['--color-ally']!, 0.06), mix(pane, tokens['--color-enemy']!, 0.06)]) {
      for (const name of ink) reads(tokens[name]!, surface)
    }
    reads(tokens['--color-stat-gold']!, mix(pane, tokens['--color-stat-gold']!, 0.15))
    reads(tokens['--ui-text-inverted']!, tokens['--ui-primary']!)
    for (const name of ['--color-ally', '--color-enemy', '--ui-text-dimmed']) reads(tokens[name]!, mix('#ffffff', '#0a0a0a', 0.9))
  })

  it('keeps both event sides and the time legible and isolates the ban figure from portrait brightness', () => {
    const tokens = colors('.overlay-window,\n.tm-event-tip {')
    for (const name of ['--ui-text-highlighted', '--color-enemy', '--ui-text-dimmed']) reads(tokens[name]!, mix('#ffffff', '#080c14', 0.95))
    const card = source('components/draft/DraftSuggestionCard.vue')
    expect(card).toMatch(/v-else-if="lead"[^>]*bg-\[#080c14\]\/85[^>]*text-white/)
    reads('#ffffff', mix('#ffffff', '#080c14', 0.85))
  })
})
