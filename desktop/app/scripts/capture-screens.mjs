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

const button = (page, name) => page.getByRole('button', { name, exact: true }).click()

const dummy = { kind: 'dummy', health: 1000, armor: 0, magicResist: 0 }

/** Opens a saved damage scenario the way a player does: pasted into the library. */
const damageScenario = (
  championId, attacker = {}, targets = [dummy], tab = 'Atacante', combo = [{ key: 'Q' }, { key: 'E' }, { key: 'R' }],
) => async (page) => {
  const board = {
    version: 1,
    patch: '16.24.1',
    duration: 6,
    targets,
    b: null,
    a: {
      crit: 'never',
      combo,
      attacker: { championId, level: 11, ranks: { Q: 3, W: 1, E: 5, R: 2 }, items: [], runes: [], spells: [], ...attacker },
    },
  }
  await button(page, 'Cenários')
  await page.getByRole('textbox', { name: 'Cole o link ou o JSON do cenário' }).fill(JSON.stringify(board))
  await button(page, 'Prévia')
  await button(page, 'Abrir e substituir o cenário atual')
  await button(page, tab)
}

// Keep the attacker tab open so the selector and the resulting combo are visible together.
async function selectForm(page, name, combo) {
  const selector = page.getByRole('radiogroup', { name: 'Forma inicial', exact: true })
  await selector.getByRole('radio', { name, exact: true }).click()
  await selector.getByRole('radio', { name, exact: true, checked: true }).waitFor()
  await page.getByRole('button', { name: combo }).waitFor()
  await selector.scrollIntoViewIfNeeded()
}

async function jayceCombo(page) {
  await damageScenario(126, {
    ranks: { Q: 3, W: 1, E: 5, R: 1 }, conditions: { form: 'hammer' },
  }, [dummy], 'Atacante', [
    { key: 'E' }, { key: 'Q' }, { key: 'R', delay: 0.25 },
    { key: 'Q' }, { key: 'E', delay: 0.75 }, { key: 'AA', delay: 0.5 },
  ])(page)
  await selectForm(page, 'Canhão', /^Editar combo A:.*Canhão.*Martelo/)
}

async function megaGnar(page) {
  await damageScenario(150, { conditions: { form: 'mini' } })(page)
  await selectForm(page, 'Mega', /^Editar combo A:.*Mega/)
}

/** Three candidates picked as a player picks them, two new slots, then the search. */
const buildSearch = async (page) => {
  await button(page, 'Buscar build')
  for (const item of ['Rabadon', 'Luden', 'Zhonya']) {
    await page.getByText('Adicionar candidato', { exact: true }).click()
    await page.getByPlaceholder('Adicionar candidato').fill(item)
    await page.getByRole('option', { name: new RegExp(item) }).first().click()
  }
  await page.getByRole('spinbutton', { name: 'Novos espaços' }).fill('2')
  await button(page, 'Buscar builds')
  await page.getByText('Melhores entre').waitFor()
}

/** Two saved scenarios, a long name and a short one, with the short one in preview. */
const savedScenarios = async (page) => {
  await button(page, 'Cenários')
  const name = page.getByRole('textbox', { name: 'Nome local do cenário' })
  for (const value of ['Lux contra tanque com Rabadon e Companheiro de Luden', 'Lux nível 11']) {
    await name.fill(value)
    await page.getByRole('button', { name: /^Salvar/ }).click()
  }
  await button(page, 'Lux nível 11')
}

const rotationOutside = async (page) => {
  await damageScenario(21, {}, [dummy], 'Rotação')(page)
  await page.locator('[data-outside]').evaluate(list => list.scrollIntoView({ block: 'center' }))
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
  ['damage-compare', 'no-client', '/damage', page => button(page, 'Comparar A e B')],
  // Luden's, Rabadon's and Sorcerer's Shoes with Electrocute: a build with items and runes.
  ['damage-build', 'no-client', '/damage', damageScenario(99, {
    items: [{ id: 6655 }, { id: 3089 }, { id: 3020 }],
    runes: [{ id: 8112 }, { id: 5008 }],
  })],
  // Corki's E is one the engine refuses: what "not calculated" looks like.
  ['damage-refused', 'no-client', '/damage', damageScenario(42)],
  // Vladimir's E needs its charge stated: the same combo with it, and without.
  ['damage-condition', 'no-client', '/damage', damageScenario(8, { conditions: { charged: true } })],
  ['damage-condition-missing', 'no-client', '/damage', damageScenario(8)],
  ['damage-combo', 'no-client', '/damage', page => button(page, 'Combo')],
  ['damage-jayce', 'no-client', '/damage', jayceCombo],
  ['damage-gnar-mega', 'no-client', '/damage', megaGnar],
  ['damage-target', 'no-client', '/damage', page => button(page, 'Alvo')],
  // Ashe with Plated Steelcaps and Spirit Visage, beside a training dummy.
  ['damage-target-champion', 'no-client', '/damage', damageScenario(99, {}, [
    { kind: 'champion', championId: 22, level: 11, items: [{ id: 3047 }, { id: 3065 }], runes: [], spells: [] },
    dummy,
  ], 'Alvo')],
  // Lux's suggested order, beside the two damage per second figures.
  ['damage-rotation', 'no-client', '/damage', damageScenario(99, {}, [dummy], 'Rotação')],
  // Miss Fortune's Q is not in the reviewed kit: left out of the order, with its reason in view.
  ['damage-rotation-out', 'no-client', '/damage', rotationOutside],
  ['damage-search', 'no-client', '/damage', buildSearch],
  ['damage-library', 'no-client', '/damage', savedScenarios],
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
