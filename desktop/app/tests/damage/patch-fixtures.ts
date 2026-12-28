import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { vi } from 'vitest'
import type { ActionKey, DamageAttacker, DamageScenario, DamageTarget, Ranks } from '~/utils/damage'
import { championPrints, itemPrints, runePrints, spellPrints } from '~/utils/damage/fingerprint'
import { toItemsMap } from '~/utils/static-data'
import { RUNE_TREE } from '../kit-fixtures'

/**
 * Real files of 16.24, cut down to the nodes the engine reads. Values and
 * structure are verbatim: only whole nodes, rows and fields were left out.
 */
type Files = Record<string, unknown>
const folder = resolve(__dirname, '../fixtures/damage-patch')
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const file = (name: string): any => JSON.parse(readFileSync(resolve(folder, name), 'utf8'))

export type Bin = Record<string, { mScriptName?: string, mSpell?: unknown }>
/** The spell node of a cut file, to change in place. */
export function spellIn(bin: Bin, script: string) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return Object.values(bin).find(entry => entry.mScriptName === script)!.mSpell as any
}
export function rowIn(bin: Bin, script: string, name: string): { values: number[] } {
  return spellIn(bin, script).DataValues.find((row: { name: string }) => row.name === name)
}

/** What ofetch throws for an HTTP error. */
export const httpError = (status: number) => Object.assign(new Error(String(status)), { status })

export const aliases: Record<number, string> = {
  4: 'twistedfate', 13: 'ryze', 18: 'tristana', 22: 'ashe', 51: 'caitlyn', 57: 'maokai', 63: 'brand', 67: 'vayne',
  75: 'nasus', 81: 'ezreal', 86: 'garen', 89: 'leona', 99: 'lux', 103: 'ahri', 122: 'darius', 134: 'syndra', 412: 'thresh',
}

/** What a review of the cut files alone would have written. */
export function cutPrints() {
  return {
    patch: '16.24',
    champions: Object.fromEntries(Object.entries(aliases).map(([id, name]) => [id, championPrints(file(`${name}.bin.json`))])),
    items: itemPrints(file('items.cdtb.bin.json')),
    runes: runePrints(file('perks.json')),
    spells: spellPrints(file('summoner-spells.json')),
  }
}

/**
 * Answers every request of the loader, with its caches empty and the cut files
 * as the reviewed ones. `changed` replaces files by name: an Error fails the
 * request, a function receives the address.
 */
export function serve(changed: Files = {}) {
  vi.resetModules()
  vi.doMock('~/utils/damage/reviewed.json', () => ({ default: cutPrints() }))
  const fetch = vi.fn(async (url: string) => {
    const name = url.split('/').pop()!
    const replaced = changed[name]
    const answer = typeof replaced === 'function' ? replaced(url) : replaced
    if (answer instanceof Error) throw answer
    if (answer !== undefined) return answer
    if (name === 'content-metadata.json') return { version: `${url.split('/')[3]}.8469498+branch.releases` }
    return name === 'champion.json' ? { data: file(name) } : file(name)
  })
  vi.stubGlobal('$fetch', fetch)
  return fetch
}

export const none: Ranks = { Q: 0, W: 0, E: 0, R: 0 }

interface Setup {
  id: number
  level: number
  patch?: string
  ranks?: Partial<Ranks>
  attacker?: Partial<DamageAttacker>
  target?: Partial<DamageTarget>
  combo?: ActionKey[]
}

/** Loader, build and engine together, against Thresh of the same level. */
export async function play({ id, level, patch = '16.24.1', ranks, attacker, target, combo = ['AA'] }: Setup) {
  // Imported here, after `serve` emptied the module cache.
  const { calculateDamage, loadDamageData } = await import('~/utils/damage')
  const { createResolveBuild } = await import('~/utils/damage/build')
  const loaded = await loadDamageData(patch, [id, 412])
  const items = toItemsMap({ data: file('item.json') }, patch)
  const data = { ...loaded, resolveBuild: createResolveBuild(patch, items, RUNE_TREE, loaded.champions, 'en') }
  const scenario: DamageScenario = {
    patch, crit: 'never', duration: 6,
    attacker: { championId: id, level, items: [], runes: [], spells: [], ...attacker, ranks: { ...none, ...ranks } },
    targets: [{ kind: 'champion', championId: 412, level, ...target }],
    combo: combo.map(key => ({ key })),
  }
  const result = calculateDamage(scenario, data).targets[0]!
  return { ...result, data, line: (key: ActionKey) => result.lines.find(row => row.key === key)! }
}
