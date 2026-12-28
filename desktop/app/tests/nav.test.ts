import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { translate } from '#common/utils/i18n'
import { NAV_FOOT, NAV_GROUPS, navMatches, navSection, railDestination } from '~/utils/nav'

/**
 * The side rail's tree (`utils/nav.ts`) and the native menu's Go menu
 * (`src-tauri/src/menu.rs`) list the same pages in the same order, with a
 * line between the same sections.
 */
const menu = readFileSync(resolve(__dirname, '../../src-tauri/src/menu.rs'), 'utf8')
const block = (name: string) => menu.match(new RegExp(`const ${name}: \\[[^\\]]+\\] = \\[([\\s\\S]*?)\\];`))?.[1] ?? ''
const menuRoutes = [...block('PAGES').matchAll(/\("([^"]+)",/g)].map(match => match[1])
const menuBreaks = block('PAGE_BREAKS').split(',').map(value => Number(value.trim())).filter(Number.isFinite)
const railRoutes = NAV_GROUPS.flatMap(group => group.entries.map(entry => entry.to))

describe('the rail and the native menu', () => {
  it('list every page of the rail, in its order', () => {
    expect(menuRoutes).toEqual(railRoutes)
  })

  it('break between the same sections', () => {
    const starts = NAV_GROUPS.slice(1).map((_, index) =>
      NAV_GROUPS.slice(0, index + 1).reduce((count, group) => count + group.entries.length, 0))
    expect(menuBreaks).toEqual(starts)
  })
})

describe('the rail', () => {
  it('puts the live tools first', () => {
    expect(NAV_GROUPS[0]!.entries.map(entry => entry.to)).toEqual(['/draft', '/game', '/overlay'])
  })

  it('names every section and page in both languages', () => {
    const keys = [...NAV_GROUPS.flatMap(group => [group.label, ...group.entries.map(entry => entry.label)]), ...NAV_FOOT.map(entry => entry.label)]
    for (const key of keys) {
      expect(translate('en', key), key).not.toBe(key)
      expect(translate('pt-BR', key), key).not.toBe(key)
    }
  })

  it('files a page under its section, the lobby with champion select', () => {
    expect(navSection('/champions/266')).toBe('nav.group.champions')
    expect(navSection('/lobby')).toBe('nav.group.live')
    expect(navSection('/analytics')).toBe('nav.group.champions')
    expect(navSection('/unknown')).toBeNull()
    expect(navSection('/')).toBe('nav.group.you')
    expect(navSection('/settings')).toBeNull()
    expect(navSection('/player/abc')).toBeNull()
  })

  it('marks just the owning entry on an indirect page', () => {
    const selected = (path: string) => railRoutes.filter(route => navMatches(railDestination(path), route))
    for (const path of ['/analytics', '/classes', '/matchup', '/probuild', '/stats', '/champions/103']) {
      expect(selected(path), path).toEqual(['/champions'])
    }
    expect(selected('/unknown')).toEqual([])
    expect(selected('/lobby')).toEqual(['/draft'])
    expect(selected('/analytics-extra')).toEqual([])
  })

  it('matches the dashboard only on itself', () => {
    expect(navMatches('/', '/')).toBe(true)
    expect(navMatches('/tierlist', '/')).toBe(false)
    expect(navMatches('/stats', '/stats')).toBe(true)
    expect(navMatches('/statsx', '/stats')).toBe(false)
  })
})
