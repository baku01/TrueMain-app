import { describe, expect, it } from 'vitest'
import { appIconSvg } from '~/utils/app-icon'
import { ACCENTS_KEY, ACCENT_KEY, DARK_FLAVOR_KEY, THEME_KEY, captionColor, flavorTokens, readThemeChoice, themeCss } from '~/utils/app-theme'
import { THEMES, themeDef } from '~/utils/themes'
import { PALETTES, mix } from '~/utils/catppuccin'

const storage = (values: Record<string, string>) => ({ getItem: (key: string) => values[key] ?? null })

describe('app theme', () => {
  it('reads the kept choice, falling back to TrueMain and Mocha on anything unknown', () => {
    expect(readThemeChoice(undefined)).toEqual({ theme: 'truemain', accent: 'mauve', accents: {}, darkFlavor: 'mocha' })
    expect(readThemeChoice(storage({ [THEME_KEY]: 'frappe', [ACCENT_KEY]: 'teal', [DARK_FLAVOR_KEY]: 'macchiato' }))).toEqual({ theme: 'frappe', accent: 'teal', accents: {}, darkFlavor: 'macchiato' })
    expect(readThemeChoice(storage({ [THEME_KEY]: 'vaporwave', [DARK_FLAVOR_KEY]: 'latte' }))).toEqual({ theme: 'truemain', accent: 'mauve', accents: {}, darkFlavor: 'mocha' })
  })

  it('gives each theme its own accent: the one picked for it, else its signature', () => {
    expect(readThemeChoice(storage({ [THEME_KEY]: 'nord' })).accent).toBe('sky')
    expect(readThemeChoice(storage({ [THEME_KEY]: 'nord', [ACCENT_KEY]: 'teal' })).accent).toBe('sky')
    expect(readThemeChoice(storage({ [THEME_KEY]: 'nord', [ACCENTS_KEY]: '{"nord":"green","dracula":"nope"}' }))).toMatchObject({ accent: 'green', accents: { nord: 'green' } })
  })

  it('lays every theme out: a full palette, its text away from its page', () => {
    for (const [name, def] of Object.entries(THEMES)) {
      const tokens = flavorTokens(name as keyof typeof THEMES, def.accent)
      expect(Object.values(tokens).every(value => /^#[0-9a-f]{6}([0-9a-f]{2})?$|^(light|dark)$/.test(value)), name).toBe(true)
      expect(tokens['--ui-text-highlighted'], name).not.toBe(tokens['--ui-bg'])
    }
  })

  it('keeps a light theme\'s art banners in its dark twin\'s tones', () => {
    expect(themeCss({ theme: 'gruvbox-light', accent: 'peach' })).toContain(`--ui-primary: ${THEMES['gruvbox-dark'].palette.peach};`)
  })

  it('draws the Soviet theme\'s own icon: gold on red, under a star', () => {
    const svg = appIconSvg({ theme: 'soviet', accent: 'red' })!
    expect(svg).toContain('fill="#b3000c"')
    expect(svg).toContain('<polygon')
    expect(svg).toContain('stop-color="#ffcc00"')
  })

  it('fills the K/DA FIRESTARTER and Christmas icons with their pictures, in place of the mark', () => {
    for (const [theme, accent] of [['kda-firestarter', 'pink'], ['christmas', 'red']] as const) {
      const svg = appIconSvg({ theme, accent }, true)!
      expect(svg).toContain('<image href="data:image/jpeg;base64,')
      expect(svg).not.toContain('M16 48V22')
    }
    expect(THEMES['kda-firestarter'].palette.pink).toBe('#ff4f93')
    expect(THEMES.christmas.palette.red).toBe('#ef6a5f')
    // Each with its light twin, the top bar's switch between them.
    expect([THEMES['kda-firestarter'].pair, THEMES['kda-firestarter-light'].pair]).toEqual(['kda-firestarter-light', 'kda-firestarter'])
    expect([THEMES.christmas.pair, THEMES['christmas-light'].pair]).toEqual(['christmas-light', 'christmas'])
    expect([THEMES['kda-firestarter-light'].light, THEMES['christmas-light'].light]).toEqual([true, true])
  })

  it('fills the icon with the player\'s Cinnamoroll pictures, rounded on the Dock, in place of the mark', () => {
    for (const theme of ['cinnamoroll', 'cinnamoroll-night', 'cinnamoroll-sakura'] as const) {
      const svg = appIconSvg({ theme, accent: 'pink' }, true)!
      expect(svg).toContain('<image href="data:image/png;base64,')
      expect(svg).toContain('rx="14.4"')
      expect(svg).not.toContain('M16 48V22')
    }
    // The night twin has its own picture, the two light themes share one.
    const href = (theme: 'cinnamoroll' | 'cinnamoroll-night' | 'cinnamoroll-sakura') => appIconSvg({ theme, accent: 'pink' })!.match(/href="([^"]+)"/)![1]
    expect(href('cinnamoroll-night')).not.toBe(href('cinnamoroll'))
    expect(href('cinnamoroll-sakura')).toBe(href('cinnamoroll'))
  })

  it('takes #f5d6e1 as the night twin\'s accent, and its deep shade where the page is light', () => {
    expect(flavorTokens('cinnamoroll-night', 'pink')['--ui-primary']).toBe('#f5d6e1')
    // On the light page the frame — the side rail and the top bar — is the pink itself.
    expect(flavorTokens('cinnamoroll', 'pink')['--ui-bg-elevated']).toBe('#f5d6e1')
    expect(themeCss({ theme: 'cinnamoroll-night', accent: 'pink' })).toContain('html:root[data-theme="cinnamoroll-night"] .rail-item[data-active] { background-color: #f5d6e1;')
    expect(THEMES.cinnamoroll.pair).toBe('cinnamoroll-night')
  })

  it('lays Cinnamoroll Sakura out: the sakura frame, a rose small text can carry, the puppy\'s sky blue for the allies', () => {
    const tokens = flavorTokens('cinnamoroll-sakura', 'pink')
    expect(tokens['--ui-bg-elevated']).toBe('#ffd9e4')
    expect(tokens['--ui-primary']).toBe('#cf3f74')
    expect(tokens['--color-ally']).toBe('#2d7aba')
  })

  it('mixes two colours channel by channel', () => {
    expect(mix('#000000', '#ffffff', 0.5)).toBe('#808080')
    expect(mix('#1e1e2e', '#1e1e2e', 0.3)).toBe('#1e1e2e')
  })

  it('builds a flavour from its palette: the page, the panes, the text and the accent where Nuxt UI reads it', () => {
    const mocha = flavorTokens('mocha', 'mauve')
    expect(mocha['--ui-bg']).toBe(PALETTES.mocha.mantle)
    expect(mocha['--tm-pane']).toBe(PALETTES.mocha.base)
    expect(mocha['--ui-text-highlighted']).toBe(PALETTES.mocha.text)
    expect(mocha['--color-rosegold-400']).toBe(PALETTES.mocha.mauve)
    expect(mocha['--color-ink-950']).toBe(PALETTES.mocha.crust)
    expect(mocha['--color-ally']).toBe(PALETTES.mocha.blue)
    expect(mocha['--color-enemy']).toBe(PALETTES.mocha.red)
    const latte = flavorTokens('latte', 'blue')
    expect(latte['color-scheme']).toBe('light')
    // Deepened just enough to read on Latte's panes (4.3:1 as published).
    expect(latte['--color-rosegold-600']).toBe('#1d62eb')
    expect(latte['--ui-text-inverted']).toBe(PALETTES.latte.base)
  })

  it('writes no sheet, caption nor icon for TrueMain, whose colours are the stylesheet\'s', () => {
    expect(themeCss({ theme: 'truemain', accent: 'mauve' })).toBeNull()
    expect(captionColor({ theme: 'truemain', accent: 'mauve' })).toBeNull()
    expect(appIconSvg({ theme: 'truemain', accent: 'mauve' })).toBeNull()
  })

  it('outranks the app\'s own blocks, and keeps Latte\'s art banners dark in Mocha\'s tones', () => {
    const css = themeCss({ theme: 'latte', accent: 'peach' })!
    expect(css).toContain('html:root[data-theme="latte"] {')
    expect(css).toContain('--ui-primary: #bc4a08;')
    expect(css).toContain('html:root[data-theme="latte"] .on-art {')
    expect(css).toContain(`--ui-primary: ${PALETTES.mocha.peach};`)
    expect(themeCss({ theme: 'mocha', accent: 'peach' })).not.toContain('.on-art')
  })

  it('draws the icon on the flavour\'s darkest tone in its accent, the lightest for Latte', () => {
    expect(appIconSvg({ theme: 'macchiato', accent: 'green' })).toContain(`fill="${PALETTES.macchiato.crust}"`)
    expect(appIconSvg({ theme: 'macchiato', accent: 'green' })).toContain(`stop-color="${PALETTES.macchiato.green}"`)
    expect(appIconSvg({ theme: 'latte', accent: 'green' })).toContain(`fill="${PALETTES.latte.base}"`)
  })

  it('decouples positive data colour from red-family accents so wins and losses stay distinct', () => {
    for (const [theme, accent] of [['soviet', 'red'], ['christmas', 'red'], ['mocha', 'maroon']] as const) {
      const tokens = flavorTokens(theme, accent)
      expect(tokens['--color-data-good']).not.toBe(tokens['--ui-error'])
      expect(tokens['--color-data-good']).toBe(themeDef(theme).palette.green)
    }
  })
})
