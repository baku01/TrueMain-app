import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { webkit } from 'playwright'

/**
 * Photographs every screen of the app against `npm run dev`, for the visual
 * review: run by `.github/workflows/desktop-screens.yml`, which installs
 * Playwright beside it. `node scripts/capture-screens.mjs <folder>`.
 */
const out = process.argv[2] ?? 'screens'
const base = 'http://localhost:3003'

const SIZES = {
  launch: { width: 1180, height: 760 },
  min: { width: 960, height: 640 },
  wide: { width: 1680, height: 1000 },
  full: { width: 1180, height: 2600 },
}

/** name, scenario, route, and a step to take on the page before the photograph. */
const SCREENS = [
  ['home-closed', 'no-client', '/'],
  ['home', 'lobby', '/'],
  ['home-new-account', 'lobby-new-account', '/'],
  ['home-post-match', 'end-of-game', '/'],
  ['draft-closed', 'no-client', '/draft'],
  ['draft-opening', 'draft-opening', '/draft'],
  ['draft-ban', 'draft-my-ban', '/draft'],
  ['draft-hovering', 'draft-hovering', '/draft'],
  ['draft-locked', 'draft-locked', '/draft'],
  ['draft-complete', 'draft-complete', '/draft'],
  ['draft-unassigned', 'draft-unassigned-lane', '/draft'],
  ['lobby-swiftplay', 'swiftplay-lobby', '/lobby'],
  ['game-closed', 'no-client', '/game'],
  ['game', 'in-game', '/game'],
  ['game-early', 'in-game-early', '/game'],
  ['game-late', 'in-game-late', '/game'],
  ['overlay', 'lobby', '/overlay'],
  ['favorites', 'lobby', '/favorites'],
  ['kits', 'lobby', '/kits'],
  ['kits-editor', 'lobby', '/kits', page => page.getByRole('button', { name: 'Novo kit' }).first().click()],
  ['champions', 'lobby', '/champions'],
  ['champion', 'lobby', '/champions/103'],
  ['tierlist', 'lobby', '/tierlist'],
  ['matchup', 'lobby', '/matchup'],
  ['jev', 'lobby', '/jev'],
  ['damage', 'no-client', '/damage'],
  ['damage-compare', 'no-client', '/damage', page => page.getByRole('button', { name: 'Comparar A e B' }).click()],
  ['guides', 'lobby', '/guides'],
  ['items', 'lobby', '/items'],
  ['runes', 'lobby', '/items', page => page.getByText('Runas', { exact: true }).last().click()],
  ['patchnotes', 'lobby', '/patchnotes'],
  ['settings', 'lobby', '/settings'],
  ['analytics-ahri', 'lobby', '/analytics?champion=103&position=MIDDLE'],
  ['matchup-ahri', 'lobby', '/matchup?champion=103&position=MIDDLE&opponent=61'],
  ['analytics', 'lobby', '/analytics'],
  ['stats', 'lobby', '/stats'],
  ['classes', 'lobby', '/classes'],
  ['probuild', 'lobby', '/probuild'],
  ...['next-item', 'win-probability', 'stats', 'objectives', 'item-value', 'lane-gold', 'tips']
    .map(panel => [`panel-${panel}`, 'in-game-late', `/overlay/${panel}`]),
]

/** The screens each theme is photographed on: between them, every kind of surface, text and figure. */
const THEMED = ['home', 'draft-complete', 'champion', 'items', 'tierlist', 'damage', 'settings']
const themes = [...(await readFile(new URL('../app/utils/themes.ts', import.meta.url), 'utf8')).split('export const THEMES')[1].matchAll(/^ {2}'([\w-]+)': \{/gm)].map(([, name]) => name)

await mkdir(out, { recursive: true })
const browser = await webkit.launch()
const problems = []

async function capture([name, scenario, route, step]) {
  const context = await browser.newContext({ viewport: SIZES.launch, locale: 'pt-BR', reducedMotion: 'reduce' })
  await context.addInitScript(() => localStorage.setItem('truemain-locale', 'pt-BR'))
  const page = await context.newPage()
  page.on('pageerror', error => problems.push(`${name}: ${error.message}`))
  try {
    await page.goto(`${base}/?scenario=${scenario}#${route}`, { waitUntil: 'load', timeout: 90_000 })
    await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => {})
    await page.waitForTimeout(2500)
    if (step) {
      await step(page)
      await page.waitForTimeout(1500)
    }
    const sizes = name.startsWith('panel-') ? ['launch'] : Object.keys(SIZES)
    for (const size of sizes) {
      await page.setViewportSize(SIZES[size])
      await page.waitForTimeout(size === 'full' ? 2500 : 1500)
      const overflowing = await page.evaluate(() => [...document.querySelectorAll('main *')]
        .filter(node => node.scrollWidth > node.clientWidth + 1 && getComputedStyle(node).overflowX === 'auto')
        .map(node => node.className.toString().slice(0, 80)))
      if (overflowing.length) problems.push(`${name}@${size}: scrolls sideways: ${overflowing.slice(0, 3).join(' | ')}`)
      await page.screenshot({ path: join(out, `${name}@${size}.jpg`), type: 'jpeg', quality: 85 })
    }
    await page.setViewportSize(SIZES.launch)
    await page.evaluate(() => document.documentElement.classList.replace('dark', 'light'))
    await page.waitForTimeout(500)
    await page.screenshot({ path: join(out, `${name}@light.jpg`), type: 'jpeg', quality: 85 })
  }
  catch (error) {
    problems.push(`${name}: ${String(error).split('\n')[0]}`)
  }
  await context.close()
}

async function open(scenario, route, storage) {
  const context = await browser.newContext({ viewport: SIZES.launch, locale: 'pt-BR', reducedMotion: 'reduce' })
  await context.addInitScript(entries => Object.entries(entries).forEach(([key, value]) => localStorage.setItem(key, value)), { 'truemain-locale': 'pt-BR', ...storage })
  const page = await context.newPage()
  await page.goto(`${base}/?scenario=${scenario}#${route}`, { waitUntil: 'load', timeout: 90_000 })
  await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => {})
  await page.waitForTimeout(2500)
  return { context, page }
}

/** A screen opened in the theme, as a launch does: TrueMain's light one, then every palette's. */
async function captureTheme([theme, name]) {
  const [, scenario, route] = SCREENS.find(screen => screen[0] === name)
  const storage = theme === 'truemain-light' ? { 'truemain-color-mode': 'light' } : { 'truemain-theme': theme }
  try {
    const { context, page } = await open(scenario, route, storage)
    await page.screenshot({ path: join(out, `theme-${theme}@${name}.jpg`), type: 'jpeg', quality: 85 })
    await context.close()
  }
  catch (error) {
    problems.push(`theme ${theme}, ${name}: ${String(error).split('\n')[0]}`)
  }
}

// The first page load has Vite bundle the app's dependencies, which reloads it.
await capture(['warm-up', 'lobby', '/'])
const queue = [...SCREENS]
await Promise.all(Array.from({ length: 3 }, async () => {
  for (let screen = queue.shift(); screen; screen = queue.shift()) await capture(screen)
}))
const themed = ['truemain-light', ...themes].flatMap(theme => THEMED.map(name => [theme, name]))
await Promise.all(Array.from({ length: 4 }, async () => {
  for (let next = themed.shift(); next; next = themed.shift()) await captureTheme(next)
}))
await browser.close()
await writeFile(join(out, 'problems.txt'), problems.join('\n'))
console.log(problems.join('\n') || 'no problems')
